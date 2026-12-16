import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { candidateIdentity, readPagesCandidate, verifyCandidateSource } from "./pages-distribution.mjs";
import { artifactName, primary, fallback, primaryFiles, viewerFiles,
  assertNoPrivateReleasePaths, filesForRelease, productionHeaders, publicFiles, readPublicFile,
  releaseMediaType, verifyRelease, verifyReleaseSource } from "./release.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const approvedOrigin = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)GeoffStengel\/pin_hive(?:\.git)?$/i;
const domain = "pinhive.xyz";
const siteUrl = `https://${domain}/`;
const marker = ".nojekyll";
const cname = "CNAME";
const releaseVersion = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const digest = (bytes, format = "sha256") => createHash(format).update(bytes).digest("hex");
const blobId = (bytes, format) => digest(Buffer.concat([Buffer.from("blob " + bytes.length + "\0"), bytes]), format);
const entries = (output) => output.split("\0").filter(Boolean);
const outside = (path) => isAbsolute(path) || path.split(/[\\/]/)[0] === "..";

function git(cwd, args, optionalExit) {
  const result = spawnSync("git", ["--no-optional-locks", "--no-replace-objects", "--no-lazy-fetch", ...args], {
    cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"]
  });
  if (result.status === optionalExit) return null;
  if (result.status !== 0) throw new Error("Git could not verify the publishing state. Review the checkout and try again.");
  return result.stdout;
}

export async function verifyDevelopment(root, runGit = git) {
  const top = await realpath(runGit(root, ["rev-parse", "--show-toplevel"]).trim());
  if (top !== await realpath(root) || runGit(root, ["symbolic-ref", "--quiet", "HEAD"], 1)?.trim() !== "refs/heads/master") {
    throw new Error("Start from the PinHive master development checkout.");
  }
  if (runGit(root, ["rev-parse", "--is-shallow-repository"]).trim() !== "false") {
    throw new Error("Use a full checkout so the development and publishing histories can be checked.");
  }
  for (const flags of [[], ["--push"]]) {
    const url = runGit(root, ["remote", "get-url", ...flags, "--all", "origin"]).trim();
    if (!approvedOrigin.test(url)) throw new Error("The origin fetch or push URL does not identify the approved PinHive repository.");
  }
  assertNoPrivateReleasePaths(entries(runGit(root, ["ls-files", "--cached", "-z"])));
  if (runGit(root, ["status", "--porcelain=v1", "--untracked-files=all"])) {
    throw new Error("Review and commit the development changes before preparing a website release.");
  }
}

function isOlderVersion(candidate, current) {
  const currentParts = current.split(".").map(Number);
  for (const [index, value] of candidate.split(".").map(Number).entries()) {
    if (value !== currentParts[index]) return value < currentParts[index];
  }
  return false;
}

/* START: Deployment selection is independent of the build and command line */
// Empty until the operator separately approves an exact revision and hosted policy.
// No CLI argument, built manifest or environment variable can grant approval.
const approvals = Object.freeze([]);
export function checkSelection(target, profile) {
  if (!((target === "production" && profile === primary) ||
        (target === "recovery" && profile === fallback))) throw Error("Website profile does not match deployment target.");
}
export function requireDeployment(target, profile, version, sha256, rollback) {
  checkSelection(target, profile);
  if (!approvals.some(pin => pin.origin === siteUrl && pin.target === target && pin.profile === profile &&
      pin.version === version && pin.sha256 === sha256 && pin.rollback === rollback))
    throw Error("No independent deployment approval for this origin, target, profile, version, digest and action.");
}
/* END: Deployment selection is independent of the build and command line */

