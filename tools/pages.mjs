import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateSite } from "./pages-distribution.mjs";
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

export async function verifyDevelopment(root, runGit = git, allowEdits = false) {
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
  if (!allowEdits && runGit(root, ["status", "--porcelain=v1", "--untracked-files=all"])) {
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

export function checkSelection(target, profile) {
  if (!((target === "production" && profile === primary) ||
        (target === "recovery" && profile === fallback))) throw Error("Website profile does not match deployment target.");
}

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

/* START: Optional Pages integrity checks and local preparation */
function ensureStatic(ok) {
  if (!ok) throw Error("Check the Pages files, index and linked checkout.");
}

// Read the already published bytes, independent of local release folders.
// Reject unrelated paths, submodules, executable modes and unexpected layouts.
export function committedSite(root, revision = "refs/heads/gh-pages") {
  ensureStatic(/^refs\/heads\/gh-pages\^?$/.test(revision));
  const tree = parseTree(git(root, ["ls-tree","-rz",revision]),false);
  const files = new Map();
  for (const [name, oid] of tree) {
    ensureStatic(/^(?:CNAME|\.nojekyll|LICENSE|js\/vendor\/LICENSES\.txt|index\.html|pinhive-current\.txt|r-[a-f0-9]{64}\/(?:start\.js|app\.js|style\.css|logo\.png))$/.test(name));
    const bytes = execFileSync("git",["--no-optional-locks","--no-replace-objects","--no-lazy-fetch","cat-file","blob",oid],
      {cwd:root,maxBuffer:4194304,stdio:["ignore","pipe","ignore"]});
    ensureStatic(blobId(bytes,"sha1") === oid);
    files.set(name,bytes);
  }
  const rev = files.get("pinhive-current.txt")?.toString().trim();
  const integrity = name => "sha256-"+createHash("sha256").update(files.get(name)).digest("base64");
  ensureStatic(files.size === 10 && files.get(cname)?.equals(Buffer.from(domain)) &&
    files.has("LICENSE") && files.has("js/vendor/LICENSES.txt") &&
    /^r-[a-f0-9]{64}$/.test(rev) && files.get("pinhive-current.txt").equals(Buffer.from(rev+"\n")) &&
    files.get(marker)?.length === 0 && ["start.js","app.js","style.css","logo.png"].every(n=>files.has(rev+"/"+n)) &&
    files.get("index.html")?.includes('data-revision="'+rev+'"') &&
    files.get("index.html").includes(integrity(rev+"/start.js")) &&
    files.get(rev+"/start.js").includes(integrity(rev+"/app.js")) &&
    files.get(rev+"/app.js").includes(integrity(rev+"/style.css")) &&
    files.get(rev+"/app.js").includes(integrity("pinhive-current.txt")));
  return files;
}

export async function staticSite(root, variant) {
  ensureStatic(variant === "current" || variant === "rollback");
  if (variant === "rollback") {
    const head = committedSite(root);
    const current = await staticSite(root,"current");
    return sameTree(candidateTree(head,"sha1"),candidateTree(current,"sha1")) ?
      committedSite(root,"refs/heads/gh-pages^") : head;
  }
  ensureStatic(await realpath(root) === await realpath(project));
  const {files} = await generateSite();
  return files.set(marker, Buffer.alloc(0)).set(cname, Buffer.from(domain));
}

export async function verifyStaticFiles(target, files, format = "sha1") {
  await verifyWorktreeFiles(target, candidateTree(files, format), format);
}

async function prepareStaticFiles(target, files, prior, state) {
  const {head, remote, format} = state;
  ensureStatic(head && head === remote);
  // Only replace the full known previous site, with a clean matching index.
  verifyGitSnapshot(git(target, ["ls-tree", "-rz", head]), prior, format);
  verifyGitSnapshot(git(target, ["ls-files", "--stage", "-z"]), prior, format, true);
  let existing = prior;
  try { await verifyStaticFiles(target, prior, format); }
  catch (error) {
    // Only a newly authenticated download can replace an uncommitted
    // no-download build from the exact same source. Preserve any edits.
    if (!files.get("index.html").includes('id="installer-file"')) throw error;
    const { pendingWithoutDownload } = await import("./pages-static.mjs");
    existing = (await pendingWithoutDownload()).files;
    existing.set(marker, Buffer.alloc(0)).set(cname, Buffer.from(domain));
    await verifyStaticFiles(target, existing, format);
  }
  await replacePages(target, files, candidateTree(existing, format), format);
}

async function staticCommand([command, variant, directory, ...extra]) {
  ensureStatic(["check", "prepare", "verify-staged", "verify-commit", "verify-live"].includes(command) &&
    directory && !extra.length && !Object.keys(process.env).some(k => /^GIT_(DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|GRAFT_FILE|SHALLOW_FILE)$/.test(k)));
  ensureStatic(await realpath(process.cwd()) === await realpath(project));
  await verifyDevelopment(project, git, true);
  const target = resolve(directory);
  const state = await verifyPagesWorktree(project, target);
  const { head, format } = state;
  const files = await staticSite(project, variant);
  if (command === "prepare") {
    const prior = committedSite(project);
    await prepareStaticFiles(target, files, prior, state);
  } else {
    await verifyStaticFiles(target, files, format);
    if (command !== "check") verifyGitSnapshot(git(target, ["ls-files", "--stage", "-z"]), files, format, true);
    if (command === "verify-commit" || command === "verify-live")
      verifyGitSnapshot(git(target, ["ls-tree", "-rz", head]), files, format);
    if (command === "verify-live") {
      const { verifyDirectReview } = await import("./pages-static.mjs");
      await verifyDirectReview(fetch, variant === "rollback");
    }
  }
  console.log("Pages " + variant + " " + command + " completed at " + head);
}
/* END: Optional Pages integrity checks and local preparation */

async function main() {
  if (process.argv[2] === "static") return staticCommand(process.argv.slice(3));
  const [command, destination, profile, version, expectedDigest, ...args] = process.argv.slice(2);
  const rollback = args.at(-1) === "--rollback";
  if (rollback) args.pop();
  const live = command === "verify-live";
  const check = command === "check";
  if (!["check", "verify-staged", "verify-commit", "verify-live"].includes(command) ||
      !version || !expectedDigest || args.length !== (live || check ? 0 : 1)) {
    throw new Error("Use node tools/pages.mjs <command> <target> <profile> <version> <manifest-sha256> [worktree] [--rollback].");
  }
  checkSelection(destination, profile);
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
