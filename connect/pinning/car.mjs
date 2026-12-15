import { createHash } from "node:crypto";
import { addAbortSignal } from "node:stream";
import { tiers } from "./limits.mjs";
import { CID } from "../../js/vendor/ethereum-and-cid.js";
import { cidIdentity, MAX_CID_LENGTH, parseCid } from "../../js/cid.js";

/* START: Offline CARv1 and UnixFS admission. No paths, network, grants or writes. */
const raw = 0x55, dagPB = 0x70;
export const labLimits = Object.freeze({ commands: 48, outputBytes: 8192 });
const maxEncoded = 262144, maxArchive = maxEncoded + 8192;
const maxBlocks = 64, maxLinks = 64, maxVisits = 256, maxDepth = 8;
const digest = bytes => createHash("sha256").update(bytes).digest();

function requireValid(condition) {
  if (!condition) throw Error("Unsupported or invalid preservation archive");
}

// Only canonical, nonnegative integers under 2^28 are needed in this profile.
function reader(bytes) {
  let offset = 0;
  function take(length) {
    requireValid(length >= 0 && length <= bytes.length - offset);
    const start = offset;
    offset += length;
    return bytes.subarray(start, offset);
  }
  function number() {
    let result = 0;
    for (let i = 0; i < 4; i++) {
      const byte = take(1)[0];
      result += (byte & 127) * 2 ** (7 * i);
      if (byte < 128) {
        requireValid(i === 0 || byte !== 0);
        return result;
      }
    }
    requireValid(false);
  }
  return {
    take, number, field: () => take(number()), peek: () => bytes[offset],
    expect: tag => requireValid(number() === tag), done: () => requireValid(offset === bytes.length)
  };
}

function readCid(input) {
  // CIDv0 dag-pb or CIDv1 raw/dag-pb, both with exactly SHA2-256.
  const bytes = input.take(input.peek() === 0x12 ? 34 : 36);
  const cid = CID.decode(bytes);
  requireValid((cid.version === 0 || cid.version === 1) && [raw, dagPB].includes(cid.code) &&
    cid.multihash.code === 0x12 && cid.multihash.size === 32 &&
    bytes.equals(cid.version === 0 ? Buffer.from(cid.multihash.bytes) :
      Buffer.concat([Buffer.from([1, cid.code, 0x12, 32]), cid.multihash.digest])));
  return cid;
}

export function header(root) {
  // Canonical DAG-CBOR map with one tag-42 root and version 1.
  return Buffer.concat([Buffer.from("a265726f6f747381d82a58", "hex"),
    Buffer.from([root.bytes.length + 1, 0]), root.bytes, Buffer.from("6776657273696f6e01", "hex")]);
}

function parseNode(bytes, optionalFileName) {
  const node = reader(bytes), links = [];
  while (node.peek() === 18) {
    requireValid(links.length < maxLinks);
    node.expect(18);
    const link = reader(node.field());
    link.expect(10);
    const target = reader(link.field());
    const cid = readCid(target).toString();
    target.done();
    // In the read-only compatibility profile, file links may omit the
    // optional empty name. Directory validation still requires every name.
    let name;
    if (!optionalFileName || link.peek() === 18) {
      link.expect(18);
      name = link.field();
    }
    link.expect(24);
    const size = link.number();
    link.done();
    links.push({ cid, name: name?.length ? Buffer.from(name) : null, size });
  }
  node.expect(10);
  const metadata = reader(node.field());
  node.done();
  metadata.expect(8);
  const type = metadata.number();
  if (type === 1) {
    metadata.done();
    // Deliberately narrow, inert ASCII components. Never materialize paths.
    let previous;
    for (const { name } of links) {
      requireValid(name && name.length <= 128 && /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name.toString("latin1")) &&
        name.at(-1) !== 46 && (!previous || previous.compare(name) < 0));
      previous = name;
    }
    return { directory: true, links };
  }
  requireValid(type === 2);
  let inline = 0;
  if (metadata.peek() === 18) {
    metadata.expect(18);
    inline = metadata.field().length;
  }
  metadata.expect(24);
  const logical = metadata.number();
  for (const link of links) {
    requireValid(link.name === null);
    metadata.expect(32);
    link.logical = metadata.number();
  }
  metadata.done();
  return { directory: false, links, inline, logical };
}

