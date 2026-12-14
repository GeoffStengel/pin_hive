import assert from "node:assert/strict";
import test from "node:test";
import { CID } from "multiformats/cid";
import { sha256 } from "multiformats/hashes/sha2";
import { Readable, PassThrough } from "node:stream";
import { archiveBudget, captureViewerResponse, commandEstimate, compareInventory, createArchiveCheck, exportLength,
  inspectArchive, preservationReview, reviewArchiveInput, verifyExport } from "../pinning/archive.mjs";
import { fixedGraph, nestedGraph, importGraph, importProfile } from "../pinning/graph.mjs";
import { importCheck, importSections, scalingCheck } from "../pinning/archive.mjs";
import { reviewPreferences, reviewPreservationInput, reviewKuboResponse } from "../pinning/archive.mjs";
import { contentReview } from "../observer/history.mjs";
import { createHash } from "node:crypto";
import { Wallet } from "ethers";
import { createPreservationSession } from "../pinning/operation-review.mjs";
import { accessDomain, accessTypes, accessLifetime } from "../../js/wallet.js";
import { createRequest, makeSignedEnvelope, REQUEST_DOMAIN, REQUEST_TYPES } from "../../js/requests.js";
import { MOOP_CONFIG } from "../../js/config.js";
import { integratedOrigin } from "../website/bridge.mjs";
import { inspectViewerBytes } from "../../js/viewer-archive.js";

/* START: Offline CAR vectors. No subprocess, repository or network. */
async function part(bytes, codec = 85) {
  return { cid: CID.createV1(codec, await sha256.digest(bytes)), bytes };
}
function length(n) {
  return Buffer.from(n < 128 ? [n] : [128 | n & 127, ...length(n >>> 7)]);
}
function archive(root, blocks) {
  return Buffer.concat([Buffer.from("3aa265726f6f747381d82a582500", "hex"), root.cid.bytes,
    Buffer.from("6776657273696f6e01", "hex"), ...blocks.flatMap(({ cid, bytes }) =>
      [length(cid.bytes.length + bytes.length), cid.bytes, bytes])]);
}
function folder(child, names, size = child.bytes.length) {
  const encoded = length(size);
  return part(Buffer.concat([...names.map(name => Buffer.from([18, 41 + name.length + encoded.length, 10, 36,
    ...child.cid.bytes, 18, name.length, ...Buffer.from(name), 24, ...encoded])), Buffer.from([10, 2, 8, 1])]), 112);
}
const inspect = (root, ...others) => inspectArchive(root.cid.toString(), archive(root, [root, ...others]));

test("full directory readback accepts traversal order and verifies exact staging order", async () => {
  const { cid, blocks, bytes } = await fixedGraph(true);
  const car = archive(blocks.at(-1), blocks.slice().reverse());
  assert.equal(car.length, exportLength(cid, blocks));
  const summary = inspectArchive(cid, car);
  assert.deepEqual(summary, { cid, files: 2, directories: 1, blocks: 5, logicalBytes: 108,
    encodedBytes: 317, archiveBytes: 563 });
  assert.deepEqual(commandEstimate(summary), { individual: 48, batched: 36 });
  assert.deepEqual(verifyExport(cid, car, blocks), bytes);
  assert.throws(() => verifyExport(cid, car, [...blocks.slice(1), blocks[1]]));
  assert.throws(() => verifyExport(cid, car, [{ ...blocks[0], bytes }, ...blocks.slice(1)]));
  for (const frames of [blocks.slice(1), [...blocks, blocks[0]], [...blocks, await part(Buffer.alloc(1))]]) {
    assert.throws(() => inspectArchive(cid, archive(blocks.at(-1), frames)));
  }
});

test("non-fixture raw, inline UnixFS and nested shared leaves count physical payload once", async () => {
  const leaf = await part(Buffer.from("unique"));
  const inner = await folder(leaf, ["a", "b"]);
  const root = await folder(inner, ["sub"], inner.bytes.length + 12);
  const result = inspect(root, leaf, inner);
  assert.equal(result.encodedBytes, root.bytes.length + inner.bytes.length + 6);
  assert.deepEqual([result.files, result.directories, result.logicalBytes], [2, 2, 12]);
  assert.equal(inspect(leaf).logicalBytes, 6);
  assert.equal(inspect(await part(Buffer.from([10, 7, 8, 2, 18, 1, 65, 24, 1]), 112)).logicalBytes, 1);
  for (const names of [[".."], ["a/b"], ["a", "a"], ["b", "a"], [""]]) {
    const invalid = await folder(leaf, names);
    assert.throws(() => inspect(invalid, leaf));
  }
  const wrong = await folder(leaf, ["a"], 5);
  assert.throws(() => inspect(wrong, leaf));
  for (const type of [4, 5]) {
    const unsupported = await part(Buffer.from([10, 2, 8, type]), 112);
    assert.throws(() => inspect(unsupported));
  }
});

test("reject substitution, malformed lengths, truncation, excess input and cancellation", async () => {
  const leaf = await part(Buffer.alloc(262144)), id = leaf.cid.toString(), car = archive(leaf, [leaf]);
  assert.equal(inspectArchive(id, car).logicalBytes, 262144);
  assert.throws(() => inspectArchive(id, car, AbortSignal.abort()), { name: "AbortError" });
  const excess = await part(Buffer.alloc(262145));
  assert.throws(() => inspect(excess));
  assert.throws(() => inspectArchive(excess.cid.toString(), car));
  for (const bad of [car.subarray(0, -1), Buffer.alloc(270337),
    Buffer.concat([Buffer.from([186, 0]), car.subarray(1)])]) assert.throws(() => inspectArchive(id, bad));
  car[car.length - 1]++;
  assert.throws(() => inspectArchive(id, car));
});
test("shared companion identity handles v0 aliases and refuses incomplete inventory inputs", async () => {
  const root = await part(Buffer.from([10, 2, 8, 1]), 112);
  const summary = inspect(root);
  assert.equal(compareInventory(summary, []), "not-listed");
  assert.equal(compareInventory(summary, [root.cid.toV0().toString()]), "already-listed");
  for (const bad of [null, [summary.cid, "bad"], Array(4097).fill(summary.cid)]) {
    assert.throws(() => compareInventory(summary, bad));
  }
});
test("review forecasts command and export overages separately and never grants access", async () => {
  const leaf = await part(Buffer.from("one"));
  const directory = await folder(leaf, Array.from("abcdefghijklmnopqr"));
  const review = root => preservationReview(root.cid.toString(), archive(root, root === directory ? [leaf, root] : [root]), []);
  const many = review(directory);
  assert.equal(many.commands.batched, 49);
  assert.equal(many.exceedsCommandBudget, true);
  assert.equal(many.exceedsExportBudget, false);
  const large = review(await part(Buffer.alloc(8192)));
  assert.equal(large.exceedsCommandBudget, false);
  assert.equal(large.exceedsExportBudget, true);
  for (const plan of [many, large, review(leaf)]) assert.equal(plan.writeAuthorized, false);
});
test("shared subtrees cannot evade traversal and expansion limits", async () => {
  const large = await part(Buffer.alloc(131072));
  const repeated = await folder(large, ["a", "b"]);
  assert.throws(() => inspect(repeated, large));
  const leaf = await part(Buffer.from("x"));
  const names = Array.from("abcdefghijklmnop");
  const inner = await folder(leaf, names);
  const outer = await folder(inner, names, inner.bytes.length + names.length);
  assert.throws(() => inspect(outer, inner, leaf));
  let size = 1;
  const chain = [leaf];
  for (let i = 0; i < 9; i++) {
    chain.unshift(await folder(chain[0], ["a"], size));
    size += chain[0].bytes.length;
  }
  assert.equal(inspect(...chain.slice(1)).directories, 8);
  assert.throws(() => inspect(...chain));
});
test("every split and bytewise input preserve independent verification and exact counters", async () => {
  const { cid, blocks, bytes } = await fixedGraph(true);
  const car = archive(blocks.at(-1), blocks.slice().reverse());
  const limits = { archiveBytes: 563, encodedBytes: 317, blocks: 5 };
  for (let i = 1; i < car.length; i++) {
    const parser = createArchiveCheck(cid, limits, undefined, blocks);
    parser.push(car.subarray(0, i));
    parser.push(car.subarray(i));
    assert.deepEqual(parser.finish(), bytes);
    assert.throws(() => parser.finish());
  }
  const stream = Readable.from(Array.from(car, byte => Buffer.from([byte])));
  const plan = await reviewArchiveInput(cid, stream, limits, 5000);
  assert.deepEqual(plan.summary, inspectArchive(cid, car));
  assert.deepEqual(plan.usage, { received: 563, admitted: 563, encoded: 317, blocks: 5, largestFrame: 147 });
  assert.equal(plan.inventory, "unavailable");
  assert.equal(plan.networkBytes, null);
  assert.equal(plan.repositoryDeltaBytes, null);
  assert.equal(plan.writeAuthorized, false);
});

test("limits can only tighten, rejected input is charged and failure is terminal", async () => {
  const { cid, blocks } = await fixedGraph(true);
  const car = archive(blocks.at(-1), blocks);
  for (const options of [{ blocks: 65 }, { blocks: 0 }, { encodedBytes: 262145 },
    { blocks: 1.1 }, { archiveBytes: 270337 }, { archiveBytes: "1" }, { unknown: 2 }]) {
    assert.throws(() => archiveBudget(options));
  }
  for (const limits of [{ archiveBytes: 562 }, { encodedBytes: 316 }, { blocks: 4 }]) {
    const parser = createArchiveCheck(cid, limits);
    assert.throws(() => parser.push(car));
    assert.equal(parser.usage().received, 563);
    assert.ok(parser.usage().admitted < 563);
    assert.throws(() => parser.push(car));
    assert.throws(() => parser.finish());
  }
  const unfinished = createArchiveCheck(cid);
  unfinished.push(Buffer.concat([car, Buffer.from([128])]));
  assert.throws(() => unfinished.finish());
  const bomb = createArchiveCheck(cid);
  assert.throws(() => bomb.push(Buffer.from([255, 255, 255])));
  assert.equal(bomb.usage().largestFrame, 0);
});

