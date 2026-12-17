import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkSelection, loadReviewSite, planPages, verifyDevelopment, verifyGitSnapshot, verifyPagesWorktree,
  verifyParents, verifyLiveSite, verifyWithdrawal, withdrawalDocument, staticSite, verifyStaticFiles } from "../tools/pages.mjs";
import { artifactName, primary, primaryFiles, buildRelease, filesForRelease, guestSource, productionHeaders, publicFiles, releaseContents,
  releaseMediaType } from "../tools/release.mjs";
import { APP_VERSION } from "../js/config.js";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const blob = (bytes) => createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
const marker = ".nojekyll";
const cname = "CNAME";
const domain = Buffer.from("pinhive.xyz");
const first = { head: null, remote: null, format: "sha1" };
const priorCommit = "a".repeat(40);
const source = new URL("../", import.meta.url);
const packageVersion = APP_VERSION;
const oldLogo = "images/pin_hive_logo_transparent_BKGD.png";
const production = { target: "production", profile: primary };

test("profiles bind production and restricted recovery", async () => {
  const digest = "0".repeat(64);
  const fallback = "restricted-wallet-free";
  for (const [target, profile] of [["production", primary], ["recovery", fallback]]) {
    assert.doesNotThrow(() => checkSelection(target, profile));
  }
  for (const [target, profile] of [["production", fallback], ["recovery", primary],
    ["production", "guest"], ["production", undefined], [undefined, primary], ["other", fallback]])
    await assert.rejects(loadReviewSite(".", packageVersion, digest, { target, profile }), /deployment target/);
  await assert.rejects(loadReviewSite(".", packageVersion, digest, { ...production, retained: true }), /Historical/);
  await assert.rejects(releaseContents(".", packageVersion), /explicitly/);
  await assert.rejects(releaseContents(".", packageVersion, "guest"), /explicitly/);
});
const loadApprovedSite = (root, version, hash, options) =>
  loadReviewSite(root, version, hash, { ...production, ...options });

function gitSnapshot(files, staged = false) {
  return [...files].map(([path, bytes]) =>
    (staged ? "100644 " + blob(bytes) + " 0" : "100644 blob " + blob(bytes)) + "\t" + path + "\0"
  ).join("");
}

async function scratch(testContext) {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, "pinhive-pages-test-"));
  testContext.after(async () => {
    assert.equal(dirname(await realpath(directory)), temp);
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

async function writeSite(root, files) {
  for (const [path, bytes] of files) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), bytes);
  }
}

test("Pages uses only the reviewed current artifact and requires explicit verified rollback", async (t) => {
  const root = await scratch(t);
  for (const path of [...primaryFiles, guestSource, "js/vendor/verification.js", "package.json"]) {
    await writeSite(root, [[path, await readFile(new URL(path, source))]]);
  }
  await mkdir(join(root, "release"));
  const folder = join(root, "release", artifactName(packageVersion, primary));
  await buildRelease({ source: root, output: folder, version: packageVersion, profile: primary });
  const approved = sha256(await readFile(join(folder, "manifest.json")));
  const previous = "0".repeat(64);
  const files = await loadApprovedSite(root, packageVersion, approved);
  assert.equal(files.size, primaryFiles.length + 2);
  assert.deepEqual(files.get(cname), domain);
  assert.equal(files.get(marker).length, 0);
  assert.equal(files.has("headers.json"), false);
  assert.equal(files.has("manifest.json"), false);
  assert.deepEqual(files.get("LICENSE"), await readFile(join(root, "LICENSE")));
  await assert.rejects(loadApprovedSite(root, packageVersion, "0".repeat(64)), /reviewed SHA-256/);
  await assert.rejects(loadApprovedSite(root, "0.9.27", previous), /requires --rollback/);
  await assert.rejects(loadApprovedSite(root, "0.9.27", previous, { rollback: true }), /Historical/);
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "99.0.0" }));
  const rollback = await loadApprovedSite(root, packageVersion, approved, { rollback: true });
  assert.deepEqual(rollback, files);
  await assert.rejects(loadApprovedSite(root, packageVersion, "0".repeat(64), { rollback: true }), /reviewed SHA-256/);
  await writeFile(join(root, "package.json"), await readFile(new URL("package.json", source)));
  await assert.rejects(loadApprovedSite(root, packageVersion, approved, { rollback: true }), /requires --rollback/);
  await assert.rejects(loadApprovedSite(root, "../0.9.27", approved), /exact release version/);
  await assert.rejects(loadApprovedSite(root, "99.0.0", approved), /current master/);
  await writeFile(join(root, "js", "config.js"), "changed source");
  await assert.rejects(loadApprovedSite(root, packageVersion, approved), /differs from the current public source/);
  await writeFile(join(root, "js", "config.js"), await readFile(new URL("js/config.js", source)));
  const artifact = join(folder, "site");
  await writeFile(join(artifact, "js", "config.js"), "modified release");
  await assert.rejects(loadApprovedSite(root, packageVersion, approved), /Release version differs/);
  await writeFile(join(artifact, "js", "config.js"), 'export const APP_VERSION = "' + packageVersion + '";\n');
  await assert.rejects(loadApprovedSite(root, packageVersion, approved), /manifest/);
  await rm(join(artifact, "js", "config.js"));
  await assert.rejects(loadApprovedSite(root, packageVersion, approved), /allowlist/);
  await writeFile(join(artifact, "js", "config.js"), await readFile(new URL("js/config.js", source)));
  await writeFile(join(artifact, ".env.local"), "test only");
  await assert.rejects(loadApprovedSite(root, packageVersion, approved), /suspicious private artifact/);
});

