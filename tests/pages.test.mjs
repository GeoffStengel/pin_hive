import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { loadApprovedSite, preparePages, verifyDevelopment, verifyGitSnapshot, verifyPagesWorktree,
  verifyParents, verifyLiveSite } from "../tools/pages.mjs";
import { buildRelease, filesForRelease, publicFiles } from "../tools/release.mjs";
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
  for (const path of [...publicFiles, oldLogo, "package.json"]) {
    await writeSite(root, [[path, await readFile(new URL(path, source))]]);
  }
  await mkdir(join(root, "release"));
  for (const version of ["0.9.27", packageVersion]) {
    await buildRelease({ source: root, output: join(root, "release", "pinhive-v" + version), version });
  }
  const manifestHash = async (version) => sha256(await readFile(join(root, "release", "pinhive-v" + version, "manifest.json")));
  const approved = await manifestHash(packageVersion);
  const previous = await manifestHash("0.9.27");
  const files = await loadApprovedSite(root, packageVersion, approved);
  assert.equal(files.size, publicFiles.length + 2);
  assert.deepEqual(files.get(cname), domain);
  assert.equal(files.get(marker).length, 0);
  assert.equal(files.has("headers.json"), false);
  assert.equal(files.has("manifest.json"), false);
  await assert.rejects(loadApprovedSite(root, packageVersion, "0".repeat(64)), /reviewed SHA-256/);
  await assert.rejects(loadApprovedSite(root, "0.9.27", previous), /requires --rollback/);
  const rollback = await loadApprovedSite(root, "0.9.27", previous, { rollback: true });
  assert.ok(rollback.has(oldLogo));
  assert.deepEqual(rollback.get(cname), domain);
  await assert.rejects(loadApprovedSite(root, packageVersion, approved, { rollback: true }), /requires --rollback/);
  await assert.rejects(loadApprovedSite(root, "../0.9.27", approved), /exact release version/);
  await assert.rejects(loadApprovedSite(root, "99.0.0", approved), /current master/);
  await writeFile(join(root, "js", "config.js"), "changed source");
  await assert.rejects(loadApprovedSite(root, packageVersion, approved), /differs from the current public source/);
  await writeFile(join(root, "js", "config.js"), await readFile(new URL("js/config.js", source)));
  const artifact = join(root, "release", "pinhive-v" + packageVersion, "site");
  await writeFile(join(artifact, "js", "config.js"), "modified release");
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

test("preparation writes an exact site to an empty worktree and refuses extra files, staged files, or an unexpected base", async (t) => {
  const target = await scratch(t);
  const files = new Map([["index.html", Buffer.from("site\n")], [marker, Buffer.alloc(0)], [cname, domain]]);
  await writeFile(join(target, ".git"), "synthetic worktree marker");
  const emptyIndex = () => "";
  await assert.rejects(preparePages(target, files, { ...first, remote: priorCommit }, emptyIndex), /from origin/);
  const dirtyIndex = () => gitSnapshot(files, true);
  await assert.rejects(preparePages(target, files, first, dirtyIndex), /index already contains changes/);
  await writeFile(join(target, ".env"), "test only");
  await assert.rejects(preparePages(target, files, first, emptyIndex), /unexpected or missing files/);
  await rm(join(target, ".env"));
  await preparePages(target, files, first, emptyIndex);
  assert.deepEqual(await readFile(join(target, "index.html")), files.get("index.html"));
  assert.deepEqual(await readFile(join(target, marker)), files.get(marker));
  assert.equal(await readFile(join(target, ".git"), "utf8"), "synthetic worktree marker");
});

test("updates reject a modified prior worktree and remove an obsolete allowlisted asset", async (t) => {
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
  await assert.rejects(preparePages(target, new Map(current).set(cname, Buffer.from("wrong.example")),
    state, priorGit), /approved CNAME/);
  await writeFile(join(target, "index.html"), "index.html\r\n");
  await assert.rejects(preparePages(target, current, state, priorGit), /modified files or checkout byte conversions/);
  await writeFile(join(target, "index.html"), previous.get("index.html"));
  await preparePages(target, current, state, priorGit);
  await assert.rejects(readFile(join(target, oldLogo)), { code: "ENOENT" });
  assert.deepEqual(await readFile(join(target, logo)), current.get(logo));
  assert.deepEqual(await readFile(join(target, cname)), domain);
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

test("live verification checks HTTPS site bytes and requires 404 for development paths without following redirects", async () => {
  const files = new Map([["index.html", Buffer.from("site\n")], [marker, Buffer.alloc(0)], [cname, domain]]);
  let checks = 0;
  await verifyLiveSite(files, async (url, options) => {
    assert.ok(url.startsWith("https://pinhive.xyz/"));
    assert.equal(options.redirect, "error");
    assert.ok(!url.endsWith(marker) && !url.endsWith(cname));
    checks++;
    return options.method === "HEAD" ? new Response(null, { status: 404 }) : new Response("site\n");
  });
  assert.ok(checks > 1);
  await assert.rejects(verifyLiveSite(files, async () => new Response("extra\n")), /exceeds its approved size/);
  await assert.rejects(verifyLiveSite(files, async () => new Response("bad\n")), /does not match the approved bytes/);
  await assert.rejects(verifyLiveSite(files, async (_url, options) =>
    options.method === "HEAD" ? new Response(null, { status: 200 }) : new Response("site\n")), /did not return 404/);
});