export async function loadReviewSite(root, version, expectedDigest, { profile, target, rollback = false, retained = false } = {}) {
  checkSelection(target, profile);
  if (!releaseVersion.test(version) || !/^[a-f0-9]{64}$/i.test(expectedDigest)) {
    throw new Error("Supply the exact release version and an independently reviewed manifest SHA-256.");
  }
  const { version: current } = JSON.parse((await readPublicFile(root, "package.json")).toString("utf8"));
  if (!releaseVersion.test(current) || (rollback ? !isOlderVersion(version, current) : version !== current)) {
    throw new Error("Use the current master release for publication. A previously approved older release requires --rollback.");
  }
  if (isOlderVersion(version, "0.9.34") || (retained && (profile !== fallback ||
      !["0.9.34", "0.9.35"].includes(version)))) throw Error("Historical profiles are excluded from deployment.");
  const releases = join(root, "release");
  if (!(await lstat(releases)).isDirectory()) throw new Error("The release directory must be a real directory.");
  const output = join(releases, retained ? "pinhive-v" + version : artifactName(version, profile));
  const manifest = await verifyRelease(output, version, retained ? undefined : profile);
  if (!retained && (manifest.profile !== profile || manifest.target !== target))
    throw Error("Manifest profile or target changed.");
  if (digest(Buffer.from(JSON.stringify(manifest, null, 2) + "\n")) !== expectedDigest.toLowerCase()) {
    throw new Error("The verified release manifest does not match the reviewed SHA-256.");
  }
  if (!rollback) await verifyReleaseSource(root, manifest);
  const files = new Map();
  for (const { path, bytes, sha256 } of manifest.files) {
    const data = await readPublicFile(join(output, "site"), path);
    if (data.length !== bytes || digest(data) !== sha256) throw new Error("The release changed while it was being read.");
    files.set(path, data);
  }
  files.set(marker, Buffer.alloc(0));
  files.set(cname, Buffer.from(domain));
  return files;
}

