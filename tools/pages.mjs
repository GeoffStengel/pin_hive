import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, realpath, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoPrivateReleasePaths, filesForRelease, readPublicFile, verifyRelease, verifyReleaseSource } from "./release.mjs";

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
  const result = spawnSync("git", ["--no-optional-locks", "--no-replace-objects", ...args], {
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

export async function loadApprovedSite(root, version, expectedDigest, { rollback = false } = {}) {
  if (!releaseVersion.test(version) || !/^[a-f0-9]{64}$/i.test(expectedDigest)) {
    throw new Error("Supply the exact release version and an independently reviewed manifest SHA-256.");
  }
  const { version: current } = JSON.parse((await readPublicFile(root, "package.json")).toString("utf8"));
  if (!releaseVersion.test(current) || (rollback ? !isOlderVersion(version, current) : version !== current)) {
    throw new Error("Use the current master release for publication. A previously approved older release requires --rollback.");
  }
  const releases = join(root, "release");
  if (!(await lstat(releases)).isDirectory()) throw new Error("The release directory must be a real directory.");
  const output = join(releases, "pinhive-v" + version);
  const manifest = await verifyRelease(output, version);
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

export async function preparePages(target, files, { head, remote, format }, runGit = git) {
  if (!files.get(cname)?.equals(Buffer.from(domain))) throw new Error("The candidate must preserve the approved CNAME.");
  if (head !== remote) throw new Error("Refresh the publishing branch from origin and resolve any difference before preparing files.");
  const prior = head ? parseTree(runGit(target, ["ls-tree", "-rz", head]), false) : new Map();
  if (head) {
    const knownLayouts = [filesForRelease("0.9.27"), filesForRelease("0.9.30"), filesForRelease("0.9.31")];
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
  for (const [path, bytes] of files) {
    if (path === cname && prior.has(path)) continue;
    const destination = join(target, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes, { flag: prior.has(path) ? "w" : "wx" });
  }
  for (const path of prior.keys()) {
    if (!files.has(path)) await unlink(join(target, path));
  }
  await verifyWorktreeFiles(target, candidateTree(files, format), format);
}

export function verifyParents(line, { head, remote }) {
  if (!head || line.trim() !== [head, remote].filter(Boolean).join(" ")) {
    throw new Error("Publish exactly one verified commit based directly on origin/gh-pages, or one orphan root on first publication.");
  }
}

export async function verifyLiveSite(files, fetcher = fetch) {
  for (const [path, expected] of files) {
    if (path === marker || path === cname) continue;
    const url = path === "index.html" ? siteUrl : siteUrl + path;
    const response = await fetcher(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (response.status !== 200 || !response.body || (response.url && response.url !== url)) {
      await response.body?.cancel();
      throw new Error("The live release did not return an approved path with HTTP 200: " + path);
    }
    const hash = createHash("sha256");
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > expected.length) {
        await reader.cancel();
        throw new Error("The live file exceeds its approved size: " + path);
      }
      hash.update(value);
    }
    if (total !== expected.length || hash.digest("hex") !== digest(expected)) {
      throw new Error("The live file does not match the approved bytes: " + path);
    }
  }
  for (const path of ["README.md", "docs/RELEASE.html", "docs/RELEASE.md", "package.json", "companion/server.mjs",
    "founding/service.mjs", "tests/release.test.mjs", "tools/release.mjs", "api/hive", "manifest.json", "headers.json"]) {
    const response = await fetcher(siteUrl + path, {
      method: "HEAD", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000)
    });
    if (response.status !== 404) throw new Error("A development-only or private-service path did not return 404: " + path);
  }
}

async function main() {
  const [command, version, expectedDigest, ...args] = process.argv.slice(2);
  const rollback = args.at(-1) === "--rollback";
  if (rollback) args.pop();
  const live = command === "verify-live";
  const check = command === "check";
  if (!["check", "prepare", "verify-staged", "verify-commit", "verify-live"].includes(command) ||
      !version || !expectedDigest || args.length !== (live || check ? 0 : 1)) {
    throw new Error("Use node tools/pages.mjs <command> <version> <manifest-sha256> [worktree] [--rollback]. Commands are check, prepare, verify-staged, verify-commit, and verify-live.");
  }
  if (["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES"].some((key) => process.env[key] !== undefined)) {
    throw new Error("Run from a normal Git Bash shell without Git repository or index overrides.");
  }
  if (await realpath(process.cwd()) !== await realpath(project)) throw new Error("Run from the PinHive master development checkout.");
  await verifyDevelopment(project);
  const files = await loadApprovedSite(project, version, expectedDigest, { rollback });
  if (check) {
    console.log("Verified the master checkout, approved origin, and selected release.");
    return;
  }
  if (live) {
    await verifyLiveSite(files);
    console.log("Live site file bytes and representative 404 paths verified.");
    return;
  }
  const target = resolve(args[0]);
  const state = await verifyPagesWorktree(project, target);
  if (command === "prepare") {
    await preparePages(target, files, state);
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