test("development and worktree gates reject wrong branches, remote identity, linked repository, and shared history", async (t) => {
  const root = await scratch(t);
  const dev = join(root, "dev");
  const site = join(root, "site");
  const other = join(root, "other");
  const gitDir = join(dev, ".git");
  await mkdir(gitDir, { recursive: true });
  await mkdir(site);
  await mkdir(other);
  await writeFile(join(site, ".git"), "synthetic worktree marker");
  const options = {};
  const runGit = (cwd, [command, ...args]) => {
    switch (command) {
      case "symbolic-ref": return cwd === dev ? options.developmentBranch ?? "refs/heads/master" :
        options.siteBranch ?? "refs/heads/gh-pages";
      case "remote": return args.includes("--push") ? options.push ?? "git@github.com:GeoffStengel/pin_hive.git" :
        "https://github.com/GeoffStengel/pin_hive";
      case "ls-files": return options.tracked ?? "README.md\0";
      case "status": return options.status ?? "";
      case "merge-base": return options.ancestor ?? null;
      case "rev-parse":
        if (args.includes("--show-toplevel")) return cwd;
        if (args.includes("--is-shallow-repository")) return options.shallow ?? "false";
        if (args.includes("--git-common-dir")) return cwd === site && options.different ? other : gitDir;
        if (args.includes("--show-object-format")) return "sha1";
        if (args.includes("HEAD")) return options.head ?? null;
        return null;
      default: assert.fail("Unexpected Git command");
    }
  };
  await verifyDevelopment(dev, runGit);
  assert.deepEqual(await verifyPagesWorktree(dev, site, runGit), first);
  options.developmentBranch = "refs/heads/gh-pages";
  await assert.rejects(verifyDevelopment(dev, runGit), /master development/);
  options.developmentBranch = "refs/heads/master";
  options.shallow = "true";
  await assert.rejects(verifyDevelopment(dev, runGit), /full checkout/);
  delete options.shallow;
  options.push = "https://github.com/someone-else/pin_hive";
  await assert.rejects(verifyDevelopment(dev, runGit), /origin fetch or push URL/);
  delete options.push;
  options.tracked = "id_ed25519\0";
  await assert.rejects(verifyDevelopment(dev, runGit), /1 suspicious private/);
  delete options.tracked;
  options.status = " M package.json";
  await assert.rejects(verifyDevelopment(dev, runGit), /commit the development changes/);
  options.siteBranch = "refs/heads/master";
  await assert.rejects(verifyPagesWorktree(dev, site, runGit), /separate linked gh-pages/);
  delete options.siteBranch;
  options.different = true;
  await assert.rejects(verifyPagesWorktree(dev, site, runGit), /different Git repository/);
  delete options.different;
  options.head = priorCommit;
  options.ancestor = priorCommit;
  await assert.rejects(verifyPagesWorktree(dev, site, runGit), /separate history/);
});