export async function verifyPagesWorktree(root, target, runGit = git) {
  if (!(await lstat(target)).isDirectory() || !(await lstat(join(target, ".git"))).isFile()) {
    throw new Error("Use a separate linked gh-pages worktree.");
  }
  const local = await realpath(root);
  const destination = await realpath(target);
  const fromRoot = relative(local, destination);
  const toRoot = relative(destination, local);
  if (!outside(fromRoot) || !outside(toRoot) || destination !== await realpath(runGit(target, ["rev-parse", "--show-toplevel"]).trim()) ||
      runGit(target, ["symbolic-ref", "--quiet", "HEAD"], 1)?.trim() !== "refs/heads/gh-pages") {
    throw new Error("Use a separate linked gh-pages worktree outside the development directory.");
  }
  const common = async (cwd) => realpath(runGit(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim());
  if (await common(root) !== await common(target)) throw new Error("The worktree belongs to a different Git repository.");
  const head = runGit(target, ["rev-parse", "--verify", "--quiet", "HEAD"], 1)?.trim() ?? null;
  if (head && runGit(target, ["merge-base", "refs/heads/master", head], 1) !== null) {
    throw new Error("The publishing branch must have separate history from master.");
  }
  const remote = runGit(target, ["rev-parse", "--verify", "--quiet", "refs/remotes/origin/gh-pages"], 1)?.trim() ?? null;
  const format = runGit(target, ["rev-parse", "--show-object-format"]).trim();
  if (!["sha1", "sha256"].includes(format)) throw new Error("Unsupported Git object format.");
  return { head, remote, format };
}

function parseTree(output, staged) {
  const result = new Map();
  for (const line of entries(output)) {
    const pattern = staged ? /^100644 ([a-f0-9]+) 0\t(.+)$/ : /^100644 blob ([a-f0-9]+)\t(.+)$/;
    const match = line.match(pattern);
    if (!match || result.has(match[2])) throw new Error("The publishing tree contains unsupported file modes or unresolved index entries.");
    result.set(match[2], match[1]);
  }
  return result;
}

function candidateTree(files, format) {
  return new Map([...files].map(([path, bytes]) => [path, blobId(bytes, format)]));
}

function sameTree(actual, expected) {
  return actual.size === expected.size && [...expected].every(([path, hash]) => actual.get(path) === hash);
}

export function verifyGitSnapshot(output, files, format, staged = false) {
  if (!sameTree(parseTree(output, staged), candidateTree(files, format))) {
    throw new Error("Git paths or blob bytes differ from the approved site and hosting files.");
  }
}

async function verifyWorktreeFiles(target, expected, format, directory = "") {
  const children = new Set();
  for (const path of expected.keys()) {
    if (path.startsWith(directory)) children.add(path.slice(directory.length).split("/")[0]);
  }
  const actual = (await readdir(join(target, directory))).filter((name) => directory || name !== ".git");
  if (actual.length !== children.size || actual.some((name) => !children.has(name))) {
    throw new Error("The publishing worktree contains unexpected or missing files, including possible ignored files.");
  }
  for (const child of children) {
    const path = directory + child;
    if (!expected.has(path)) {
      if (!(await lstat(join(target, path))).isDirectory()) throw new Error("Publishing directories must be real directories.");
      await verifyWorktreeFiles(target, expected, format, path + "/");
    } else if (blobId(await readPublicFile(target, path), format) !== expected.get(path)) {
      throw new Error("The publishing worktree has modified files or checkout byte conversions.");
    }
  }
}

export async function planPages(target, files, { head, remote, format }, runGit = git) {
  if (!files.get(cname)?.equals(Buffer.from(domain))) throw new Error("The candidate must preserve the approved CNAME.");
  if (head !== remote) throw new Error("Refresh the publishing branch from origin and resolve any difference before preparing files.");
  const prior = head ? parseTree(runGit(target, ["ls-tree", "-rz", head]), false) : new Map();
  if (head) {
    const knownLayouts = [...["0.9.27", "0.9.30", "0.9.31", "0.9.32"].map(filesForRelease), primaryFiles];
    const knownPaths = knownLayouts.some((paths) => prior.size === paths.length + 2 && paths.every((path) => prior.has(path)));
    if (!knownPaths || prior.get(marker) !== blobId(Buffer.alloc(0), format) ||
        prior.get(cname) !== blobId(Buffer.from(domain), format)) {
      throw new Error("The existing publishing commit must retain its approved CNAME and release layout.");
    }
  }
  if (!sameTree(parseTree(runGit(target, ["ls-files", "--stage", "-z"]), true), prior)) {
    throw new Error("The publishing index already contains changes.");
  }
  await verifyWorktreeFiles(target, prior, format);
  return prior;
}

async function replacePages(target, files, prior, format) {
  const obsolete = new Set();
  for (const path of prior.keys()) {
    const segments = path.split("/");
    while (segments.length > 1) {
      segments.pop();
      const name = segments.join("/");
      if (![...files.keys()].some(file => file.startsWith(name + "/"))) obsolete.add(name);
    }
  }
  for (const [path, bytes] of files) {
    if (path === cname && prior.has(path)) continue;
    const destination = join(target, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes, { flag: prior.has(path) ? "w" : "wx" });
  }
  for (const path of prior.keys()) {
    if (!files.has(path)) await unlink(join(target, path));
  }
  // A retired revision (or the last js/vendor path) leaves empty directories.
  // Only remove previously verified directories, deepest first, never recursively.
  for (const name of [...obsolete].sort((a, b) => b.length - a.length)) await rmdir(join(target, name));
  await verifyWorktreeFiles(target, candidateTree(files, format), format);
}

export function verifyParents(line, { head, remote }) {
  if (!head || line.trim() !== [head, remote].filter(Boolean).join(" ")) {
    throw new Error("Publish exactly one verified commit based directly on origin/gh-pages, or one orphan root on first publication.");
  }
}

/* START: Public response policy and offline withdrawal rehearsal */
const excluded = ["README.md", "docs/RELEASE.html", "docs/RELEASE.md", "package.json", "companion/server.mjs",
  "founding/service.mjs", "tests/release.test.mjs", "tools/release.mjs", "api/hive", "manifest.json", "headers.json"];
const unexpectedHeaders = ["Location", "Refresh", "Link", "Set-Cookie", "Clear-Site-Data", "Service-Worker-Allowed",
  "Content-Disposition", "Speculation-Rules", "Report-To", "Reporting-Endpoints", "NEL", "Accept-CH", "Critical-CH",
  "Content-Encoding", "Content-Range"];

function checkHostPolicy(response, url, path) {
  const headers = response.headers;
  if (response.url !== url || response.redirected || unexpectedHeaders.some(name => headers.has(name))) {
    throw Error("Unexpected public response origin, transfer or side effect at " + path);
  }
  for (const [name, value] of Object.entries(productionHeaders)) {
    if (headers.get(name) !== value) throw Error("Missing or changed " + name + " at " + path);
  }
  // Reject stale-serving extensions and conflicting directives. Do not
  // interpret a validator alone as a requirement to revalidate before reuse.
  const cache = headers.get("Cache-Control")?.toLowerCase().split(",").map(item => item.trim()) ?? [];
  if (new Set(cache).size !== cache.length || (cache.includes("public") && cache.includes("private")) ||
      !cache.every(item => ["no-store", "no-cache", "max-age=0", "must-revalidate", "public", "private"].includes(item)) ||
      !(cache.includes("no-store") || cache.includes("no-cache") ||
        (cache.includes("max-age=0") && cache.includes("must-revalidate")))) {
    throw Error("Public response permits stale reuse at " + path);
  }
}

async function checkHostedPath(fetcher, path, expected, trial) {
  const url = path === "index.html" ? siteUrl : siteUrl + path;
  trial.throwIfAborted();
  const signal = AbortSignal.any([trial, AbortSignal.timeout(10_000)]);
  const stopped = Promise.withResolvers();
  const abort = () => stopped.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  let response;
  try {
    const pending = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return fetcher(url, { method: expected ? "GET" : "HEAD", redirect: "error",
        credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", headers: { "Accept-Encoding": "identity" }, signal });
    });
    response = await Promise.race([pending, stopped.promise]).catch(error => {
      if (signal.aborted) void pending.then(late => late.body?.cancel()).catch(() => {});
      throw error;
    });
  } finally {
    signal.removeEventListener("abort", abort);
  }
  let reader;
  const stop = () => { void reader?.cancel().catch(() => {}); };
  try {
    signal.throwIfAborted();
    if (!expected && response.status !== 404) throw Error("A non-public path did not return 404: " + path);
    checkHostPolicy(response, url, path);
    if (!expected) return;
    if (response.status !== 200 || !response.body) throw Error("Missing HTTP 200 response at " + path);
    const { headers } = response;
    if (headers.get("Content-Type")?.toLowerCase() !== releaseMediaType(path) ||
        (headers.has("Content-Length") && headers.get("Content-Length") !== String(expected.length))) {
      throw Error("Unexpected public MIME type or size at " + path);
    }
    const hash = createHash("sha256");
    let total = 0;
    reader = response.body.getReader();
    signal.addEventListener("abort", stop, { once: true });
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      total += value.length;
      if (total > expected.length) {
        throw new Error("The live file exceeds its approved size: " + path);
      }
      hash.update(value);
    }
    if (total !== expected.length || hash.digest("hex") !== digest(expected)) {
      throw new Error("The live file does not match the approved bytes: " + path);
    }
  } finally {
    signal.removeEventListener("abort", stop);
    if (reader) reader.releaseLock();
    void response.body?.cancel().catch(() => {});
  }
}