test("operator review accepts independent CIDv0 and unnamed UnixFS file links without broadening writes", async () => {
  const { base58btc } = await import("multiformats/bases/base58");
  const leaf = await part(Buffer.from("hello"));
  const link = Buffer.from([18, 40, 10, 36, ...leaf.cid.bytes, 24, 5]);
  const file = await part(Buffer.concat([link, Buffer.from([10, 6, 8, 2, 24, 5, 32, 5])]), 112);
  const car = archive(file, [file, leaf]);
  const preferences = { archiveBytes: car.length, encodedBytes: file.bytes.length + 5,
    blocks: 2, verificationBytes: car.length * 3, milliseconds: 2000 };
  const read = (root, input, changes) => reviewPreservationInput(root, Readable.from([input]), { ...preferences, ...changes });
  const review = await read(file.cid.toString(base58btc), car);
  assert.equal(review.summary.cid, file.cid.toString());
  assert.equal(review.summary.logicalBytes, 5);
  assert.equal(review.writeAuthorized, false);
  assert.equal(review.exceedsVerificationBudget, false);
  assert.equal(review.networkBytes, null);
  assert.throws(() => inspectArchive(file.cid.toString(), car));
  const directory = await part(Buffer.concat([link, Buffer.from([10, 2, 8, 1])]), 112);
  await assert.rejects(read(directory.cid.toString(), archive(directory, [directory, leaf])));
  const old = directory.cid.toV0();
  const empty = await part(Buffer.from([10, 2, 8, 1]), 112);
  const v0 = empty.cid.toV0();
  const v0Car = Buffer.concat([Buffer.from("38a265726f6f747381d82a582300", "hex"), v0.bytes,
    Buffer.from("6776657273696f6e01", "hex"), length(38), v0.bytes, empty.bytes]);
  assert.equal((await read(v0.toString(), v0Car)).summary.directories, 1);
  await assert.rejects(read(old.toString(), v0Car));
  for (const key of ["archiveBytes", "encodedBytes", "blocks"]) {
    await assert.rejects(read(file.cid.toString(), car, { [key]: preferences[key] - 1 }));
  }
  const over = await read(file.cid.toString(), car, { verificationBytes: preferences.verificationBytes - 1 });
  assert.equal(over.exceedsVerificationBudget, true);
  assert.equal(over.writeAuthorized, false);
  for (const change of [{ wallet: 1 }, { blocks: 564 }, { encodedBytes: 0 }, { milliseconds: 30001 }]) {
    assert.throws(() => reviewPreferences({ ...preferences, ...change }));
  }
  assert.throws(() => reviewPreferences({}));
  const hidden = Object.defineProperty({ ...preferences }, "blocks", { enumerable: false });
  assert.throws(() => reviewPreferences(hidden));
});

test("Kubo response review checks HTTP completion, late errors and independent CAR completeness", async () => {
  const graph = await nestedGraph();
  const car = archive(graph.blocks.at(-1), graph.blocks.slice().reverse());
  const limits = { archiveBytes: car.length, encodedBytes: 6258, blocks: 8,
    verificationBytes: 3 * car.length, milliseconds: 2000 };
  const read = async (bytes, fields = {}, changes = {}) => {
    const response = Object.assign(Readable.from([bytes]), { statusCode: 200, headers: {}, trailers: {},
      complete: true }, fields);
    const result = await reviewKuboResponse(graph.cid, response, { ...limits, ...changes }, new AbortController().signal);
    assert.equal(response.destroyed, true);
    assert.equal(result.writeAuthorized, false);
    for (const key of ["networkBytes", "repositoryDeltaBytes", "cached"]) assert.equal(result[key], null);
    return result;
  };
  const result = await read(car, { headers: { "content-length": String(car.length) } });
  assert.equal(result.status, "verified-content");
  assert.equal(result.verifiedBytes, 6258);
  assert.equal(result.usage.admitted, 6621);
  assert.equal(result.reason, null);
  for (const [fields, reason] of [[{ statusCode: 503 }, "busy"], [{ statusCode: 403 }, "unavailable"],
    [{ trailers: { "x-stream-error": "private" } }, "incomplete"], [{ complete: false }, "incomplete"],
    [{ headers: { "content-length": "6622" } }, "resource-limit"]]) {
    const rejected = await read(car, fields);
    assert.equal(rejected.reason, reason);
    assert.equal(rejected.verifiedBytes, 0);
  }
  for (const fields of [{ statusCode: 404 }, { complete: false }, { aborted: true },
    { headers: { "content-encoding": "gzip" } }, { headers: { location: "/" } },
    { headers: { "transfer-encoding": "gzip, chunked" } }, { trailers: { "content-range": "bytes 0-1/2" } },
    { headers: { "transfer-encoding": "chunked", "content-length": String(car.length) } },
    { headers: { "content-length": "30" } }, { headers: { "x-stream-error": "" } },
    { trailers: { "x-stream-error": "sensitive detail" } }]) {
    const failure = await read(car, fields);
    assert.equal(failure.status, "rejected");
    assert.equal(failure.summary, null);
    assert.equal(failure.verifiedBytes, 0);
    assert.ok(!JSON.stringify(failure).includes("sensitive"));
  }
  for (const length of [204, 543, car.length - 1]) {
    const truncated = await read(car.subarray(0, length));
    assert.equal(truncated.usage.received, length);
    assert.equal(truncated.verifiedBytes, 0);
  }
  const over = await read(car, {}, { verificationBytes: 3 * car.length - 1 });
  assert.equal(over.status, "rejected");
  assert.equal(over.usage.received, car.length);
  assert.equal(over.reason, "resource-limit");
  assert.equal(over.usage.admitted, 0);
});

test("shared-reader compatibility with a non-fixture CIDv0 directory and CIDv1 raw child", async () => {
  const child = await part(Buffer.from("untrusted bytes"));
  const root = await folder(child, ["index.html"]);
  const cid = root.cid.toV0();
  const sections = [Buffer.from("38a265726f6f747381d82a582300", "hex"), cid.bytes,
    Buffer.from("6776657273696f6e01", "hex"), length(36 + child.bytes.length), child.cid.bytes, child.bytes,
    length(34 + root.bytes.length), cid.bytes, root.bytes];
  const car = Buffer.concat(sections);
  const inspect = (id, parts) => reviewKuboResponse(id, Object.assign(Readable.from(parts), {
    statusCode: 200, complete: true, headers: { "content-length": String(car.length) }, trailers: {}
  }), { archiveBytes: car.length, encodedBytes: root.bytes.length + child.bytes.length, blocks: 2,
    verificationBytes: car.length * 3, milliseconds: 2000 }, new AbortController().signal);
  const result = await inspect(cid.toString(), sections);
  assert.equal(result.status, "verified-content");
  assert.equal(result.summary.directories, 1);
  assert.equal(result.summary.files, 1);
  assert.equal(result.writeAuthorized, false);
  // The resource-bound host must request this exact root, retain a single
  // lease and distinguish verified content from a recursive pin.
  const ID = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const session = new AbortController();
  const host = contentReview({ expectedNode: createHash("sha256").update(ID).digest(), signal: session.signal,
    preferences: { archiveBytes: car.length, encodedBytes: root.bytes.length + child.bytes.length,
      blocks: 2, verificationBytes: car.length * 3, milliseconds: 2000 } });
  let epoch = 1, sends = 0, identities = 0;
  const source = {
    epoch: () => epoch,
    identity() { identities++; return { ID, version: "0.43.1" }; },
    openExport(requested, cap) {
      sends++;
      assert.equal(requested, cid.toString());
      assert.equal(cap, car.length);
      return Object.assign(Readable.from(sections), {
        statusCode: 200, complete: true, headers: {}, trailers: {}
      });
    }
  };
  const request = adapter => host.requestReview(cid.toString(), adapter, session.signal);
  await assert.rejects(request({ ...source, epoch: () => undefined }), { code: "unavailable" });
  assert.equal(sends, 0);
  assert.equal(identities, 0);
  const checked = await request(source);
  assert.equal(checked.status, "verified-content");
  assert.equal(checked.writeAuthorized, false);
  assert.equal(checked.usage.received, car.length);
  assert.equal(checked.usage.admitted, car.length);
  assert.equal(checked.verifiedBytes, root.bytes.length + child.bytes.length);
  assert.equal(checked.cached, null);
  assert.equal(identities, 2);
  assert.equal(sends, 1);
  await assert.rejects(request({ ...source, identity() { epoch++; return { ID, version: "0.43.1" }; } }), { code: "unavailable" });
  for (const version of [undefined, "0.43.0"]) {
    await assert.rejects(request({ ...source, identity: () => ({ ID, version }) }), { code: "unavailable" });
  }
  assert.equal(sends, 1);
  const started = Promise.withResolvers(), waiting = Promise.withResolvers();
  const late = request({ ...source, openExport() { started.resolve(); return waiting.promise; } });
  await started.promise;
  await assert.rejects(request(source), { code: "busy" });
  session.abort();
  await assert.rejects(late, { code: "cancelled" });
  const discarded = new PassThrough();
  waiting.resolve(discarded);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(discarded.destroyed, true);
  assert.equal(sends, 1);
  assert.equal((await inspect(root.cid.toString(), sections)).verifiedBytes, 0);
  car[car.length - 1] ^= 1;
  assert.equal((await inspect(cid.toString(), [car])).verifiedBytes, 0);
});

