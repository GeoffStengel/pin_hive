import test from "node:test";
import assert from "node:assert/strict";
import { inspectViewerBytes, viewerLimit } from "../js/viewer-archive.js";
import { staticDocument, raster } from "../js/viewer-static.js";
import { block, parent, archive, website } from "./viewer-fixture.mjs";
import { readFile } from "node:fs/promises";

/* START: Static CID viewer qualification */
const inspect = (root, bytes, path = "") => inspectViewerBytes("ipfs://" + root.cid + path, bytes, new AbortController().signal);

test("viewer has no ambient network, wallet, pin, storage or untrusted HTML parsing path", async () => {
  for (const file of ["viewer", "viewer-archive", "viewer-static"]) {
    const source = await readFile(new URL("../js/" + file + ".js", import.meta.url), "utf8");
    assert.doesNotMatch(source.replace('import { CID } from "./vendor/ethereum-and-cid.js";', ""), /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|ethereum|localStorage|sessionStorage|indexedDB|eval|DOMParser|innerHTML|outerHTML|insertAdjacentHTML|createObjectURL|localPinning|companionCall)\b/);
  }
});

test("viewer authenticates nested graphs, selected paths, raw bytes and multipart UnixFS", async () => {
  const { root, car, html } = await website();
  const tree = await inspect(root, car, "/site/index.html");
  car.fill(0);
  assert.deepEqual(tree.path.map(item => item.name), ["/", "site", "index.html"]);
  assert.deepEqual(Buffer.from(tree.path.at(-1).read()), html.bytes);
  tree.dispose();
  assert.throws(() => tree.path.at(-1).read());
  const child = await block("abc"), file = await parent([["", child], ["", child]], false);
  assert.equal(Buffer.from((await inspect(file, archive(file, child))).path[0].read()).toString(), "abcabc");
  const raw = await inspectViewerBytes(child.cid.toString(), child.bytes, new AbortController().signal, "block");
  assert.equal(Buffer.from(raw.path[0].read()).toString(), "abc");
});

test("viewer rejects altered roots, incomplete or surplus blocks, unsafe paths and link aliases", async () => {
  const { root, car, html, folder, image } = await website();
  for (const bad of [archive(folder, html, image), archive(root, folder), archive(root, folder, html, image, html),
    archive(root, folder, html, image, await block("extra")), car.subarray(0, -1), Buffer.from(car).fill(0, car.length - 1),
    Buffer.alloc(viewerLimit + 1)]) await assert.rejects(inspect(root, bad));
  for (const path of ["/site/%2e%2e", "/site%2findex.html", "/missing", "/site/%00"])
    await assert.rejects(inspect(root, car, path));
  for (const name of ["..", "/", "a\\b", "a\u202e", ""]) {
    const invalid = await parent([[name, html]]);
    await assert.rejects(inspect(invalid, archive(invalid, html)));
  }
  const repeated = await parent([["a", html], ["a", html]]);
  await assert.rejects(inspect(repeated, archive(repeated, html)));
  const legacy = await block([10, 7, 8, 2, 18, 1, 65, 24, 1], 112);
  const v0 = legacy.cid.toV0();
  const legacyCar = Buffer.concat([Buffer.from("38a265726f6f747381d82a582300", "hex"), v0.bytes,
    Buffer.from("6776657273696f6e012b", "hex"), v0.bytes, legacy.bytes]);
  assert.equal((await inspect({ cid: v0 }, legacyCar)).path[0].read()[0], 65);
  for (const kind of [4, 5]) {
    const unsupported = await block([10, 2, 8, kind], 112);
    await assert.rejects(inspect(unsupported, archive(unsupported)));
  }
});

test("viewer bounds traversal, expansion and interruption including after hashing starts", async () => {
  const { root, car } = await website();
  const cancel = new AbortController();
  const read = inspectViewerBytes(root.cid.toString(), car, cancel.signal);
  cancel.abort();
  await assert.rejects(read, { name: "AbortError" });
  const large = await block(Buffer.alloc(1048576));
  const aliases = await parent(Array.from({ length: 17 }, (_, i) => [String(i), large]));
  await assert.rejects(inspect(aliases, archive(aliases, large)));
  const layers = [large];
  for (let i = 0; i < 13; i++) layers.unshift(await parent([["sub", layers[0]]]));
  await assert.rejects(inspect(layers[0], archive(...layers)));
});

test("viewer reconstructs only inert markup and fixed presentation from untrusted CSS", async () => {
  const { html, image } = await website();
  const result = staticDocument(html.bytes.toString());
  assert.equal(result.active, true);
  assert.match(result.html, /default-src 'none'/);
  assert.match(result.html, /<font color="#053"><em>Local/);
  assert.doesNotMatch(result.html, /https:|ethereum|<(script|iframe|img|form|input|a\b)/i);
  for (const input of ['<svg onload=x><script>x</script></svg>', '<p style="color:red;background:url(abc)">ok</p>',
    '<meta http-equiv="refresh"><base href="/"><p onclick=x>ok', '<div title="><img src=foo>">hi</div>',
    '<object><embed src=x></object><style>@import url(x)</style>']) {
    assert.doesNotMatch(staticDocument(input).html, /<(img|script|base|object|embed|svg|style)|onload=|onclick=|url\(|refresh/i);
  }
  assert.equal(staticDocument("<div>".repeat(40)), null);
  assert.equal(staticDocument("x".repeat(131073)), null);
  assert.deepEqual(raster(image.bytes), { type: "image/png", width: 1, height: 1 });
  image.bytes.writeUInt32BE(9000, 16);
  assert.equal(raster(image.bytes), null);
  assert.equal(raster(html.bytes), null);
  // Header-level vector only. The browser test supplies actual encoded pixels.
  const jpeg = Buffer.from("ffd8ffe2000654455354ffc0000b080003000401011100ffda0008010100003f0001ffd9", "hex");
  const checked = raster(jpeg);
  assert.equal(checked.width, 4);
  assert.equal(checked.height, 3);
  assert.equal(Buffer.concat(checked.parts).includes("TEST"), false);
  jpeg.writeUInt16BE(65535, jpeg.indexOf(Buffer.from([255, 192])) + 7);
  assert.equal(raster(jpeg), null);
});
/* END: Static CID viewer qualification */