function snapshotSite(files) {
  const invalid = () => { throw Error("Incomplete or unexpected public inventory"); };
  if (!(files instanceof Map)) invalid();
  const snapshot = new Map(files);
  if (snapshot.has(marker) || snapshot.has(cname)) {
    if (!Buffer.isBuffer(snapshot.get(marker)) || snapshot.get(marker).length !== 0 ||
        !Buffer.isBuffer(snapshot.get(cname)) || !snapshot.get(cname).equals(Buffer.from(domain))) invalid();
  }
  const paths = viewerFiles.some(path => snapshot.has(path)) ? primaryFiles : publicFiles;
  if (snapshot.size !== paths.length + (snapshot.has(marker) ? 2 : 0)) invalid();
  for (const path of paths) {
    if (!Buffer.isBuffer(snapshot.get(path)) || !snapshot.get(path).length) invalid();
  }
  for (const [path, bytes] of snapshot) snapshot.set(path, Buffer.from(bytes));
  return snapshot;
}

export async function verifyLiveSite(files, fetcher = fetch, cancellation) {
  const timeout = AbortSignal.timeout(120_000);
  const trial = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  trial.throwIfAborted();
  const snapshot = snapshotSite(files);
  for (const [path, expected] of snapshot) {
    if (path === marker || path === cname) continue;
    await checkHostedPath(fetcher, path, expected, trial);
  }
  for (const path of [...excluded, ...viewerFiles.filter(path => !snapshot.has(path))])
    await checkHostedPath(fetcher, path, null, trial);
  trial.throwIfAborted();
  if (files.size !== snapshot.size || [...snapshot].some(([path, bytes]) =>
    !Buffer.isBuffer(files.get(path)) || !bytes.equals(files.get(path)))) throw Error("Public inventory changed during verification");
}