test("preservation planning checks retained history and both pin types around a bounded cache read", async () => {
  const child = await part(Buffer.from("independent cached data"));
  const root = await folder(child, ["manual.txt"]);
  const cid = root.cid.toString(), alias = root.cid.toV0().toString();
  const car = archive(root, [root, child]);
  const ID = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const expectedNode = createHash("sha256").update(ID).digest();
  const signal = new AbortController().signal;
  const preferences = { archiveBytes: car.length, encodedBytes: root.bytes.length + child.bytes.length,
    blocks: 2, verificationBytes: 3 * car.length, milliseconds: 2000 };
  const host = contentReview({ expectedNode, signal, preferences });
  const events = [];
  const state = (records = new Map()) => ({ records, head: "a".repeat(64) });
  const journal = { nodeHash: expectedNode.toString("hex"), version: "0.43.1", retained: true,
    scan() { events.push("journal"); return state(); } };
  const pins = type => Buffer.from(JSON.stringify({ Keys: type ? { [alias]: { Type: type } } : {} }));
  const response = bytes => Object.assign(Readable.from([bytes]), {
    statusCode: 200, complete: true, headers: { "transfer-encoding": "chunked" }, trailers: {}
  });
  const source = {
    epoch: () => 1,
    identity() { events.push("identity"); return { ID, version: "0.43.1" }; },
    recursivePins() { events.push("recursive"); return pins(); },
    directPins() { events.push("direct"); return pins(); },
    openLocalExport(requested, cap) {
      events.push("export");
      assert.equal(requested, cid);
      assert.equal(cap, car.length);
      return response(car);
    },
    openExport() { events.push("retrieval"); throw Error("Unexpected retrieval"); }
  };
  const plan = (changes, history, active = signal) =>
    host.planPreservation(cid, { ...source, ...changes }, { ...journal, ...history }, active);
  const result = await plan();
  assert.deepEqual(events, ["journal", "identity", "recursive", "direct", "export", "recursive", "direct", "identity", "journal", "identity"]);
  assert.equal(result.status, "reviewed-only");
  assert.equal(result.preservation, "unconfirmed");
  assert.equal(result.summary.cid, cid);
  assert.equal(result.summary.blocks, 2);
  assert.equal(result.summary.directories, 1);
  assert.equal(result.verificationBytes, preferences.verificationBytes);
  assert.equal(result.writeAuthorized, false);
  assert.equal(result.contributionCredit, false);
  assert.equal(result.cached, null);
  assert.equal(result.networkBytes, null);
  assert.ok(!JSON.stringify(result).includes(ID));
  events.length = 0;
  for (const history of [{ retained: false }, { nodeHash: "0".repeat(64) }, { version: "0.36.0" }]) {
    await assert.rejects(plan({}, history), { code: "unavailable" });
  }
  const prior = new Map([[alias, { unresolved: false }]]);
  const pending = new Map([[child.cid.toString(), { unresolved: true }]]);
  assert.equal((await plan({}, { scan: () => state(prior) })).reason, "previously-recorded");
  assert.equal((await plan({}, { scan: () => state(pending) })).reason, "reconciliation-required");
  const full = new Map();
  for (let i = 0; i < 16; i++) {
    const key = (await part(Buffer.from([i]))).cid.toString();
    full.set(key, { unresolved: false, intent: { cid: key } });
  }
  assert.equal((await plan({}, { scan: () => state(full) })).reason, "journal-full");
  assert.equal((await plan({}, { scan: () => state(new Map([[child.cid.toString(), { unresolved: false }]])) })).reason,
    "reconciliation-required");
  for (const records of [new Map([[alias, {}]]), new Map([[alias, { unresolved: 0 }]]),
    new Map([[alias, { unresolved: false, intent: { cid } }]]),
    new Map([...prior, [cid, { unresolved: false }]])]) {
    assert.equal((await plan({}, { scan: () => state(records) })).reason, "reconciliation-required");
  }
  assert.deepEqual(events, []);
  for (const type of ["direct", "recursive"]) {
    const blocked = await plan({ [type + "Pins"]: () => pins(type) });
    assert.equal(blocked.reason, "already-" + type);
    assert.equal(blocked.writeAuthorized, false);
  }
  await assert.rejects(plan({ directPins: () => Buffer.from("{}") }), { code: "unavailable" });
  assert.ok(!events.includes("export"));
  let changed = false, scans = 0;
  await assert.rejects(plan({ directPins() {
    const reply = pins(changed ? "direct" : null);
    changed = true;
    return reply;
  } }), { code: "unavailable" });
  await assert.rejects(plan({}, { scan: () => ++scans === 1 ? state() : state(pending) }), { code: "unavailable" });
  assert.equal(scans, 2);
  let checks = 0;
  await assert.rejects(plan({ identity() {
    return { ID: ++checks === 3 ? "changed" : ID, version: "0.43.1" };
  } }), { code: "unavailable" });
  assert.equal(checks, 3);
  await assert.rejects(plan({}, { scan: () => ({ records: new Map() }) }), { code: "unavailable" });
  const reused = state();
  await assert.rejects(plan({ openLocalExport() {
    reused.records.set(alias, { unresolved: true });
    return response(car);
  } }, { scan: () => reused }), { code: "unavailable" });
  await assert.rejects(plan({}, { scan() {
    this.retained = false;
    return state();
  } }), { code: "unavailable" });
  const partial = await plan({ openLocalExport: () => response(car.subarray(0, -1)) });
  assert.equal(partial.verifiedBytes, 0);
  assert.equal(partial.preservation, "unavailable");
  const stop = new AbortController();
  const stream = response(car);
  await assert.rejects(plan({ openLocalExport() { stop.abort(); return stream; } }, {}, stop.signal),
    { code: "cancelled" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stream.destroyed, true);
  assert.ok(!events.includes("retrieval"));
});

/* START: Synthetic host sessions with no socket, wallet extension or repository */
async function sessionFixture() {
  const child = await part(Buffer.from("untrusted file"));
  const root = await folder(child, ["sample.txt"]);
  const cid = root.cid.toString(), car = archive(root, [child, root]);
  const ID = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const expectedNode = createHash("sha256").update(ID).digest();
  const nodeHash = expectedNode.toString("hex");
  const signer = Wallet.createRandom();
  const local = new AbortController(), account = new AbortController();
  const now = 1800000000000;
  const state = { now, tick: 0, calls: [], epoch: 1, balance: 10n ** 18n,
    lease: { origin: integratedOrigin, nodeHash, epoch: 1, expiresAt: now + 600000, signal: local.signal },
    wallet: { address: signer.address, signal: account.signal }, records: new Map(),
    consent: decision => decision, cached: archive(root, [root, child]) };
  const response = data => Object.assign(Readable.from([data]), { statusCode: 200, complete: true, headers: {}, trailers: {} });
  const source = {
    epoch: () => state.epoch,
    identity: () => ({ ID, version: "0.43.1" }),
    recursivePins: () => Buffer.from('{"Keys":{}}'),
    directPins: () => Buffer.from('{"Keys":{}}'),
    openExport(target, cap) {
      state.calls.push("retrieve");
      assert.equal(target, cid);
      assert.equal(cap, car.length);
      return response(car);
    },
    openLocalExport(target, cap) {
      state.calls.push("local");
      assert.equal(target, cid);
      assert.equal(cap, car.length);
      return response(state.cached);
    }
  };
  const ethereum = { endpoint: "https://ethereum.invalid", async fetcher(url, options) {
    assert.equal(url.hostname, "ethereum.invalid");
    assert.equal(options.redirect, "error");
    const { method, params } = JSON.parse(options.body);
    state.calls.push(method);
    let result = "0x1";
    if (method !== "eth_chainId") {
      assert.equal(method, "eth_call");
      assert.equal(params[0].to, MOOP_CONFIG.tokenAddress);
      const decimals = params[0].data === "0x313ce567";
      if (!decimals) assert.equal(params[0].data, "0x70a08231" + signer.address.slice(2).toLowerCase().padStart(64, "0"));
      result = "0x" + (decimals ? 18n : state.balance).toString(16).padStart(64, "0");
    }
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  } };
  const options = { currentLease: () => state.lease, currentWallet: () => state.wallet, expectedNode, source,
    journal: { nodeHash, version: "0.43.1", retained: true, scan() {
      state.calls.push("journal");
      return { records: state.records, head: "a".repeat(64) };
    } },
    preferences: { archiveBytes: car.length, encodedBytes: root.bytes.length + child.bytes.length,
      verificationBytes: 3 * car.length, blocks: 2, milliseconds: 5000 },
    now: () => state.now, monotonic: () => state.tick, ethereum,
    confirm(prompt, signal) {
      state.calls.push("consent");
      assert.ok(Object.isFrozen(prompt) && Object.isFrozen(prompt.limits));
      assert.equal(prompt.cid, cid);
      assert.equal(prompt.nodeHash, nodeHash);
      assert.equal(prompt.writeAuthorized, false);
      return state.consent(prompt, signal);
    } };
  const host = createPreservationSession(options);
  const sign = message => signer.signTypedData(accessDomain, accessTypes, message);
  const prove = async () => host.acceptOwnership(await sign(host.issueChallenge()));
  const run = (values = {}, cancel = new AbortController().signal) =>
    host.review({ root: cid, retrieval: "cache", ...values }, cancel);
  const request = createRequest({ cid, title: "Volunteer review" }, signer.address, now / 1000);
  const volunteerRequest = JSON.stringify(makeSignedEnvelope(request,
    await signer.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request)));
  return { state, host, options, prove, sign, local, account, run, cid, root, car, volunteerRequest };
}

/* START: Integrated website and operation session */
import { linkedPage } from "./signed-session.mjs";
import { decodedArchive } from "../website/connect-actions.js";
import { reviewedIntent, reservationConflict } from "../pinning/journal.mjs";
import { desktopSource } from "../observer/operations.mjs";

test("integrated session verifies the signed viewer response and rejects altered or replayed commands", async t => {
  const example = await sessionFixture();
  const { cid, state } = example;
  const tab = await linkedPage(t, example);
  const command = { action: "viewer", root: cid };
  const body = tab.envelope({ action: "challenge", address: state.wallet.address });
  for (const headers of [{ origin: "https://pinhive.xyz" }, { host: "localhost:49768" }])
    assert.equal((await tab.post("/operation", body, headers)).code, 403);
  assert.equal((await tab.post("/operation", { ...body, command })).code, 401);
  assert.equal((await tab.post("/operation", body)).code, 200);
  assert.equal((await tab.post("/operation", body)).code, 409);
  assert.deepEqual(state.calls, []);
  const result = await tab.personal(command);
  const bytes = decodedArchive(result, cid);
  const graph = await inspectViewerBytes("ipfs://" + cid + "/sample.txt", bytes, new AbortController().signal, "car");
  assert.equal(Buffer.from(graph.path.at(-1).read()).toString(), "untrusted file");
  graph.dispose();
  bytes.fill(0);
  assert.equal(state.calls.filter(c => c === "retrieve").length, 1);
  assert.equal(state.calls.filter(c => c === "local").length, 1);
  assert.throws(() => decodedArchive(result, "wrong"));
  await assert.rejects(tab.send({ ...command, signature: "0x" + "0".repeat(130) }));
  await tab.worker.dispatch("revoke");
  await assert.rejects(tab.send({ action: "challenge", address: state.wallet.address }));
});

test("integrated session keeps normal distribution closed even with a signed page", async t => {
  const example = await sessionFixture();
  const page = await linkedPage(t, example, true);
  assert.equal(page.capabilities, undefined);
  const invalid = page.envelope({ action: "viewer", root: example.cid });
  assert.equal((await page.post("/operation", invalid)).code, 404);
  assert.deepEqual(example.state.calls, []);
});

test("integrated session fails closed on consent loss, balance changes, corrupt readback and abort", async t => {
  for (const scenario of ["deny", "balance", "corrupt", "abort", "epoch", "stale", "switch"]) {
    const f = await sessionFixture();
    const { state, options, cid } = f;
    const stop = new AbortController();
    state.consent = prompt => {
      if (scenario === "balance") state.balance = 0n;
      if (scenario === "corrupt") state.cached[0] ^= 1;
      if (scenario === "abort") stop.abort();
      if (scenario === "epoch") state.epoch++;
      if (scenario === "stale") state.now += 91000;
      if (scenario === "switch") state.wallet.address = Wallet.createRandom().address;
      return scenario === "deny" ? null : prompt;
    };
    const tab = await linkedPage(t, f);
    await assert.rejects(tab.personal({ action: "viewer", root: cid }, stop.signal));
    assert.equal(state.calls.includes("retrieve"), scenario === "corrupt");
    assert.ok(!options.writer);
  }
});

