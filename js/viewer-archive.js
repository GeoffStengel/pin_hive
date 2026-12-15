import { CID } from "./vendor/ethereum-and-cid.js";
import { parseCidInput, cidIdentity } from "./cid.js";

/* START: Bounded offline CID inspection */
export const viewerLimit = 8 * 1024 * 1024;
const fileLimit = 2 * 1024 * 1024;
const maxDepth = 12;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

function valid(condition) {
  if (!condition) throw Error("Incomplete, mismatched, oversized or unsupported CID content.");
}

function reader(bytes) {
  let index = 0;
  function take(size) {
    valid(size >= 0 && index + size <= bytes.length);
    index += size;
    return bytes.subarray(index - size, index);
  }
  function number() {
    let value = 0;
    for (let scale = 1; scale <= 2 ** 28; scale *= 128) {
      const byte = take(1)[0];
      value += scale * (byte & 127);
      if (byte < 128) {
        valid(scale === 1 || byte !== 0);
        return value;
      }
    }
    valid(false);
  }
  return { take, number, field: () => take(number()), peek: () => bytes[index],
    expect: tag => valid(number() === tag), done: () => valid(index === bytes.length),
    rest: () => take(bytes.length - index) };
}

function blockCid(input) {
  const bytes = input.take(input.peek() === 0x12 ? 34 : 36);
  valid(bytes.length === 34 ? bytes[1] === 32 :
    bytes[0] === 1 && [0x55, 0x70].includes(bytes[1]) && bytes[2] === 18 && bytes[3] === 32);
  return CID.decode(bytes);
}

function component(name) {
  valid(name.length && name.length <= 255 && name !== "." && name !== ".." &&
    name.normalize() === name && !/[\/\\\p{Cc}\p{Cf}]/u.test(name));
  return name;
}

// Validate the viewer's subset before choosing a file or requesting a root from Connect.
// Other CID actions can still extract a root without interpreting a path.
function supported(key) {
  return [0x55, 0x70].includes(key.code) && key.multihash.code === 18 && key.multihash.size === 32;
}

export function viewerTarget(input) {
  const { cid, nestedPath } = parseCidInput(input);
  const root = CID.parse(cid);
  valid(supported(root));
  const parts = nestedPath ? nestedPath.slice(1).replace(/\/$/, "").split("/") : [];
  valid(parts.length <= maxDepth && (!parts.length || root.code === 0x70));
  return { cid, root, names: parts.map(part => component(decodeURIComponent(part))) };
}

function unixNode(bytes) {
  const node = reader(bytes), links = [];
  while (node.peek() === 18) {
    node.expect(18);
    valid(links.length < 256);
    const link = reader(node.field());
    link.expect(10);
    const target = reader(link.field());
    const key = blockCid(target).toString();
    target.done();
    let name = "";
    if (link.peek() === 18) {
      link.expect(18);
      const raw = link.field();
      valid(raw.length <= 255);
      name = utf8.decode(raw);
    }
    link.expect(24);
    links.push({ key, name, size: link.number() });
    link.done();
  }
  node.expect(10);
  const info = reader(node.field());
  node.done();
  info.expect(8);
  const type = info.number();
  if (type === 1) {
    info.done();
    valid(new Set(links.map(link => component(link.name))).size === links.length);
    return { links, directory: true };
  }
  valid(type === 2);
  let data = new Uint8Array();
  if (info.peek() === 18) {
    info.expect(18);
    data = info.field();
  }
  info.expect(24);
  const length = info.number();
  for (const link of links) {
    valid(!link.name);
    info.expect(32);
    link.length = info.number();
  }
  info.done();
  return { links, data, length };
}

// Accept only a single canonical CARv1 root or one independently verifiable block.
// No URL handling, filesystem resolution, provider, node or pinning capability.
export async function inspectViewerBytes(input, bytes, signal, format = "car") {
  signal.throwIfAborted();
  const target = viewerTarget(input);
  valid(bytes instanceof Uint8Array && bytes.length <= viewerLimit && ["car", "block"].includes(format));
  const copy = new Uint8Array(bytes);
  const blocks = new Map(), visited = new Set();
  let disposed = false, visits = 0, expanded = 0, edges = 0;
  function dispose() {
    disposed = true;
    copy.fill(0);
    blocks.clear();
    signal.removeEventListener("abort", dispose);
  }
  signal.addEventListener("abort", dispose, { once: true });
  function active() {
    signal.throwIfAborted();
    valid(!disposed);
  }
  async function add(key, body) {
    active();
    const id = key.toString();
    valid(blocks.size < 256 && !blocks.has(id) && body.length <= fileLimit && supported(key));
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
    active();
    valid(equal(hash, key.multihash.digest));
    const node = key.code === 0x55 ? { data: body, links: [], length: body.length } : unixNode(body);
    edges += node.links.length;
    valid(edges <= 1024);
    blocks.set(id, { ...node, size: body.length });
  }
  function visit(key, name, depth) {
    active();
    const block = blocks.get(key);
    valid(block && depth <= maxDepth && ++visits <= 1024);
    expanded += block.size;
    valid(expanded <= 2 * viewerLimit);
    visited.add(key);
    let total = block.size, length = block.data?.length ?? 0;
    const children = block.links.map(link => {
      const child = visit(link.key, link.name, depth + 1);
      valid(child.total === link.size && (block.directory || (!child.children && link.length === child.length)));
      total += child.total;
      length += child.length;
      return child;
    });
    const entry = { name, cid: key, total, length };
    if (block.directory) return { ...entry, children };
    valid(block.length === length);
    function write(output, offset) {
      active();
      output.set(block.data, offset);
      offset += block.data.length;
      for (const child of children) offset = child.write(output, offset);
      return offset;
    }
    return { ...entry, write, read() {
      active();
      valid(length <= fileLimit);
      const output = new Uint8Array(length);
      write(output, 0);
      return output;
    } };
  }
  try {
    let root = target.root;
    if (format === "block") await add(root, copy);
    else {
      const archive = reader(copy), header = reader(archive.field());
      valid(equal(header.take(11), [162,101,114,111,111,116,115,129,216,42,88]));
      const reference = reader(header.take(header.number()));
      reference.expect(0);
      root = blockCid(reference);
      reference.done();
      valid(cidIdentity(root.toString()) === cidIdentity(target.cid) &&
        equal(header.rest(), [103,118,101,114,115,105,111,110,1]));
      while (archive.peek() !== undefined) {
        const record = reader(archive.field());
        await add(blockCid(record), record.rest());
      }
    }
    const tree = visit(root.toString(), "/", 0);
    valid(visited.size === blocks.size);
    const path = [tree];
    for (const name of target.names) {
      const match = path.at(-1).children?.find(child => child.name === name);
      valid(match);
      path.push(match);
    }
    return { path, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
/* END: Bounded offline CID inspection */