function validateTree(rootText, blocks, encodedBytes, archiveBytes, signal, expansionLimit, visitLimit) {
  const reached = new Set();
  let visits = 0;
  function walk(key, depth) {
    requireValid(depth <= maxDepth && ++visits <= visitLimit && blocks.has(key));
    reached.add(key);
    const { length, node } = blocks.get(key);
    let size = length, logical = node ? node.inline ?? 0 : size;
    const directory = node?.directory === true;
    let files = directory ? 0 : 1, directories = directory ? 1 : 0;
    for (const link of node?.links ?? []) {
      const child = walk(link.cid, depth + 1);
      requireValid(child.size === link.size && (directory || (!child.directory && child.logical === link.logical)));
      if (directory) { files += child.files; directories += child.directories; }
      size += child.size;
      logical += child.logical;
      requireValid(size <= expansionLimit && logical <= expansionLimit);
    }
    if (node && !directory) requireValid(logical === node.logical);
    return { directory, size, logical, files, directories };
  }
  const tree = walk(rootText, 0);
  requireValid(reached.size === blocks.size);
  signal?.throwIfAborted();
  return Object.freeze({ cid: rootText, blocks: blocks.size, files: tree.files,
    directories: tree.directories, encodedBytes, logicalBytes: tree.logical, archiveBytes });
}

// Only a native caller may lower the hard ceilings. Never accept budget
// increases from a page, a CAR header or an untrusted content provider.
const ceilings = Object.freeze({ archiveBytes: maxArchive, encodedBytes: maxEncoded, blocks: maxBlocks });
export function archiveBudget(options = {}) {
  return lowerLimits(ceilings, options);
}

function lowerLimits(ceilings, options) {
  requireValid(options && Object.getPrototypeOf(options) === Object.prototype);
  const limits = { ...ceilings };
  for (const [key, value] of Object.entries(options)) {
    requireValid(Object.hasOwn(ceilings, key) && Number.isSafeInteger(value) && value > 0 && value <= ceilings[key]);
    limits[key] = value;
  }
  return Object.freeze(limits);
}

// One length-prefixed CAR section at a time. Ordinary review retains graph
// metadata only. Exact readback also needs observed content in staging order.
export function createArchiveCheck(rootText, options, signal, expected) {
  return sectionReader(rootText, archiveBudget(options), signal, expected);
}

export function sectionReader(rootText, limits, signal, expected) {
  signal?.throwIfAborted();
  requireValid(typeof rootText === "string" && rootText.length <= 100);
  const root = CID.parse(rootText);
  requireValid(root.toString() === rootText);
  const canonical = header(root);
  const blocks = new Map(), identities = new Set();
  let length = 0, shift = 0, frame, offset = 0, headerSeen = false, closed = false;
  let received = 0, admitted = 0, encoded = 0, largestFrame = 0;
  let linkCount = 0;

  function acceptFrame() {
    if (!headerSeen) {
      requireValid(frame.equals(canonical));
      headerSeen = true;
      return;
    }
    const block = reader(frame), cid = readCid(block);
    const key = cid.toString(), identity = cid.toV1().toString();
    const bytes = block.take(frame.length - cid.bytes.length);
    requireValid(!identities.has(identity) && encoded + bytes.length <= limits.encodedBytes &&
      digest(bytes).equals(cid.multihash.digest));
    const node = cid.code === dagPB ? parseNode(bytes, limits.optionalFileName) : null;
    // Every reachable link costs at least one visit. Bound metadata even
    // for a stream of valid but ultimately unreachable nodes.
    linkCount += node?.links.length ?? 0;
    requireValid(linkCount < (limits.visits ?? maxVisits));
    identities.add(identity);
    blocks.set(key, { length: bytes.length, node, bytes: expected ? bytes : undefined });
    encoded += bytes.length;
  }

  function push(chunk) {
    requireValid(!closed);
    try {
      requireValid(chunk instanceof Uint8Array && chunk.length > 0);
      received += chunk.length;
      signal?.throwIfAborted();
      requireValid(received <= limits.archiveBytes);
      for (let pos = 0; pos < chunk.length;) {
        if (!frame) {
          const byte = chunk[pos++];
          admitted++;
          length += (byte & 127) * 2 ** shift;
          if (byte >= 128) {
            shift += 7;
            requireValid(shift <= 14);
            continue;
          }
          requireValid((!shift || byte !== 0) && length <= limits.archiveBytes - admitted);
          requireValid(headerSeen ? blocks.size < limits.blocks && length >= 34 &&
            length <= limits.encodedBytes - encoded + 36 : length === canonical.length);
          requireValid(!limits.frameBytes || length <= limits.frameBytes);
          largestFrame = Math.max(largestFrame, length);
          frame = Buffer.alloc(length);
          offset = 0;
        }
        const count = Math.min(chunk.length - pos, length - offset);
        frame.set(chunk.subarray(pos, pos + count), offset);
        pos += count;
        offset += count;
        admitted += count;
        if (offset === length) {
          acceptFrame();
          frame = undefined;
          length = shift = 0;
        }
      }
    } catch (error) {
      closed = true;
      throw error;
    }
  }

  function finish() {
    requireValid(!closed);
    closed = true;
    signal?.throwIfAborted();
    requireValid(headerSeen && !frame && !shift);
    const summary = validateTree(rootText, blocks, encoded, admitted, signal, limits.encodedBytes, limits.visits ?? maxVisits);
    if (!expected) return summary;
    requireValid(expected.length === blocks.size);
    return Buffer.concat(expected.map(part => {
      const key = part.cid.toString(), actual = blocks.get(key)?.bytes;
      requireValid(actual && actual.equals(part.bytes));
      blocks.delete(key);
      return actual;
    }));
  }
  const usage = () => Object.freeze({ received, admitted, encoded, blocks: identities.size, largestFrame });
  return Object.freeze({ push, finish, usage });
}