function retainedHost(f) {
  const { options, state, cid } = f;
  state.writes = 0;
  options.source.recursivePins = () => Buffer.from(JSON.stringify({ Keys: state.pinned ?
    { [cid]: { Type: "recursive" } } : {} }));
  options.journal.reserve = async intent => {
    assert.deepEqual(reviewedIntent(JSON.parse(JSON.stringify(intent)), state.lease.nodeHash, "0.43.1"), intent);
    return async guard => {
      guard();
      assert.equal(reservationConflict(state.records, cid), null);
      const entry = { intent, unresolved: true, verifiedAt: null };
      state.records.set(cid, entry);
      return async at => {
        guard();
        if (state.lostReceipt) throw Error("Interrupted");
        entry.unresolved = false;
        entry.verifiedAt = at;
      };
    };
  };
  options.writer = {
    checkCapacity: () => !state.full,
    async commit(intent, signal, guard) {
      signal.throwIfAborted();
      guard();
      assert.equal(state.records.get(cid).unresolved, true);
      state.writes++;
      state.pinned = true;
      if (state.lostAck) throw Error("Lost acknowledgment");
    },
    async drained() { state.drained = true; }
  };
}

test("integrated session shares the coordinator across personal and voluntary preservation and recovery", async t => {
  for (const scenario of ["personal", "contribute", "deny", "full", "lostAck", "lostReceipt", "lostContribution"]) {
    const f = await sessionFixture();
    retainedHost(f);
    const { state, cid, volunteerRequest } = f;
    const decisions = [];
    state[scenario] = true;
    state.consent = prompt => {
      decisions.push(prompt.operation);
      return scenario === "deny" && prompt.requiresWrite ? null : prompt;
    };
    const page = await linkedPage(t, f);
    const personal = { action: "personal", root: cid };
    const voluntary = { action: "contribute", root: cid, volunteerRequest };
    if (["deny", "full"].includes(scenario)) {
      await assert.rejects(page.personal(personal));
      assert.equal(state.writes, 0);
      assert.equal(state.records.size, 0);
      continue;
    }
    const free = scenario === "contribute" || scenario === "lostContribution";
    if (scenario === "lostContribution") state.lostReceipt = true;
    if (free) {
      await assert.rejects(page.send({ ...voluntary, volunteerRequest: "{}" }));
      assert.equal(state.calls.length, 0);
    }
    const result = await (free ? page.send(voluntary) : page.personal(personal));
    assert.deepEqual(decisions, free ? ["voluntary-review", "contribute-recursive"] : ["personal-review", "personal-recursive"]);
    assert.equal(state.calls.includes("eth_call"), !free);
    assert.equal(state.writes, 1);
    assert.ok(state.drained);
    const uncertain = !!(state.lostAck || state.lostReceipt);
    assert.equal(result.status, uncertain ? "unresolved" : "verified-recursive");
    await page.worker.dispatch("revoke");
    const reopened = await linkedPage(t, f);
    const check = reopened.send({ action: "check-contribution", root: cid, volunteerRequest });
    if (free) {
      assert.deepEqual(await check, { status: uncertain ? "observed-only" : "verified-recursive", contributionCredit: false });
      assert.equal(state.calls.includes("eth_call"), false);
    } else await assert.rejects(check);
    assert.equal((await reopened.personal(personal)).status, "blocked");
    const receipt = await reopened.personal({ action: "verify", root: cid });
    assert.equal(receipt.status, uncertain ? "observed-only" : "verified-recursive");
    assert.equal(receipt.contributionCredit, false);
    assert.equal(state.records.get(cid).unresolved, uncertain);
    assert.equal(state.writes, 1);
  }
});
import { openResourceReview } from "../observer/history.mjs";
import { checkpointBytes, checkpointCid } from "../../js/founding-checkpoint.js";
import { configuredPublisher } from "../../js/followed-feed.js";
import { FOUNDING_PUBLICATION_SOURCE } from "../../js/config.js";

test("integrated session verifies signed publication from local CAR without pinning or wallet", async t => {
  const f = await sessionFixture();
  const { options, state } = f;
  const text = new TextDecoder().decode(checkpointBytes);
  const block = { cid: CID.parse(checkpointCid), bytes: checkpointBytes };
  const car = archive(block, [block]);
  options.preferences = { archiveBytes: car.length + 20, encodedBytes: checkpointBytes.length + 10,
    blocks: 2, verificationBytes: car.length * 3, milliseconds: 5000 };
  options.publication = { publisher: configuredPublisher(FOUNDING_PUBLICATION_SOURCE).wallet, previous: null };
  const command = { action: "publication", text, cid: checkpointCid, feedId: JSON.parse(text).feedId };
  options.source.recursivePins = () => Buffer.from(JSON.stringify({
    Keys: { [checkpointCid]: { Type: "recursive" } } }));
  options.source.openLocalExport = root => {
    assert.equal(root, checkpointCid);
    state.calls.push("readback");
    return Object.assign(Readable.from([car]), { statusCode: 200, complete: true, headers: {}, trailers: {} });
  };
  const page = await linkedPage(t, f);
  await assert.rejects(page.send({ ...command, text: text + " " }));
  assert.deepEqual(state.calls, []);
  assert.equal((await page.send(command)).status, "verified-publication");
  assert.deepEqual(state.calls, ["consent", "readback"]);
});

test("integrated session accounts scoped samples, stops without a wallet and rejects stale refresh", async t => {
  const f = await sessionFixture();
  const { options, state } = f;
  const { ID } = options.source.identity();
  const calls = [];
  let incoming = 23, saved;
  Object.assign(options, desktopSource({ epoch: options.source.epoch, authorize() {}, makeReader: () => ({
    stats: { calls: 0, received: 0, sent: 0, active: 0 },
    read(key, signal, { requireScoped }) {
      signal.throwIfAborted();
      assert.equal(requireScoped, true);
      calls.push(key);
      this.stats.calls++;
      return { ID, Version: "0.43.1", TotalIn: incoming, TotalOut: 5, RateIn: 1, RateOut: 0 };
    }
  }) }));
  options.resources = await openResourceReview({ ...options, signal: f.local.signal, create: true,
    settings: { enabled: true, budgetEnabled: true, budgetBytes: "1000", billingDay: 1, alerts: true },
    storage: (_, text) => ({ text, replace(value) { saved = JSON.parse(value).state; } }) });
  const page = await linkedPage(t, f);
  assert.equal((await page.personal({ action: "traffic" })).incoming, "23");
  assert.deepEqual(calls, ["version", "identity", "traffic", "version", "identity"]);
  assert.equal(saved, undefined);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const view = await page.personal({ action: "monitor" });
  assert.deepEqual(await page.send({ action: "usage" }), view);
  assert.equal(saved.revision, 1);
  state.now += 60000;
  state.tick += 60000;
  incoming += 17;
  t.mock.timers.tick(60000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(saved.revision, 2);
  assert.equal(String((await page.send({ action: "usage" })).combined), "17");
  state.balance = 0n;
  assert.equal((await page.send({ action: "stop" })).status, "stopped");
  await assert.rejects(page.send({ action: "usage" }));
  t.mock.timers.tick(60000);
  assert.equal(calls.length, 15);
  state.now += 31000;
  state.tick += 31000;
  await page.worker.dispatch("refresh " + state.now + " 90000 0.43.1");
  await assert.rejects(page.send({ action: "challenge", address: state.wallet.address }));
});

import { EventEmitter } from "node:events";
import { desktopOperations } from "../observer/desktop-operations.mjs";

test("integrated session routes scoped Desktop exchanges and holds ambiguous pin outcomes", async t => {
  const shared = () => {};
  assert.throws(() => desktopOperations({ authorizeCache: shared, authorizeRetrieval: shared, capacity: shared }));
  for (const scenario of ["success", "wrongAck", "denied", "cancelPin", "noRoom"]) {
    const f = await sessionFixture();
    const { state, options, cid, account } = f;
    retainedHost(f);
    const paths = [], keys = [], authorized = [];
    const credential = scope => (descriptor, port, signal) => {
      signal.throwIfAborted();
      assert.equal(port, 50400);
      assert.equal(descriptor.action, scope);
      authorized.push(scope);
      if (scope === "pin") {
        assert.equal(state.records.get(cid).intent.id, descriptor.intent.id);
        if (scenario === "cancelPin") account.abort();
      }
      if (scenario === "denied") return null;
      const key = Buffer.alloc(64, 97);
      keys.push(key);
      return key;
    };
    const adapter = desktopOperations({
      capacity: () => scenario !== "noRoom",
      authorizeCache: credential("cache"), authorizePin: credential("pin"), authorizeRetrieval: credential("retrieve"),
      open({ path, method, host, port }, respond) {
        assert.deepEqual([method, host, port], ["POST", "127.0.0.1", 5001]);
        const socket = Object.assign(new EventEmitter(), { localPort: 50400, remotePort: 5001, readyState: "open",
          localAddress: host, remoteAddress: host, bytesRead: 0, bytesWritten: 0 });
        const req = new EventEmitter();
        req.socket = socket;
        req.destroy = error => { req.emit("error", error); req.emit("close"); };
        req.setHeader = name => { assert.equal(name, "Authorization"); req.headersSent = true; };
        req.end = () => {
          assert.equal(req.headersSent, true);
          paths.push(path);
          const writing = path.startsWith("/api/v0/pin/add?");
          if (writing) { state.writes++; state.pinned = true; }
          const data = writing ? Buffer.from(JSON.stringify({ Pins: [scenario === "wrongAck" ? checkpointCid : cid] })) : f.car;
          const res = Object.assign(Readable.from([data]), { socket, statusCode: 200, complete: true,
            headers: { "content-type": "application/json" }, headersDistinct: { "content-type": ["application/json"] },
            trailers: {} });
          res.once("close", () => req.emit("close"));
          respond(res);
        };
        queueMicrotask(() => { req.emit("socket", socket); socket.emit("connect"); });
        return req;
      }
    });
    const ID = options.source.identity().ID;
    const previous = options.source;
    const desktop = desktopSource({ ...adapter, epoch: previous.epoch, authorize: shared,
      makeReader: () => ({ read(name, signal, scope) {
        signal.throwIfAborted();
        assert.equal(scope.requireScoped, true);
        if (name === "roots") return JSON.parse(previous.recursivePins());
        if (name === "direct") return JSON.parse(previous.directPins());
        assert.ok(["identity", "version"].includes(name));
        return { ID, Version: "0.43.1" };
      } }) });
    Object.assign(options, desktop, { writer: adapter.writer });
    const page = await linkedPage(t, f);
    const pin = page.personal({ action: "personal", root: cid });
    if (["denied", "noRoom"].includes(scenario)) {
      await assert.rejects(pin);
      assert.equal(paths.length, 0);
      assert.equal(state.records.size, 0);
      continue;
    }
    if (scenario === "cancelPin") await assert.rejects(pin, /403/);
    else assert.equal((await pin).status, scenario === "success" ? "verified-recursive" : "unresolved");
    assert.deepEqual(authorized.slice(0, 3), ["retrieve", "cache", "pin"]);
    const cache = "/api/v0/dag/export?arg=" + cid + "&offline=true&timeout=25s";
    assert.deepEqual(paths, [cache.replace("&offline=true", ""), cache,
      ...(scenario === "cancelPin" ? [] : ["/api/v0/pin/add?arg=" + cid + "&recursive=true&progress=false&offline=true&timeout=20s"]),
      ...(scenario === "success" ? [cache] : [])]);
    assert.ok(keys.every(key => key.every(byte => byte === 0)));
    assert.equal(state.records.get(cid).unresolved, scenario !== "success");
    assert.equal(state.writes, scenario === "cancelPin" ? 0 : 1);
  }
});

import { runInNewContext } from "node:vm";
import { developmentClient } from "../website/development.mjs";

// Use the embedded client's actual WebCrypto and signed stream processing.
// Only the DOM, module attachment point and fetch transport are substituted.
test("integrated session drives the embedded status client through WebCrypto and refuses altered CAR delivery", { timeout: 5000 }, async t => {
  const f = await sessionFixture();
  const { fragment, post } = await linkedPage(t, { ...f, browser: true });
  const elements = new Map(), ready = Promise.withResolvers();
  const element = () => ({ dataset: {}, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, getClientRects: () => [],
    querySelector: element, matches: () => false, addEventListener() {}, showPopover() {}, replaceChildren() {}, append() {} });
  const document = { createElement: element, addEventListener() {}, querySelectorAll: () => [],
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); } };
  const location = { origin: integratedOrigin, pathname: "/", hash: fragment, replace(hash) { this.hash = hash; } };
  let hide, change, cleared = false;
  const context = {
    document, location, history: { replaceState() { location.hash = ""; } },
    top: {}, addEventListener(name, cb) { if (name === "pagehide") hide = cb; },
    crypto, performance, Date: class extends Date { static now() { return f.state.now; } },
    TextEncoder, TextDecoder, AbortController, AbortSignal, clearTimeout,
    setTimeout: (f, ms) => setTimeout(f, ms).unref(),
    actions: { attachOperations(capabilities, send) {
      if (!send) cleared = true;
      else ready.resolve({ capabilities, send });
    } },
    async fetch(url, { body, signal }) {
      const path = new URL(url).pathname;
      const { signature, value, code } = await post(path, JSON.parse(body), {}, signal);
      const frame = path === "/review" ? new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode(value)); }
      }) : (change && value.includes('"car"') ? value + " " : value);
      return new Response(frame, { status: code, headers: { "X-PinHive-Proof": signature } });
    }
  };
  context.self = context.top;
  const source = (await developmentClient()).toString().replace('import("./js/connect-actions.js")', "Promise.resolve(actions)");
  runInNewContext(source, context, { timeout: 1500 });
  t.after(() => hide());
  const { capabilities, send } = await ready.promise;
  assert.ok(capabilities.includes("viewer"));
  async function view() {
    const signal = new AbortController().signal;
    const { message } = await send({ action: "challenge", address: f.state.wallet.address }, signal);
    return send({ action: "viewer", root: f.cid, signature: await f.sign(message) }, signal);
  }
  const result = await view();
  assert.deepEqual(Buffer.from(decodedArchive(result, f.cid)), f.state.cached);
  change = true;
  await assert.rejects(view());
  assert.equal(cleared, true);
});

