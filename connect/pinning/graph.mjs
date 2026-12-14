import { CID } from "multiformats/cid";
import { sha256 } from "multiformats/hashes/sha2";

/* START: Fixed disposable UnixFS vectors. No filesystem paths or user input. */
export const directoryCid = "bafybeihh4aoc3zpfu7taq546veotwj35rbbxy3ssnzjtrde7ft3g2kl4xa";
const raw = 0x55, dagPB = 0x70;
const concat = parts => Buffer.concat(parts);
const number = value => {
  if (!Number.isSafeInteger(value) || value < 0 || value >= 2 ** 28) throw Error("Fixture integer");
  return Buffer.from(value < 128 ? [value] : [128 | (value & 127), ...number(value >>> 7)]);
};
const field = (tag, bytes) => concat([number(tag), number(bytes.length), bytes]);
async function block(bytes, codec = raw, children = []) {
  const cid = CID.createV1(codec, await sha256.digest(bytes));
  return { cid, bytes, codec: codec === raw ? "raw" : "dag-pb",
    size: bytes.length + children.reduce((sum, child) => sum + child.size, 0) };
}

// Canonical dag-pb puts Links before Data. File links carry empty names and
// UnixFS blocksizes describe logical content, while Tsize includes descendants.
function node(children, names, metadata) {
  const links = children.map((child, i) => field(18, concat([
    field(10, child.cid.bytes), field(18, Buffer.from(names[i])), number(24), number(child.size)
  ])));
  return block(concat([...links, field(10, metadata)]), dagPB, children);
}

// Arbitrary bytes under a new CID for each read-only compatibility check.
// This shape has no corresponding approval, reservation or pin profile.
export async function mixedReviewGraph(payload) {
  if (!Buffer.isBuffer(payload) || payload.length !== 128) throw Error("Invalid compatibility payload");
  const parts = await Promise.all([block(payload.subarray(0, 64)), block(payload.subarray(64))]);
  const root = await node(parts, ["index.html", "style.css"], Buffer.from([8, 1]));
  return { root, parts };
}

export async function fixedGraph(directory = false) {
  if (!directory) {
    const bytes = Buffer.from("PinHive Connect Stage 39C disposable offline preservation test.\n");
    const root = await block(bytes);
    return { blocks: [root], files: [{ suffix: "", bytes }], cid: root.cid.toString(), bytes };
  }
  const first = await block(Buffer.from("First chunk of the PinHive offline file.\n"));
  const second = await block(Buffer.from("Second chunk completes the file.\n"));
  const note = await block(Buffer.from("A separate small directory entry.\n"));
  const joined = concat([first.bytes, second.bytes]);
  const file = await node([first, second], ["", ""],
    Buffer.from([8, 2, 24, joined.length, 32, first.size, 32, second.size]));
  const root = await node([file, note], ["chunks.txt", "note.txt"], Buffer.from([8, 1]));
  const blocks = [first, second, note, file, root];
  const bytes = concat(blocks.map(part => part.bytes));
  if (root.cid.toString() !== directoryCid || bytes.length !== 317 || root.size !== bytes.length || new Set(blocks.map(part => part.cid.toString())).size !== 5) {
    throw Error("Invalid fixed graph");
  }
  return { blocks, files: [{ suffix: "/chunks.txt", bytes: joined }, { suffix: "/note.txt", bytes: note.bytes }],
    cid: root.cid.toString(), bytes };
}
// A second exact vector with a nested path, three file chunks and two
// independent leaves. No user-controlled path, size or content.
export const nestedCid = "bafybeidhyduvzffrpyu555cqlsmmnfadj4pcaz73nikjrzkckilohnzv7y";
export async function nestedGraph() {
  const chunks = await Promise.all([65, 66, 67].map(value => block(Buffer.alloc(1536, value))));
  const note = await block(Buffer.alloc(768, 68));
  const index = await block(Buffer.alloc(512, 69));
  const joined = concat(chunks.map(chunk => chunk.bytes));
  const file = await node(chunks, ["", "", ""], concat([
    Buffer.from([8, 2, 24]), number(joined.length),
    ...chunks.flatMap(chunk => [number(32), number(chunk.size)])
  ]));
  const folder = await node([file, note], ["chunks.txt", "note.txt"], Buffer.from([8, 1]));
  const root = await node([folder, index], ["docs", "index.txt"], Buffer.from([8, 1]));
  const blocks = [...chunks, note, index, file, folder, root];
  const bytes = concat(blocks.map(part => part.bytes));
  if (root.cid.toString() !== nestedCid || bytes.length !== 6258 || root.size !== bytes.length ||
      new Set(blocks.map(part => part.cid.toString())).size !== 8) throw Error("Invalid nested fixture");
  return { blocks, bytes, cid: root.cid.toString(), files: [
    { suffix: "/docs/chunks.txt", bytes: joined }, { suffix: "/docs/note.txt", bytes: note.bytes },
    { suffix: "/index.txt", bytes: index.bytes }
  ] };
}
export const importCid = "bafybeiazzveujcvweazlnxbzixdt636mi74rvolly7gesw7db7ndsqh5qq";
export const importProfile = Object.freeze({ encodedBytes: 989562, archiveBytes: 991529, blocks: 49 });
export async function importGraph() {
  const files = Array.from({ length: 48 }, (_, index) => ({
    suffix: "/" + String(index).padStart(2, "0") + ".txt",
    bytes: Buffer.alloc(index ? 21000 : 64, 65 + index)
  }));
  const leaves = await Promise.all(files.map(file => block(file.bytes)));
  const root = await node(leaves, files.map(file => file.suffix.slice(1)), Buffer.from([8, 1]));
  const blocks = [...leaves, root];
  const bytes = concat(blocks.map(part => part.bytes));
  if (root.cid.toString() !== importCid || root.size !== importProfile.encodedBytes ||
      bytes.length !== root.size || blocks.length !== importProfile.blocks) throw Error("Invalid import graph");
  return { cid: root.cid.toString(), blocks, files, bytes };
}
export { tiers, tierFor, siteTiming, validVerificationTime } from "./limits.mjs";

