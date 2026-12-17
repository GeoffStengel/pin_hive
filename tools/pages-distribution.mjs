// Offline candidate only. No deployment or worktree writes.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstat, mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { primary, fallback, releaseContents, assertNoPrivateReleasePaths, readPublicFile } from "./release.mjs";

import { APP_VERSION } from "../js/config.js";
const root = fileURLToPath(new URL("../", import.meta.url));
const releases = join(root,"release");

// Only a fresh local build defines the expected bytes. The optional disk
// archive is content addressed and never supplies its own expected hashes.
export async function generateSite(profile = primary) {
  check(profile === primary);
  const { preparePagesReview } = await import("./pages-static.mjs");
  const first = await preparePagesReview(profile);
  const second = await preparePagesReview(profile);
  check(first.manifest === second.manifest && first.files.size === second.files.size &&
    [...first.files].every(([path, data]) => data.equals(second.files.get(path))));
  return first;
}
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
function check(ok) {
  if (!ok) throw Error("Pages candidate identity or inventory mismatch");
}

function inventory(bytes, profile, version = APP_VERSION) {
  const record = JSON.parse(bytes.toString("utf8"));
  check(record.version === version && record.hosting === "github-pages-static-review-v1" &&
    record.origin === "https://pinhive.xyz/" && record.profile === profile &&
    record.target === (profile === primary ? "production" : "recovery") &&
    record.publicationApproved === false && /^r-[a-f0-9]{64}$/.test(record.revision));
  assertNoPrivateReleasePaths(record.files.map(item => item.path));
  return record.files;
}

async function directory(path) {
  check((await lstat(path)).isDirectory());
}

async function exactTree(dir, paths) {
  await directory(dir);
  const children = new Set(paths.map(path => path.split("/")[0]));
  const found = await readdir(dir);
  check(found.length === children.size && found.every(name => children.has(name)));
  for (const name of children) {
    const nested = paths.filter(path => path.startsWith(name + "/")).map(path => path.slice(name.length + 1));
    if (nested.length) await exactTree(join(dir, name), nested);
  }
}

async function boundedFile(dir, path, length) {
  const stat = await lstat(join(dir, path));
  check(stat.isFile() && stat.nlink === 1 && stat.size === length);
  const data = await readPublicFile(dir, path);
  check(data.length === length);
  return data;
}

export async function readPagesCandidate(parent, profile = primary) {
  const expected = await generateSite(profile);
  const manifest = Buffer.from(expected.manifest);
  if (parent === undefined) return {files:expected.files,manifest};
  await directory(parent);
  const output = join(parent, "pages-" + expected.sha256);
  await directory(output);
  check((await boundedFile(output, "manifest.json", manifest.length)).equals(manifest));
  const entries = inventory(manifest, profile);
  await exactTree(output, ["manifest.json", ...entries.map(item => "site/" + item.path)]);
  const files = new Map();
  for (const { path, bytes, sha256 } of entries) {
    const data = await boundedFile(output, "site/" + path, bytes);
    check(hash(data) === sha256);
    files.set(path, data);
  }
  return { files, manifest };
}

// Verify stored assets without running the bundler, preview or application.
export async function verifyCandidateSource(source, manifest, profile, expectedVersion = APP_VERSION) {
  inventory(manifest, profile, expectedVersion);
  const { hosting, version, builder, revision } = JSON.parse(manifest);
  const pkg = JSON.parse(await readPublicFile(source, "package.json"));
  const lock = JSON.parse(await readPublicFile(source, "package-lock.json"));
  check([pkg.version, lock.version, lock.packages[""].version].every(v => v === version));
  const normalized = async path => Buffer.from(new TextDecoder("utf8", { fatal: true })
    .decode(await readPublicFile(source, path)).replaceAll("\r\n", "\n"));
  check(hash(await normalized("tools/pages-static.mjs")) === builder);
  const files = await releaseContents(source, version, profile);
  files.set("tools/pages-start.js", await normalized("tools/pages-start.js"));
  const {applyPortable,websiteOffer}=await import("./portable-release.mjs");
  if(profile===primary)applyPortable(files,await websiteOffer());
  const inputs = [...files.keys()].sort().map(path =>
    ({ path, bytes: files.get(path).length, sha256: hash(files.get(path)) }));
  check("r-" + hash(JSON.stringify([hosting, version, profile, builder, inputs])) === revision);
  return revision;
}


/* START: Prepare once, verify against fresh source on every invocation */
export async function qualifyPagesCandidate(action, parent = releases, profile = primary) {
  check(profile === primary);
  check(action === "prepare" || action === "verify");
  const tracked = execFileSync("git", ["--no-optional-locks", "--no-lazy-fetch", "ls-files", "--cached", "-z"],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  check(tracked.length > 0);
  assertNoPrivateReleasePaths(tracked.split("\0").filter(Boolean));
  const { preparePagesReview } = await import("./pages-static.mjs");
  const snapshot = await preparePagesReview(profile);
  const pin = snapshot.sha256, folder = "pages-" + pin;
  const entries = inventory(snapshot.manifest, profile);
  await verifyCandidateSource(root, snapshot.manifest, profile);
  check(snapshot.files.size === entries.length && entries.every(({path, bytes, sha256}) =>
    snapshot.files.get(path)?.length === bytes && hash(snapshot.files.get(path)) === sha256));
  if (action === "prepare") {
    await directory(parent);
    const output = join(parent, folder);
    await mkdir(output);
    // Create each directory exclusively. Never merge into an existing tree.
    const created = new Set();
    for (const { path } of entries) {
      let dir = output;
      for (const segment of ["site", ...path.split("/").slice(0, -1)]) {
        dir = join(dir, segment);
        if (!created.has(dir)) {
          await mkdir(dir);
          created.add(dir);
        }
        await directory(dir);
      }
      await writeFile(join(output, "site", path), snapshot.files.get(path), { flag: "wx" });
    }
    // An interrupted write lacks its final manifest and cannot be accepted.
    await writeFile(join(output, "manifest.json"), snapshot.manifest, { flag: "wx" });
  }
  const stored = await readPagesCandidate(parent, profile);
  check(stored.manifest.equals(Buffer.from(snapshot.manifest)) &&
    [...stored.files].every(([path, bytes]) => bytes.equals(snapshot.files.get(path))));
  return { folder, files: stored.files.size, bytes: snapshot.bytes, sha256: pin, publicationApproved: false };
}

// Let module evaluation finish before loading the builder, which imports the
// Pages policy and therefore this reader. A top-level await would deadlock.
async function main() {
  try {
    check(process.argv.length === 3 || process.argv.length === 4);
    console.log(JSON.stringify(await qualifyPagesCandidate(process.argv[2], releases, process.argv[3])));
  } catch {
    console.error("Pages candidate refused. Check source, inventory and destination. Do not overwrite or publish.");
    process.exitCode = 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
/* END: Prepare once, verify against fresh source on every invocation */