// Inert document, separately pinned for maintenance and emergency withdrawal.
export const withdrawalDocument = [
  "<!doctype html>", '<html lang="en">', "<head>", '  <meta charset="utf-8">',
  '  <meta name="viewport" content="width=device-width, initial-scale=1">',
  '  <meta name="referrer" content="no-referrer">',
  `  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`,
  "  <title>PinHive is temporarily unavailable</title>", "</head>", "<body>", "<main>",
  "  <h1>PinHive is temporarily unavailable</h1>",
  "  <p>Close other PinHive tabs and try again later. Keep your saved site data.</p>",
  "  <p>This page will never ask you to connect a wallet or sign a message.</p>",
  "</main>", "</body>", "</html>", ""
].join("\n");

export async function verifyWithdrawal(fetcher, cancellation) {
  const timeout = AbortSignal.timeout(120_000);
  const trial = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  await checkHostedPath(fetcher, "index.html", Buffer.from(withdrawalDocument), trial);
  for (const path of [...primaryFiles, ...excluded]) {
    if (path !== "index.html") await checkHostedPath(fetcher, path, null, trial);
  }
  trial.throwIfAborted();
}
/* END: Public response policy and offline withdrawal rehearsal */

/* START: Separate, default-deny static Pages policy */
// Each grant binds the complete path from the reviewed legacy checkout. A
// withdrawal cannot put the branch back into the initial launch state.
const staticApprovals = Object.freeze(["publish-40=5444c2549e39f7eb44268c39751b22a539a66495c074402c9dd0d82807936ac8","rollback-39=07a5c38e7f8912597a48c50834bb1d3feaf5d8312631edf4db67f5baa0724951"]);
const anchor = "17adc9ee37ef4cd2ef1c9d6cc391cb62e99cc458";
const published38 = "50e3cb0c54a4ca448b8174e873453e13f8a5c4b4";
const published39 = "5ca8ab87c7adcd0d41eb5a1eeaf0516cb2a68eb5";
// SHA-256 of path-sorted [path, Git blob ID] pairs after strict 100644 parsing.
// Target files also require the independently pinned SHA-256 asset inventory.
const layouts = {
  legacy: "427ae685c672e566ce9eb76c0acff59b65444a6dc4759d8c5762ce922973df90",
  maintenance: "493951008731cbe397bb5c3744eb7955e83d8548f0dd3d5369b470a15fa2accd",
  primary: "8642cb87104736f6633a786e0acc6499beae8da13f63041c4096d7680a7638a4",
  recovery: "91cae2c8ffccc37c51dac4c71373e13ddfb4d9c3b0fb66e2a0c42bd4bc00f5e0"
};
const directLayouts = { ...layouts, primary39: "1e513c44d56236f565b81dbc58a981598ff8b72a634405987fcdb16d1e0edac7" };
const nextLayouts = { ...directLayouts, primary40: "006e6a75c6a9181c695618404c6ee83462d9446ab8f23af0ee45e803267e1701" };
const routes = {
  "publish-40": ["maintenance","recovery","primary","primary39","primary40"],
  "rollback-39": ["maintenance","recovery","primary","primary39","primary40","primary39"],
  "publish-39": ["maintenance","recovery","primary","primary39"],
  "rollback-38": ["maintenance","recovery","primary","primary39","primary"],
  maintenance: ["maintenance"],
  "guest-recovery": ["maintenance", "recovery"],
  "withdraw-guest": ["maintenance", "recovery", "maintenance"],
  "enable-primary": ["maintenance","recovery","primary"],
  "restore-guest": ["maintenance","recovery","primary","recovery"],
  "withdraw-primary-direct": ["maintenance","recovery","primary","maintenance"],
  "withdraw-restored-guest": ["maintenance","recovery","primary","recovery","maintenance"],
  launch: ["maintenance", "primary"],
  withdraw: ["maintenance", "primary", "maintenance"],
  rollback: ["maintenance", "primary", "recovery"],
  "withdraw-recovery": ["maintenance", "primary", "recovery", "maintenance"],
  restore: ["maintenance", "primary", "recovery", "primary"],
  reopen: ["maintenance", "primary", "maintenance", "primary"],
  "withdraw-restored": ["maintenance", "primary", "recovery", "primary", "maintenance"],
  "withdraw-reopened": ["maintenance", "primary", "maintenance", "primary", "maintenance"]
};
function ensureStatic(ok) {
  if (!ok) throw Error("Static Pages release refused. Check approval, exact history, inventory and checkout.");
}
function layoutOf(tree) {
  const stamp = digest(JSON.stringify([...tree].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
  const layout = Object.keys(nextLayouts).find(key => nextLayouts[key] === stamp);
  ensureStatic(layout);
  return layout;
}
export function staticGrant(action) {
  ensureStatic(Object.hasOwn(routes, action));
  if (routes[action].includes("primary40"))
    return action + "=" + digest(JSON.stringify(["github-pages-static-review-v1", siteUrl, primary,
      anchor, published38, published39, nextLayouts, candidateIdentity(primary, "0.9.39").pin,
      candidateIdentity(primary, "0.9.40").pin, action, routes[action]]));
  if (routes[action].includes("primary39"))
    return action + "=" + digest(JSON.stringify(["github-pages-static-review-v1", siteUrl, primary,
      anchor, published38, directLayouts, candidateIdentity(primary, "0.9.38").pin,
      candidateIdentity(primary, "0.9.39").pin, action, routes[action]]));
  return action + "=" + digest(JSON.stringify(["github-pages-static-review-v1", siteUrl, "0.9.38",
    anchor, layouts, candidateIdentity(primary, "0.9.38").pin, candidateIdentity(fallback, "0.9.38").pin, action, routes[action]]));
}
function approved(action) {
  const grant = staticGrant(action);
  ensureStatic(staticApprovals.includes(grant));
  return grant;
}

// Read-only qualification works without a publication grant. Never use the
// legacy deployment loader for these manifests or trust a caller-supplied path.
export async function staticSite(root, action) {
  staticGrant(action);
  const layout = routes[action].at(-1);
  let files;
  if (layout === "maintenance") {
    files = new Map([["index.html", Buffer.from(withdrawalDocument)]]);
  } else if (routes[action].includes("primary39")) {
    // Require both directions before touching either worktree. The rollback is
    // the exact published tree, never a rebuild using newer source files.
    const latest = routes[action].includes("primary40");
    const version = latest ? "0.9.40" : "0.9.39";
    const upgrade = latest ? "primary40" : "primary39";
    const current = await readPagesCandidate(join(root, "release"), primary, version);
    const prior = await readPagesCandidate(join(root, "release"), primary, latest ? "0.9.39" : "0.9.38");
    await verifyCandidateSource(root, current.manifest, primary, version);
    for (const [stored, expected] of [[current, upgrade], [prior, latest ? "primary39" : "primary"]]) {
      const complete = new Map(stored.files).set(marker, Buffer.alloc(0)).set(cname, Buffer.from(domain));
      ensureStatic(layoutOf(candidateTree(complete, "sha1")) === expected);
    }
    files = layout === upgrade ? current.files : prior.files;
  } else {
    const profile = layout === "primary" ? primary : fallback;
    const stored = await readPagesCandidate(join(root, "release"), profile, "0.9.38");
    await verifyCandidateSource(root, stored.manifest, profile, "0.9.38");
    files = stored.files;
  }
  files.set(marker, Buffer.alloc(0));
  files.set(cname, Buffer.from(domain));
  ensureStatic(layoutOf(candidateTree(files, "sha1")) === layout);
  return files;
}

export function staticTransition(target, base, output, staged, runGit = git) {
  const history = [layoutOf(parseTree(output, staged))];
  const ancestry = [];
  let prior;
  for (let id = base; ; ) {
    ensureStatic(/^[a-f0-9]{40}$/.test(id) && history.length <= Math.max(...Object.values(routes).map(path => path.length)));
    const tree = parseTree(runGit(target, ["ls-tree", "-rz", id]), false);
    prior ??= tree;
    const layout = layoutOf(tree);
    if (id === anchor) {
      ensureStatic(layout === "legacy");
      break;
    }
    history.unshift(layout);
    ancestry.unshift(id);
    const row = runGit(target, ["rev-list", "--parents", "-n", "1", id]).trim().split(" ");
    ensureStatic(row.length === 2 && row[0] === id);
    id = row[1];
  }
  const action = Object.keys(routes).find(key => routes[key].join("/") === history.join("/"));
  ensureStatic(action);
  if (history.includes("primary39")) ensureStatic(ancestry[2] === published38);
  if (history.includes("primary40")) ensureStatic(ancestry[3] === published39);
  return { action, prior };
}

export async function verifyStaticHook(root, target, base, output, staged, selections, runGit = git) {
  const { action } = staticTransition(target, base, output, staged, runGit);
  ensureStatic(selections.includes(approved(action)));
  const files = await staticSite(root, action);
  verifyGitSnapshot(output, files, "sha1", staged);
  await verifyWorktreeFiles(target, candidateTree(files, "sha1"), "sha1");
}

async function staticCommand([command, action, directory, ...extra]) {
  ensureStatic(["check", "prepare", "verify-staged", "verify-commit", "verify-live"].includes(command) &&
    directory && !extra.length && !Object.keys(process.env).some(k => /^GIT_(DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|GRAFT_FILE|SHALLOW_FILE)$/i.test(k)));
  const grant = approved(action);
  ensureStatic(await realpath(process.cwd()) === await realpath(project));
  await verifyDevelopment(project);
  const target = resolve(directory);
  const state = await verifyPagesWorktree(project, target);
  const { head, remote, format } = state;
  ensureStatic(head && remote && format === "sha1");
  const { verifyInstallation } = await import("./publication-hooks.mjs");
  await verifyInstallation(project, grant);
  const files = await staticSite(project, action);
  const live = command === "verify-live";
  const committed = command === "verify-commit" || live;
  const index = git(target, ["ls-files", "--stage", "-z"]);
  const expected = candidateTree(files, format);
  let base = head;
  if (committed) {
    const row = git(target, ["rev-list", "--parents", "-n", "1", head]);
    base = live ? row.trim().split(" ")[1] : remote;
    verifyParents(row, { head, remote: base });
    verifyGitSnapshot(git(target, ["ls-tree", "-rz", head]), files, format);
  }
  ensureStatic(command === "verify-commit" || head === remote);
  const proposed = [...expected].map(([name, oid]) => "100644 blob " + oid + "\t" + name + "\0").join("");
  const transition = staticTransition(target, base, proposed, false);
  ensureStatic(transition.action === action);
  if (command === "check" || command === "prepare") {
    ensureStatic(sameTree(parseTree(index, true), transition.prior));
    await verifyWorktreeFiles(target, transition.prior, format);
    if (command === "prepare") await replacePages(target, files, transition.prior, format);
  } else {
    verifyGitSnapshot(index, files, format, true);
    await verifyWorktreeFiles(target, expected, format);
  }
  if (live && routes[action].includes("primary40")) {
    const { verifyDirectReview } = await import("./pages-static.mjs");
    await verifyDirectReview(fetch, action === "rollback-39");
  } else if (live) {
    const { preparePagesReview, verifyPagesReview } = await import("./pages-static.mjs");
    const layout = routes[action].at(-1);
    const [current, other] = layout === "recovery" ? [fallback, primary] : [primary, fallback];
    const review = await preparePagesReview(current);
    const previous = await preparePagesReview(other);
    ensureStatic(review.sha256 === candidateIdentity(current, "0.9.38").pin && previous.sha256 === candidateIdentity(other, "0.9.38").pin);
    await verifyPagesReview(review, fetch, { previous, withdrawal: layout === "maintenance" });
  }
  console.log("Static Pages " + action + " " + command + " verified at " + head);
}
/* END: Separate static Pages policy */

async function main() {
  if (process.argv[2] === "static") return staticCommand(process.argv.slice(3));
  const [command, destination, profile, version, expectedDigest, ...args] = process.argv.slice(2);
  const rollback = args.at(-1) === "--rollback";
  if (rollback) args.pop();
  const live = command === "verify-live";
  const check = command === "check";
  if (!["check", "prepare", "verify-staged", "verify-commit", "verify-live"].includes(command) ||
      !version || !expectedDigest || args.length !== (live || check ? 0 : 1)) {
    throw new Error("Use node tools/pages.mjs <command> <target> <profile> <version> <manifest-sha256> [worktree] [--rollback].");
  }
  requireDeployment(destination, profile, version, expectedDigest, rollback);
  if (["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES"].some((key) => process.env[key] !== undefined)) {
    throw new Error("Run from a normal Git Bash shell without Git repository or index overrides.");
  }
  if (await realpath(process.cwd()) !== await realpath(project)) throw new Error("Run from the PinHive master development checkout.");
  await verifyDevelopment(project);
  const files = await loadReviewSite(project, version, expectedDigest, { target: destination, profile, rollback });
  if (check) {
    console.log("Verified the master checkout, approved origin, and selected release.");
    return;
  }
  if (live) {
    await verifyLiveSite(files);
    console.log("Verified file bytes, MIME types, response policy and representative 404 headers.");
    return;
  }
  const target = resolve(args[0]);
  const state = await verifyPagesWorktree(project, target);
  if (command === "prepare") {
    await replacePages(target, files, await planPages(target, files, state), state.format);
    console.log("Prepared the verified site, .nojekyll and approved CNAME. Review and stage in the publishing worktree.");
    return;
  }
  await verifyWorktreeFiles(target, candidateTree(files, state.format), state.format);
  if (command === "verify-staged") {
    if (state.head !== state.remote) throw new Error("Refresh the publishing branch from origin before committing.");
    verifyGitSnapshot(git(target, ["ls-files", "--stage", "-z"]), files, state.format, true);
    console.log("Staged Git bytes match the verified site and hosting files.");
  } else {
    if (!state.head) throw new Error("Commit the verified publishing changes first.");
    verifyParents(git(target, ["rev-list", "--parents", "-n", "1", state.head]), state);
    verifyGitSnapshot(git(target, ["ls-tree", "-rz", state.head]), files, state.format);
    console.log(state.head);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // System errors can include private paths or URLs.
    console.error(error.code || error.cause ? "Publishing verification stopped on a file or connection error." : error.message);
    process.exitCode = 1;
  });
}