export function inspectArchive(root, bytes, signal) {
  const check = createArchiveCheck(root, {}, signal);
  check.push(bytes);
  return check.finish();
}

// The caller supplies a complete bounded inventory from the intended node.
// This offline comparison cannot attest freshness or authorize a mutation.
export function compareInventory(summary, pins) {
  requireValid(Array.isArray(pins) && pins.length <= 4096);
  const root = cidIdentity(summary.cid);
  let present = false;
  for (const pin of pins) {
    requireValid(typeof pin === "string" && pin.length <= MAX_CID_LENGTH);
    if (cidIdentity(pin) === root) present = true;
  }
  return present ? "already-listed" : "not-listed";
}

// The disposable worker additionally compares exact expected blocks. Return
// the observed bytes in staging order for the coordinator's independent check.
export function verifyExport(root, bytes, expected, signal) {
  const check = createArchiveCheck(root, {}, signal, expected);
  check.push(bytes);
  return check.finish();
}

export function exportLength(root, blocks, size = part => part.bytes.length) {
  let length = 1 + header(CID.parse(root)).length;
  for (const part of blocks) {
    const frame = part.cid.bytes.length + size(part);
    requireValid(frame > 0 && frame <= maxEncoded + 36);
    length += frame + (frame < 128 ? 1 : frame < 16384 ? 2 : 3);
  }
  return length;
}

// Full-page success with three readbacks, independent pin verify and per-file
// cat. Forecast only. Never grant authority or enlarge the 48-command budget.
export function commandEstimate({ blocks, files }) {
  requireValid(Number.isInteger(blocks) && blocks >= 1 && blocks <= maxBlocks &&
    Number.isInteger(files) && files >= 0 && files <= maxVisits);
  return Object.freeze({ individual: 26 + 4 * blocks + files, batched: 29 + blocks + files });
}
// Screen a proposed graph before any challenge. The command model covers
// the successful lab sequence only. It cannot reserve disk, time or bandwidth.
export function preservationReview(root, archive, pins, signal) {
  const summary = inspectArchive(root, archive, signal);
  const inventory = compareInventory(summary, pins);
  signal?.throwIfAborted();
  return review(summary, inventory);
}

function review(summary, inventory) {
  const commands = commandEstimate(summary);
  return Object.freeze({ summary, inventory, commands,
    exceedsCommandBudget: commands.batched > labLimits.commands,
    exceedsExportBudget: summary.archiveBytes > labLimits.outputBytes,
    writeAuthorized: false });
}

// A single operator-supplied local stream. No repository lookup, implicit
// inventory, persisted preferences or website authority. An idle pipe must
// also stop at the deadline. Observe elapsed time even if a timer is delayed.
export async function reviewArchiveInput(root, input, limits, milliseconds, cancellation) {
  return reviewStream(input, milliseconds, cancellation, signal => createArchiveCheck(root, limits, signal),
    summary => review(summary, "unavailable"));
}

