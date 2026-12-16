// Owner-installed publication guard. Only read Git metadata and object bytes during hooks.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoPrivateReleasePaths, primary } from "./release.mjs";
import { loadReviewSite, requireDeployment, verifyDevelopment, verifyGitSnapshot,
  verifyPagesWorktree, verifyParents, verifyStaticHook } from "./pages.mjs";

const self = fileURLToPath(import.meta.url);
const approvedRemote = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)GeoffStengel\/pin_hive(?:\.git)?$/i;
const digest = data => createHash("sha256").update(data).digest("hex");
const id = /^[a-f0-9]{40}$/;
const requireSafe = value => { if (!value) throw Error("Publication refused"); };
const decode = data => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
const limit = 4 * 1024 * 1024;
const knownImages = new Map([
  ["images/pin_hive_logo_01.png", "76f5060f225ca2af268f8c4f84b92d0171dca4e3d97726a27a9ac4bec47222ea"],
  ["images/pin_hive_logo_128.png", "12a0966585f33a501b368b0583c08e38c7dba4a83a5daac9769ab0114aa9e532"],
  ["images/pin_hive_logo_transparent_BKGD.png", "40d21d9fe6ce41ddb124425a5d90dc0ed9c8a0a69d05f6981deed4b378d4b4e5"]
]);