import { repositoryAdmission, openOperationalHost } from "../observer/operations.mjs";

test("integrated session requires both repository headroom and owner capacity on a stable process", async () => {
  const f = await sessionFixture();
  const { options, state } = f;
  const { ID } = options.source.identity();
  let target = 25, allow = true, change = false;
  const calls = [];
  const desktop = { epoch: options.source.epoch, authorize() {}, authorizeCache() {}, authorizeRetrieval() {},
    capacity({ RepoSize, StorageMax }) {
      calls.push("disk");
      assert.equal(RepoSize, 15);
      assert.equal(StorageMax, target);
      if (change) state.epoch++;
      return allow;
    },
    makeReader: () => ({ read(key, signal, scope) {
      signal.throwIfAborted();
      assert.equal(scope.requireScoped, true);
      calls.push(key);
      return { ID, Version: "0.43.1", RepoSize: 15, StorageMax: target };
    } }) };
  const signal = f.local.signal;
  const host = await openOperationalHost({ ...options, signal, desktop });
  assert.equal(host.writer, undefined);
  assert.equal(host.source.openExport instanceof Function, true);
  await assert.rejects(openOperationalHost({ ...options, signal, desktop: { ...desktop, authorizePin() {} } }),
    /Missing retained/);
  const admit = repositoryAdmission(desktop, options.expectedNode, desktop.capacity);
  const request = { action: "retrieve", cid: f.cid, bytes: 10 };
  assert.equal(await admit(request, signal), true);
  assert.deepEqual(calls, ["version", "identity", "repository", "version", "identity", "disk"]);
  allow = false;
  assert.equal(await admit(request, signal), false);
  allow = change = true;
  assert.equal(await admit(request, signal), false);
  target--;
  await assert.rejects(admit(request, signal), /headroom/);
  f.local.abort();
  await assert.rejects(admit(request, signal));
});

import { nativeDesktop, nativeEthereum, ownerPipe } from "../observer/windows-host.mjs";
import { reader as desktopReader, observerPaths } from "../observer/read.mjs";

// Exercise the same owner binding, frame parser, scoped callbacks, journal and
// HTTP signature checks. Only the external Windows and socket ends are synthetic.
async function windowsFixture(publication = false) {
  const f = await sessionFixture();
  if (publication) {
    const block = { cid: CID.parse(checkpointCid), bytes: checkpointBytes };
    f.cid = checkpointCid;
    f.car = archive(block, [block]);
    f.state.pinned = true;
  }
  const { state, cid, options } = f;
  const paths = [], saved = {}, calls = [];
  const hash = text => createHash("sha256").update(text).digest("hex");
  const ID = options.source.identity().ID;
  state.writes = 0;
  let upload = "", scope;
  state.consent = prompt => (scope = prompt);
  f.windows = { saved, calls, paths,
    exchange([type, id, action, op, arg, target, intent], dispatch) {
      if (type === "release") { scope = null; return; }
      if (type === "abandon") { upload = ""; return; }
      assert.ok(scope);
      if (type === "data") { upload += action; return; }
      const reply = value => void dispatch("reply " + id + " " + value);
      calls.push([action, op]);
      let result;
      if (action === "socket") {
        assert.equal(arg, "50400");
        if (["cache", "retrieve", "pin"].includes(op)) assert.equal(target, cid);
        if (op === "pin") {
          assert.equal(scope.requiresWrite, true);
          assert.equal(JSON.parse(saved.journal).id, intent);
        }
        return reply("key|" + "a".repeat(64));
      }
      if (action === "ethereum") {
        if (state.onChain) return state.onChain(reply);
        if (!["chain", "decimals"].includes(op)) assert.equal(op, state.wallet.address.slice(2).toLowerCase());
        result = JSON.stringify({ jsonrpc: "2.0", id: 1, result: op === "chain" ? "0x1" :
          "0x" + (op === "decimals" ? 18n : state.hostBalance ?? state.balance).toString(16).padStart(64,"0") });
      } else if (action === "load") result = saved[op] ?? "";
      else if (action === "save") {
        assert.equal(hash(saved[op] ?? ""), arg);
        const data = Buffer.from(upload, "base64").toString();
        upload = "";
        if (op === "journal" && saved.journal && state.interrupt) return reply("deny");
        result = hash(saved[op] = data);
      } else {
        assert.equal(action, "capacity");
        if (state.full) return reply("deny");
        result = "allowed";
      }
      const data = Buffer.from(result).toString("base64");
      for (let i = 0; i < data.length; i += 6144) reply("part " + data.slice(i, i + 6144));
      reply("done");
    },
    desktop(request, epoch) {
      return { ...nativeDesktop(request, epoch), makeReader: authorize => desktopReader(authorize, open), open };
      function open({ path, method, host, port, family, agent }, respond) {
        assert.deepEqual([method, host, port, family, agent], ["POST", "127.0.0.1", 5001, 4, false]);
        const key = Object.keys(observerPaths).find(name => observerPaths[name] === path);
        const socket = Object.assign(new EventEmitter(), { localPort: 50400, remotePort: 5001, readyState: "open",
          localAddress: host, remoteAddress: host, bytesRead: 0, bytesWritten: 0 });
        const req = new EventEmitter();
        req.socket = socket;
        req.destroy = error => { req.emit("error", error); req.emit("close"); };
        req.setHeader = (name, proof) => {
          assert.equal(name, "Authorization");
          assert.equal(proof, "Bearer " + "a".repeat(64));
          req.headersSent = true;
        };
        req.end = () => {
          assert.equal(req.headersSent, true);
          if (!key) paths.push(path);
          const writing = path.startsWith("/api/v0/pin/add?");
          const requested = key ?? (writing ? "pin" : path.includes("&offline=true") ? "cache" : "retrieve");
          assert.deepEqual(calls.at(-1), ["socket", requested]);
          if (writing) { state.writes++; state.pinned = true; }
          const result = key === "roots" || key === "direct" ?
            { Keys: key === "roots" && state.pinned ? { [cid]: { Type: "recursive" } } : {} } :
            { ID, Version: "0.43.1", RepoSize: 100, StorageMax: 1e9,
              TotalIn: 123, TotalOut: 3, RateIn: 1, RateOut: 0 };
          const data = key || writing ? Buffer.from(JSON.stringify(writing ? { Pins: [cid] } : result)) : f.car;
          const res = Object.assign(Readable.from([data]), { socket, statusCode: 200, complete: true,
            headers: { "content-type": "application/json" }, headersDistinct: { "content-type": ["application/json"] },
            trailers: {} });
          res.once("close", () => req.emit("close"));
          respond(res);
        };
        queueMicrotask(() => { req.emit("socket", socket); socket.emit("connect"); });
        return req;
      }
    }
  };
  return f;
}