test("preparation plans an exact site for an empty worktree and refuses extra files, staged files, or an unexpected base", async (t) => {
  const target = await scratch(t);
  const files = new Map([["index.html", Buffer.from("site\n")], [marker, Buffer.alloc(0)], [cname, domain]]);
  await writeFile(join(target, ".git"), "synthetic worktree marker");
  const emptyIndex = () => "";
  await assert.rejects(planPages(target, files, { ...first, remote: priorCommit }, emptyIndex), /from origin/);
  const dirtyIndex = () => gitSnapshot(files, true);
  await assert.rejects(planPages(target, files, first, dirtyIndex), /index already contains changes/);
  await writeFile(join(target, ".env"), "test only");
  await assert.rejects(planPages(target, files, first, emptyIndex), /unexpected or missing files/);
  await rm(join(target, ".env"));
  assert.equal((await planPages(target, files, first, emptyIndex)).size, 0);
  assert.equal(await readFile(join(target, ".git"), "utf8"), "synthetic worktree marker");
});

test("updates reject a modified prior worktree and identify an obsolete allowlisted asset", async (t) => {
  const target = await scratch(t);
  const [logo] = publicFiles.filter((path) => path.startsWith("images/"));
  const current = new Map(publicFiles.map((path) => [path, Buffer.from(path + "\n")]));
  current.set(marker, Buffer.alloc(0)).set(cname, domain);
  const previous = new Map(filesForRelease("0.9.27").map(path => [path, Buffer.from(path + "\n")]));
  previous.set(marker, Buffer.alloc(0)).set(cname, domain);
  previous.set(oldLogo, Buffer.from("old logo"));
  const state = { ...first, head: priorCommit, remote: priorCommit };
  const priorGit = (_cwd, [command]) => gitSnapshot(previous, command === "ls-files");
  await writeSite(target, previous);
  await assert.rejects(planPages(target, new Map(current).set(cname, Buffer.from("wrong.example")),
    state, priorGit), /approved CNAME/);
  await writeFile(join(target, "index.html"), "index.html\r\n");
  await assert.rejects(planPages(target, current, state, priorGit), /modified files or checkout byte conversions/);
  await writeFile(join(target, "index.html"), previous.get("index.html"));
  const prior = await planPages(target, current, state, priorGit);
  assert.ok(prior.has(oldLogo) && !current.has(oldLogo) && current.has(logo));
  assert.deepEqual(await readFile(join(target, oldLogo)), previous.get(oldLogo));
});

test("staged and committed Git blobs must match exact bytes and a single approved parent", () => {
  const files = new Map([["index.html", Buffer.from("site\n")], [marker, Buffer.alloc(0)], [cname, domain]]);
  const changed = new Map(files).set("index.html", Buffer.from("site\r\n"));
  const extra = new Map(files).set("docs/RELEASE.md", Buffer.from("source"));
  assert.doesNotThrow(() => verifyGitSnapshot(gitSnapshot(files, true), files, "sha1", true));
  assert.doesNotThrow(() => verifyGitSnapshot(gitSnapshot(files), files, "sha1"));
  assert.throws(() => verifyGitSnapshot(gitSnapshot(changed, true), files, "sha1", true), /blob bytes differ/);
  assert.throws(() => verifyGitSnapshot(gitSnapshot(extra), files, "sha1"), /blob bytes differ/);
  assert.throws(() => verifyGitSnapshot(gitSnapshot(new Map(files).set(cname, Buffer.from("pinhive.xyz\n"))),
    files, "sha1"), /blob bytes differ/);
  assert.throws(() => verifyGitSnapshot(gitSnapshot(files).replace("100644", "120000"), files, "sha1"), /unsupported file modes/);
  const head = "b".repeat(40);
  assert.doesNotThrow(() => verifyParents(head + "\n", { head, remote: null }));
  assert.doesNotThrow(() => verifyParents(head + " " + priorCommit, { head, remote: priorCommit }));
  assert.throws(() => verifyParents(head, { head, remote: priorCommit }), /exactly one verified commit/);
  assert.throws(() => verifyParents(head + " " + priorCommit + " " + head, { head, remote: priorCommit }), /exactly one verified commit/);
});