// Operator-supplied, per-operation preferences. No browser values, wallet
// policy, repository paths or implicit escalation to the largest tier.
const largest = tiers.find(item => item.mb === 100);
const reviewCeilings = Object.freeze({ archiveBytes: largest.archiveBytes,
  encodedBytes: largest.encodedBytes, blocks: largest.blocks, verificationBytes: 3 * largest.archiveBytes,
  milliseconds: 30000 });
export function reviewPreferences(values) {
  requireValid(values && Object.keys(reviewCeilings).every(key => Object.prototype.propertyIsEnumerable.call(values, key)));
  return lowerLimits(reviewCeilings, values);
}

export function reviewPreservationInput(root, input, preferences, cancellation) {
  const limits = reviewPreferences(preferences);
  return reviewStream(input, limits.milliseconds, cancellation, signal => preservationParser(root, limits, signal),
    summary => {
      const verificationBytes = 3 * summary.archiveBytes;
      return { summary, verificationBytes, exceedsVerificationBudget: verificationBytes > limits.verificationBytes,
        inventory: "unavailable", writeAuthorized: false };
    });
}

export function reviewRoot(root) {
  requireValid(typeof root === "string" && root.length <= MAX_CID_LENGTH);
  const normalized = parseCid(root).cid;
  const cid = CID.parse(normalized);
  requireValid([raw, dagPB].includes(cid.code) && cid.multihash.code === 0x12 && cid.multihash.size === 32);
  return normalized;
}

function preservationParser(root, limits, signal) {
  return sectionReader(reviewRoot(root), {
    ...limits, visits: largest.blocks, frameBytes: 262180, optionalFileName: true
  }, signal);
}

// Consume one already-open Node HTTP response. The caller owns endpoint,
// authorization, node identity and time spent opening the request. Never
// retry a cache miss or infer local retention from a valid response.
export function reviewKuboResponse(root, response, preferences, cancellation) {
  return parseResponse(root, response, preferences, cancellation);
}

// Only this module can bind a verified private buffer to an opaque handle.
// Reservation and consent do not expose the staged CAR to the caller.
const stages = new WeakMap();
export function discardStagedCar(handle) {
  const stage = stages.get(handle);
  stages.delete(handle);
  stage?.bytes.fill(0);
}
export function checkStagedCar(handle, summary) {
  const stage = stages.get(handle);
  requireValid(stage && !stage.used && Object.keys(stage.summary).every(k => stage.summary[k] === summary[k]));
  return digest(stage.bytes).toString("hex");
}
export function dispatchStagedCar(handle, summary, send) {
  checkStagedCar(handle, summary);
  const stage = stages.get(handle);
  stage.used = true;
  return send(stage.bytes);
}

// Copy into private storage BEFORE parsing. The transport can reuse its own
// chunks but cannot replace the bytes validated for the second decision.
export async function stageVerifiedCar(root, response, preferences, cancellation, length, retain) {
  const limits = reviewPreferences(preferences);
  requireValid(typeof retain === "function" && Number.isSafeInteger(length) && length > 0 &&
    length <= Math.min(8388608, limits.archiveBytes, Math.floor(limits.verificationBytes / 3)));
  const bytes = Buffer.alloc(length);
  let offset = 0, held = false;
  const handle = Object.freeze({});
  try {
    const report = await parseResponse(root, response, { ...limits, archiveBytes: length }, cancellation, chunk => {
      const start = offset;
      requireValid(chunk instanceof Uint8Array && chunk.byteLength <= length - offset);
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
      return bytes.subarray(start, offset);
    });
    cancellation.throwIfAborted();
    requireValid(report.status === "verified-content" && report.summary.cid === root &&
      report.summary.archiveBytes === length && offset === length);
    stages.set(handle, { summary: report.summary, bytes, used: false });
    retain(handle);
    held = true;
    return report;
  } finally {
    if (!held) { stages.delete(handle); bytes.fill(0); }
  }
}

/* START: Host-only bounded viewer capture */
export async function captureViewerResponse(root, response, preferences, cancellation) {
  const limits = reviewPreferences(preferences);
  const cap = Math.min(8 * 1024 * 1024, limits.archiveBytes, Math.floor(limits.verificationBytes / 3));
  const bytes = Buffer.alloc(cap);
  let offset = 0;
  try {
    const captureLimits = { ...limits, archiveBytes: cap, blocks: Math.min(256, limits.blocks) };
    const report = await parseResponse(root, response, captureLimits, cancellation, chunk => {
      const start = offset;
      requireValid(chunk instanceof Uint8Array && chunk.byteLength <= cap - offset);
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
      return bytes.subarray(start, offset);
    });
    cancellation.throwIfAborted();
    requireValid(report.status === "verified-content" && report.summary.blocks <= 256 && report.summary.archiveBytes === offset);
    return Buffer.from(bytes.subarray(0, offset));
  } finally { bytes.fill(0); }
}
/* END: Host-only bounded viewer capture */

