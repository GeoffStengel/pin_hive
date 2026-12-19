import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
import { stageVerifiedCar, discardStagedCar, dispatchStagedCar } from "../pinning/car.mjs";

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
  for (const bad of ["", "null", "[]", '{"Error":"stopped"}', '{"Keys":null}', '{"Keys":[]}', '{"Keys":{},"extra":1}'])
    await assert.rejects(plan({ directPins: () => Buffer.from(bad) }), { code: "unavailable" });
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
    directPins: () => Buffer.from("{}\n"),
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
import { linkedPage, retainedHost } from "./signed-session.mjs";
import { decodedArchive } from "../website/connect-actions.js";
import { reviewedIntent, reservationConflict } from "../pinning/journal.mjs";
import { protectedJournal } from "../pinning/records.mjs";
import { historicalContributions } from "../pinning/contributions.mjs";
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

test("integrated session refuses unspent signed operations across grants, expiry and revocation", async t => {
  const first = await sessionFixture(), second = await sessionFixture();
  const a = await linkedPage(t, first), b = await linkedPage(t, second);
  const challenge = { action: "challenge", address: first.state.wallet.address };
  const delayed = a.envelope(challenge);
  const fresh = b.envelope({ ...challenge, address: second.state.wallet.address });
  assert.equal((await b.post("/operation", delayed)).code, 401);
  assert.equal((await b.post("/operation", { ...delayed, id: fresh.id })).code, 401);
  await a.worker.dispatch("revoke");
  assert.equal((await a.post("/operation", delayed)).code, 401);
  assert.equal((await b.post("/operation", fresh)).code, 200);
  const expired = b.envelope(challenge);
  second.state.tick += 28800001;
  assert.equal((await b.post("/operation", expired)).code, 401);
  assert.deepEqual(first.state.calls, []);
  assert.deepEqual(second.state.calls, []);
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

test("staged CAR handles bind the complete summary, allow one dispatch and reject replay after cleanup", async () => {
  const { options, state, cid } = await sessionFixture();
  const signal = new AbortController().signal;
  const open = () => options.source.openLocalExport(cid, state.cached.length);
  let handle, received;
  const report = await stageVerifiedCar(cid, open(), options.preferences, signal, state.cached.length, h => handle = h);
  const commit = bytes => { received = bytes; };
  assert.deepEqual(Object.keys(handle), []);
  assert.throws(() => dispatchStagedCar({}, report.summary, commit));
  assert.throws(() => dispatchStagedCar(handle, { ...report.summary, blocks: 1 }, commit));
  assert.equal(received, undefined);
  dispatchStagedCar(handle, report.summary, commit);
  assert.deepEqual(received, state.cached);
  assert.throws(() => dispatchStagedCar(handle, report.summary, commit));
  discardStagedCar(handle);
  assert.ok(received.every(b => !b));
  assert.throws(() => dispatchStagedCar(handle, report.summary, commit));
  for (const data of [state.cached.subarray(0, 154), Buffer.from(state.cached)]) {
    if (data.length === state.cached.length) data[data.length - 1] ^= 1;
    const input = Object.assign(Readable.from([data]), { statusCode: 200, complete: true, headers: {}, trailers: {} });
    let retained = false;
    await assert.rejects(stageVerifiedCar(cid, input, options.preferences, signal, data.length, () => retained = true));
    assert.equal(retained, false);
  }
});

test("preservation stages a complete private copy and rejects partial, corrupt and unexpected content before commit", async t => {
  for (const scenario of ["partial", "corrupt", "other", "trailing", "swap"]) {
    const f = await sessionFixture();
    retainedHost(f);
    const { state, cid } = f;
    const page = await linkedPage(t, f);
    const send = () => page.send({ action: "contribute", root: cid, volunteerRequest: f.volunteerRequest });
    if (scenario === "swap") {
      state.expectedStaging = Buffer.from(state.cached);
      state.consent = decision => {
        if (decision.requiresWrite) state.cached.fill(0);
        return decision;
      };
      assert.equal((await send()).status, "unresolved");
      assert.equal(state.writes, 1);
      assert.ok(state.staging.every(byte => byte === 0));
      assert.equal(state.records.get(cid).unresolved, true);
      continue;
    }
    if (scenario === "partial") state.cached = state.cached.subarray(0, 154);
    if (scenario === "corrupt") state.cached[state.cached.length - 1] ^= 1;
    if (scenario === "other") state.cached = archive(await part(Buffer.from("other")), []);
    if (scenario === "trailing") state.cached = Buffer.concat([state.cached, Buffer.from([1])]);
    await assert.rejects(send());
    assert.equal(state.writes, 0);
    assert.equal(state.records.size, 0);
  }
});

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
    assert.ok(state.staging.every(byte => byte === 0));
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

function pendingRequest(path, method, headers) {
  const sent = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return Object.assign(new EventEmitter(), { path, method, getHeaders: () => ({ host: "127.0.0.1:5001", ...sent }) });
}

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
      open({ path, method, host, port, headers }, respond) {
        assert.deepEqual([method, host, port], ["POST", "127.0.0.1", 5001]);
        const socket = Object.assign(new EventEmitter(), { localPort: 50400, remotePort: 5001, readyState: "open",
          localAddress: host, remoteAddress: host, bytesRead: 0, bytesWritten: 0 });
        const req = pendingRequest(path, method, headers);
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
      ...(scenario === "cancelPin" ? [] : ["/api/v0/pin/add?arg=" + cid + "&recursive=true&progress=false&offline=true&fast-provide-root=false&fast-provide-dag=false&timeout=20s"]),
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

test("native owner admission keeps unrelated storage separate and cannot outlive cancellation or process change", async () => {
  const { options, state, cid, local } = await sessionFixture();
  const { ID } = options.source.identity();
  const calls = [];
  const desktop = { epoch: options.source.epoch, makeReader: () => ({
    read(key, signal, scope) {
      signal.throwIfAborted();
      assert.equal(scope.requireScoped, true);
      return { ID, Version: "0.43.1", RepoSize: 101, StorageMax: 100 };
    }
  }) };
  const request = { action: "retrieve", cid, bytes: 1024 };
  // The independent owner must still approve despite the informational target.
  const check = decide => repositoryAdmission(desktop, options.expectedNode, evidence => {
    assert.ok(Object.isFrozen(evidence));
    assert.deepEqual(evidence, { ...request, RepoSize: 101, StorageMax: 100 });
    calls.push(evidence.action);
    return decide();
  }, true);
  const allowed = check(() => true);
  for (const bytes of [0, -1, 0.5, NaN, "1024", Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(allowed({ ...request, bytes }, local.signal), /headroom/);
  assert.deepEqual(calls, []);
  assert.equal(await allowed(request, local.signal), true);
  for (const answer of [false, "true", 1, null])
    assert.equal(await check(() => answer)(request, local.signal), false);
  assert.equal(await check(async () => { state.epoch++; return true; })(request, local.signal), false);
  await assert.rejects(check(async () => { local.abort(); return true; })(request, local.signal), { name: "AbortError" });
  assert.equal(calls.length, 7);
});

import { nativeDesktop, nativeEthereum, ownerPipe, windowsController, preservationDesktop, protectedStorage,
  verifyOwnerPacket } from "../observer/windows-host.mjs";
import { signedRequestFingerprint } from "../../js/requests.js";
import { reader as desktopReader, identify, observerPaths, ownerReader, readDetails } from "../observer/read.mjs";

test("the packaged monitor port retains node samples without touching PinHive reservations or charging restart gaps", async () => {
  const { options, state, local } = await sessionFixture();
  const sha = value => createHash("sha256").update(value).digest("hex");
  let profile = "", unavailable = false;
  const storage = protectedStorage(async (action, [key, prior], _, text) => {
    assert.equal(key, "traffic");
    if (unavailable) throw Error("missing witness");
    if (action === "load") return profile;
    assert.equal(action, "save");
    assert.equal(prior, sha(profile));
    assert.ok(!text.includes("PH1|") && !text.includes("carDigest"));
    return sha(profile = text);
  });
  const open = () => openResourceReview({ ...options, signal: local.signal, create: true,
    settings: storage.settings, storage: storage.profile });
  const sample = incoming => ({ node: options.source.identity().ID, incoming: String(incoming),
    outgoing: "0", epoch: 100, at: state.now, readStartedAt: state.now - 5 });
  const first = await open();
  await first.observe(sample(0));
  state.now += 60000; // A wall-clock jump alone must not create usage.
  await first.observe(sample(100));
  assert.equal(first.diagnostics("5m").combined, null);
  state.tick += 60000;
  state.now += 60000;
  await first.observe(sample(100000100));
  assert.equal(first.diagnostics("5m").combined, "100000000");
  const next = await open();
  state.tick += 60000;
  state.now += 60000;
  await next.observe(sample(200000100));
  assert.equal(next.diagnostics("5m").combined, "100000000");
  unavailable = true;
  await assert.rejects(open(), /missing witness/);
});

test("native result reader keeps identity, inventory, counters and cancellation separate", async () => {
  const { options, cid } = await sessionFixture();
  const ID = options.source.identity().ID, expected = createHash("sha256").update(ID).digest();
  const replies = { version: { Version: "0.43.1" }, identity: { ID },
    roots: { Keys: { [cid]: { Type: "recursive" } } }, direct: { Keys: {} },
    repository: { RepoSize: 44202, StorageMax: 8000 } };
  for (const mode of ["identity", "counts", "list", "revoke"]) {
    const order = [], emitted = [];
    const client = ownerReader((key, seq) => {
      order.push(key);
      assert.equal(seq, order.length);
      if (mode === "revoke" && seq === 5) throw Object.assign(Error(), { code: "KUBO_DENIED" });
      const text = JSON.stringify(replies[key]);
      return "221 " + (text.length + 160) + "\n" + text;
    });
    const emit = (...row) => emitted.push(row);
    if (mode === "identity") await identify(expected, emit, client);
    else await readDetails(expected, mode === "list", emit, client);
    const sequence = ["version", "identity", "roots", "direct", "repository", "identity"];
    assert.deepEqual(order, sequence.slice(0, mode === "identity" ? 2 : mode === "revoke" ? 5 : 6));
    assert.equal(emitted.length, 1);
    if (mode === "identity") assert.equal(emitted[0][0], "identity");
    else if (mode === "revoke") assert.deepEqual(emitted[0], ["error", "access"]);
    else {
      assert.equal(emitted[0][0], "details");
      const result = JSON.parse(Buffer.from(emitted[0][2], "base64url"));
      assert.deepEqual(result.repository, { bytes: 44202, target: 8000 });
      assert.equal(result.recursive.count, 1);
      assert.deepEqual(result.recursive.cids, mode === "list" ? [cid] : null);
    }
    assert.equal(client.stats.sent, 221 * (mode === "revoke" ? 4 : order.length));
  }
  for (const match of [true, false]) {
    const scoped = ownerReader(key => "221 180\n" + JSON.stringify(replies[key]));
    const emitted = [];
    await identify(match ? expected : Buffer.alloc(32), (...row) => emitted.push(row), scoped, true);
    if (match) assert.equal(emitted[0].at(-1), ID);
    else assert.deepEqual(emitted, [["error", "mismatch"]]);
  }
  const cancel = new AbortController();
  const client = ownerReader(() => { cancel.abort(); return "221 110\n{}"; });
  await assert.rejects(client.read("version", cancel.signal));
  assert.equal(client.stats.received, 0);
});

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
  const grants = { read: "a", cache: "b", retrieve: "c", pin: "d" };
  const grant = op => (grants[op] ?? grants.read).repeat(64);
  state.consent = prompt => {
    scope = prompt;
    return !prompt.operation.endsWith("-reconcile") || state.reconcile === true;
  };
  f.windows = { saved, calls, paths,
    exchange([type, id, action, op, arg, target, intent], dispatch) {
      if (type === "release") { scope = null; return; }
      if (type === "abandon") { upload = ""; return; }
      assert.ok(scope);
      if (type === "data") { upload += action; return; }
      const reply = value => void dispatch("reply " + id + " " + value);
      calls.push([action, op]);
      let result;
      if (action === "read") {
        assert.deepEqual([arg, target, intent], ["owner", "-", "-"]);
        assert.ok(["version", "identity", "traffic"].includes(op));
        if (state.revoked === op) return reply("deny");
        const bytes = JSON.stringify({ Version: "0.43.1", ID, TotalIn: 123, TotalOut: 3, RateIn: 1, RateOut: 0 });
        result = "250 " + (bytes.length + 150) + "\n" + bytes;
      } else if (action === "socket") {
        assert.equal(arg, "50400");
        if (["cache", "retrieve", "pin"].includes(op)) assert.equal(target, cid);
        if (op === "pin") {
          assert.equal(scope.requiresWrite, true);
          assert.equal(JSON.parse(saved.journal).id, intent);
        }
        if (state.revoked === op) return reply("deny");
        state.alter?.(op, state.pending);
        result = "simulate";
      } else if (action === "ethereum") {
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
      // The historical content fixture retains its synthetic socket adapter.
      // The production pipe cannot transmit a credential in either direction.
      const simulate = async (op, port, signal, root = "-", intent = "-") => {
        assert.equal(await request("socket", [op, String(port), root, intent], signal), "simulate");
        return Buffer.from(grant(state.crossed?.[op] ?? op));
      };
      return { epoch: () => epoch, makeReader: authorize => desktopReader(authorize, open), open,
        authorize: (key, sequence, port, signal) => simulate(key, port, signal),
        authorizeCache: ({ cid }, port, signal) => simulate("cache", port, signal, cid),
        authorizeRetrieval: ({ cid }, port, signal) => simulate("retrieve", port, signal, cid),
        authorizePin: ({ intent }, port, signal) => simulate("pin", port, signal, intent.cid, intent.id),
        capacity: async ({ action, bytes }, signal) =>
          await request("capacity", [action, String(bytes)], signal) === "allowed" };
      function open({ path, method, host, port, family, agent, headers }, respond) {
        assert.deepEqual([method, host, port, family, agent], ["POST", "127.0.0.1", 5001, 4, false]);
        const key = Object.keys(observerPaths).find(name => observerPaths[name] === path);
        const socket = Object.assign(new EventEmitter(), { localPort: 50400, remotePort: 5001, readyState: "open",
          localAddress: host, remoteAddress: host, bytesRead: 0, bytesWritten: 0 });
        const req = pendingRequest(path, method, headers);
        state.pending = req;
        req.socket = socket;
        req.destroy = error => { req.emit("error", error); req.emit("close"); };
        req.setHeader = (name, proof) => {
          assert.equal(name, "Authorization");
          req.proof = proof;
          req.headersSent = true;
        };
        req.end = () => {
          assert.equal(req.headersSent, true);
          if (!key) paths.push(path);
          const writing = path.startsWith("/api/v0/pin/add?");
          const requested = key ?? (writing ? "pin" : path.includes("&offline=true") ? "cache" : "retrieve");
          assert.deepEqual(calls.at(-1), ["socket", requested]);
          if (req.proof !== "Bearer " + grant(requested)) return req.destroy(Error("Scope refused"));
          if (writing) { state.writes++; state.pinned = true; }
          if (writing && state.lostAck) return req.destroy(Error("Lost acknowledgement"));
          const result = key === "roots" || key === "direct" ?
            { Keys: key === "roots" && state.pinned ? { [cid]: { Type: "recursive" } } : {} } :
            { ID, Version: "0.43.1", RepoSize: 100, StorageMax: state.storageMax ?? 1e9,
              TotalIn: 123, TotalOut: 3, RateIn: 1, RateOut: 0 };
          const data = key || writing ? Buffer.from(JSON.stringify(writing ? { Pins: [cid] } : result)) :
            requested === "cache" ? state.cacheBytes ?? f.car : f.car;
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

function ownerVector(f, { phase = "commit", voluntary = false, reservation, transfer, decision, ...changes } = {}) {
  const { state, cid, options } = f;
  const now = state.now, node = state.lease.nodeHash, id = "1".repeat(64);
  const account = voluntary ? "-" : state.wallet.address.toLowerCase();
  const fingerprint = voluntary ? signedRequestFingerprint(JSON.parse(f.volunteerRequest)) : "-";
  const sum = inspectArchive(cid, f.car);
  const sha = b => createHash("sha256").update(b).digest("hex");
  const intent = reviewedIntent({ id, cid, issued: now, scope: "reviewed-car-v1", bytes: sum.encodedBytes,
    blocks: sum.blocks, carDigest: sha(state.cached), fingerprint: voluntary ? fingerprint : null,
    ...reservation }, node, "0.43.1");
  const historical = phase.startsWith("history-");
  const history = historical || ["commit", "confirm"].includes(phase) ? JSON.stringify(intent) + "\n" : "";
  const transferId = transfer ?? (["commit","confirm"].includes(phase) ? "6".repeat(64) : id);
  const pinned = phase === "confirm" || historical;
  const hex = value => "0x" + value.toString(16).padStart(64, "0");
  const rpc = result => JSON.stringify({ jsonrpc: "2.0", id: 1, result });
  const input = { proof: voluntary ? f.volunteerRequest : f.proof, car: phase === "prepare" ? "" : state.cached,
    version: '{"Version":"0.43.1"}', identity: JSON.stringify(options.source.identity()),
    roots: JSON.stringify({ Keys: pinned ? { [cid]: { Type: "recursive" } } : {} }), direct: '{"Keys":{}}',
    repo: '{"RepoSize":1000,"StorageMax":100000000}', history, first: voluntary ? "" : rpc("0x1"),
    precision: voluntary ? "" : rpc(hex(18)), balance: voluntary ? "" : rpc(hex(state.balance)),
    last: voluntary ? "" : rpc("0x1"), usage: phase === "prepare" ? "PH1|32|1024|0|0|0|-|0" :
      ["PH1", 32, 1024, state.cached.length, 0, 0, transferId, state.cached.length].join("|"), ...changes };
  if (historical && !changes.usage) input.usage = "PH1|32|1024|0|0|0|-|0";
  const close = phase === "history-close";
  const header = [phase, node, cid, account, fingerprint, voluntary ? "-" : "2".repeat(64), close ? "3".repeat(64) :
    (phase === "commit" || phase === "confirm") ? (decision ?? id) : transferId,
    ...(historical ? [sha(history), close ? sha(state.cached) : "-", close ? sum.encodedBytes : 8388608, 0] :
      phase.startsWith("view-") ? ["-", "-", 8388608, 0] :
      phase === "prepare" || phase === "stage" ? ["-", "-", 8388608, 0] :
      [sha(history), sha(state.cached), sum.encodedBytes, sum.blocks]), transferId].join("|");
  return Buffer.from([header, ...Object.values(input).map(b => Buffer.from(b).toString("base64")), ""].join("\n"));
}

test("independent owner verifier rechecks identity, eligibility, staged bytes, budget, durable head and pin status", async () => {
  const f = await sessionFixture();
  const message = f.host.issueChallenge("2".repeat(64));
  f.proof = JSON.stringify({ message, signature: await f.sign(message) });
  const verify = (changes, elapsed = 0) => verifyOwnerPacket(ownerVector(f, changes), f.state.now + elapsed);
  for (const voluntary of [false, true]) for (const phase of ["prepare", "stage", "commit", "confirm"]) {
    const result = await verify({ phase, voluntary });
    assert.match(result, phase === "prepare" ? /^ready \d+$/ : /^[a-f0-9]{64} 72 2 \d+$/);
    if (["commit", "confirm"].includes(phase)) assert.equal(Number(result.split(" ").at(-1)), f.state.now + 30000);
  }
  const broken = Buffer.from(f.state.cached);
  broken[broken.length - 1] ^= 1;
  const wrong = await part(Buffer.from("unapproved root"));
  for (const changes of [{ car: broken }, { car: f.state.cached.subarray(0, 154) }, { car: archive(wrong, [wrong]) },
    { car: f.car }, // Valid same DAG in a different order. The staged digest still has to match.
    { reservation: { carDigest: undefined } }, { reservation: { carDigest: "3".repeat(64) } },
    { reservation: { id: "4".repeat(64) } }, { reservation: { issued: f.state.now + 1 } },
    { history: "" }, { identity: "{}" }, { repo: '{"RepoSize":-1,"StorageMax":100}' },
    { proof: f.proof.replace(message.nonce, "0x" + "3".repeat(64)) }, { voluntary: true, proof: "{}" },
    { balance: '{"jsonrpc":"2.0","id":1,"result":"0x' + "0".repeat(64) + '"}' },
    { last: '{"jsonrpc":"2.0","id":1,"result":"0x2"}' }, { phase: "confirm", roots: '{"Keys":{}}' }])
    await assert.rejects(verify(changes));
  await assert.rejects(verify({}, 30000));
  await assert.rejects(verify({ phase: "stage" }, accessLifetime + 1));
});

test("owner refuses reuse of the retrieval decision for preservation and crossed volunteer challenges", async () => {
  const f = await sessionFixture();
  const message = f.host.issueChallenge("2".repeat(64));
  f.proof = JSON.stringify({message, signature:await f.sign(message)});
  for (const voluntary of [false, true]) for (const phase of ["commit", "confirm"]) {
    const packet = ownerVector(f, {phase, voluntary, transfer:"1".repeat(64)});
    await assert.rejects(verifyOwnerPacket(packet, f.state.now), /verification binding/);
  }
  const lines = ownerVector(f, {voluntary:true}).toString().split("\n");
  const header = lines[0].split("|");
  header[5] = "2".repeat(64);
  lines[0] = header.join("|");
  await assert.rejects(verifyOwnerPacket(Buffer.from(lines.join("\n")), f.state.now), /contribution/);
});

test("owner history binds prior intent, independent identity, authorization, cache and observation", async () => {
  for (const voluntary of [false, true]) {
    const f = await sessionFixture();
    const message = f.host.issueChallenge("2".repeat(64));
    f.proof = JSON.stringify({ message, signature: await f.sign(message) });
    const packet = (phase, changes) => ownerVector(f, { phase, voluntary, ...changes });
    const verify = (phase, changes) => verifyOwnerPacket(packet(phase, changes), f.state.now);
    assert.match(await verify("history-open", { car: "" }), /^ready /);
    for (const phase of ["history-check", "history-close"]) {
      assert.match(await verify(phase), / pending$/);
      for (const change of [{ history: "" }, { proof: "{}" }, { roots: '{"Keys":{}}' },
        { car: f.state.cached.subarray(0, 84) }, { reservation: { bytes: 1 } },
        { reservation: { fingerprint: voluntary ? null : "0x" + "1".repeat(64) } },
        { usage: "PH1|32|1024|0|0|1|" + "4".repeat(64) + "|0" }])
        await assert.rejects(verify(phase, change));
    }
    for (const [i, replacement] of [[6, "1".repeat(64)], [7, "5".repeat(64)], [8, "6".repeat(64)]]) {
      const lines = packet("history-close").toString().split("\n");
      const fields = lines[0].split("|");
      fields[i] = replacement;
      lines[0] = fields.join("|");
      await assert.rejects(verifyOwnerPacket(Buffer.from(lines.join("\n")), f.state.now));
    }
    if (!voluntary) {
      f.state.balance = 0n;
      await assert.rejects(verify("history-close"), /Eligibility/);
    }
  }
});

test("independent publication packet verifies pinned lineage, matching raw CAR and recursive listing", async () => {
  const f = await windowsFixture(true);
  const sha = b => createHash("sha256").update(b).digest("hex");
  const verify = (open, change = {}) => {
    const id = "5".repeat(64);
    const header = [open ? "publication-open" : "publication-check", f.state.lease.nodeHash, checkpointCid,
      FOUNDING_PUBLICATION_SOURCE.wallet.toLowerCase(), "-", "-", id, sha(""), "-", checkpointBytes.length,
      f.car.length, id].join("|");
    const data = { proof: checkpointBytes, car: open ? "" : f.car, version: '{"Version":"0.43.1"}',
      peer: JSON.stringify(f.options.source.identity()), roots: JSON.stringify({ Keys: { [checkpointCid]: { Type: "recursive" } } }),
      direct: '{"Keys":{}}', repo: '{"RepoSize":1024,"StorageMax":999999}', history: "", chain: "", decimals: "",
      balance: "", last: "", usage: "PH1|32|1024|0|0|0|-|0", ...change };
    return verifyOwnerPacket(Buffer.from([header, ...Object.values(data).map(v => Buffer.from(v).toString("base64")),
      ""].join("\n")), f.state.now);
  };
  assert.match(await verify(true), /^ready /);
  assert.equal((await verify(false)).split(" ")[0], sha(f.car));
  for (const change of [{ car: f.car.subarray(0, 99) }, { roots: '{"Keys":{}}' }, { proof: "{}" },
    { proof: new TextDecoder().decode(checkpointBytes) + " " }, { chain: "{}" }, { history: "prior" }])
    await assert.rejects(verify(false, change));
});

test("independent viewer verifier requires wallet evidence, complete bytes and the proper transfer record", async () => {
  const f = await sessionFixture();
  const message = f.host.issueChallenge("2".repeat(64));
  f.proof = JSON.stringify({ message, signature: await f.sign(message) });
  const check = (phase, changes) => verifyOwnerPacket(ownerVector(f, { phase, ...changes }), f.state.now);
  const usage = "PH1|32|0|0|0|0|-|0";
  for (const phase of ["view-local", "view-fetch"]) {
    assert.match(await check(phase, { car: "", usage }), /^ready /);
    await assert.rejects(check(phase, { car: "", usage, voluntary: true }));
    await assert.rejects(check(phase, { car: "", usage, first: "{}" }));
  }
  for (const phase of ["view-downloaded", "view-readback", "view-cached"]) {
    const opts = phase === "view-cached" ? { usage } : {};
    assert.match(await check(phase, opts), /^[a-f0-9]{64} /);
    await assert.rejects(check(phase, { ...opts, car: f.car.subarray(0, 31) }));
    await assert.rejects(check(phase, { ...opts, proof: "{}" }));
    if (phase !== "view-cached") await assert.rejects(check(phase, { usage }));
  }
  await assert.rejects(check("view-cached", {}));
});

test("native allowance verifier ignores unrelated repository totals and rejects missing, interrupted or crossed transfer evidence", async () => {
  const f = await sessionFixture();
  const check = changes => verifyOwnerPacket(ownerVector(f, { voluntary: true, ...changes }), f.state.now);
  assert.equal(await check({ direct: "{}\n", roots: "{}\n" }), await check({}));
  for (const direct of ["", "null", "[]", '{"Keys":[]}', '{"Error":"stopped"}', '{"Keys":{},"extra":1}'])
    await assert.rejects(check({ direct }));
  const n = f.state.cached.length;
  const id = "6".repeat(64);
  const record = ["PH1", 1, 1, n, 1048576 - n, 0, id, n];
  const usage = record.join("|");
  assert.equal(await check({ usage }), await check({ usage, repo: '{"RepoSize":999999999,"StorageMax":10}' }));
  for (const [index, value] of [[0,"PH2"],[1,0],[2,0],[3,n+1],[4,1048576],[5,1],[6,"2".repeat(64)],[7,n-1]]) {
    const row = [...record];
    row[index] = value;
    await assert.rejects(check({ usage: row.join("|") }), /Connect allowance/);
  }
  for (const usage of ["", "PH1|32|1024|0|0|8388608|" + id + "|0", "PH1|1|1|0|1048576|0|-|0",
    "PH1|1|1|00|0|0|-|0", "PH1|1|1|0|0|0|-|0|override", "PH1|1|0|0|0|0|-|0"])
    await assert.rejects(check({ phase: "prepare", usage }), /Connect allowance/);
  await assert.rejects(check({ phase: "prepare", usage, transfer:id }), /Connect allowance/);
  await assert.rejects(check({ phase: "stage", usage: "PH1|32|1024|0|0|0|-|0" }), /Connect allowance/);
});

// Exercise the literal native wire grammars in their shared regex subset.
// Windows handle, ACL, TLS and DPAPI behavior still needs the real owner.
const nativeSource = name => readFile(new URL("../native/" + name + ".cs", import.meta.url), "utf8");
function wirePattern(source, name) {
  const raw = source.split('const string ' + name + '=@"')[1].split('";')[0].replaceAll('""', '"');
  assert.ok(raw.startsWith("\\A") && raw.endsWith("\\z"));
  return new RegExp("^" + raw.slice(2, -2) + "(?![\\s\\S])");
}
test("stock storage discovery accepts the v18 wire shape but requires independent Windows evidence", async () => {
  const source = await nativeSource("StorageBinding"), hint = wirePattern(source, "Hint");
  const stat = path => JSON.stringify({ RepoSize: 7451, StorageMax: 10000000000, NumObjects: 1,
    RepoPath: path, Version: "fs-repo@18" });
  const good = stat("D:\\custom store");
  assert.match(good + "\n", hint);
  for (const bad of ["", "D:", "\\\\server\\share", "D:\\foo:stream", "D:/mixed", "D:\\bad\npath", "D:\\a\\\\b"])
    assert.doesNotMatch(stat(bad), hint);
  for (const bad of [good + good, good.replace("@18", "@17"), good.replace("{", '{"RepoPath":"x",')])
    assert.doesNotMatch(bad, hint);
  const layout = { mounts: [{ mountpoint: "/blocks", path: "blocks",
    shardFunc: "/repo/flatfs/shard/v1/next-to-last/2", type: "flatfs" },
  { mountpoint: "/", path: "datastore", type: "levelds" }], type: "mount" };
  assert.ok(source.includes(createHash("sha256").update(JSON.stringify(layout)).digest("hex")));
  for (const marker of ['"repo.lock"', '"datastore","LOCK"', "data[0].pid==pid", "==started",
    "DriveType.Fixed", "Volume(pair.Key)==pair.Value", "AvailableFreeSpace>=1073741824L+3*bytes",
    "ReparsePoint", "GetFinalPathNameByHandleW", "if(dispatch)CheckShards()", "\\.temp"])
    assert.ok(source.includes(marker), marker);
  assert.doesNotMatch(source, /RmShutdown|RmRestart|GetEnvironmentVariable|config\.json/);
});

test("owner provider grammar accepts only exact scalar results and pins both HTTPS destinations", async () => {
  const source = await nativeSource("OperationalAccess"), member = wirePattern(source, "Member");
  const amount = "0x" + "0".repeat(62) + "12";
  for (const text of ['"jsonrpc": "2.0"', '"id":1', '"result":"0x1"', '"result":"' + amount + '"'])
    assert.match(text, member);
  for (const text of ['"id":"1"', '"jsonrpc":"2x0"', '"result":"0x01"', '"error":null', '"id":1,"id":1',
    '"result":"' + amount + 'f"', '"result":null', '"result":"0x1" garbage'])
    assert.doesNotMatch(text, member);
  assert.deepEqual([...source.matchAll(/new Uri\("([^"]+)"\)/g)].map(m => m[1]),
    ["https://ethereum-rpc.publicnode.com/", "https://eth.drpc.org/"]);
  for (const guard of ["ProvidersQualified=false", "replies[0]!=replies[1]", "!seen.Add(", "fields.Length!=3",
    "request.AllowAutoRedirect=false", "request.Proxy=null", "response.ResponseUri!=rpc", "cancel.Register(request.Abort)",
    "ServicePointManager.CheckCertificateRevocationList=true", "ServicePointManager.ServerCertificateValidationCallback!=null"])
    assert.ok(source.includes(guard), guard);
  assert.doesNotMatch(source, /Setting\(|eth_send|eth_sign|personal_sign/);
});

test("first use requires absence across four trees, a fresh grant and matching sealed heads", async () => {
  const store = await nativeSource("PrivateStorage"), setup = await nativeSource("Setup");
  const blank = store.split("internal bool Blank()")[1].split("internal void Initialize()")[0];
  assert.equal(blank.match(/Absent\(/g).length, 4);
  assert.doesNotMatch(blank, /OpenFolders|Directory\.Create|Directory\.Exists/);
  assert.ok(setup.indexOf("result=await Observe(check,false,null,true)") < setup.indexOf("if(history.Blank())"));
  assert.ok(setup.includes("!ReferenceEquals(grant,ApprovedRead(result.OwnerStamp))"));
  assert.match(setup, /if\(history.Blank\(\)\)[\s\S]*await ConfirmNodeSetup\("Protected history"[\s\S]*if\(initialize\)history.Initialize\(\)/);
  const init = store.split("internal void Initialize()")[1].split("internal void Restore")[0];
  assert.match(init, /if\(!Blank\(\)\)throw[\s\S]*WriteProof\(Floor,head,false\)[\s\S]*WriteProof\(Anchor,head,false\)/);
  assert.ok(store.includes('if(parts[0]=="v2")CheckFloor(head,false)'));
  assert.ok(store.includes('Present(Floor+".pending")'));
  assert.ok(store.indexOf("CheckFloor(head,true)") < store.indexOf('CheckStream("journal",journal,true)'));
});

// Keep these checks runnable while the separate full source commitment is pending.
test("Windows content gates bind Desktop policy to both native CAR entry points", async () => {
  const source = path => readFile(new URL("../" + path, import.meta.url), "utf8");
  const matrix = await source("kubo-compatibility.json");
  const { windowsX64, versions } = JSON.parse(matrix);
  const build = await source("build.ps1");
  const read = await source("native/ReadAccess.cs");
  assert.ok(build.includes(createHash("sha256").update(matrix).digest("hex").toUpperCase()));
  assert.equal(windowsX64.operationalQualified, true);
  assert.equal(versions[windowsX64.kubo].qualification, "verified-car-v1");
  assert.equal(JSON.parse(await source("packaging/operational.json")).production, false);
  assert.ok(build.includes("ProductionApproved = $false"));
  for (const flag of ["cacheGrantEnforcesOffline", "recursivePinRespectsOffline", "ownerImportQualified", "ownerLocalExportQualified"]) {
    assert.equal(windowsX64[flag], flag==="ownerImportQualified" || flag==="ownerLocalExportQualified", flag);
    assert.ok(build.includes("'" + flag + "'"), flag);
  }
  assert.ok(build.includes("if ($desktop.$restriction -isnot [bool] -or $desktop.$restriction) { throw"));
  for (const field of ["OwnerLocalExportQualified", "OwnerImportQualified"]) {
    const key = field[0].toLowerCase() + field.slice(1);
    assert.ok(build.includes(field + " = $($desktop." + key + ".ToString().ToLowerInvariant())"));
  }
  const exporting = read.slice(read.indexOf("Task<byte[]> Export("), read.indexOf("Task Import("));
  const importing = read.slice(read.indexOf("Task Import("));
  assert.ok(exporting.includes("if(!BuildIdentity.Operational||(!BuildIdentity.OwnerLocalExportQualified&&!session.TestGrant(fingerprint,stamp,held))||"));
  assert.ok(exporting.includes('local?"&local-only=true&offline=true":""'));
  assert.match(importing, /if\(!BuildIdentity\.Operational\|\|\(\(!BuildIdentity\.OwnerLocalExportQualified\|\|!BuildIdentity\.OwnerImportQualified\)&&\s+!session\.TestGrant\(fingerprint,stamp,held\)\)\|\|guard==null\|\|[^;]*PrivateStorage\.Digest\(car\)!=digest\)throw new InvalidDataException\(\);/);
  const owner = await source("native/OperationalHost.cs"), access = await source("native/OperationalAccess.cs");
  assert.match(owner, /#if DEVELOPMENT_CANDIDATE[\s\S]*!await owner\.ConfirmReview\("Private testing"[\s\S]*!OwnerMatches\(\)\|\|stamp!=ownerStamp[\s\S]*!ReferenceEquals\(grant,owner.ApprovedRead\(stamp\)\)/);
  assert.ok(access.includes("developmentApproved&&Node==node&&stamp==owner&&ReferenceEquals(process,held)&&CanPreserve"));
  assert.ok(access.includes("if(testGrant!=null)throw new InvalidDataException();"));
  assert.ok(access.includes("developmentApproved=false;"));
  assert.ok(importing.includes('Exchange("dag/import?pin-roots=true&offline=true'));
  assert.doesNotMatch(read, /pin\/add/);
});

test("native source bounds stock consent and checks the multipart bytes and socket again before upload", async () => {
  const native = name => readFile(new URL("../native/" + name + ".cs", import.meta.url), "utf8");
  const read = await native("ReadAccess"), setup = await native("Setup"), window = await native("LocalWindow");
  const ordered = steps => {
    let at = -1;
    for (const step of steps) {
      at = read.indexOf(step, at + 1);
      assert.ok(at >= 0, step);
    }
  };
  ordered(["var promptAge=Stopwatch.StartNew()", '!await ConfirmNodeSetup("Session read access",question', "Desktop.Owner()!=stamp",
    "current!=null&&Failure!=null", "elapsed<TimeSpan.Zero", "elapsed.TotalSeconds>=90",
    "promptAge.ElapsedMilliseconds>=90000", "readAccess=stock?new ReadAccess(node,stamp)"]);
  assert.ok(setup.includes('stock?"read-declined":"access"'));
  assert.ok(window.includes('reason=="read-declined")RevokeWebsite()'));
  ordered(["car.CopyTo(body,first.Length)", "sha.ComputeHash(body,first.Length,car.Length)",
    "if(copied!=digest)throw", 'Exchange("dag/import?pin-roots=true&offline=true']);
  ordered(["!held.Matches(port)", "await stream.WriteAsync(request", "if(body!=null)", "guard();",
    "Require(fingerprint,stamp)", "Desktop.Owner()!=stamp||!held.Matches(port)||tcp.Available!=0",
    "deadline.Token.ThrowIfCancellationRequested()", "await stream.WriteAsync(body"]);
});

test("stock Desktop approval retains socket checks and isolates protected accounting from worker saves", async () => {
  const native = name => readFile(new URL("../native/" + name + ".cs", import.meta.url), "utf8");
  const read = await native("ReadAccess"), setup = await native("Setup"), store = await native("PrivateStorage");
  assert.match(setup, /prior\.Stock!=stock/);
  assert.ok(setup.includes("ApproveEnrolledRead(check,stock?check.OwnerStamp:0)"));
  assert.ok(read.includes('Stock?IntPtr.Zero:Marshal.SecureStringToGlobalAllocUnicode'));
  assert.ok(read.includes('prefix.Length+(Stock?0:68)'));
  const socketCheck = read.indexOf("!held.Matches(port)");
  assert.ok(socketCheck >= 0 && socketCheck < read.indexOf("await stream.WriteAsync(request"));
  const connection = await native("OperationalAccess");
  assert.ok(connection.includes("if(!approved.Stock&&ContentQualified)"));
  assert.ok(read.includes("BuildIdentity.Operational&&!HasScopedRead"));
  assert.doesNotMatch(read + setup + connection, /config\/replace|config\/show|CredWriteW|CredDeleteW|\/shutdown/);
  const site = await readFile(new URL("../website/site.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(site, /5001|Access-Control-Allow-Origin/);
  assert.ok(site.includes("frame-ancestors 'none'"));
  assert.ok(store.includes("if(value[0]!='{')throw") && store.includes("Envelope(a,value)"));
  assert.ok(store.includes("a.Held+=a.Reserved") && store.includes("a.Revision!=revision"));
  const broker = await native("OperationalHost");
  const steps = ["held.Store.ReserveTransfer(", "held.Export(root,false", "held.Store.FinishTransfer("];
  const offsets = steps.map(step => broker.indexOf(step));
  assert.ok(offsets.every((n, i) => n >= 0 && (!i || offsets[i - 1] < n)));
});

test("signed preservation uses owner-held imports, digest-only dispatch and no retry after uncertain acknowledgment", async t => {
  for (const scenario of ["personal", "voluntary", "lost", "corrupt", "refused", "revoked", "readback", "cancel",
    "cache", "viewer", "bad-cache", "bad-viewer", "view-denied", "lost-voluntary", "publication", "damaged-publication"]) {
    const publication = scenario.endsWith("publication");
    const voluntary = scenario.endsWith("voluntary");
    const f = await windowsFixture(publication);
    const { state, windows, options, cid } = f;
    if (!publication) {
      assert.equal(cid, "bafybeif2uc42bl4utlcqs5e7xp4fcz5aa7l5n2qiqj4jkhlnswwfn3fn7y");
      assert.equal(createHash("sha256").update(state.cached).digest("hex"),
        "ef697a04129b756c7263c97655e28ad86f6820ef31f2c7c6929a0741ccdc0493");
    }
    windows.desktop = preservationDesktop;
    if (voluntary || publication) windows.grants = "write local";
    const stop = new AbortController();
    const prior = windows.exchange;
    let evidence = "", savedProof, dispatched = 0;
    const decisions = [], modes = [], approvals = [];
    const originalConsent = state.consent;
    state.consent = p => {
      decisions.push(p.operation);
      approvals.push(p.id);
      if (scenario === "revoked" && p.requiresWrite) state.hostBalance = 0n;
      return originalConsent(p) && scenario !== "view-denied" && !(scenario === "refused" && p.requiresWrite);
    };
    windows.exchange = (fields, send) => {
      const [kind, id, action, op, target, hash] = fields;
      const reply = b => {
        send("reply " + id + " part " + Buffer.from(b).toString("base64"));
        send("reply " + id + " done");
      };
      if (kind === "data") { evidence += action; return; }
      if (kind !== "broker") return prior(fields, send);
      if (action === "save") {
        prior(["data", id, evidence], send);
        evidence = "";
      }
      if (action === "challenge") return reply("2".repeat(64));
      if (action === "evidence" || action === "publication") {
        savedProof = Buffer.from(evidence, "base64").toString();
        evidence = "";
        return reply("bound");
      }
      if (action === "read") {
        const value = op === "roots" || op === "direct" ?
          { Keys: state.pinned && op === "roots" ? { [cid]: { Type: "recursive" } } : {} } :
          { ID: options.source.identity().ID, Version: "0.43.1", RepoSize: 9000, StorageMax: 1000 };
        const json = JSON.stringify(value);
        return reply("240 " + (json.length + 120) + "\n" + json);
      }
      if (action === "export") {
        assert.equal(target, cid);
        modes.push(op);
        if (publication) {
          assert.equal(op, "cache");
          assert.equal(Number(hash), f.car.length);
          return reply(scenario === "publication" ? f.car : f.car.subarray(0, 90));
        }
        const damaged = scenario.startsWith("bad-") || scenario === "corrupt" || scenario === "readback" && state.pinned;
        return reply(op === "retrieve" ? f.car : damaged ? state.cached.subarray(0, 154) : state.cached);
      }
      if (action === "import") {
        assert.equal(fields.length, 6);
        assert.equal(JSON.parse(windows.saved.journal).id, op);
        assert.equal(JSON.parse(windows.saved.journal).carDigest, hash);
        assert.equal(target, cid);
        assert.equal(hash, createHash("sha256").update(state.cached).digest("hex"));
        assert.equal(decisions.length, 2);
        assert.notEqual(approvals[0], approvals[1]);
        assert.deepEqual(modes, ["retrieve", "cache"]);
        dispatched++;
        state.pinned = true;
        if (scenario === "cancel") return stop.abort();
        if (scenario.startsWith("lost")) return send("reply " + id + " deny");
        return reply("pinned");
      }
      return prior(fields, send);
    };
    const page = await linkedPage(t, f);
    assert.deepEqual([...page.capabilities].sort(), voluntary || publication ? ["check-contribution", "contribute", "publication"] :
      ["cache", "check-contribution", "contribute", "monitor", "personal", "publication", "traffic", "verify", "viewer"]);
    if (publication) {
      const text = new TextDecoder().decode(checkpointBytes);
      const call = page.send({ action: "publication", text, cid, feedId: JSON.parse(text).feedId });
      if (scenario === "publication") assert.equal((await call).status, "verified-publication");
      else await assert.rejects(call);
      assert.equal(savedProof, text);
      assert.deepEqual(decisions, ["publication-readback"]);
      assert.deepEqual(modes, ["cache"]);
      assert.ok(!windows.calls.some(([name]) => ["save", "ethereum", "capacity"].includes(name)));
      assert.equal(dispatched, 0);
      continue;
    }
    if (scenario.includes("cache") || scenario.includes("view")) {
      const local = scenario.endsWith("cache");
      const request = page.personal({ action: local ? "cache" : "viewer", root: cid });
      if (scenario.startsWith("bad-") || scenario === "view-denied") await assert.rejects(request);
      else assert.equal((await request).cid, cid);
      assert.deepEqual(decisions, [local ? "view-cache" : "view-retrieve"]);
      assert.deepEqual(modes, scenario === "view-denied" ? [] : local ? ["cache"] : ["retrieve", "cache"]);
      assert.equal(dispatched, 0);
      assert.equal(windows.saved.journal, undefined);
      assert.equal(JSON.parse(savedProof).message.nonce, "0x" + "2".repeat(64));
      continue;
    }
    const submit = () => voluntary ?
      page.send({ action: "contribute", root: cid, volunteerRequest: f.volunteerRequest }) :
      page.personal({ action: "personal", root: cid }, stop.signal);
    if (scenario === "cancel") {
      await assert.rejects(submit());
      assert.equal(dispatched, 1);
      assert.equal(JSON.parse(windows.saved.journal).cid, cid);
      continue;
    }
    if (["corrupt", "refused", "revoked"].includes(scenario)) {
      await assert.rejects(submit());
      assert.equal(decisions.length, scenario === "corrupt" ? 1 : 2);
      assert.equal(dispatched, 0);
      assert.equal(windows.saved.journal, undefined);
      continue;
    }
    const result = await submit();
    const uncertain = scenario.startsWith("lost") || scenario === "readback";
    assert.equal(result.status, uncertain ? "unresolved" : "verified-recursive");
    if (!uncertain) {
      assert.deepEqual(modes, ["retrieve","cache","cache"]);
      assert.equal(result.contributionCredit, false);
      // Feed the actual signed-page proof, the two distinct consent IDs and
      // persisted intent into the independent verifier used by the native owner.
      const [row] = windows.saved.journal.split("\n");
      const reservation = JSON.parse(row);
      assert.equal(reservation.id, approvals[1]);
      assert.notEqual(approvals[0], approvals[1]);
      const verify = (phase, overrides = {}) => verifyOwnerPacket(ownerVector(f, {
        phase, voluntary, reservation, transfer:approvals[0], decision:approvals[1], proof:savedProof,
        ...overrides }), state.now);
      assert.match(await verify("prepare"), /^ready /);
      const staged = await verify("stage");
      for (const phase of ["commit","confirm"]) {
        const proof = await verify(phase);
        assert.equal(proof.split(" ")[0], reservation.carDigest);
        assert.equal(proof.split(" ")[0], staged.split(" ")[0]);
        await assert.rejects(verify(phase, {history:row + "\n\n"}));
        await assert.rejects(verify(phase, {car:state.cached.subarray(1)}));
      }
      await assert.rejects(verify("confirm", {roots:'{"Keys":{}}'}));
      // Relaunch with only local evidence. Readback cannot charge a new
      // retrieval, issue another import or turn a receipt into contribution credit.
      const retained = windows.saved.journal;
      await page.worker.dispatch("revoke");
      const reopened = await linkedPage(t, f);
      const observed = voluntary ?
        await reopened.send({action:"check-contribution", root:cid, volunteerRequest:f.volunteerRequest}) :
        await reopened.personal({action:"verify", root:cid});
      assert.equal(observed.status, "verified-recursive");
      assert.equal(observed.contributionCredit, false);
      assert.equal(windows.saved.journal, retained);
      assert.deepEqual(modes, ["retrieve","cache","cache","cache"]);
      assert.equal(dispatched, 1);
    }
    if (voluntary) {
      assert.equal(savedProof, f.volunteerRequest);
      assert.ok(!windows.calls.some(([name]) => name === "ethereum"));
    } else assert.equal(JSON.parse(savedProof).message.nonce, "0x" + "2".repeat(64));
    if (uncertain) assert.equal((await submit()).reconciliationRequired, true);
    if (scenario.startsWith("lost")) {
      const priorIntent = windows.saved.journal;
      state.reconcile = true;
      const verify = () => voluntary ?
        page.send({ action: "check-contribution", root: cid, volunteerRequest: f.volunteerRequest }) :
        page.personal({ action: "verify", root: cid });
      const count = modes.length;
      assert.equal((await verify()).status, "reconciled");
      assert.deepEqual(modes.slice(count), ["cache", "cache"]);
      assert.deepEqual(decisions.slice(-2), voluntary ? ["voluntary-check", "voluntary-reconcile"] :
        ["verify-record", "personal-reconcile"]);
      const final = windows.saved.journal;
      assert.equal(JSON.parse(final.split("\n")[1]).head, createHash("sha256").update(priorIntent).digest("hex"));
      assert.equal((await verify()).contributionCredit, false);
      assert.equal(windows.saved.journal, final);
      if (voluntary) assert.ok(!windows.calls.some(([name]) => name === "ethereum"));
    }
    assert.equal(dispatched, 1);
  }
});

test("packaged monitoring consumes bounded owner responses without worker credentials", async t => {
  const f = await windowsFixture();
  f.windows.grants = "read chain";
  delete f.windows.desktop;
  const page = await linkedPage(t, f);
  assert.deepEqual([...page.capabilities].sort(), ["monitor", "traffic"]);
  await page.personal({ action: "monitor" });
  await page.send({ action: "stop" });
  assert.deepEqual(f.windows.calls.filter(([action]) => action === "read").map(([, op]) => op),
    ["version", "identity", "traffic", "version", "identity"]);
  assert.ok(!f.windows.calls.some(([action]) => action === "socket"));
  assert.equal(JSON.parse(f.windows.saved.traffic).state.revision, 1);
  f.state.revoked = "identity";
  await assert.rejects(page.personal({ action: "monitor" }));
  assert.equal(JSON.parse(f.windows.saved.traffic).state.revision, 1);
});

test("native reader refuses key frames, malformed accounting, duplicate JSON, cancellation and path injection", async () => {
  const events = [];
  const pipe = ownerPipe((...args) => events.push(args), new AbortController().signal);
  const desktop = nativeDesktop(pipe.request, 123);
  assert.throws(() => desktop.authorize());
  assert.equal(desktop.authorizeCache, undefined);
  await assert.rejects(desktop.makeReader().read("id?offline=false"));
  assert.equal(events.length, 0);
  for (const invalid of ["", "100 1\n{}", "0 40\n{}", "20 35000\n{}", '20 100\n{"a":1,"a":2}', "20 90\n[]"]) {
    const client = desktop.makeReader();
    const read = client.read("version");
    const [, id] = events.at(-1);
    assert.equal(pipe.accept("reply " + id + " key"), false);
    if (invalid) pipe.accept("reply " + id + " part " + Buffer.from(invalid).toString("base64"));
    pipe.accept("reply " + id + " done");
    await assert.rejects(read);
    await assert.rejects(client.read("identity"));
  }
  const cancel = new AbortController();
  const lost = desktop.makeReader().read("identity", cancel.signal);
  cancel.abort();
  await assert.rejects(lost);
  assert.equal(events.at(-1)[0], "abandon");
});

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

test("cancelled owner challenge releases the nonce before reset or wallet-free publication", async t => {
  for (const action of ["stop", "reset", "publication", "failed-challenge"]) {
    const f = await windowsFixture(true);
    const { windows, state } = f;
    windows.desktop = preservationDesktop;
    const prior = windows.exchange;
    let nonce = false, released = 0;
    windows.exchange = (fields, dispatch) => {
      const [kind, id, operation] = fields;
      const reply = value => {
        dispatch("reply " + id + " part " + Buffer.from(value).toString("base64"));
        dispatch("reply " + id + " done");
      };
      if (kind === "release") { nonce = false; released++; }
      if (kind === "broker" && operation === "challenge") {
        nonce = true;
        return reply(action === "failed-challenge" ? "bad" : "2".repeat(64));
      }
      if (kind === "data") return;
      if (kind === "broker" && operation === "publication") {
        // OperationalHost refuses publication while walletNonce is set.
        if (nonce) return dispatch("reply " + id + " deny");
        return reply("bound");
      }
      if (kind === "broker" && operation === "read") {
        const op = fields[3];
        const json = JSON.stringify(op === "roots" || op === "direct" ?
          { Keys: op === "roots" ? { [f.cid]:{ Type:"recursive" } } : {} } :
          { ID:f.options.source.identity().ID, Version:"0.43.1" });
        return reply("240 " + (json.length + 120) + "\n" + json);
      }
      if (kind === "broker" && operation === "export") return reply(f.car);
      return prior(fields, dispatch);
    };
    const page = await linkedPage(t, f);
    const pending = page.send({action:"challenge", address:state.wallet.address});
    if (action === "failed-challenge") await assert.rejects(pending);
    else {
      await pending;
      assert.ok(nonce);
      if (action === "publication") {
        const text = new TextDecoder().decode(checkpointBytes);
        const response = await page.send({action, text, cid:f.cid, feedId:JSON.parse(text).feedId});
        assert.equal(response.status, "verified-publication");
      } else await page.send({action});
    }
    assert.equal(nonce, false, action);
    assert.equal(released, action === "publication" ? 2 : 1);
    assert.equal(state.writes, 0);
  }
});

test("owner upload cancellation never dispatches a partial request or poisons the next exchange", async () => {
  for (const mode of ["abort", "send-error", "release", "delayed-error", "delayed-cancel"]) {
    const events = [], cancel = new AbortController();
    const pipe = ownerPipe((type, id) => {
      events.push([type, id]);
      if (type === "data" && events.length === 1) {
        if (mode === "send-error") throw Error("Interrupted pipe");
        if (mode === "delayed-error") return Promise.reject(Error("Write failed"));
        if (mode === "delayed-cancel") return new Promise(resolve => setImmediate(() => {
          cancel.abort();
          resolve();
        }));
        if (mode === "release") pipe.cancel();
        else cancel.abort();
      }
    }, new AbortController().signal);
    await assert.rejects(pipe.request("evidence", [], cancel.signal, "x".repeat(10000)));
    assert.deepEqual(events.map(([type]) => type), ["data","abandon"], mode);
    const next = pipe.request("load", ["journal"]);
    assert.ok(pipe.accept("reply " + events[0][1] + " done"));
    assert.ok(pipe.accept("reply " + events.at(-1)[1] + " done"));
    assert.equal(await next, "");
  }
});

test("declined or interrupted wallet prompts release the signed challenge without sending content", async () => {
  const { requestOperation } = await import("../website/connect-actions.js");
  for (const declined of [true, false]) {
    const calls = [], cancel = new AbortController();
    const send = async (command, signal) => {
      signal.throwIfAborted();
      calls.push(command.action);
      return { message: {} };
    };
    const wallet = { async signHostChallenge() {
      if (declined) throw Error("Rejected");
      cancel.abort();
      return "unused";
    } };
    await assert.rejects(requestOperation(send, wallet, { assert() {} }, {action:"personal"}, {}, cancel.signal));
    assert.deepEqual(calls, ["challenge", "stop"]);
  }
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
  const malformed = pipe.request("load", ["traffic"]);
  pipe.accept("reply " + sent.at(-1)[1] + " part 77u/");
  pipe.accept("reply " + sent.at(-1)[1] + " done");
  await assert.rejects(malformed);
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

test("enrollment distinguishes denial on either probe from ambient success and identity change", async () => {
  const ID = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const expected = createHash("sha256").update(ID).digest();
  for (const denied of ["version", "identity", "ambient", "other"]) {
    const calls = [];
    const client = { stats: { calls: 2, sent: 0, received: 80, active: 1 }, async read(key) {
      calls.push(key);
      if (key === denied) throw Object.assign(Error(), { code: "KUBO_DENIED" });
      return key === "version" ? { Version: "0.43.1" } : { ID: denied === "other" ? "changed" : ID };
    } };
    let result;
    await identify(expected, (...values) => { result = values; }, client);
    assert.deepEqual(calls, denied === "version" ? ["version"] : ["version", "identity"]);
    assert.deepEqual(result.slice(0, 2), denied === "ambient" ? ["identity", "0.43.1"] :
      ["error", denied === "other" ? "mismatch" : "access"]);
  }
});

test("Windows request filters and receipt grammar match a complete offline operation", async t => {
  const native = name => readFile(new URL("../native/" + name + ".cs", import.meta.url), "utf8");
  const bundles = await native("Bundles");
  const pattern = name => bundles.match(new RegExp('const string ' + name + ' = @"([^"]+)";'))[1];
  const reads = pattern("Reads");
  const content = String.raw`dag\/export\?arg=[a-zA-Z0-9]{32,160}(?:&offline=true)?&timeout=25s|pin\/add\?arg=[a-zA-Z0-9]{32,160}&recursive=true&progress=false&offline=true&fast-provide-root=false&fast-provide-dag=false&timeout=20s`;
  const bootstrap = bundles.split("const string OperationalBootstrap =")[1].split("const string WebsiteBootstrap")[0];
  assert.match(bootstrap, /Outbound disabled/);
  assert.ok(bootstrap.includes("SealWorker +"));
  assert.match(bundles, /process\.permission\.drop\('fs.read'\)/);
  assert.ok(bundles.includes("['fs.read','fs.write','child','worker']"));
  assert.ok(bundles.includes("process.permission.has('fs.read',process.argv[1])"));
  for (const name of ["Bootstrap", "WebsiteBootstrap", "OperationalBootstrap"]) {
    const body = bundles.split("const string " + name + " =")[1].split("compileFunction")[0];
    assert.ok(body.indexOf("process.exit(72)") > 0 && body.indexOf("SealWorker +") > body.indexOf("process.exit(72)"));
  }
  assert.ok(bundles.includes("if(process.permission.has('net'))process.exit(73)"));
  assert.doesNotMatch(bootstrap, /request:|SendRequest|\+Request/);
  assert.ok(bundles.includes('Flags.Replace(" --allow-net "," ")'));
  const broker = await native("OperationalHost");
  assert.doesNotMatch(broker, /case "socket"|SocketProof|\.Release\(/);
  assert.match(broker, /sampleOrder=\{"version","identity","traffic","version","identity"\}/);
  assert.ok((await native("WebsiteConnection")).includes("!CanReviewPreservation(fields,write)"));
  assert.match(await native("OperationalAccess"), /BuildIdentity\.Operational&&\(developmentApproved&&!disposed\|\|\s+BuildIdentity\.OwnerImportQualified&&BuildIdentity\.OwnerLocalExportQualified\)/);
  assert.ok(broker.includes('await InspectCar("commit",stage,held,token,reserve)'));
  assert.ok(broker.includes("decisionId==transferId&&fields[3]!=transferId"));
  assert.ok(broker.includes('fields[7]=="-"&&walletNonce!=null'));
  assert.match(broker, /parts\[index\+\+\]=held\.Store\.Exchange\("journal",null,null\);/);
  const credentials = await native("ReadAccess");
  assert.ok(credentials.includes("dag/import?pin-roots=true&offline=true"));
  assert.ok(!credentials.includes("pin/add"));
  for (const [name, path] of Object.entries(observerPaths))
    assert.ok(credentials.includes('case "' + name + '":return "' + path.slice(8) + '";'));
  assert.match(credentials, /held\.Matches\(port\)/);
  assert.doesNotMatch(credentials + await native("OperationalAccess"), /\.Release\(|StreamWriter/);
  const allowed = new RegExp("^/api/v0/(?:" + reads + "|" + content + ")(?![\\s\\S])");
  for (const path of Object.values(observerPaths)) assert.match(path, allowed);
  const f = await windowsFixture();
  const page = await linkedPage(t, f);
  assert.equal((await page.personal({ action: "personal", root: f.cid })).status, "verified-recursive");
  assert.equal(f.windows.paths.length, 4);
  for (const path of f.windows.paths) {
    assert.match(path, allowed);
    assert.doesNotMatch(path + "&offline=false", allowed);
    assert.doesNotMatch(path + "\n", allowed);
    assert.doesNotMatch(path, new RegExp("^/api/v0/(?:" + reads + ")$"));
  }
  const pin = f.windows.paths.find(p => p.includes("pin/add"));
  assert.doesNotMatch(pin.replace("offline=true", "offline=false"), allowed);
  assert.doesNotMatch(pin.replace("fast-provide-root=false", "fast-provide-root=true"), allowed);
  assert.doesNotMatch("/api/v0/config/show", allowed);
  // Compare the literal native grammar with actual coordinator rows without
  // executing native code. Windows parsing and persistence still need acceptance.
  const storage = await native("PrivateStorage");
  const grammar = name => {
    const body = storage.split("Regex " + name + "=new Regex(")[1].split(");")[0];
    const source = body.trim().slice(2, -1).replace(/" \+\s*@"/g, "").replaceAll('""', '"');
    return new RegExp(source.replace("\\A", "^").replace("\\z", "$"));
  };
  const [intent, receipt] = f.windows.saved.journal.trim().split("\n");
  assert.match(intent, grammar("Intent"));
  assert.match(intent.replace(/"carDigest":"[0-9a-f]{64}",/, ""), grammar("Intent"));
  assert.doesNotMatch(intent.replace(JSON.parse(intent).carDigest, "bad"), grammar("Intent"));
  assert.match(receipt, grammar("Receipt"));
  assert.doesNotMatch(intent.replace("pin-recursive", "pin"), grammar("Intent"));
  assert.doesNotMatch(receipt.slice(0, -1), grammar("Receipt"));
  const { verifiedAt, digest } = JSON.parse(receipt);
  assert.equal(digest, createHash("sha256").update(intent + "\n" + verifiedAt).digest("hex"));
  await page.personal({ action: "monitor" });
  const profile = f.windows.saved.traffic;
  assert.ok(profile.startsWith('{"version":1,"node":"' + f.state.lease.nodeHash + '","policy":{'));
  assert.ok(profile.includes('},"state":{') && profile.endsWith("}}"));
  await page.send({ action: "stop" });
});

test("uncertain journal replacement retains its lower bound through a dropped response", async t => {
  const f = await windowsFixture();
  const page = await linkedPage(t, f);
  await page.personal({ action: "personal", root: f.cid });
  const [line] = f.windows.saved.journal.split("\n");
  let text = "", flushed;
  const journal = protectedJournal(f.state.lease.nodeHash, {
    load: () => text,
    replace: async (_, value) => { flushed = value; throw Error("Lost save reply"); }
  });
  const persist = await journal.reserve(JSON.parse(line));
  await assert.rejects(persist(() => {}), /Lost save reply/);
  await assert.rejects(journal.scan());
  await assert.rejects(journal.reserve(JSON.parse(line)));
  text = flushed;
  assert.equal((await journal.scan()).unresolved, true);
  await assert.rejects(journal.reserve(JSON.parse(line)));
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

test("uncertain pins require consent and a fresh complete CAR before closing without replay or credit", async t => {
  for (const voluntary of [false, true]) {
    const f = await windowsFixture();
    const { state, windows, cid: root, volunteerRequest } = f;
    if (voluntary) windows.grants = "write local";
    let page = await linkedPage(t, f);
    const write = () => voluntary ? page.send({ action: "contribute", root, volunteerRequest }) :
      page.personal({ action: "personal", root });
    const verify = () => voluntary ? page.send({ action: "check-contribution", root, volunteerRequest }) :
      page.personal({ action: "verify", root });
    state.lostAck = true;
    assert.equal((await write()).status, "unresolved");
    const pending = windows.saved.journal;
    assert.equal(state.writes, 1);
    await page.worker.dispatch("revoke");
    page = await linkedPage(t, f);
    if (voluntary) assert.equal((await verify()).status, "observed-only");
    else await assert.rejects(verify);
    state.reconcile = state.interrupt = true;
    await assert.rejects(verify);
    assert.equal(windows.saved.journal, pending);
    state.interrupt = false;
    // A refused or lost save has an uncertain outcome until a fresh binding
    // independently loads the witnessed state.
    await assert.rejects(verify);
    await page.worker.dispatch("revoke");
    page = await linkedPage(t, f);
    const decide = state.consent;
    if (!voluntary) {
      state.consent = prompt => {
        if (prompt.operation === "personal-reconcile") state.hostBalance = 0n;
        return decide(prompt);
      };
      await assert.rejects(verify);
      assert.equal(windows.saved.journal, pending);
      state.hostBalance = undefined;
    }
    state.consent = prompt => {
      if (prompt.operation.endsWith("-reconcile")) state.cacheBytes = archive(f.root, [f.root]);
      return decide(prompt);
    };
    await assert.rejects(verify);
    assert.equal(windows.saved.journal, pending);
    state.consent = decide;
    state.cacheBytes = undefined;
    const result = await verify();
    assert.equal(result.status, "reconciled");
    assert.equal(result.contributionCredit, false);
    const [reservation, observation] = windows.saved.journal.trim().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(observation, { observed: reservation.id, cid: root,
      head: createHash("sha256").update(pending).digest("hex") });
    const journal = protectedJournal(state.lease.nodeHash, { load: () => windows.saved.journal });
    const { records } = await journal.scan();
    const history = historicalContributions(records, f.options.source.identity().ID, state.now);
    assert.equal(history.pending, 0);
    assert.equal(history.encodedBytes, 0);
    assert.deepEqual(history.historical, []);
    assert.equal(reservationConflict(records, root), "previously-recorded");
    assert.equal(reservationConflict(records, checkpointCid), null);
    await assert.rejects(journal.reconcile(root, reservation.id, observation.head, () => assert.fail()));
    await page.worker.dispatch("revoke");
    page = await linkedPage(t, f);
    assert.equal((await verify()).status, "verified-recursive");
    assert.equal((await write()).status, "blocked");
    assert.equal(state.writes, 1);
    assert.equal(windows.paths.filter(path => !path.includes("offline=true")).length, 1);
    if (voluntary) assert.ok(!windows.calls.some(([action]) => action === "ethereum"));
    windows.saved.journal = windows.saved.journal.replace(observation.head, "0".repeat(64));
    await assert.rejects(verify);
    await assert.rejects(protectedJournal(state.lease.nodeHash, { load: () => windows.saved.journal }).scan());
  }
});

test("Connect displays the running assembly version on the workspace and review pages", async () => {
  const window = await nativeSource("LocalWindow");
  assert.ok(window.includes("BuildVersion=Assembly.GetExecutingAssembly().GetName().Version.ToString(4)"));
  assert.ok(window.includes('TextAt(container,"v"+BuildVersion,180,495,128,36,9.5f,muted).TextAlign=ContentAlignment.MiddleCenter'));
  assert.ok(window.includes("AddVersionLabel(workspace)"));
  assert.ok(window.includes("AddVersionLabel(page)"));
});

test("Connect marks an earlier identity match only during a verified session and website access only when connected", async () => {
  const setup = await nativeSource("Setup");
  assert.ok(setup.includes('VerifiedSession?"✓  Earlier match":MatchedAt.HasValue?"Earlier match":"○  Not verified"'));
  assert.match(setup, /bool connected=website!=null&&website\.Connected;\s*ResourceMode.Text=connected\?"✓  Authorized":"Not authorized";/);
});

test("late-created Connect reviews and pairing use the window scale", async () => {
  const window = await nativeSource("LocalWindow");
  const website = await nativeSource("WebsiteConnection");
  assert.match(window, /ScaleToWindow\(page\);\s*page.Dock=DockStyle.Fill/);
  assert.match(website, /owner.ScaleToWindow\(View\)/);
});

test("Connect keeps app-owned questions in the main window", async () => {
  const window = await nativeSource("LocalWindow");
  assert.match(window, /activeReview!=parent\)return DialogResult.Cancel/);
  assert.match(window, /background.Enabled=false;\s*cancel.Focus\(\);[\s\S]*await page.Decision.Task[\s\S]*background.Enabled=true/);
  assert.match(window, /key==Keys.Escape[\s\S]*activeReview.Finish\(DialogResult.Cancel\)/);
  assert.match(window, /FormClosing[\s\S]*page.Finish\(DialogResult.Cancel\)/);
  for (const name of ["LocalWindow", "ReadAccess", "Resources", "OperationalHost", "WebsiteConnection"]) {
    const code = await nativeSource(name);
    assert.doesNotMatch(code, /MessageBox\.Show|new (?:System\.Windows\.Forms\.)?Form\b/);
    assert.doesNotMatch(code.replace("picker.ShowDialog(this)", ""), /\.ShowDialog\(/);
  }
});

test("native review restores a minimized window only after validation and expires without approval", async () => {
  const code=await readFile(new URL("../native/WebsiteConnection.cs",import.meta.url),"utf8");
  const modal=code.slice(code.indexOf("Task<bool> AskOperation("),code.indexOf("void ReviewOperation("));
  const review=code.slice(code.indexOf("void ReviewOperation("),code.indexOf("void Tick("));
  assert.match(modal,/decline.TabIndex=0;accept.TabIndex=1;accept.Enabled=false/);
  assert.match(modal,/left<=0\|\|!Connected\|\|!SnapshotRecent\|\|generation!=consentGeneration[\s\S]*question\.Finish\(DialogResult.Cancel\)/);
  assert.match(modal,/accept.Enabled=elapsed.ElapsedMilliseconds>=1000/);
  assert.match(modal,/await owner.ShowReview\(question,decline,accept\)==DialogResult.OK/);
  assert.match(review,/!CanReviewPreservation[\s\S]*owner.MatchesOperationNode[\s\S]*owner.WindowState=FormWindowState.Normal;[\s\S]*yes=await AskOperation[\s\S]*elapsed.ElapsedMilliseconds<30000[\s\S]*OwnerMatches\(\)[\s\S]*CanReviewPreservation/);
});

test("packaged Desktop binding rejects partial or trial scopes and requires protected storage before writes", async () => {
  const owner = "owner " + "a".repeat(64) + " 1700000000 ";
  for (const scope of ["cache", "retrieve", "trial"]) {
    for (const provider of ["chain", "local"]) {
      const controller = windowsController({ integrated: true, send() { assert.fail("No broker request"); } });
      await assert.rejects(controller.dispatch(owner + scope + " " + provider + " ready"), /Missing approved native content transport/);
      await controller.close();
    }
  }
  for (const provider of ["chain","local"]) {
    const actions=[];
    const controller=windowsController({integrated:true,send(type){ actions.push(type); }});
    await assert.rejects(controller.dispatch(owner+"write "+provider+" hold"),/Missing continuity/);
    assert.deepEqual(actions,[]);
    // Binding alone cannot initiate a storage read, retrieval or import.
    await controller.dispatch(owner+"write "+provider+" ready");
    assert.deepEqual(actions,[]);
    await controller.close();
  }
});

test("packaged owner refuses activation text and mixed or malformed control frames before broker access", async () => {
  const owner = "owner " + "a".repeat(64) + " 1700000000 ";
  for (const fields of ["pinhive-connect:open", "read local ready extra", "read local ready\nwrite chain ready",
    "write chain ready ", "read local ready\u0000", "read chain ready#open"]) {
    const controller = windowsController({ integrated: true, send() { assert.fail("Unexpected broker request"); } });
    await assert.rejects(controller.dispatch(owner + fields), /Incomplete owner binding/);
    await controller.close();
  }
});

test("status-only enrollment has no operation route and incomplete owner evidence cannot enable writes", async t => {
  const f = await windowsFixture();
  f.windows.grants = "read local";
  f.windows.hold = true;
  const page = await linkedPage(t, f);
  assert.equal(page.capabilities, undefined);
  await assert.rejects(page.send({ action: "contribute", root: f.cid, volunteerRequest: f.volunteerRequest }));
  assert.deepEqual(f.windows.calls, []);
  const control = windowsController({ integrated: true, send: () => assert.fail("unexpected host action") });
  const owner = "owner " + f.state.lease.nodeHash + " 1700000000 ";
  for (const fields of ["write local", "write local hold", "retrieve chain hold", "write chain unknown"])
    await assert.rejects(control.dispatch(owner + fields));
  await control.close();
});

test("full retained allowance refuses a different root before any retrieval or capacity request", async t => {
  const f = await windowsFixture();
  const { nodeHash } = f.state.lease;
  const intent = reviewedIntent({ scope: "reviewed-car-v1", id: "a".repeat(64), cid: checkpointCid,
    bytes: 1048576, blocks: 8, issued: f.state.now - 10000, fingerprint: null }, nodeHash, "0.43.1");
  const line = JSON.stringify(intent) + "\n";
  f.windows.saved.journal = line + JSON.stringify({ observed: intent.id, cid: intent.cid,
    head: createHash("sha256").update(line).digest("hex") }) + "\n";
  const page = await linkedPage(t, f);
  const result = await page.send({ action: "contribute", root: f.cid, volunteerRequest: f.volunteerRequest });
  assert.equal(result.status, "allowance-full");
  assert.deepEqual(f.windows.calls, [["load", "journal"]]);
  assert.equal(f.state.writes, 0);
});

test("held history removes writes and retained monitoring while independent reads remain available", async t => {
  for (const grants of ["read chain", "cache chain"]) {
    const f = await windowsFixture();
    f.windows.grants = grants;
    f.windows.hold = true;
    const page = await linkedPage(t, f);
    assert.deepEqual(page.capabilities, [...(grants.startsWith("read") ? [] : ["cache", "publication"]), "traffic"]);
    await assert.rejects(page.send({ action: "contribute", root: f.cid, volunteerRequest: f.volunteerRequest }));
    assert.equal(f.windows.calls.length, 0);
    assert.equal((await page.personal({ action: "traffic" })).incoming, "123");
    assert.deepEqual(f.windows.saved, {});
  }
});

test("owner transport rejects crossed path grants, revoked authority and exhausted repository headroom", async t => {
  for (const change of [{ crossed: { identity: "pin" } }, { crossed: { cache: "read" } },
    { crossed: { retrieve: "pin" } }, { crossed: { pin: "cache" } },
    { revoked: "retrieve" }, { revoked: "pin" }, { storageMax: 101 }]) {
    const f = await windowsFixture();
    Object.assign(f.state, change);
    const page = await linkedPage(t, f);
    const submit = () => page.send({ action: "contribute", root: f.cid, volunteerRequest: f.volunteerRequest });
    if (change.crossed?.pin || change.revoked === "pin") {
      assert.equal((await submit()).status, "unresolved");
      assert.equal((await submit()).reconciliationRequired, true);
    } else {
      await assert.rejects(submit);
      assert.equal(f.windows.saved.journal, undefined);
    }
    assert.equal(f.state.writes, 0);
    if (change.storageMax || change.revoked === "retrieve") assert.equal(f.windows.paths.length, 0);
  }
});

test("owner approval cannot release a bearer on a changed request or a cancelled socket", async t => {
  for (const [scope, mutate] of [
    ["identity", req => { req.method = "GET"; }],
    ["identity", req => { req.path = "/api/v0/config/show"; }],
    ["retrieve", req => { req.path += "&arg=extra"; }],
    ["cache", req => { req.path = req.path.replace("&offline=true", ""); }],
    ["cache", req => { req.socket.destroyed = true; }],
    ["pin", req => { req.path = req.path.replace("recursive=true", "recursive=false"); }],
    ["pin", req => {
      const headers = req.getHeaders();
      req.getHeaders = () => ({ ...headers, host: "other.invalid" });
    }]
  ]) {
    const f = await windowsFixture();
    let changed;
    f.state.alter = (op, req) => {
      if (op === scope) { changed = req; mutate(req); }
    };
    const page = await linkedPage(t, f);
    const submit = () => page.send({ action: "contribute", root: f.cid, volunteerRequest: f.volunteerRequest });
    if (scope === "pin") {
      assert.equal((await submit()).status, "unresolved");
      assert.equal((await submit()).reconciliationRequired, true);
    } else await assert.rejects(submit);
    assert.ok(changed);
    assert.equal(changed.proof, undefined);
    assert.equal(changed.headersSent, undefined);
    assert.equal(f.state.writes, 0);
  }
});

test("missing root and descendant CAR fixtures reject cache inspection and partial preservation readback", async t => {
  for (const missing of ["root", "descendant"]) {
    const f = await windowsFixture();
    f.state.cacheBytes = archive(f.root, missing === "root" ? [] : [f.root]);
    const page = await linkedPage(t, f);
    await assert.rejects(page.personal({ action: "cache", root: f.cid }));
    assert.deepEqual(f.windows.paths, ["/api/v0/dag/export?arg=" + f.cid + "&offline=true&timeout=25s"]);
    await assert.rejects(page.personal({ action: "personal", root: f.cid }));
    assert.equal(f.state.writes, 0);
    assert.deepEqual(f.windows.saved, {});
    f.state.cacheBytes = undefined;
    assert.equal((await page.personal({ action: "viewer", root: f.cid })).cid, f.cid);
  }
});

/* END: Integrated website and operation session */

test("host review verifies one retained contribution without credit or silent retrieval", async () => {
  for (const change of ["none", "pending", "other-pending", "bytes", "changed"]) {
    const { options, state, cid, root, host, prove } = await sessionFixture();
    const intent = { operation: "pin-recursive", id: "a".repeat(64), nodeHash: state.lease.nodeHash,
      cid, bytes: options.preferences.encodedBytes + Number(change === "bytes"),
      issued: state.now - 5000, expires: state.now + 25000 };
    state.records.set(cid, { intent, unresolved: change === "pending", verifiedAt: change === "pending" ? null : state.now });
    if (change === "other-pending") state.records.set(checkpointCid, {
      intent: { ...intent, id: "b".repeat(64), cid: checkpointCid }, unresolved: true, verifiedAt: null
    });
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