function hosted(url, body, type = "text/html; charset=utf-8", status = body === null ? 404 : 200) {
  const response = new Response(body, { status, headers: {
    ...productionHeaders, "Cache-Control": "max-age=0, must-revalidate", "Content-Type": type
  } });
  return Object.defineProperty(response, "url", { value: url });
}

const siteFixture = body => new Map(["index.html", ...publicFiles].map(path => [path, Buffer.from(body)]));
const siteResponse = (url, body) => hosted(url, body, releaseMediaType(new URL(url).pathname.slice(1) || "index.html"));

test("live verification checks HTTPS site bytes and requires 404 for development paths without following redirects", async () => {
  const files = siteFixture("site\n").set(marker, Buffer.alloc(0)).set(cname, domain);
  let checks = 0;
  await verifyLiveSite(files, async (url, options) => {
    assert.ok(url.startsWith("https://pinhive.xyz/"));
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers["Accept-Encoding"], "identity");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.ok(!url.endsWith(marker) && !url.endsWith(cname));
    checks++;
    return siteResponse(url, options.method === "HEAD" ? null : "site\n");
  });
  assert.ok(checks > 1);
  await assert.rejects(verifyLiveSite(files, async url => hosted(url, "extra\n")), /exceeds its approved size/);
  await assert.rejects(verifyLiveSite(files, async url => hosted(url, "bad\n")), /does not match the approved bytes/);
  await assert.rejects(verifyLiveSite(files, async url => siteResponse(url, "site\n")), /did not return 404/);
});

test("Pages recovery refuses partial, changed or misdirected inventories and stops before late headers", async () => {
  const files = siteFixture("site");
  let calls = 0;
  const serve = async (url, options) => {
    calls++;
    return siteResponse(url, options.method === "GET" ? "site" : null);
  };
  for (const candidate of [new Map(), new Map([...files].slice(1)), new Map(files).set("extra", Buffer.alloc(1)),
    new Map(files).set(marker, Buffer.alloc(0)), new Map(files).set(marker, Buffer.alloc(0)).set(cname, Buffer.from("other")),
    new Map(files).set("js/config.js", Buffer.alloc(0))]) {
    await assert.rejects(verifyLiveSite(candidate, serve), /inventory/);
  }
  assert.equal(calls, 0);
  await assert.rejects(verifyLiveSite(files, (...args) => {
    files.get("js/config.js")[0] = 0;
    return serve(...args);
  }), /inventory changed/);
  for (const verify of [verifyWithdrawal, (fetcher, signal) => verifyLiveSite(siteFixture("site"), fetcher, signal)]) {
    const controller = new AbortController();
    const pending = Promise.withResolvers();
    let cancelled = false;
    const attempt = verify(() => { controller.abort(); return pending.promise; }, controller.signal);
    await assert.rejects(attempt, { name: "AbortError" });
    pending.resolve(new Response(new ReadableStream({ cancel() { cancelled = true; } })));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(cancelled);
  }
});

test("Pages response policy rejects incomplete success and error headers, stale cache, side effects and idle reads", async () => {
  const files = siteFixture("site");
  for (const name of Object.keys(productionHeaders)) {
    for (const method of ["GET", "HEAD"]) {
      await assert.rejects(verifyLiveSite(files, async (url, options) => {
        const response = siteResponse(url, options.method === "GET" ? "site" : null);
        if (options.method === method) response.headers.delete(name);
        return response;
      }), new RegExp(name));
    }
  }
  for (const [name, value, reason] of [
    ["Content-Security-Policy", "default-src 'self'", /Content-Security-Policy/],
    ["Cache-Control", "max-age=0", /stale/], ["Cache-Control", "no-cache, stale-if-error=60", /stale/],
    ["Cache-Control", "public, private, no-store", /stale/],
    ["Content-Type", "text/plain", /MIME/], ["Content-Length", "5", /size/],
    ["Content-Encoding", "gzip", /transfer/], ["Content-Range", "bytes 0-3/6", /transfer/],
    ["Clear-Site-Data", '"storage"', /side effect/], ["Set-Cookie", "test=1", /side effect/],
    ["Link", "</other>; rel=preload", /side effect/], ["Refresh", "0", /side effect/]
  ]) {
    await assert.rejects(verifyLiveSite(files, async url => {
      const response = hosted(url, "site");
      response.headers.set(name, value);
      return response;
    }), reason);
  }
  await assert.rejects(verifyLiveSite(files, async url => hosted(url + "other", "site")), /origin/);
  let cancelled = false;
  const stop = new AbortController();
  const idle = new ReadableStream({ cancel() { cancelled = true; } });
  const pending = verifyLiveSite(files, async url => hosted(url, idle), stop.signal);
  await new Promise(resolve => setImmediate(resolve));
  stop.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(cancelled, true);
});

