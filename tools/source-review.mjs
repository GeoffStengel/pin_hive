// Private source-only export. Never walk an operator's filesystem or run a builder.
import { createHash } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";
import { lstat, mkdir, realpath, writeFile } from "node:fs/promises";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { assembly, inspectSources, reviewedSourceText, reviewLabel, riskCategories, version } from "./release-evidence.mjs";
import { readPublicFile } from "./release.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const label = "PinHive-" + reviewLabel + "-source-review";
const ensure = condition => { if (!condition) throw Error("Review stopped. Check input inventory, risk markers and output location."); };

/* START: Deterministic small ZIP32 with UTF-8 names and no host metadata */
function zip(entries) {
  const body = [], central = [];
  let offset = 0;
  for (const [name, bytes] of entries) {
    const path = Buffer.from(name);
    const data = deflateRawSync(bytes, { level: 9 });
    ensure(path.length < 256 && bytes.length < 16 * 1024 * 1024 && offset < 64 * 1024 * 1024);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12); // 1980-01-01
    header.writeUInt32LE(crc32(bytes), 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(path.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(20, 4);
    header.copy(record, 6, 4, 30);
    record.writeUInt32LE(offset, 42);
    body.push(header, path, data);
    central.push(record, path);
    offset += header.length + path.length + data.length;
  }
  const table = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(table.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, table, end]);
}
/* END: Deterministic small ZIP32 with UTF-8 names and no host metadata */

export async function sourceReview() {
  const { rows, counts } = await inspectSources();
  const entries = new Map();
  for (const { path, sha256 } of rows) {
    ensure(!/(?:^|\/)(?:\.git[^/]*|node_modules|\.build|release|backups?|\.ipfs|\.env[^/]*|tmp)(?:\/|$)|\.(?:exe|msix|zip|dll|pem|key|log|tmp)$/i.test(path));
    const bytes = await readPublicFile(root, path);
    ensure(hash(bytes) === sha256);
    if (path === "images/pin_hive_logo_128.png") {
      ensure(sha256 === "12a0966585f33a501b368b0583c08e38c7dba4a83a5daac9769ab0114aa9e532");
    } else {
      const text = new TextDecoder("utf8", { fatal: true }).decode(bytes);
      ensure(!text.includes("\0"));
      // Allow only the reviewed synthetic diagnostics line. Scan all remaining bytes.
      const reviewed = reviewedSourceText(path, text);
      ensure(riskCategories(reviewed).length === 0);
      ensure(!/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{28,}|xox[baprs]-[A-Za-z0-9-]{24,})\b|-----BEGIN PGP PRIVATE KEY B[L]OCK-----|(?:password|api[_-]?secret|private[_-]?key)\s*[:=]\s*["'][^"'\r\n]{18,}["']/i.test(reviewed));
    }
    entries.set(path, bytes);
  }
  ensure(JSON.parse(entries.get("package.json")).version === version &&
    JSON.parse(entries.get("connect/packaging/operational.json")).assembly === assembly &&
    JSON.parse(entries.get("package-lock.json")).version === version &&
    entries.get("js/config.js").toString("utf8").split(/\r?\n/).includes('export const APP_VERSION = "' + version + '";'));
  const sums = rows.map(row => row.sha256 + "  " + row.path + "\n").join("");
  return { archive: zip(entries), sums, files: entries.size, counts };
}

async function run() {
  const [, , action, folder] = process.argv;
  ensure([3,4].includes(process.argv.length) && ["prepare", "verify"].includes(action));
  let local = await realpath(root);
  if (folder === undefined) {
    local = join(local,"release");
    if (action === "prepare") {
      try { await mkdir(local); } catch (error) { if (error.code !== "EEXIST") throw error; }
    }
    ensure((await lstat(local)).isDirectory() && await realpath(local) === local);
  }
  const destination = folder ?? local;
  ensure((await lstat(destination)).isDirectory());
  const out = await realpath(destination);
  const distance = relative(await realpath(root), out);
  ensure(folder === undefined ? out === local :
    isAbsolute(distance) || distance === ".." || distance.startsWith(".." + sep));
  const { archive, sums, files, counts } = await sourceReview();
  const payload = [[label + ".zip", archive], [label + ".sha256", Buffer.from(sums)]];
  for (const [name, data] of payload) {
    if (action === "prepare") await writeFile(join(out, name), data, { flag: "wx" });
    ensure((await readPublicFile(out, name)).equals(data));
  }
  console.log({ files, bytes: archive.length, sha256: hash(archive), inventorySha256: hash(sums), counts });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(error => { console.error(error.code || "Source review stopped"); process.exitCode = 1; });
}