async function parseResponse(root, response, preferences, cancellation, capture) {
  let parser, status = "rejected", reason = "invalid-request", deadline;
  const report = (summary = null) => Object.freeze({
    status, reason, summary, usage: parser?.usage() ?? null, verifiedBytes: summary?.encodedBytes ?? 0,
    networkBytes: null, repositoryDeltaBytes: null, cached: null, writeAuthorized: false
  });
  let signal;
  try {
    const limits = reviewPreferences(preferences);
    deadline = performance.now() + limits.milliseconds;
    const timeout = AbortSignal.timeout(limits.milliseconds);
    signal = AbortSignal.any([cancellation, timeout]);
    // Reserve room for all three independent exports before admitting data.
    const archiveBytes = Math.min(limits.archiveBytes, Math.floor(limits.verificationBytes / 3));
    if (archiveBytes < 1) reason = "resource-limit";
    requireValid(archiveBytes > 0);
    parser = preservationParser(root, { ...limits, archiveBytes }, signal);
    const { headers, statusCode } = response;
    const length = headers["content-length"], transfer = headers["transfer-encoding"];
    reason = [429, 503].includes(statusCode) ? "busy" : statusCode !== 200 ? "unavailable" :
      Object.hasOwn(headers, "x-stream-error") ? "incomplete" :
      Number(length) > archiveBytes ? "resource-limit" : "invalid-response";
    requireValid(statusCode === 200 && !response.readableDidRead && !response.readableEncoding &&
      !["location", "content-encoding", "x-stream-error", "content-range"].some(key => Object.hasOwn(headers, key)) &&
      (transfer === undefined || (typeof transfer === "string" && /^chunked$/i.test(transfer))) &&
      (length === undefined || (typeof length === "string" && /^[1-9][0-9]{0,8}$/.test(length) &&
        Number(length) <= archiveBytes && !Object.hasOwn(headers, "transfer-encoding"))));
    reason = "incomplete";
    for await (const chunk of addAbortSignal(signal, response)) {
      try {
        parser.push(capture ? capture(chunk) : chunk);
      }
      catch (error) {
        reason = parser.usage().received > archiveBytes ? "resource-limit" : "invalid-or-unsupported";
        throw error;
      }
      requireValid(performance.now() < deadline);
    }
    requireValid(response.complete === true && response.readableEnded && !response.aborted &&
      !["x-stream-error", "content-length", "transfer-encoding", "content-encoding", "content-range", "location"]
        .some(key => Object.hasOwn(response.trailers, key)) &&
      (length === undefined || Number(length) === parser.usage().received));
    reason = "incomplete-or-invalid";
    const summary = parser.finish();
    signal.throwIfAborted();
    requireValid(performance.now() < deadline);
    status = "verified-content";
    reason = null;
    return report(summary);
  } catch {
    if (cancellation?.aborted) status = "cancelled";
    else if (signal?.aborted || performance.now() >= deadline) status = "expired";
    if (status !== "rejected") reason = status;
    return report();
  } finally {
    if (!response.destroyed) response.destroy();
  }
}

async function reviewStream(input, milliseconds, cancellation, makeParser, describe) {
  requireValid(Number.isSafeInteger(milliseconds) && milliseconds >= 1 && milliseconds <= 30000);
  const deadline = performance.now() + milliseconds;
  const timeout = AbortSignal.timeout(milliseconds);
  const signal = cancellation ? AbortSignal.any([cancellation, timeout]) : timeout;
  const parser = makeParser(signal);
  for await (const chunk of addAbortSignal(signal, input)) {
    requireValid(performance.now() < deadline);
    parser.push(chunk);
  }
  const summary = parser.finish();
  signal.throwIfAborted();
  requireValid(performance.now() < deadline);
  return Object.freeze({ ...describe(summary), usage: parser.usage(),
    networkBytes: null, repositoryDeltaBytes: null });
}
/* END: Offline CARv1 and UnixFS admission */