test("Pages withdrawal removes every application asset and restoration refuses a mixed version", async () => {
  const files = await releaseContents(fileURLToPath(source), packageVersion, primary);
  const maintenance = new Map([["index.html", Buffer.from(withdrawalDocument)]]);
  assert.doesNotMatch(withdrawalDocument, /<(script|link|img|a|form|iframe|style)\b|\bon\w+=|https?:/i);
  let current = files;
  const seen = [];
  const serve = async (url, { method }) => {
    const path = new URL(url).pathname.slice(1) || "index.html";
    seen.push([path, method]);
    const data = current.get(path);
    return hosted(url, data && method === "GET" ? data : null, releaseMediaType(path), data ? 200 : 404);
  };
  await verifyLiveSite(files, serve);
  current = maintenance;
  await verifyWithdrawal(serve);
  assert.equal(seen.length, 2 * (primaryFiles.length + 11));
  current = new Map(maintenance).set("js/wallet.js", files.get("js/wallet.js"));
  await assert.rejects(verifyWithdrawal(serve), /did not return 404: js\/wallet.js/);
  current = new Map(files).set("js/config.js", Buffer.from("old"));
  await assert.rejects(verifyLiveSite(files, serve), /does not match the approved bytes: js\/config.js/);
  current = new Map(files);
  await verifyLiveSite(files, serve);
});

