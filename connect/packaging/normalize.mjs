import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

/* START: Stage 13 ZIP64 reproducibility probe, restricted to our unsigned lab layout. */
function normalize(path) {
  const bytes = readFileSync(path);
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  assert.equal(bytes.readUInt16LE(end + 20), 0);
  assert.equal(bytes.readUInt32LE(end - 20), 0x07064b50);
  const footer = Number(bytes.readBigUInt64LE(end - 12));
  assert.equal(bytes.readUInt32LE(footer), 0x06064b50);
  let position = Number(bytes.readBigUInt64LE(footer + 48));
  const start = position;
  const count = Number(bytes.readBigUInt64LE(footer + 32));
  assert.equal(count, layout === "operations" ? 15 : layout === "licensed" ? 14 : 12);
  const names = new Set();
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(position), 0x02014b50);
    const nameSize = bytes.readUInt16LE(position + 28);
    const extraSize = bytes.readUInt16LE(position + 30);
    const nameStart = position + 46;
    const name = bytes.subarray(nameStart, nameStart + nameSize).toString();
    assert.ok(!names.has(name) && !/signature|\.p7x/i.test(name));
    names.add(name);
    let local = bytes.readUInt32LE(position + 42);
    if (local === 0xffffffff) {
      let field = nameStart + nameSize;
      const limit = field + extraSize;
      while (field + 4 <= limit && bytes.readUInt16LE(field) !== 1) field += 4 + bytes.readUInt16LE(field + 2);
      assert.ok(field + 4 <= limit);
      const offset = field + 4 + (bytes.readUInt32LE(position + 24) === 0xffffffff ? 8 : 0)
        + (bytes.readUInt32LE(position + 20) === 0xffffffff ? 8 : 0);
      assert.ok(offset + 8 <= Math.min(limit, field + 4 + bytes.readUInt16LE(field + 2)));
      local = Number(bytes.readBigUInt64LE(offset));
    }
    assert.ok(local + 30 + nameSize < start);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    assert.equal(bytes.readUInt16LE(local + 26), nameSize);
    assert.equal(bytes.subarray(local + 30, local + 30 + nameSize).toString(), name);
    // 1980-01-01 00:00:00, the first DOS date. Never touch a signed package.
    bytes.writeUInt32LE(0x00210000, local + 10);
    bytes.writeUInt32LE(0x00210000, position + 12);
    position += 46 + nameSize + extraSize + bytes.readUInt16LE(position + 32);
  }
  assert.equal(position, footer);
  return bytes;
}
const [layout, output, first, second] = process.argv.slice(2);
assert.ok(["original", "licensed", "operations"].includes(layout));
if (layout === "operations") assert.ok(second, "Two operational packs required");
const normalized = normalize(first);
if (second) assert.ok(normalized.equals(normalize(second)), "Package differs beyond ZIP timestamps");
writeFileSync(output, normalized, { flag: "wx" });
console.log(createHash("sha256").update(normalized).digest("hex").toUpperCase());
/* END: Stage 13 ZIP64 reproducibility probe */