/* START: Bounded, redacted inspection */
function inspectText(data) {
  requireSafe(data.length <= limit && !data.includes(0));
  const text = decode(data);
  const indicators = [
    /-----BEGIN [A-Z0-9 ]*(?:PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----/i,
    /\b(?:gh[pousr]_[\w]{30,}|github_pat_[\w]{50,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-(?:proj-)?[\w-]{24,}|xox[baprs]-[\w-]{12,}|npm_[\w]{30,})\b/,
    /\b(?:api[_-]?key|api[_-]?secret|access[_-]?key|secret(?:AccessKey)?|client[_-]?secret|pass(?:word|phrase)|private[_-]?key|mnemonic|seed[_-]?phrase|recovery[_-]?phrase|(?:access[_-]?|operator[_-]?|session[_-]?|auth[_-]?|github[_-]?|refresh[_-]?|bearer[_-]?|pairing[_-]?)token|authorization|rpc[_-]?url)["']?\s*[:=]\s*(?:["'\x60][^"'\x60\r\n]{8,}|[a-z0-9_+./:@=-]{8,})/i,
    /\btoken["']?\s*[:=]\s*(?:["'\x60][^"'\x60\r\n]{8,}|[a-z0-9_+./:@=-]{24,})/i,
    /\b[A-Z][A-Z0-9_]{0,64}_(?:API_KEY|ACCESS_KEY_ID|SECRET_ACCESS_KEY|RPC_URL|TOKEN|PASSWORD|SECRET|PRIVATE_KEY)\s*[:=]\s*["']?[\w+/:.=-]{8,}/i,
    /\b(?:xprv|yprv|zprv|tprv)[a-zA-Z0-9]{80,}|\beyJ[\w-]{12,}\.[\w-]{8,}\.[\w-]{12,}/,
    /\b(?:mnemonic|seed[_-]?phrase|recovery[_-]?phrase)["']?\s*[:=]\s*["']?(?:[a-z]{2,12}\s+){5}/i,
    /\b(?:https?|wss?):\/\/[^/\s"'<>]{1,128}:[^/\s"'<>]{1,128}@/i,
    /\b(?:Basic|Bearer)\s+[a-z0-9+/_=.-]{16,}/i,
    /(?:[?&](?:key|access_token|api_key|signature)=|(?:infura\.io\/v3|alchemy\.com\/v2)\/)[a-z0-9_-]{12,}/i,
    /["'](?:PrivKey|encryptedPrivateKey)["']\s*:\s*["'][^"']{8,}/i,
    /\b[A-Z]:[\\/]Users[\\/](?!Public[\\/]|Default[\\/])[a-z0-9_.-]+[\\/]/i,
    /^version https:\/\/git-lfs\.github\.com\/spec\//m
  ];
  for (const rule of indicators) requireSafe(!rule.test(text));
}

function inspectPath(path) {
  requireSafe(path.length <= 240 && /^[A-Za-z0-9_./-]+$/.test(path));
  assertNoPrivateReleasePaths([path]);
  const parts = path.toLowerCase().split("/");
  requireSafe(!/^(?:agents\.md|docs\/(?:security|directory_tree|document_tree)\.md|connect\/(?:(?:observer|website|operations)\.cjs|tests\/nativechecks\.cs))$/i.test(path));
  requireSafe(!parts.some(s => /^(?:\.cache|out|runtime|lab|operator-state|pinhive-linux-lab|pinhive-connect-stage.*-disposable|pinhive-review|playwright-report)$/.test(s)));
  requireSafe(parts.every(s => s && !s.endsWith(".") && !/^(?:\.git|\.env.*|node_modules|release|\.build|dist|artifacts|secrets?|credentials?|keys|keystore|backups?|recovery|blocks|datastore|ipfs-repo|diagnostic-exports|logs?|tmp|temp|test-results)$/.test(s)));
  const name = parts.at(-1);
  requireSafe(!/(?:backup|\.env\.|\.(?:exe|dll|msi|msix)\.)/.test(name));
  requireSafe(!/^(?:config|datastore_spec|repo\.lock|swarm\.key|api|version)$/.test(name));
  requireSafe(!/(?:^|[._-])(?:diagnostics?|env|tokens?|credentials?|wallet|identity|publisher|ledger|journal|recovery|private|secrets?|accounts?|history)(?:[._-].*)?\.(?:json|txt|sh)$/.test(name));
  requireSafe(/^(?:LICENSE|\.gitattributes|(?:connect\/)?\.gitignore|.+\.(?:css|html|js|mjs|cjs|cs|ps1|sh|txt|md|json))$/.test(path) || knownImages.has(path));
  inspectText(Buffer.from(path));
}

export function inspectBlob(path, data) {
  inspectPath(path);
  if (knownImages.has(path)) return requireSafe(digest(data) === knownImages.get(path));
  requireSafe(!/^(?:MZ|\x7fELF|PK\x03\x04|MSCF)/.test(data.subarray(0, 4).toString("latin1")));
  inspectText(data);
}

function git(cwd, args, optional = false, input) {
  const result = spawnSync("git", ["--no-optional-locks", "--no-replace-objects", "--no-lazy-fetch", ...args], {
    cwd, input, timeout: 20000, maxBuffer: 16 * limit, stdio: ["pipe", "pipe", "ignore"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" }
  });
  if (optional && result.status === 1 && !result.stdout.length) return null;
  requireSafe(result.status === 0 && !result.error);
  return result.stdout;
}
const line = (cwd, ...args) => decode(git(cwd, args)).replace(/\r?\n$/, "");

function inspectChanges(root, revisions) {
  const raw = git(root, [...revisions, "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none",
    "--no-abbrev", "--raw", "-z", "--"]);
  const list = decode(raw).split("\0");
  requireSafe(list.pop() === "" && list.length <= 2000 && list.length % 2 === 0);
  const files = [];
  for (let i = 0; i < list.length; i += 2) {
    const match = /^:\d{6} (\d{6}) [a-f0-9]{40} ([a-f0-9]{40}) ([AMDT])$/.exec(list[i]);
    requireSafe(match);
    if (match[3] === "D") continue;
    requireSafe(match[1] === "100644");
    inspectPath(list[i+1]);
    files.push([list[i+1], match[2]]);
  }
  if (!files.length) return;
  const input = Buffer.from(files.map(([, oid]) => oid + "\n").join(""));
  const sizes = decode(git(root, ["cat-file", "--batch-check"], false, input)).trimEnd().split("\n");
  let total = 0;
  requireSafe(sizes.length === files.length);
  for (const [i, [, oid]] of files.entries()) {
    const [object, kind, length] = sizes[i].split(" ");
    requireSafe(object === oid && kind === "blob" && /^\d+$/.test(length) && +length <= limit);
    total += +length;
  }
  requireSafe(total <= 8 * limit);
  const data = git(root, ["cat-file", "--batch"], false, input);
  let start = 0;
  for (const [i, [path]] of files.entries()) {
    const end = data.indexOf(10, start);
    requireSafe(end >= start && decode(data.subarray(start, end)) === sizes[i]);
    const stop = end + 1 + Number(sizes[i].split(" ")[2]);
    requireSafe(data[stop] === 10);
    inspectBlob(path, data.subarray(end + 1, stop));
    start = stop + 1;
  }
  requireSafe(start === data.length);
}
/* END: Bounded, redacted inspection */

/* START: Shared policy for linked master and Pages worktrees */
async function checkout(root) {
  requireSafe(!["GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR",
    "GIT_REPLACE_REF_BASE", "GIT_SHALLOW_FILE", "GIT_GRAFT_FILE", "GIT_WORK_TREE",
    "NODE_OPTIONS", "NODE_PATH"].some(name => process.env[name]));
  const local = await realpath(root);
  const common = await realpath(line(local, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  const development = dirname(common);
  const branch = line(local, "symbolic-ref", "--quiet", "HEAD");
  const pages = branch === "refs/heads/gh-pages";
  requireSafe((pages || branch === "refs/heads/master") && common === join(development, ".git"));
  requireSafe(local === await realpath(line(local, "rev-parse", "--show-toplevel")));
  requireSafe(pages ? local !== development : local === development);
  requireSafe(line(local, "rev-parse", "--is-shallow-repository") === "false" &&
    line(local, "rev-parse", "--show-object-format") === "sha1");
  const gitDir = await realpath(line(local, "rev-parse", "--absolute-git-dir"));
  if (process.env.GIT_INDEX_FILE)
    requireSafe(await realpath(resolve(local, process.env.GIT_INDEX_FILE)) === join(gitDir, "index"));
  requireSafe(git(local, ["config", "--name-only", "--get-regexp",
    "^(core\\.(hookspath|worktree|sparsecheckout)|extensions\\.(worktreeconfig|partialclone)|remote\\..*\\.(promisor|mirror|receivepack)|url\\..*\\.(pushinsteadof|insteadof)|push\\.(followtags|recursesubmodules))$"], true) === null);
  requireSafe(!line(local, "for-each-ref", "--format=%(refname)", "refs/replace"));
  for (const file of ["info/grafts", "objects/info/alternates"]) {
    requireSafe(!await metadata(join(common, file)));
  }
  const url = line(local, "remote", "get-url", "--push", "--all", "origin");
  requireSafe(approvedRemote.test(url) && approvedRemote.test(line(local, "remote", "get-url", "--all", "origin")));
  const head = line(local, "rev-parse", "--verify", "HEAD");
  requireSafe(id.test(head));
  return { common, development, branch, head, pages, url, local };
}

function outgoing(state, args, input) {
  const { branch, head, url, local } = state;
  requireSafe(args.length === 2 && args[0] === "origin" && args[1] === url);
  const fields = /^([^ ]+) ([a-f0-9]{40}) ([^ ]+) ([a-f0-9]{40})\n$/.exec(decode(input));
  requireSafe(fields && fields[0].length === input.length && fields[1] === branch &&
    fields[2] === head && fields[3] === branch && !/^0+$/.test(fields[4]));
  const base = fields[4];
  requireSafe(line(local, "rev-parse", "--verify", branch.replace("refs/heads/", "refs/remotes/origin/")) === base);
  const commits = line(local, "rev-list", "--max-count=101", "--parents", head, "^" + base).split("\n");
  requireSafe(commits.length <= 100);
  let parent = base;
  for (const row of commits.reverse()) {
    const [oid, prior, extra] = row.split(" ");
    requireSafe(id.test(oid) && prior === parent && !extra);
    const commit = git(local, ["cat-file", "commit", oid]);
    requireSafe(commit.length <= limit);
    inspectText(commit);
    if (!state.pages) inspectChanges(local, ["diff-tree", "--no-commit-id", "-r", parent, oid]);
    parent = oid;
  }
  requireSafe(parent === head);
  return base;
}

// A separate owner-reviewed revision must name a production release here AND
// independently allow it in pages.mjs. No CLI, worktree file or env override.
const selection = null;
const staticSelections = Object.freeze(["withdraw-guest=d14eb648ac83211eb413f9c90af840453c9c4998f25af7a22a459d321644f8b2","enable-primary=b95904b31c73c6ad55640b60942f95e6c43dce28c7c08223541ed36b8295be93","restore-guest=59f8a031b7db69209966b2737b5ef335742dc5246607ff82c5b4d7377e8f8258","withdraw-primary-direct=35457836a403649649e3dca5afdefda0f7b6dbb36bcda53dd40b413304e32957","withdraw-restored-guest=bfb95909e8dbfe2235725c8836b895e8298ca92d6da97e1b3f9601075585cd75"]);
async function verifyPages(state, staged, base) {
  const { development, local, head } = state;
  requireSafe(staticSelections.length ? !selection :
    selection && selection.target === "production" && selection.profile === primary);
  // A retired approval must not survive in an old local installation.
  for (const file of modules)
    requireSafe((await readFile(join(dirname(self), file))).equals(await readFile(join(development, "tools", file))));
  const tree = decode(git(local, staged ? ["ls-files", "--stage", "-z"] : ["ls-tree", "-rz", head]));
  if (!staged) verifyParents(line(local, "rev-list", "--parents", "-n", "1", head), {head, remote:base});
  // Never let the Pages hook's index or repository environment select master files.
  for (const key of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_PREFIX"]) delete process.env[key];
  await verifyDevelopment(development);
  const worktree = await verifyPagesWorktree(development, local);
  requireSafe(worktree.head === head && worktree.remote === (staged ? head : base));
  if (staticSelections.length)
    return verifyStaticHook(development, local, staged ? head : base, tree, staged, staticSelections);
  const { version, sha256, target, profile, rollback } = selection;
  requireDeployment(target, profile, version, sha256, rollback);
  const files = await loadReviewSite(development, version, sha256, { target, profile, rollback });
  verifyGitSnapshot(tree, files, worktree.format, staged);
}

export async function checkPublication(root, hook, args = [], input = Buffer.alloc(0)) {
  const state = await checkout(root);
  const staged = hook === "pre-commit";
  requireSafe(staged ? !args.length && !input.length : hook === "pre-push");
  const base = staged ? null : outgoing(state, args, input);
  if (state.pages) return verifyPages(state, staged, base);
  if (staged) inspectChanges(state.local, ["diff-index", "--cached", state.head]);
}
/* END: Shared policy for linked master and Pages worktrees */

/* START: Owner-only setup. Install reviewed copies outside either worktree. */
async function metadata(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}
const runtime = "connect/.build/67307f9192097c41/runtime/node.exe";
const runtimeHash = "0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73";
const modules = ["publication-hooks.mjs", "release.mjs", "pages.mjs", "pages-distribution.mjs"];

function wrappers(hashes, folder) {
  // Relative to the shared hooks folder even when Git runs from the Pages tree.
  const node = relative(folder, process.execPath).replaceAll("\\", "/");
  requireSafe(/^[A-Za-z0-9_./ -]+$/.test(node));
  return ["pre-commit", "pre-push"].map(hook => [hook, Buffer.from([
    "#!/bin/sh", "set -eu",
    'stop() { echo "PinHive publication stopped. Check approved tools and hook integrity." >&2; exit 1; }',
    'test -z "${NODE_OPTIONS-}${NODE_PATH-}${NODE_V8_COVERAGE-}${NODE_COMPILE_CACHE-}${NODE_DEBUG-}" || stop',
    'dir=$(dirname "$0") || stop',
    'test -x "$dir/pre-commit" && test -x "$dir/pre-push" || stop',
    'node="$dir/' + node + '"',
    'verify() { value=$(sha256sum -- "$1" 2>/dev/null) || stop; test "${value%% *}" = "$2" || stop; }',
    'verify "$node" ' + runtimeHash,
    ...modules.map(file => 'verify "$dir/pinhive-v1/' + file + '" ' + hashes.get(file)),
    'exec "$node" "$dir/pinhive-v1/publication-hooks.mjs" ' + hook + ' "$@"', ""
  ].join("\n"))]);
}

export function hookArtifacts(common, sources) {
  const folder = join(common, "hooks");
  const bundle = join(folder, "pinhive-v1");
  const entries = modules.map(file => [join(bundle, file), sources.get(file)]);
  const scripts = wrappers(new Map(modules.map(file => [file, digest(sources.get(file))])), folder);
  entries.push(...scripts.map(([name, data]) => [join(folder, name), data]));
  return entries;
}

export async function setupPlan(common, sources, install = false) {
  const folder = join(common, "hooks");
  const bundle = join(folder, "pinhive-v1");
  requireSafe((await lstat(folder)).isDirectory());
  const entries = hookArtifacts(common, sources);
  const prior = await metadata(bundle);
  if (prior) requireSafe(prior.isDirectory());
  const missing = [];
  for (const [path, bytes] of entries) {
    const stat = await metadata(path);
    if (!stat) missing.push([path, bytes]);
    else {
      requireSafe(stat.isFile() && stat.nlink === 1 && (await readFile(path)).equals(bytes));
      if (dirname(path) === folder) await access(path, 1);
    }
  }
  if (install && missing.length) {
    if (!prior) await mkdir(bundle);
    for (const [path, bytes] of missing)
      await writeFile(path, bytes, {flag:"wx", mode:dirname(path) === folder ? 0o755 : 0o644});
    requireSafe(await setupPlan(common, sources) === 0);
    return 0;
  }
  return missing.length;
}

async function installation(root, install) {
  const state = await checkout(root);
  requireSafe(!state.pages && self === join(state.development, "tools", "publication-hooks.mjs"));
  const node = join(state.development, runtime);
  requireSafe(await realpath(node) === await realpath(process.execPath) && digest(await readFile(node)) === runtimeHash);
  const sources = new Map();
  for (const file of modules) sources.set(file, await readFile(join(dirname(self), file)));
  requireSafe(await setupPlan(state.common, sources, install) === 0);
}

export async function verifyInstallation(root, grant) {
  requireSafe(!selection && staticSelections.includes(grant));
  await installation(root, false);
}

async function main([command, ...args]) {
  if (command === "check" || command === "install") {
    requireSafe(!args.length);
    await installation(process.cwd(), command === "install");
    console.log("Both hook files and reviewed module copies match.");
    return;
  }
  let input = Buffer.alloc(0);
  if (command === "pre-push") {
    for await (const part of process.stdin) {
      requireSafe(input.length + part.length <= 2048);
      input = Buffer.concat([input, part]);
    }
  }
  await checkPublication(process.cwd(), command, args, input);
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  main(process.argv.slice(2)).catch(() => {
    console.error("PinHive refused publication. Review staged or outgoing data, branch, origin, release approval and local hook setup privately.");
    process.exitCode = 1;
  });
}
/* END: Owner-only setup */
