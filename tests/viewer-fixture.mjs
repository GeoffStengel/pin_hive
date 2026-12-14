import { CID } from "multiformats/cid";
import { sha256 } from "multiformats/hashes/sha2";

/* START: Deterministic offline viewer fixtures */
const number = n => n < 128 ? [n] : [128 | (n & 127), ...number(n >>> 7)];
const field = bytes => [...number(bytes.length), ...bytes];
export async function block(input, code = 85) {
  const bytes = Buffer.from(input);
  const cid = CID.createV1(code, await sha256.digest(bytes));
  return { cid, bytes, total: bytes.length };
}

export async function parent(entries, directory = true) {
  const metadata = directory ? [8, 1] : [8, 2, 24, ...number(entries.reduce((n, [,part]) => n + part.bytes.length, 0)),
    ...entries.flatMap(([,part]) => [32, ...number(part.bytes.length)])];
  const links = entries.flatMap(([name, child]) => [18, ...field([10, ...field(child.cid.bytes),
    18, ...field(Buffer.from(name)), 24, ...number(child.total)])]);
  const item = await block([...links, 10, ...field(metadata)], 112);
  item.total += entries.reduce((n, [, child]) => n + child.total, 0);
  return item;
}

export function archive(root, ...parts) {
  return Buffer.concat([Buffer.from("3aa265726f6f747381d82a582500", "hex"), root.cid.bytes,
    Buffer.from("6776657273696f6e01", "hex"), ...[root, ...parts].flatMap(({ cid, bytes }) =>
      [Buffer.from(number(cid.bytes.length + bytes.length)), cid.bytes, bytes])]);
}

export async function website() {
  const html = await block('<style>.title{color:#053;font-style:italic}</style><h1 class="title">Local</h1>' +
    '<script>parent.ethereum.request({method:"eth_requestAccounts"})</script>' +
    '<iframe src="https://invalid.invalid/"></iframe><img src="https://invalid.invalid/a">' +
    '<form><input autofocus></form><a href="https://invalid.invalid/">Text only</a>');
  const image = await block(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
  const folder = await parent([["index.html", html], ["picture.png", image]]);
  const root = await parent([["site", folder]]);
  return { root, folder, html, image, car: archive(root, html, image, folder) };
}
/* END: Deterministic offline viewer fixtures */
