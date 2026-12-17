// Optional, read-only inspection of master. No repository configuration or Git writes.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoPrivateReleasePaths } from "./release.mjs";

const self = fileURLToPath(import.meta.url);
const digest = data => createHash("sha256").update(data).digest("hex");
const id = /^[a-f0-9]{40}$/;
const requireSafe = value => { if (!value) throw Error("Manual inspection failed"); };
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
  if (!files.length) return 0;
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
  return files.length;
}
/* END: Bounded, redacted inspection */

// Inspect the actual Git objects. Never echo text, paths or values on failure.
export function checkPublication(root, scope) {
  requireSafe(["staged", "outgoing"].includes(scope));
  requireSafe(!["GIT_DIR","GIT_COMMON_DIR","GIT_WORK_TREE","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_SHALLOW_FILE","GIT_GRAFT_FILE"].some(name => process.env[name]));
  requireSafe(line(root, "symbolic-ref", "--quiet", "HEAD") === "refs/heads/master");
  const head = line(root, "rev-parse", "--verify", "HEAD");
  requireSafe(id.test(head));
  if (scope === "staged") return inspectChanges(root, ["diff-index", "--cached", head]);

  const base = line(root, "rev-parse", "--verify", "refs/remotes/origin/master");
  requireSafe(id.test(base) && line(root, "rev-parse", "--is-shallow-repository") === "false");
  if (base === head) return 0;
  git(root, ["merge-base", "--is-ancestor", base, head]);
  const revisions = line(root, "rev-list", "--parents", "--max-count=101", head, "^" + base).split("\n");
  requireSafe(revisions.length <= 100);
  let count = 0;
  for (const row of revisions) {
    const [oid, ...parents] = row.split(" ");
    requireSafe(id.test(oid) && parents.length && parents.every(parent => id.test(parent)));
    inspectText(git(root, ["cat-file", "commit", oid]));
    count += inspectChanges(root, ["diff-tree", "--no-commit-id", "-r", parents[0], oid]);
  }
  return count;
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  try {
    requireSafe(process.argv.length === 3);
    const count = checkPublication(process.cwd(), process.argv[2]);
    console.log("Manual " + process.argv[2] + " scan checked " + count + " changed blobs.");
  } catch {
    console.error("Manual scan failed. Check master, Git inputs and possible private files or credential matches locally.");
    process.exitCode = 1;
  }
}