test("Windows owner pipe checks the pinned publication through cache-only Desktop readback", async t => {
  const f = await windowsFixture(true);
  const page = await linkedPage(t, f);
  const text = new TextDecoder().decode(checkpointBytes);
  const command = { action: "publication", text, cid: checkpointCid, feedId: JSON.parse(text).feedId };
  await assert.rejects(page.send({ ...command, text: text + " " }));
  assert.equal(f.windows.calls.length, 0);
  assert.equal((await page.send(command)).status, "verified-publication");
  assert.deepEqual(f.windows.paths, ["/api/v0/dag/export?arg=" + checkpointCid + "&offline=true&timeout=25s"]);
  assert.equal(f.windows.calls.some(([action]) => action === "ethereum"), false);
});

test("Windows owner pipe handles cancellation, late responses and rejects arbitrary chain requests", async () => {
  const cancel = new AbortController();
  const sent = [];
  const pipe = ownerPipe((...p) => sent.push(p), new AbortController().signal);
  const first = pipe.request("load", ["journal"], cancel.signal);
  cancel.abort();
  await assert.rejects(first);
  assert.equal(sent[1][0], "abandon");
  const next = pipe.request("load", ["journal"]);
  pipe.accept("reply " + sent[0][1] + " deny");
  pipe.accept("reply " + sent[2][1] + " done");
  assert.equal(await next, "");
  let count = 0;
  const eth = nativeEthereum(() => count++);
  await assert.rejects(eth.fetcher(new URL(eth.endpoint), { method: "POST", redirect: "error",
    body: JSON.stringify({ method: "eth_sendTransaction", params: [] }) }));
  assert.equal(count, 0);
});

test("Windows owner pipe drives viewer, balance loss, physical admission and retained monitoring", async t => {
  const f = await windowsFixture();
  const page = await linkedPage(t, f);
  const request = { action: "viewer", root: f.cid };
  assert.deepEqual(Buffer.from((await page.personal(request)).car, "base64"), f.car);
  f.state.full = true;
  await assert.rejects(page.personal(request));
  f.state.full = false;
  f.state.hostBalance = 0n;
  const before = f.windows.calls.length;
  await assert.rejects(page.personal(request));
  assert.ok(f.windows.calls.length > before);
  f.state.hostBalance = undefined;
  assert.equal(f.windows.paths.length, 2);
  f.state.balance = 10n ** 18n;
  const sample = await page.personal({ action: "monitor" });
  assert.deepEqual(await page.send({ action: "usage" }), sample);
  assert.equal(JSON.parse(f.windows.saved.traffic).state.revision, 1);
  await page.send({ action: "stop" });
  await page.worker.dispatch("revoke");
  const reopened = await linkedPage(t, f);
  await reopened.personal({ action: "monitor" });
  assert.equal(JSON.parse(f.windows.saved.traffic).state.revision, 2);
  await reopened.send({ action: "stop" });
  assert.equal(f.state.writes, 0);
});

test("Windows owner pipe persists a single intent across restart and reconciles interrupted receipt", async t => {
  for (const action of ["personal", "contribute"]) {
    const f = await windowsFixture();
    f.state.interrupt = action === "contribute";
    const page = await linkedPage(t, f);
    const write = action === "personal" ? page.personal({ action, root: f.cid }) :
      page.send({ action, root: f.cid, volunteerRequest: f.volunteerRequest });
    assert.equal((await write).status, f.state.interrupt ? "unresolved" : "verified-recursive");
    assert.equal(f.windows.saved.journal.trim().split("\n").length, f.state.interrupt ? 1 : 2);
    await page.worker.dispatch("revoke");
    const again = await linkedPage(t, f);
    if (action === "contribute") {
      const checked = await again.send({ action: "check-contribution", root: f.cid, volunteerRequest: f.volunteerRequest });
      assert.equal(checked.status, "observed-only");
      assert.equal(f.windows.calls.some(([action]) => action === "ethereum"), false);
    } else {
      assert.equal((await again.personal({ action: "verify", root: f.cid })).status, "verified-recursive");
      assert.notEqual((await again.personal({ action, root: f.cid })).status, "verified-recursive");
    }
    assert.equal(f.state.writes, 1);
    f.windows.saved.journal += "{}\n";
    await assert.rejects(again.personal({ action: "verify", root: f.cid }));
  }
});

test("Windows owner pipe releases cancelled eligibility checks and ignores late owner replies", { timeout: 5000 }, async t => {
  const f = await windowsFixture();
  const page = await linkedPage(t, f);
  const cancel = new AbortController();
  const request = { action: "viewer", root: f.cid };
  let late;
  f.state.onChain = reply => {
    late = reply;
    setImmediate(() => cancel.abort());
  };
  await assert.rejects(page.personal(request, cancel.signal));
  assert.equal(f.windows.paths.length, 0);
  assert.equal(typeof late, "function");
  f.state.onChain = null;
  late("deny");
  assert.equal((await page.personal(request)).cid, f.cid);
});

test("Windows owner pipe omits missing grants and permits contributions without any Ethereum endpoint", async t => {
  for (const grants of ["cache local", "retrieve chain", "write local"]) {
    const f = await windowsFixture();
    f.windows.grants = grants;
    const page = await linkedPage(t, f);
    assert.equal(page.capabilities.includes("viewer"), grants === "retrieve chain");
    assert.ok(!page.capabilities.includes("personal"));
    assert.ok(page.capabilities.includes("check-contribution"));
    assert.equal(page.capabilities.includes("contribute"), grants === "write local");
    const command = { action: "contribute", root: f.cid, volunteerRequest: f.volunteerRequest };
    if (grants === "write local") assert.equal((await page.send(command)).status, "verified-recursive");
    else await assert.rejects(page.send(command));
    assert.equal(f.windows.calls.some(([action]) => action === "ethereum"), false);
    assert.equal(f.state.writes, grants === "write local" ? 1 : 0);
  }
});

/* END: Integrated website and operation session */

test("host review verifies one retained contribution without credit or silent retrieval", async () => {
  for (const change of ["none", "pending", "bytes", "changed"]) {
    const { options, state, cid, root, host, prove } = await sessionFixture();
    const intent = { operation: "pin-recursive", id: "a".repeat(64), nodeHash: state.lease.nodeHash,
      cid, bytes: options.preferences.encodedBytes + Number(change === "bytes"),
      issued: state.now - 5000, expires: state.now + 25000 };
    state.records.set(cid, { intent, unresolved: change === "pending", verifiedAt: change === "pending" ? null : state.now });
    options.source.recursivePins = () => {
      if (change === "changed") intent.bytes++;
      return Buffer.from(JSON.stringify({ Keys: { [root.cid.toV0()]: { Type: "recursive" } } }));
    };
    state.consent = prompt => {
      assert.equal(prompt.operation, "verify-record");
      return prompt;
    };
    await prove();
    const read = host.verifyRecord({ root: cid, retrieval: "cache" }, new AbortController().signal);
    if (change === "bytes" || change === "changed") await assert.rejects(read);
    else {
      const result = await read;
      assert.equal(result.coverage.verifiedEncodedBytes, change === "pending" ? null : intent.bytes);
      assert.equal(result.reconciliationRequired, change === "pending");
      assert.equal(result.contributionCredit || result.writeAuthorized, false);
      assert.equal(state.calls.includes("retrieve"), false);
    }
  }
});

test("host review limits personal traffic to one locally confirmed and scoped sample", async () => {
  for (const change of ["none", "lease", "balance", "denied"]) {
    const { options, state, sign, local } = await sessionFixture();
    const calls = [], stats = { calls: 0, sent: 0, received: 0, active: 0 };
    options.trafficReader = () => ({ stats, read(name, signal, config) {
      assert.equal(config.requireScoped, true);
      calls.push(name);
      if (++stats.calls === 3) {
        if (change === "lease") local.abort();
        if (change === "balance") state.balance = 0n;
      }
      return { Version: "0.43.1", ID: options.source.identity().ID, TotalIn: 23, TotalOut: 5, RateIn: 1, RateOut: 0 };
    } });
    options.confirm = prompt => {
      assert.equal(prompt.operation, "traffic-sample");
      return change === "denied" ? null : prompt;
    };
    const host = createPreservationSession(options);
    const sample = () => host.sampleTraffic(new AbortController().signal);
    await assert.rejects(sample());
    host.acceptOwnership(await sign(host.issueChallenge()));
    if (change === "none") {
      const result = await sample();
      assert.equal(result.incoming, "23");
      assert.equal(result.monitoringStarted || result.writeAuthorized, false);
      assert.equal(result.currentUsageBytes, null);
      assert.deepEqual(calls, ["version", "identity", "traffic", "version", "identity"]);
    } else await assert.rejects(sample());
    if (change === "lease") assert.equal(calls.length, 3);
    if (change === "denied") assert.equal(calls.length, 0);
  }
});

test("host review scopes cache viewing to a separate personal prompt and never retrieves or pins", async () => {
  const { host, state, cid, volunteerRequest, prove } = await sessionFixture();
  const signal = new AbortController().signal;
  const view = values => host.viewCache({ root: cid, retrieval: "cache", ...values }, signal);
  await assert.rejects(view());
  await prove();
  await assert.rejects(view({ volunteerRequest }));
  await assert.rejects(view({ retrieval: "retrieve" }));
  assert.deepEqual(state.calls, []);
  state.consent = prompt => {
    assert.equal(prompt.operation, "view-cache");
    assert.equal(prompt.retrieval, "cache");
    return prompt;
  };
  const result = await view();
  assert.equal(result.writeAuthorized, false);
  assert.equal(result.contributionCredit, false);
  assert.deepEqual(result.bytes, state.cached);
  const tree = await inspectViewerBytes(result.cid, result.bytes, signal);
  tree.dispose();
  assert.deepEqual(state.calls.filter(item => !item.startsWith("eth_")), ["consent", "local"]);
  state.cached = Buffer.alloc(0);
  await assert.rejects(view());
  assert.equal(state.calls.includes("retrieve"), false);
});

test("viewer capture stops reading an excessive block stream before the body ends", async () => {
  const blocks = await Promise.all(Array.from({ length: 257 }, (_, i) => part(Buffer.from("file" + i))));
  const input = archive(blocks[0], blocks);
  let reachedTail = false;
  const response = Object.assign(Readable.from((async function* () {
    yield input;
    yield Buffer.from([0]);
    reachedTail = true;
    yield Buffer.from([0]);
  })(), { highWaterMark: 1 }), { statusCode: 200, headers: {}, trailers: {}, complete: true });
  await assert.rejects(captureViewerResponse(blocks[0].cid.toString(), response, {
    archiveBytes: 30000, encodedBytes: 25000, blocks: 512, verificationBytes: 90000, milliseconds: 2000
  }, new AbortController().signal));
  assert.ok(response.destroyed);
  assert.equal(reachedTail, false);
});