// Separate opt-in for the reviewed Windows bundler. Never part of deployment.
if (process.env.PINHIVE_STATIC_REVIEW === "1") {
  const { preparePagesReview, verifyPagesReview, hosting } = await import("../tools/pages-static.mjs");
  const recovery = "restricted-wallet-free";
  const records = new Map();
  function review(profile) {
    if (!records.has(profile)) records.set(profile, preparePagesReview(profile));
    return records.get(profile);
  }

  function pagesSample(files, change = () => {}) {
    return async (url, options) => {
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.equal(options.method, "GET");
      const path = new URL(url).pathname.slice(1) || "index.html";
      const found = files.has(path);
      const item = { url, status: found ? 200 : 404,
        body: files.get(path) ?? "<!doctype html><title>Page not found</title>",
        headers: found ? { "cache-control": "max-age=600",
          "content-type": path.endsWith(".js") ? "application/javascript; charset=utf-8" : releaseMediaType(path) } :
          { "content-type": "text/html; charset=utf-8",
            "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'" } };
      change(path, item);
      const response = new Response(item.body, item);
      return Object.defineProperty(response, "url", { value: item.url });
    };
  }

  for (const profile of [primary, recovery]) {
    test("Pages static review reproduces only the intended " + profile + " inventory", async () => {
      const a = await review(profile), b = await preparePagesReview(profile);
      assert.equal(a.manifest, b.manifest);
      assert.deepEqual(a.files, b.files);
      assert.equal(a.files.size, 8);
      const record = JSON.parse(a.manifest);
      assert.equal(record.publicationApproved, false);
      assert.equal(record.hosting, hosting);
      assert.equal(sha256(a.manifest), a.sha256);
      assert.equal(a.bytes, record.files.reduce((sum, f) => sum + f.bytes, 0));
      assert.ok(a.files.get("index.html").includes('data-release-bytes="' + String(a.bytes).padStart(16,"0") + '"'));
      for (const item of record.files) {
        const data = a.files.get(item.path);
        assert.equal(item.sha256, sha256(data));
        assert.equal(item.bytes, data.length);
        if (!item.path.endsWith(".png")) assert.doesNotMatch(data.toString(),
          /preview-palettes|data-palette=|preview-source|previewOpening|pinhive-connect:|127\.0\.0\.1:49|\.msix\b/i);
      }
      const app = a.files.get(a.revision + "/app.js").toString();
      assert.equal(app.includes("eth_signTypedData_v4"), profile === primary);
      assert.doesNotMatch(app, /\bimport\s*\(/);
      const outcome = await verifyPagesReview(a, pagesSample(a.files));
      assert.equal(outcome.publicationApproved, false);
      assert.ok(outcome.errors >= 11);
      b.files.get("index.html")[0] ^= 1;
      await assert.rejects(verifyPagesReview(b, pagesSample(b.files)), /snapshot/);
      await assert.rejects(verifyPagesReview({ ...a }, pagesSample(a.files)), /snapshot/);
    });
  }

  test("Pages candidate verifies exact disk bytes, refuses overwrite and rejects metadata or asset drift", async t => {
    const { qualifyPagesCandidate, readPagesCandidate } = await import("../tools/pages-distribution.mjs");
    const dir = await scratch(t);
    const result = await qualifyPagesCandidate("prepare", dir);
    assert.equal(result.publicationApproved, false);
    assert.deepEqual(await qualifyPagesCandidate("verify", dir), result);
    const stored = await readPagesCandidate(dir);
    const original = await review(primary);
    assert.deepEqual(stored.files, original.files);
    assert.equal(stored.manifest.toString(), original.manifest);
    assert.equal((await verifyPagesReview(original, pagesSample(stored.files))).assets, 8);
    await assert.rejects(qualifyPagesCandidate("publish", dir), /mismatch/);
    await assert.rejects(qualifyPagesCandidate("prepare", dir), { code: "EEXIST" });
    const out = join(dir, result.folder);
    for (const [path, data] of [["manifest.json", stored.manifest],
      ...[...stored.files].map(([name, bytes]) => ["site/" + name, bytes])]) {
      const bad = Buffer.from(data);
      bad[bad.length - 1] ^= 1;
      await writeFile(join(out, path), bad);
      await assert.rejects(readPagesCandidate(dir), /mismatch/);
      await writeFile(join(out, path), data);
    }
    const extra = join(out, "site", "unreviewed.txt");
    await writeFile(extra, "synthetic");
    await assert.rejects(readPagesCandidate(dir), /mismatch/);
    await rm(extra);
    await rm(join(out, "manifest.json"));
    await assert.rejects(readPagesCandidate(dir), { code: "ENOENT" });
  });

  test("static reader binds the source revision and rejects unknown variants", async t => {
    const root = await scratch(t);
    const dir = join(root, "release");
    await mkdir(dir);
    for (const name of [...primaryFiles, guestSource, "js/vendor/verification.js", "package.json",
      "package-lock.json", "tools/pages-static.mjs", "tools/pages-start.js"])
      await writeSite(root, [[name, await readFile(new URL(name, source))]]);
    const { qualifyPagesCandidate, verifyCandidateSource, readPagesCandidate } = await import("../tools/pages-distribution.mjs");
    await assert.rejects(staticSite(root, "rollback"), {code:"ENOENT"});
    await qualifyPagesCandidate("prepare", dir, primary);
    const current = await readPagesCandidate(dir);
    await verifyCandidateSource(root, current.manifest, primary);
    await assert.rejects(verifyCandidateSource(root, current.manifest, recovery));
    await assert.rejects(verifyCandidateSource(root, current.manifest, primary, "0.9.38"));
    await assert.rejects(qualifyPagesCandidate("prepare", dir, recovery));
    await assert.rejects(staticSite(root, "__proto__"));
    assert.equal((await staticSite(root, "current")).size, 10);
    await writeFile(join(root, "tools/pages-start.js"), "// drift");
    await assert.rejects(staticSite(root, "current"));
  });

  if (process.env.PINHIVE_STATIC_HISTORY === "1") test("manual website review detects mixed files and index changes in either direction", async t => {
    const root = fileURLToPath(source);
    const newer = await staticSite(root, "current"), prior = await staticSite(root, "rollback");
    const { verifyDirectReview } = await import("../tools/pages-static.mjs");
    for (const [to, from] of [[newer, prior], [prior, newer]]) {
      const dir = await scratch(t);
      await writeSite(dir, to);
      await verifyStaticFiles(dir, to);
      const mixed = new Map(to).set("index.html", from.get("index.html"));
      for (const staged of [false, true]) {
        verifyGitSnapshot(gitSnapshot(to, staged), to, "sha1", staged);
        assert.throws(() => verifyGitSnapshot(gitSnapshot(mixed, staged), to, "sha1", staged));
      }
      await verifyDirectReview(pagesSample(to), to === prior);
      await assert.rejects(verifyDirectReview(pagesSample(mixed), to === prior));
      await assert.rejects(verifyDirectReview(pagesSample(from), to === prior));
      await writeFile(join(dir, "index.html"), from.get("index.html"));
      await assert.rejects(verifyStaticFiles(dir, to));
    }
  });

  test("Pages static review accepts equivalent document policies and only explicit encodings", async () => {
    const a = await review(primary);
    const download = (path, item) => {
      if (path === "LICENSE") item.headers["content-type"] = "application/octet-stream";
    };
    await verifyPagesReview(a, pagesSample(a.files, download));
    for (const name of ["LICENSE", "index.html", "js/vendor/LICENSES.txt", "pinhive-current.txt", a.revision + "/app.js"]) {
      await assert.rejects(verifyPagesReview(a, pagesSample(a.files, (path, item) => {
        if (path === name) {
          item.headers["content-type"] = "application/octet-stream";
          if (path === "LICENSE") item.body = "changed license";
        }
      })), /refused/);
    }
    await verifyPagesReview(a, pagesSample(a.files, (path, item) => {
      if (item.status === 200 && path.endsWith(".js")) item.headers["content-type"] = 'TEXT/JAVASCRIPT ; charset="UTF-8"';
      if (path === "index.html") {
        item.headers["content-security-policy"] = productionHeaders["Content-Security-Policy"].split("; ").reverse().join("; ");
        item.headers["strict-transport-security"] = "max-age=63072000";
        item.headers["permissions-policy"] = productionHeaders["Permissions-Policy"].split(", ").reverse().join(",");
      }
    }));
    for (const type of ["text/html", "text/plain", "text/javascript, application/javascript",
      "text/javascript;charset=utf-8;charset=utf-8", "text/javascript; charset=ascii", "application/json", ""]) {
      await assert.rejects(verifyPagesReview(a, pagesSample(a.files, (path, item) => {
        if (path.endsWith(".js")) item.headers["content-type"] = type;
      })), /MIME/);
    }
  });

  test("Pages static review rejects stale, active, redirected or conflicting responses", async () => {
    const a = await review(primary);
    for (const [name, value] of [
      ["content-security-policy", "default-src *"], ["content-security-policy", "script-src 'self'; script-src *"],
      ["cache-control", "max-age=601"], ["cache-control", "max-age=600, max-age=0"],
      ["cache-control", "max-age=600, stale-if-error=60"], ["set-cookie", "test=1"], ["refresh", "0"],
      ["referrer-policy", "unsafe-url"], ["strict-transport-security", "max-age=0"],
      ["x-frame-options", "SAMEORIGIN"], ["permissions-policy", "usb=*"], ["content-encoding", "gzip"]
    ]) await assert.rejects(verifyPagesReview(a, pagesSample(a.files, (path, item) => {
      if (path === "index.html") item.headers[name] = value;
    })), /refused/);
    for (const change of [
      item => { item.status = 200; }, item => { item.url += "?changed"; },
      item => { item.body = "<form></form>"; }, item => { item.body = "x".repeat(32769); },
      item => { item.headers["content-security-policy"] = "default-src 'self'"; }
    ]) await assert.rejects(verifyPagesReview(a, pagesSample(a.files, (path, item) => {
      if (path === "README.md") change(item);
    })), /refused/);
    await assert.rejects(preparePagesReview("guest"), /deployment target/);
  });

  test("Pages static wallet rehearsal rejects the new graph and retains its .38 origin and write restrictions", async t => {
    const current = await import("../tools/wallet-rehearsal.mjs");
    await assert.rejects(current.rehearsalHandler(), /Rehearsal identity or scope changed/);
    // Exercise the original handler with its actual archived input. No server or wallet.
    const dir = await scratch(t);
    for (const name of ["release.mjs","wallet-rehearsal.mjs","pages-distribution.mjs"])
      await writeFile(join(dir,name), await readFile(new URL("tools/" + name, source)));
    await writeFile(join(dir,"pages-static.mjs"), `
      import { archivedRelease } from ${JSON.stringify(new URL("./archived-release.mjs", import.meta.url).href)};
      export async function preparePagesReview(profile) {
        if (profile !== "wallet-enabled") throw Error("Unexpected rehearsal");
        const stored = await archivedRelease("0.9.38");
        const {revision, files} = JSON.parse(stored.manifest);
        return {...stored, revision, bytes:files.reduce((sum,item) => sum + item.bytes, 0)};
      }`);
    const { rehearsalHandler, rehearsalOrigin } = await import(pathToFileURL(join(dir,"wallet-rehearsal.mjs")));
    const handler = await rehearsalHandler();
    const { hostname, host } = new URL(rehearsalOrigin);
    const socket = { remoteAddress: hostname, localAddress: hostname };
    const navigation = { host, "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
    const resource = { host, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", origin: rehearsalOrigin };
    function request(url, headers, changes = {}) {
      const result = {};
      handler({ url, headers, socket, method: "GET", ...changes }, {
        writeHead(status, values) { Object.assign(result, { status, values }); return this; },
        end(body) { result.body = body?.toString(); }
      });
      return result;
    }
    const first = request("/", navigation);
    assert.equal(first.status, 200);
    assert.match(first.body, /LOCAL TEST · Ownership only/);
    assert.match(first.values["Content-Security-Policy"], /connect-src 'self'; form-action 'none'; frame-ancestors 'none'/);
    assert.equal(first.values["Cache-Control"], "no-store");
    assert.equal(first.values["Access-Control-Allow-Origin"], undefined);
    for (const change of [{ host: "localhost:8038" }, { host: "other.invalid:8038" }, { cookie: "synthetic" },
      { origin: "https://pinhive.xyz" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-dest": "iframe" },
      { "sec-fetch-mode": "cors" }]) assert.equal(request("/", { ...navigation, ...change }).status, 403);
    for (const change of [{ method: "POST" }, { socket: { ...socket, remoteAddress: "192.0.2.1" } },
      { socket: { ...socket, localAddress: "0.0.0.0" } }]) assert.equal(request("/", navigation, change).status, 403);
    for (const path of ["/.env", "/api/hive", "/tools/wallet-rehearsal.mjs", "/js/wallet.js",
      "/pinhive-current.txt", "/../index.html", "/?token=invalid", "/pinhive-current.txt?check=old"])
      assert.equal(request(path, resource).status, 403);
    const markerPath = "/pinhive-current.txt?check=00000000-0000-4000-8000-000000000001";
    assert.equal(request(markerPath, resource).status, 200);
    assert.equal(request(markerPath, { ...resource, "sec-fetch-site": "cross-site" }).status, 403);
    const { archivedRelease } = await import("./archived-release.mjs");
    const live = await archivedRelease("0.9.38");
    live.revision = JSON.parse(live.manifest).revision;
    assert.equal(request("/" + live.revision + "/app.js", resource).status, 403);
    assert.equal(sha256(live.manifest), "f45d5436ddfc070306f97ad0529d6e21e9793d41cb155bcf29411a4a35f29024");
    assert.match(live.files.get(live.revision + "/start.js").toString(), /window.origin === "https:\/\/pinhive\.xyz"/);
    assert.ok([...live.files.values()].every(bytes => !bytes.includes(rehearsalOrigin) && !bytes.includes("LOCAL TEST")));
  });

  test("Pages static review checks the whole transition including retired bytes and withdrawal", async () => {
    const live = await review(primary), backup = await review(recovery);
    assert.notEqual(live.revision, backup.revision);
    for (const [now, previous] of [[backup, live], [live, backup]]) {
      await verifyPagesReview(now, pagesSample(now.files), { previous });
      for (const path of ["index.html", "pinhive-current.txt", previous.revision + "/app.js"]) {
        const mixed = new Map(now.files).set(path, previous.files.get(path));
        await assert.rejects(verifyPagesReview(now, pagesSample(mixed), { previous }), /refused/);
      }
      const offline = new Map([["index.html", Buffer.from(withdrawalDocument)]]);
      await verifyPagesReview(now, pagesSample(offline), { previous, withdrawal: true });
      offline.set("pinhive-current.txt", now.files.get("pinhive-current.txt"));
      await assert.rejects(verifyPagesReview(now, pagesSample(offline), { previous, withdrawal: true }), /refused/);
    }
  });
}
