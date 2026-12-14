import { importCid, importProfile, tierFor, payloadLength, copyPayload } from "./graph.mjs";
import { CID } from "multiformats/cid";
import { header, sectionReader, exportLength as measure } from "./car.mjs";
export * from "./car.mjs";
export const exportLength = (root, blocks) => measure(root, blocks, payloadLength);
function requireValid(condition) {
  if (!condition) throw Error("Unsupported or invalid preservation archive");
}

// The larger data allowance is specific to this immutable qualification
// vector. The general stdin reader and CLI diagnostics retain their caps.
export function importCheck(signal, expected) {
  return sectionReader(importCid, importProfile, signal, expected);
}

// Recompute every block hash, then traverse from the pre-approved root.
// Return only metadata after EOF. No retained payloads or unbounded frames.
export function siteCheck(cid, signal) {
  const tier = tierFor(cid);
  requireValid(tier);
  const parser = sectionReader(cid, { ...tier, frameBytes: 262180, visits: tier.blocks }, signal);
  return Object.freeze({ push: parser.push, usage: parser.usage, finish() {
    const result = parser.finish();
    requireValid(result.blocks === tier.blocks && result.files === tier.files &&
      result.encodedBytes === tier.encodedBytes && result.archiveBytes === tier.archiveBytes);
    return result;
  } });
}

// Metadata-only synthetic stress profile. No expected-byte output, writer,
// command budget expansion or new operation authority.
export function scalingCheck(root, signal) {
  return sectionReader(root, { blocks: 4096, visits: 4096, archiveBytes: 1000000, encodedBytes: 1000000 }, signal);
}

export function* importSections(graph) {
  const profile = graph.cid === importCid ? importProfile : tierFor(graph.cid);
  requireValid(profile && graph.blocks.length === profile.blocks);
  const prefix = header(CID.parse(graph.cid));
  yield Buffer.concat([Buffer.from([prefix.length]), prefix]);
  for (const part of graph.blocks) {
    const { cid } = part;
    const size = payloadLength(part);
    let n = cid.bytes.length + size;
    requireValid(n <= (profile === importProfile ? 32768 : 262180));
    const length = [];
    while (n >= 128) {
      length.push((n & 127) | 128);
      n >>>= 7;
    }
    length.push(n);
    const section = Buffer.alloc(length.length + cid.bytes.length + size);
    section.set(length);
    section.set(cid.bytes, length.length);
    requireValid(copyPayload(part, section.subarray(length.length + cid.bytes.length)) === size);
    yield section;
  }
}