test("host review requires distinct retrieval consent and fresh verified cache bytes for the viewer", async () => {
  for (const scenario of ["success", "deny", "corrupt", "cancel", "balance", "epoch", "reuse"]) {
    const { host, state, options, cid, prove, volunteerRequest } = await sessionFixture();
    const controller = new AbortController();
    const read = changes => host.reviewViewerRetrieval({ root: cid, retrieval: "retrieve", ...changes }, controller.signal);
    await assert.rejects(read());
    await prove();
    await assert.rejects(read({ retrieval: "cache" }));
    await assert.rejects(read({ volunteerRequest }));
    assert.deepEqual(state.calls, []);
    const open = options.source.openExport;
    let first;
    options.source.openExport = (...args) => {
      first = open(...args);
      if (scenario === "cancel") controller.abort();
      return first;
    };
    state.consent = prompt => {
      assert.equal(prompt.operation, "view-retrieve");
      assert.equal(prompt.retrieval, "retrieve");
      return scenario === "deny" ? null : prompt;
    };
    const cached = options.source.openLocalExport;
    options.source.openLocalExport = (...args) => {
      if (scenario === "corrupt") state.cached[0] ^= 1;
      if (scenario === "balance") state.balance = 0n;
      if (scenario === "epoch") state.epoch++;
      return scenario === "reuse" ? first : cached(...args);
    };
    if (scenario === "success") {
      const result = await read();
      assert.equal(result.writeAuthorized || result.contributionCredit, false);
      assert.equal(result.retrieval, "retrieve");
      assert.deepEqual(result.bytes, state.cached);
      const view = await inspectViewerBytes("ipfs://" + cid + "/sample.txt", result.bytes, controller.signal, result.format);
      assert.equal(Buffer.from(view.path.at(-1).read()).toString(), "untrusted file");
      view.dispose();
      result.bytes.fill(0);
    } else await assert.rejects(read());
    assert.equal(state.calls.filter(action => action === "retrieve").length, scenario === "deny" ? 0 : 1);
    assert.equal(state.calls.includes("local"), !["deny", "cancel", "reuse"].includes(scenario));
    assert.equal(state.calls.includes("journal"), false);
  }
});

test("host review withholds viewer bytes on revocation, denied consent or loss of balance", async () => {
  for (const change of ["lease", "wallet", "balance", "denied", "epoch"]) {
    const { host, state, options, cid, prove, local, account } = await sessionFixture();
    await prove();
    const read = options.source.openLocalExport;
    options.source.openLocalExport = (...args) => {
      if (change === "lease") local.abort();
      if (change === "wallet") account.abort();
      if (change === "balance") state.balance = 0n;
      if (change === "epoch") state.epoch++;
      return read(...args);
    };
    if (change === "denied") state.consent = prompt => ({ ...prompt });
    await assert.rejects(host.viewCache({ root: cid, retrieval: "cache" }, new AbortController().signal));
    assert.equal(state.calls.includes("local"), change !== "denied");
    assert.equal(state.calls.includes("retrieve"), false);
  }
});

test("host review binds one ownership challenge, fresh balance and independent local consent", async () => {
  const { host, state, options, sign, prove, run } = await sessionFixture();
  await assert.rejects(run());
  assert.deepEqual(state.calls, []);
  const challenge = host.issueChallenge();
  assert.equal(challenge.origin, integratedOrigin);
  const signature = await sign(challenge);
  host.acceptOwnership(signature);
  assert.throws(() => host.acceptOwnership(signature));
  host.issueChallenge();
  assert.throws(() => host.acceptOwnership(signature));
  await assert.rejects(run());
  await prove();
  state.consent = prompt => ({ ...prompt });
  await assert.rejects(run());
  assert.deepEqual(state.calls, ["consent"]);
  await prove();
  state.consent = prompt => prompt;
  const result = await run();
  assert.equal(result.passes, 1);
  assert.equal(result.writeAuthorized || result.contributionCredit, false);
  assert.deepEqual(state.calls.slice(1), ["consent", "eth_chainId", "eth_call", "eth_call", "eth_chainId",
    "journal", "local", "journal", "eth_chainId", "eth_call", "eth_call", "eth_chainId"]);
  state.calls.length = 0;
  state.balance--;
  await assert.rejects(run());
  state.balance++;
  await assert.rejects(run());
  assert.equal(state.calls.includes("local"), false);
  state.lease.origin = "https://pinhive.xyz";
  assert.throws(() => createPreservationSession(options));
});

test("host review refuses expiry, replacement, withdrawal and concurrent or delayed consent", async () => {
  for (const change of [s => s.tick += accessLifetime, s => s.now--,
    s => s.wallet = { ...s.wallet }, s => s.lease = { ...s.lease }, s => s.epoch++]) {
    const { state, prove, run } = await sessionFixture();
    await prove();
    state.consent = prompt => { change(state); return prompt; };
    await assert.rejects(run());
    assert.deepEqual(state.calls, ["consent"]);
  }
  for (const target of ["local", "account", "cancel"]) {
    const f = await sessionFixture();
    await f.prove();
    const started = Promise.withResolvers(), finish = Promise.withResolvers();
    const cancel = new AbortController();
    f.state.consent = async prompt => { started.resolve(); await finish.promise; return prompt; };
    const waiting = f.run({}, cancel.signal);
    await started.promise;
    await assert.rejects(f.run());
    (target === "cancel" ? cancel : f[target]).abort();
    await assert.rejects(waiting, { code: "cancelled" });
    finish.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.state.calls, ["consent"]);
  }
});

test("host review stops on identity loss between reads or balance loss during review", async () => {
  for (const change of [s => s.wallet = { ...s.wallet }, s => s.lease.signal = new AbortController().signal,
    s => s.wallet.signal = new AbortController().signal, s => s.now += accessLifetime]) {
    const { state, options, prove, run } = await sessionFixture();
    const scan = options.journal.scan;
    options.journal.scan = () => { change(state); return scan(); };
    await prove();
    await assert.rejects(run({ retrieval: "retrieve" }));
    assert.equal(state.calls.includes("retrieve"), false);
  }
  const { state, options, prove, run } = await sessionFixture();
  const read = options.source.openLocalExport;
  options.source.openLocalExport = (...args) => { state.balance--; return read(...args); };
  await prove();
  await assert.rejects(run());
  assert.equal(state.calls.filter(name => name === "eth_call").length, 4);
  state.balance++;
  await assert.rejects(run());
});

test("host review revokes failed identity suppliers and withholds prior pin evidence after balance loss", async () => {
  const replacement = await sessionFixture();
  await replacement.prove();
  const original = replacement.state.wallet;
  replacement.state.wallet = undefined;
  assert.throws(() => replacement.host.issueChallenge());
  replacement.state.wallet = original;
  await assert.rejects(replacement.run());
  assert.deepEqual(replacement.state.calls, []);
  const first = await sessionFixture();
  await first.prove();
  const wallet = first.state.wallet;
  Object.defineProperty(first.state, "wallet", { configurable: true, get() { throw Error("missing"); } });
  await assert.rejects(first.run());
  Object.defineProperty(first.state, "wallet", { value: wallet });
  await assert.rejects(first.run());
  assert.deepEqual(first.state.calls, []);
  const second = await sessionFixture();
  await second.prove();
  const scan = second.options.journal.scan;
  second.state.records.set(second.cid, { unresolved: false });
  second.options.journal.scan = () => { second.state.balance--; return scan(); };
  await assert.rejects(second.run(), { code: "unavailable" });
  assert.ok(!second.state.calls.includes("local"));
  const third = await sessionFixture();
  third.local.abort();
  assert.throws(() => createPreservationSession(third.options));
});

test("host review requires two complete CAR passes after explicit retrieval and blocks prior reservations", async () => {
  const { state, run, prove, car, root } = await sessionFixture();
  await prove();
  const retrieve = () => run({ retrieval: "retrieve" });
  state.records.set(root.cid.toV0().toString(), { unresolved: false });
  assert.equal((await retrieve()).reason, "previously-recorded");
  state.records.clear();
  assert.equal(state.calls.includes("retrieve"), false);
  const result = await retrieve();
  assert.equal(result.reviewedArchiveBytes, 2 * car.length);
  assert.equal(result.passes, 2);
  assert.equal(result.preservation, "unconfirmed");
  assert.equal(result.cached, null);
  assert.equal(result.networkBytes, null);
  assert.equal(result.writeAuthorized, false);
  assert.equal(result.contributionCredit, false);
  state.cached = car.subarray(0, -1);
  await assert.rejects(retrieve(), { code: "unavailable" });
  assert.deepEqual(state.calls.filter(x => ["local", "retrieve"].includes(x)), ["retrieve", "local", "retrieve", "local"]);
});

test("host review keeps signed volunteering independent and denies mismatched or expired requests", async () => {
  const { state, run, volunteerRequest, root } = await sessionFixture();
  state.wallet = null;
  await assert.rejects(run({ volunteerRequest, root: (await part(Buffer.from("other"))).cid.toString() }));
  await assert.rejects(run({ volunteerRequest: volunteerRequest.replace("Volunteer", "Altered") }));
  assert.deepEqual(state.calls, []);
  const result = await run({ volunteerRequest });
  assert.equal(result.summary.cid, root.cid.toString());
  assert.deepEqual(state.calls, ["consent", "journal", "local", "journal"]);
  state.calls.length = 0;
  const { request } = JSON.parse(volunteerRequest);
  const signer = Wallet.createRandom();
  const short = { ...request, requester: signer.address, expiresAt: request.createdAt + 1 };
  const signed = makeSignedEnvelope(short, await signer.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, short));
  state.consent = prompt => { state.now += 1000; return prompt; };
  await assert.rejects(run({ volunteerRequest: JSON.stringify(signed) }));
  assert.deepEqual(state.calls, ["consent"]);
});
/* END: Synthetic host sessions */

test("cancelled and stalled Kubo exports close without retries or verified bytes", async () => {
  const graph = await nestedGraph();
  const car = archive(graph.blocks.at(-1), graph.blocks);
  for (const cancel of [true, false]) {
    const response = Object.assign(new PassThrough(), { statusCode: 200, headers: {}, trailers: {} });
    const controller = new AbortController();
    response.write(car.subarray(0, 204));
    const timer = setTimeout(() => controller.abort(), cancel ? 10 : 2000);
    const result = await reviewKuboResponse(graph.cid, response, {
      archiveBytes: car.length, encodedBytes: 6258, blocks: 8, verificationBytes: 3 * car.length,
      milliseconds: cancel ? 2000 : 40
    }, controller.signal);
    clearTimeout(timer);
    assert.equal(result.status, cancel ? "cancelled" : "expired");
    assert.equal(response.destroyed, true);
    assert.equal(result.usage.received, 204);
    assert.equal(result.verifiedBytes, 0);
  }
});