// Only generated leaves have a trusted recipe. Fill their final CAR
// section directly and avoid materializing payloads for length queries.
const recipes = new WeakMap();
export function payloadLength(part) {
  return recipes.has(part) ? 249000 : part.bytes.length;
}
export function copyPayload(part, destination) {
  if (!recipes.has(part)) return part.bytes.copy(destination);
  const id = recipes.get(part);
  if (destination.length !== 249000) throw Error("Invalid leaf length");
  destination.fill(id % 251);
  destination.writeUInt32BE(id);
  return destination.length;
}

export async function siteGraph(mb) {
  if (![10, 25, 100].includes(mb)) throw Error("Unsupported tier");
  const blocks = [], files = [];
  function remember(part) { blocks.push(part); return part; }
  async function folder(entries) {
    const names = Object.keys(entries).sort();
    return remember(await node(names.map(name => entries[name]), names, Buffer.from([8, 1])));
  }
  async function textFile(path, text) {
    const bytes = Buffer.from(text);
    files.push({ suffix: path, bytes });
    return remember(await block(bytes));
  }
  const assets = {};
  for (let i = 0; i < 48; i++) {
    const name = String(i).padStart(2, "0") + ".svg";
    assets[name] = await textFile("/assets/" + name,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="' + (6 + i % 23) +
      '" fill="hsl(' + (i * 7) + ' 60% 45%)"/></svg>');
  }
  const groups = {}, links = [];
  let serial = 0;
  for (let group = 0; group < Math.ceil(mb / 10); group++) {
    const name = "collection-" + group, items = {};
    for (let i = group * 10; i < Math.min(mb, group * 10 + 10); i++) {
      const filename = "sample-" + String(i).padStart(3, "0") + ".bin";
      const suffix = "/downloads/" + name + "/" + filename;
      const chunks = [];
      for (let j = 0; j < 4; j++) {
        const id = serial++;
        const bytes = Buffer.alloc(249000, id % 251);
        bytes.writeUInt32BE(id);
        const leaf = await block(bytes);
        recipes.set(leaf, id);
        Object.defineProperty(leaf, "bytes", { get() {
          const buffer = Buffer.alloc(payloadLength(this));
          copyPayload(this, buffer);
          return buffer;
        } });
        chunks.push(remember(leaf));
      }
      items[filename] = remember(await node(chunks, chunks.map(() => ""), concat([
        number(8), number(2), number(24), number(996000),
        ...chunks.flatMap(chunk => [number(32), number(chunk.size)])
      ])));
      files.push({ suffix });
      links.push('<a href=".' + suffix + '">Download sample ' + i + '</a>');
    }
    groups[name] = await folder(items);
  }
  const index = await textFile("/index.html", '<!doctype html><html lang="en"><meta charset="utf-8"><title>Sample library</title>' +
    '<link rel="stylesheet" href="styles.css"><main><h1>Sample library</h1><img src="assets/00.svg" alt="">' +
    links.join("\n") + '</main></html>');
  const style = await textFile("/styles.css", "main{max-width:60rem;margin:auto}a{display:block}img{width:64px}");
  const root = await folder({ assets: await folder(assets), downloads: await folder(groups), "index.html": index, "styles.css": style });
  if (root.size > mb * 1000000 || new Set(blocks.map(b => b.cid.toString())).size !== blocks.length) throw Error("Invalid site graph");
  return { cid: root.cid.toString(), blocks, files, encodedBytes: root.size };
}
/* END: Fixed disposable UnixFS vectors */