test("read-only review bounds non-fixture multi-block input and rejects successful-exit prefixes", async () => {
  const a = await part(Buffer.alloc(150000, 1)), b = await part(Buffer.alloc(150000, 2));
  const link = (part, name) => Buffer.from([18, 45, 10, 36, ...part.cid.bytes, 18, 1, name, 24, ...length(150000)]);
  const root = await part(Buffer.concat([link(a, 97), link(b, 98), Buffer.from([10, 2, 8, 1])]), 112);
  const bytes = archive(root, [root, a, b]);
  const review = chunks => reviewPreservationInput(root.cid.toString(), Readable.from(chunks),
    { archiveBytes: bytes.length, encodedBytes: 300000 + root.bytes.length, blocks: 3,
      verificationBytes: bytes.length * 3, milliseconds: 2000 });
  const result = await review([bytes.subarray(0, 4000), bytes.subarray(4000)]);
  assert.equal(result.summary.files, 2);
  assert.equal(result.summary.logicalBytes, 300000);
  assert.equal(result.usage.received, bytes.length);
  assert.equal(result.usage.largestFrame, 150036);
  assert.throws(() => inspectArchive(root.cid.toString(), bytes));
  for (const size of [204, 543, bytes.length - 1]) await assert.rejects(review([bytes.subarray(0, size)]));
});

test("idle pipe cancellation, timeout and partial failure cannot return a review", async () => {
  const { cid, blocks } = await fixedGraph(true);
  const car = archive(blocks.at(-1), blocks);
  const controller = new AbortController();
  const pipe = new PassThrough();
  const pending = reviewArchiveInput(cid, pipe, {}, 5000, controller.signal);
  pipe.write(car);
  controller.abort();
  await assert.rejects(pending);
  assert.ok(pipe.destroyed);
  const idle = new PassThrough();
  const keepAlive = setTimeout(() => idle.end(), 1000);
  try { await assert.rejects(reviewArchiveInput(cid, idle, {}, 20), { name: "AbortError" }); }
  finally { clearTimeout(keepAlive); }
  assert.ok(idle.destroyed);
  await assert.rejects(reviewArchiveInput(cid, Readable.from([car]), {}, 30001));
  await assert.rejects(reviewArchiveInput(cid, Readable.from([car.subarray(0, -1)]), {}, 1000));
});
test("directory review reserves all three passes, refuses a fourth and stops low budgets before setup", async () => {
  const { planDirectoryExports, withDisposable } = await import("../pinning/disposable.mjs");
  const graph = await fixedGraph(true);
  const limits = { archiveBytes: 1689, encodedBytes: 317, blocks: 5 };
  for (const preferences of [undefined, limits]) {
    const plan = planDirectoryExports(graph, preferences);
    assert.equal(plan.reserved(), 0);
    for (let i = 1; i <= 3; i++) {
      assert.equal(plan.reserve(), 563);
      assert.equal(plan.reserved(), 563 * i);
    }
    assert.throws(() => plan.reserve(), /export budget/);
  }
  for (const key of Object.keys(limits)) {
    const insufficient = { ...limits, [key]: limits[key] - 1 };
    assert.throws(() => planDirectoryExports(graph, insufficient), /directory budget/);
    await assert.rejects(withDisposable(() => assert.fail("unexpected writer"), "directory-export",
      undefined, insufficient), /directory budget/);
  }
});
test("nested directory preserves exact bytes and stays within the worker caps", async () => {
  const graph = await nestedGraph();
  const car = archive(graph.blocks.at(-1), graph.blocks.slice().reverse());
  const plan = preservationReview(graph.cid, car, []);
  assert.deepEqual(plan.summary, { cid: graph.cid, encodedBytes: 6258, logicalBytes: 5888,
    files: 3, directories: 2, blocks: 8, archiveBytes: 6621 });
  assert.deepEqual(plan.commands, { individual: 61, batched: 40 });
  assert.deepEqual(verifyExport(graph.cid, car, graph.blocks), graph.bytes);
  const { planDirectoryExports } = await import("../pinning/disposable.mjs");
  assert.throws(() => planDirectoryExports(graph, { archiveBytes: 19862 }));
  assert.equal(planDirectoryExports(graph, { archiveBytes: 19863 }).reserve(), 6621);
});

test("bounded scaling across distinct directory leaves and the exact raw maximum", async t => {
  // Fixed synthetic bytes, no CLI or disk access. Median of nine warm checks.
  const cases = [await fixedGraph(true), await nestedGraph()];
  for (const count of [9, 24, 63]) {
    const leaves = await Promise.all(Array.from({ length: count }, (_, i) => part(Buffer.alloc(4096, i))));
    const links = leaves.map(({ cid }, i) => Buffer.from([18, 45, 10, 36, ...cid.bytes,
      18, 2, ...Buffer.from(String(i).padStart(2, "0")), 24, ...length(4096)]));
    const root = await part(Buffer.concat([...links, Buffer.from([10, 2, 8, 1])]), 112);
    cases.push({ blocks: [...leaves, root], cid: root.cid.toString() });
  }
  const raw = await part(Buffer.alloc(262144));
  cases.push({ blocks: [raw], cid: raw.cid.toString() });
  for (const { cid, blocks } of cases) {
    const car = archive(blocks.at(-1), blocks);
    const expected = Buffer.concat(blocks.map(b => b.bytes));
    const plan = preservationReview(cid, car, []);
    const times = [];
    let peak = 0;
    for (let run = 0; run < 10; run++) {
      const started = performance.now();
      const parser = createArchiveCheck(cid, {}, undefined, blocks);
      for (let i = 0; i < car.length; i += 1024) parser.push(car.subarray(i, i + 1024));
      const observed = parser.finish();
      const ms = performance.now() - started;
      if (run) times.push(ms);
      assert.deepEqual(observed, expected);
      peak = parser.usage().largestFrame;
    }
    assert.equal(plan.summary.encodedBytes, expected.length);
    assert.equal(plan.exceedsExportBudget, car.length > 8192);
    assert.equal(plan.exceedsCommandBudget, blocks.length > 10);
    t.diagnostic([blocks.length, expected.length, car.length, peak, plan.commands.batched,
      times.sort((a, b) => a - b)[4].toFixed(3), process.memoryUsage.rss()].join(" "));
  }
});
test("exact CAR import profile streams 48 files without changing generic limits", async () => {
  const graph = await importGraph();
  const car = archive(graph.blocks.at(-1), graph.blocks);
  assert.deepEqual(Buffer.concat([...importSections(graph)]), car);
  assert.throws(() => inspectArchive(graph.cid, car));
  const reader = importCheck();
  for (const chunk of importSections(graph)) reader.push(chunk);
  assert.deepEqual(reader.finish(), { ...importProfile, cid: graph.cid, files: 48, directories: 1, logicalBytes: 987064 });
  const exact = importCheck(undefined, graph.blocks);
  exact.push(archive(graph.blocks.at(-1), graph.blocks.slice().reverse()));
  assert.deepEqual(exact.finish(), graph.bytes);
  const truncated = importCheck();
  truncated.push(car.subarray(0, -1));
  assert.throws(() => truncated.finish());
  const cancel = new AbortController();
  const stopped = importCheck(cancel.signal);
  stopped.push(car.subarray(0, 500000));
  cancel.abort();
  assert.throws(() => stopped.push(car.subarray(500000)), { name: "AbortError" });
  assert.throws(() => stopped.finish());
  car[130] ^= 1;
  assert.throws(() => importCheck().push(car));
});
test("metadata-only scaling reaches 4096 distinct blocks and rejects one more", async t => {
  const records = [];
  async function directory(children) {
    const links = children.map(({ cid, size }, i) => {
      const label = Buffer.from(String(i).padStart(2, "0"));
      const link = Buffer.from([10, 36, ...cid.bytes, 18, 2, ...label, 24, ...length(size)]);
      return Buffer.concat([Buffer.from([18]), length(link.length), link]);
    });
    const node = await part(Buffer.concat([...links, Buffer.from([10, 2, 8, 1])]), 112);
    node.size = node.bytes.length + children.reduce((total, child) => total + child.size, 0);
    records.push(node);
    return node;
  }
  const folders = [];
  for (let i = 0; i < 63; i++) {
    const children = [];
    for (let j = 0; j < 64; j++) {
      const bytes = Buffer.alloc(128);
      bytes.writeUInt32BE(i * 64 + j);
      const leaf = await part(bytes);
      leaf.size = bytes.length;
      records.push(leaf);
      children.push(leaf);
    }
    folders.push(await directory(children));
  }
  const root = await directory(folders);
  const car = archive(root, records);
  const id = root.cid.toString();
  assert.equal(records.length, 4096);
  assert.ok(car.length <= 1000000);
  const before = process.memoryUsage.rss(), cpu = process.cpuUsage(), started = performance.now();
  const reader = scalingCheck(id);
  let rss = before;
  for (let i = 0; i < car.length; i += 65536) {
    reader.push(car.subarray(i, i + 65536));
    rss = Math.max(rss, process.memoryUsage.rss());
  }
  const summary = reader.finish();
  t.diagnostic(JSON.stringify({ ...reader.usage(), ms: Math.round(performance.now() - started),
    cpuUs: process.cpuUsage(cpu), before, sampledRss: Math.max(rss, process.memoryUsage.rss()) }));
  assert.equal(summary.files, 4032);
  assert.equal(summary.encodedBytes, root.size);
  assert.equal(summary.blocks, 4096);
  const extra = await part(Buffer.from("extra"));
  const overflow = scalingCheck(id);
  overflow.push(car);
  assert.throws(() => overflow.push(Buffer.concat([length(41), extra.cid.bytes, extra.bytes])));
  assert.throws(() => overflow.finish());
});
test("generated website passes metadata-only validation with exact independent limits", async () => {
  const { siteGraph, tiers } = await import("../pinning/graph.mjs");
  const { siteCheck } = await import("../pinning/archive.mjs");
  const { planDirectoryExports } = await import("../pinning/disposable.mjs");
  const site = await siteGraph(10);
  const tier = tiers.find(item => item.mb === 10);
  const reader = siteCheck(site.cid);
  for (const chunk of importSections(site)) reader.push(chunk);
  const result = reader.finish();
  assert.equal(result.encodedBytes, tier.encodedBytes);
  assert.equal(result.files, 60);
  assert.equal(result.blocks, 104);
  assert.equal(reader.usage().largestFrame, 249036);
  assert.equal(planDirectoryExports(site).reserve(), tier.archiveBytes);
  assert.throws(() => siteCheck("invalid"));
  const corrupt = siteCheck(site.cid);
  assert.throws(() => {
    for (const chunk of importSections(site)) {
      if (chunk.length > 200000) chunk[1000] ^= 1;
      corrupt.push(chunk);
    }
  });
  assert.throws(() => corrupt.finish());
});
/* END: Offline CAR vectors */
