import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { CID } from "multiformats/cid";
import { sha256 } from "multiformats/hashes/sha2";
import { kuboCompatibility } from "../kubo-compatibility.mjs";
import { observerResponseAllowed, readDetails } from "../observer/read.mjs";
import { pinInventory } from "../observer/status.mjs";
import { approvedReadings, currentReadings, integratedOrigin } from "../website/bridge.mjs";
import { createPreservationSession } from "../pinning/operation-review.mjs";
import { contributionCoverage, historicalContributions, reviewContributionTransition } from "../pinning/contributions.mjs";
import { captureRetainedEvidence } from "../pinning/journal.mjs";
import { contentReview, openResourceReview, readTrafficSample, reviewHistoryTransition, reviewStoppedTransition,
  reviewLegacyBandwidth, reviewSavedResources, scopedTrafficSource } from "../observer/history.mjs";
import { checkpointBytes, checkpointCid } from "../../js/founding-checkpoint.js";
import { FOUNDING_PUBLICATION_SOURCE } from "../../js/config.js";
import { configuredPublisher } from "../../js/followed-feed.js";
import { createFeed } from "../../js/feeds.js";
import { inspectFeedBlock } from "../../js/gateway.js";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { advanceAccounting, emptyAccounting } from "../../companion/bandwidth-history.mjs";

const peer = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
const fingerprint = createHash("sha256").update(peer).digest();
test("private resource policy persists partial observations without bridging restart or invalid samples", async t => {
  const parent = await mkdtemp(join(await realpath(tmpdir()), "pinhive-review-"));
  t.after(() => rm(parent, { recursive: true }));
  const session = new AbortController();
  let now = Date.UTC(2026, 11, 13, 12);
  const preferences = { archiveBytes: 6621, encodedBytes: 6258, blocks: 8, verificationBytes: 19863, milliseconds: 3000 };
  const settings = { enabled: true, budgetEnabled: true, budgetBytes: "1000", billingDay: 1, alerts: true };
  const open = changes => openResourceReview({ parent, preferences, settings, expectedNode: fingerprint,
    signal: session.signal, now: () => now, monotonic: () => now, ...changes });
  const first = await open({ create: true });
  const sample = (incoming, epoch = 100) => ({ node: peer, incoming, outgoing: "0", epoch, at: now, readStartedAt: now - 5 });
  await first.observe(sample("100"));
  now += 60000;
  await first.observe(sample("125"));
  assert.equal(first.diagnostics("5m").combined, "25");
  const next = await open();
  const view = () => next.diagnostics("5m");
  assert.equal(view().state, "stale");
  assert.equal(view().coverage, "partial");
  assert.ok(!JSON.stringify(view()).includes(peer));
  now += 60000;
  await next.observe(sample("500"));
  assert.equal(view().combined, "25");
  now += 60000;
  await assert.rejects(next.observe({ ...sample("700"), epoch: undefined }));
  await assert.rejects(next.observe({ ...sample("700"), node: "invalid" }));
  assert.equal(view().issue, "observation-unavailable");
  await next.observe(sample("800"));
  assert.equal(view().combined, "25");
  now += 60000;
  await next.observe(sample("12", 110));
  assert.equal(view().issue, "accounting-counter-reset");
  assert.equal(view().combined, "25");
  const live = new AbortController();
  let generation = 110, total = 30;
  const monitor = { epoch: () => generation, identity: () => ({ ID: peer, version: "0.43.1" }),
    traffic: () => ({ TotalIn: total, TotalOut: 0, RateIn: 0, RateOut: 0 }) };
  now += 60000;
  await next.sampleTraffic(monitor, live.signal);
  assert.equal(next.diagnostics("1h").combined, "43");
  now += 60000;
  await assert.rejects(next.sampleTraffic({ ...monitor, traffic() {
    generation++;
    return monitor.traffic();
  } }, live.signal));
  assert.equal(view().issue, "observation-unavailable");
  await assert.rejects(next.sampleTraffic({ ...monitor, identity: () => ({ ID: "unknown" }) }, live.signal));
  let proofs = 0;
  await assert.rejects(next.sampleTraffic({ ...monitor, identity() {
    return ++proofs === 1 ? monitor.identity() : { ID: "changed", version: "0.43.1" };
  } }, live.signal));
  assert.equal(proofs, 2);
  await assert.rejects(next.sampleTraffic({ ...monitor, traffic: () => ({ TotalIn: -1 }) }, live.signal));
  await assert.rejects(next.sampleTraffic(monitor, AbortSignal.abort()), { code: "cancelled" });
  now += 60000;
  total = 5000;
  await next.sampleTraffic(monitor, live.signal);
  assert.equal(next.diagnostics("1h").combined, "43");
  assert.equal((await open()).diagnostics("1h").combined, "43");
  await assert.rejects(open({ expectedNode: Buffer.alloc(32) }));
  await assert.rejects(open({ preferences: { ...preferences, blocks: 9 } }));
  const content = Buffer.from("independent resource review");
  const cid = CID.createV1(85, await sha256.digest(content));
  const car = Buffer.concat([Buffer.from("3aa265726f6f747381d82a582500", "hex"), cid.bytes,
    Buffer.from("6776657273696f6e01", "hex"), Buffer.from([36 + content.length]), cid.bytes, content]);
  const response = stream => Object.assign(stream, { headers: {}, trailers: {}, complete: true, statusCode: 200 });
  const request = stream => next.review(cid.toString(), response(stream), new AbortController().signal);
  const fresh = new AbortController().signal;
  let opens = 0, identities = 0;
  const source = {
    epoch: () => 110,
    identity() { identities++; return { ID: peer, version: "0.43.1" }; },
    openExport(root, cap, signal) {
      signal.throwIfAborted();
      opens++;
      assert.equal(root, cid.toString());
      assert.equal(cap, 6621);
      return response(Readable.from([car]));
    }
  };
  await assert.rejects(next.requestReview(cid.toString() + "/child", source, fresh));
  await assert.rejects(next.requestReview(cid.toString(), source, AbortSignal.abort()), { code: "cancelled" });
  await assert.rejects(next.requestReview(cid.toString(), { ...source, identity: () => ({ ID: "wrong" }) }, fresh),
    { code: "unavailable" });
  assert.equal(opens, 0);
  const checked = await next.requestReview(cid.toString(), source, fresh);
  assert.equal(identities, 2);
  assert.equal(checked.verifiedBytes, content.length);
  assert.equal(checked.writeAuthorized, false);
  const name = cid.toString();
  let localReads = 0, inventories = 0;
  const pins = (type = "recursive") => Buffer.from(JSON.stringify({ Keys: { [name]: { Type: type } } }));
  const local = {
    epoch: () => 110, identity: () => ({ ID: peer, version: "0.43.1" }),
    recursivePins() { inventories++; return pins(); },
    openLocalExport(root, limit) {
      assert.equal(root, name);
      assert.equal(limit, preferences.archiveBytes);
      localReads++;
      return response(Readable.from([car]));
    },
    openExport: () => assert.fail("Unexpected retrieving export")
  };
  const verify = override => next.verifyPreserved(name, { ...local, ...override }, fresh);
  for (const override of [
    { identity: () => ({ ID: peer, version: "0.43.0" }) },
    { recursivePins: () => pins("direct") },
    { recursivePins: () => Buffer.from(JSON.stringify({ ...JSON.parse(pins()), Error: "incomplete" })) },
    { recursivePins: () => Buffer.from('{"Keys":{},"Keys":{}}') },
    { recursivePins: () => Buffer.alloc(1048577) }
  ]) await assert.rejects(verify(override), { code: "unavailable" });
  assert.equal(localReads, 0);
  const preserved = await verify();
  assert.equal(inventories, 2);
  assert.equal(preserved.preservation, "verified-recursive");
  assert.equal(preserved.writeAuthorized, false);
  assert.equal(preserved.contributionCredit, false);
  let reads = 0;
  await assert.rejects(verify({ recursivePins: () => ++reads === 1 ? pins() : Buffer.from('{"Keys":{}}') }),
    { code: "unavailable" });
  let generationChecks = 0;
  await assert.rejects(verify({ epoch: () => ++generationChecks <= 3 ? 110 : 111 }), { code: "unavailable" });
  const incomplete = await verify({ openLocalExport: () => response(Readable.from([car.subarray(0, -1)])) });
  assert.equal(incomplete.preservation, "unavailable");
  assert.equal(incomplete.verifiedBytes, 0);
  assert.equal(incomplete.contributionCredit, false);
  let changed = false;
  await assert.rejects(next.requestReview(cid.toString(), { ...source, identity() {
    if (changed) return { ID: "wrong" };
    changed = true;
    return { ID: peer, version: "0.43.1" };
  } }, fresh), { code: "unavailable" });
  const waiting = Promise.withResolvers(), entered = Promise.withResolvers();
  const abandon = new AbortController();
  const late = first.requestReview(cid.toString(), { ...source, openExport() {
    entered.resolve();
    return waiting.promise;
  } }, abandon.signal);
  await entered.promise;
  await assert.rejects(next.sampleTraffic(monitor, fresh), { code: "busy" });
  await assert.rejects(next.observe(sample("15")), /busy/);
  abandon.abort();
  await assert.rejects(late, { code: "cancelled" });
  await assert.rejects(next.requestReview(cid.toString(), source, fresh), { code: "busy" });
  const discarded = response(new PassThrough());
  waiting.resolve(discarded);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(discarded.destroyed, true);
  assert.equal(opens, 2);
  const result = await request(Readable.from([car]));
  assert.equal(result.verifiedBytes, content.length);
  const excess = await request(Readable.from([Buffer.alloc(preferences.archiveBytes + 1)]));
  assert.equal(excess.status, "rejected");
  assert.equal(excess.usage.admitted, 0);
  const stalled = request(new PassThrough());
  const other = new PassThrough();
  await assert.rejects(request(other), { code: "busy" });
  assert.equal(other.destroyed, true);
  session.abort();
  assert.equal((await stalled).status, "cancelled");
  assert.throws(view);
  await assert.rejects(next.observe(sample("13")));
  await writeFile(join(parent, "resources", "pending"), "interrupted", { mode: 0o600 });
  await assert.rejects(open({ signal: new AbortController().signal }), /Invalid private/);
});

test("observer response requires a complete bounded JSON document and unambiguous headers", () => {
  const response = (fields = {}, extra = {}) => {
    const headers = { "content-type": "application/json; charset=utf-8", ...fields };
    return { statusCode: 200, complete: true, headers, trailers: {},
      headersDistinct: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, [v]])), ...extra };
  };
  const valid = res => observerResponseAllowed(res, 64, 20);
  assert.ok(valid(response({ "content-length": "20" })));
  assert.ok(valid(response({ "transfer-encoding": "chunked" })));
  for (const fields of [{ "content-length": "21" }, { "content-length": "020" },
    { "content-length": "20", "transfer-encoding": "chunked" }, { "content-type": "application/jsonp" },
    { "content-encoding": "gzip" }, { "x-stream-error": "" }, { "transfer-encoding": "gzip, chunked" }])
    assert.equal(valid(response(fields)), false);
  for (const extra of [{ aborted: true }, { complete: false }, { trailers: { "x-stream-error": "failed" } },
    { headersDistinct: { "content-type": ["application/json", "application/json"] } }, { statusCode: 206 }])
    assert.equal(valid(response({}, extra)), false);
  assert.equal(observerResponseAllowed(response({ "content-length": "65" }), 64), false);
  assert.equal(observerResponseAllowed(response(), 64, 65), false);
});

test("scoped traffic reads once in order and rejects late failure, overflow, reuse and cancellation", async () => {
  const sample = async (change = () => {}) => {
    const live = new AbortController(), calls = [];
    const stats = { calls: 0, sent: 0, received: 0, active: 0 };
    const source = scopedTrafficSource({ stats, read(name, signal, options) {
      assert.equal(signal, live.signal);
      assert.equal(options.requireScoped, true);
      calls.push(name);
      stats.calls++;
      stats.received += 100;
      stats.sent += 20;
      const value = { Version: "0.43.1", ID: peer, TotalIn: 23, TotalOut: 5, RateIn: 1, RateOut: 0 };
      change(stats, value, live);
      return value;
    } }, () => 90);
    const run = () => readTrafficSample(source, fingerprint, live.signal, performance.now() + 5000, () => 100000);
    await assert.rejects(source.traffic(live.signal));
    assert.equal((await run()).incoming, "23");
    await assert.rejects(run());
    assert.deepEqual(calls, ["version", "identity", "traffic", "version", "identity"]);
  };
  await sample();
  await assert.rejects(sample((stats, value) => { if (stats.calls === 4) value.Version = "0.36.0"; }), /daemon/);
  await assert.rejects(sample((stats, value) => { if (stats.calls === 5) value.ID = "wrong"; }));
  await assert.rejects(sample(stats => { stats.received = 1048576; }), /budget/);
  await assert.rejects(sample((stats, value, live) => { if (stats.calls === 3) live.abort(); }), { name: "AbortError" });
});

test("traffic observation binds both identity reads and rejects cancellation, clock drift and restart", async () => {
  const totals = { TotalIn: 11, TotalOut: 18, RateIn: 0, RateOut: 1 };
  const identity = { ID: peer, version: "0.43.1" };
  const live = new AbortController();
  const sample = (changes = {}, now = () => 100000) => readTrafficSample({
    epoch: () => 90, identity: () => identity, traffic: () => totals, ...changes
  }, fingerprint, live.signal, performance.now() + 5000, now);
  assert.deepEqual(await sample(), { node: peer, epoch: 90, at: 100000, readStartedAt: 100000,
    incoming: "11", outgoing: "18" });
  for (const mismatch of [{ ID: "other" }, { version: "0.36.0" }]) {
    let reads = 0;
    await assert.rejects(sample({ identity: () => ++reads === 1 ? identity : { ...identity, ...mismatch } }));
    assert.equal(reads, 2);
  }
  for (const end of [99999, 108001]) {
    const times = [100000, end];
    await assert.rejects(sample({}, () => times.shift()), /expired/);
  }
  let epoch = 90;
  await assert.rejects(sample({ epoch: () => epoch, traffic() { epoch++; return totals; } }), /changed/);
  await assert.rejects(sample({ traffic() { live.abort(); return totals; } }), { name: "AbortError" });
  await assert.rejects(sample(), { name: "AbortError" });
});

test("host publication readback binds the exact signed block, node and both pin checks", async () => {
  const text = new TextDecoder().decode(checkpointBytes);
  const cid = CID.parse(checkpointCid);
  const frame = cid.bytes.length + checkpointBytes.length;
  assert.ok(frame >= 128 && frame < 16384);
  const car = Buffer.concat([Buffer.from("3aa265726f6f747381d82a582500", "hex"), cid.bytes,
    Buffer.from("6776657273696f6e01", "hex"), Buffer.from([128 | (frame & 127), frame >>> 7]), cid.bytes, checkpointBytes]);
  const session = new AbortController();
  const preferences = { archiveBytes: car.length + 20, encodedBytes: checkpointBytes.length + 10, blocks: 2,
    verificationBytes: car.length * 3, milliseconds: 5000 };
  const open = overrides => contentReview({ expectedNode: fingerprint, signal: session.signal,
    preferences: { ...preferences, ...overrides } });
  const host = open();
  const calls = [];
  let generation = 1, local, remote = 0;
  const source = {
    epoch: () => generation,
    identity() { calls.push("id"); return { ID: peer, version: "0.43.1" }; },
    recursivePins() {
      calls.push("pins");
      return Buffer.from(JSON.stringify({ Keys: { [checkpointCid]: { Type: "recursive" } } }));
    },
    openLocalExport(root, cap) {
      calls.push([root, cap]);
      local = Object.assign(Readable.from([car]), { statusCode: 200, headers: {}, trailers: {}, complete: true });
      return local;
    },
    openExport() { remote++; throw Error("Retrieval forbidden"); }
  };
  const publisher = configuredPublisher(FOUNDING_PUBLICATION_SOURCE).wallet;
  const verify = (reader = host, body = text, endpoint = source) =>
    reader.verifyPublication(checkpointCid, body, endpoint, session.signal, publisher);
  await assert.rejects(host.verifyPublication(checkpointCid, text, source, session.signal), { code: "unavailable" });
  await assert.rejects(host.verifyPublication(checkpointCid, text, source, session.signal, "0x" + "a".repeat(40)),
    { code: "unavailable" });
  const preview = await createFeed(JSON.parse(text).requests.map(entry => entry.envelope));
  const unsigned = await inspectFeedBlock(preview.text);
  assert.equal(unsigned.signed, false);
  assert.ok(unsigned.bytes < checkpointBytes.length);
  await assert.rejects(host.verifyPublication(unsigned.cid, preview.text, source, session.signal, publisher), { code: "unavailable" });
  await assert.rejects(verify(host, text + "\n"), { code: "unavailable" });
  await assert.rejects(verify(open({ verificationBytes: car.length * 3 - 1 })), { code: "unavailable" });
  await assert.rejects(verify(open({ encodedBytes: checkpointBytes.length - 1 })), { code: "unavailable" });
  assert.deepEqual(calls, []);
  const result = await verify();
  assert.deepEqual(calls, ["id", "pins", [checkpointCid, car.length], "pins", "id"]);
  assert.equal(local.destroyed, true);
  assert.equal(result.preservation, "verified-recursive");
  assert.equal(result.verifiedBytes, checkpointBytes.length);
  assert.equal(result.usage.received, car.length);
  assert.equal(result.usage.admitted, car.length);
  assert.equal(result.contributionCredit, false);
  assert.equal(result.writeAuthorized, false);
  assert.equal(result.networkBytes, null);
  calls.length = 0;
  const review = await host.reviewPublication({ text, cid: checkpointCid, feedId: JSON.parse(text).feedId },
    publisher, null, session.signal);
  const readback = (proof, data, instance = host) => instance.verifyReviewedPublication(proof, data, source, session.signal);
  await assert.rejects(readback({ ...review }, text), /Missing publication review/);
  await assert.rejects(readback(review, text, open()), /Missing publication review/);
  await assert.rejects(readback(review, text + "\n"), { code: "unavailable" });
  assert.deepEqual(calls, []);
  const checked = await readback(review, text);
  assert.equal(checked.preservation, "verified-recursive");
  assert.equal(checked.sequence, 1);
  assert.equal(checked.feedId, review.feedId);
  assert.equal(checked.publicationAuthorized, false);
  assert.equal(checked.writeAuthorized, false);
  assert.equal(checked.contributionCredit, false);
  calls.length = 0;
  const lease = { origin: integratedOrigin, signal: session.signal, epoch: generation,
    nodeHash: fingerprint.toString("hex"), expiresAt: Date.now() + 60000 };
  const payload = { text, cid: checkpointCid, feedId: review.feedId };
  const localReview = (confirm, previous = null) => createPreservationSession({
    currentLease: () => lease, source, preferences, expectedNode: fingerprint, confirm,
    publication: { publisher, previous }
  });
  let prompt;
  const consent = localReview(request => { prompt = request; return request; });
  const trust = { publisher, previous: null };
  const changed = createPreservationSession({ currentLease: () => lease, source, preferences, expectedNode: fingerprint,
    publication: trust, confirm(request) { trust.previous = payload; return request; } });
  await assert.rejects(changed.readPublication(payload, session.signal));
  assert.deepEqual(calls, []);
  await assert.rejects(consent.readPublication({ ...payload, text: text + " ".repeat(11) }, session.signal));
  await assert.rejects(localReview(() => true, payload).readPublication(payload, session.signal));
  assert.equal(prompt, undefined);
  await assert.rejects(localReview(request => ({ ...request })).readPublication(payload, session.signal));
  const cancelled = new AbortController();
  await assert.rejects(localReview(request => {
    cancelled.abort();
    return request;
  }).readPublication(payload, cancelled.signal), { code: "cancelled" });
  assert.deepEqual(calls, []);
  const receipt = await consent.readPublication(payload, session.signal);
  assert.equal(prompt.operation, "publication-readback");
  assert.equal(prompt.publisher, publisher);
  assert.equal(prompt.cid, checkpointCid);
  assert.equal(prompt.sequence, 1);
  assert.equal(receipt.publicationAuthorized, false);
  assert.equal(receipt.preservation, "verified-recursive");
  assert.deepEqual(calls, ["id", "pins", [checkpointCid, car.length], "pins", "id"]);
  calls.length = 0;
  await assert.rejects(localReview(() => prompt).readPublication(payload, session.signal));
  assert.deepEqual(calls, []);
  calls.length = 0;
  await assert.rejects(verify(host, text, { ...source, openLocalExport(...args) {
    generation++;
    return source.openLocalExport(...args);
  } }), { code: "unavailable" });
  assert.equal(local.destroyed, true);
  assert.deepEqual(calls, ["id", "pins", [checkpointCid, car.length]]);
  calls.length = 0;
  car[car.length - 1] ^= 1;
  const damaged = await verify();
  assert.equal(damaged.preservation, "unavailable");
  assert.equal(damaged.verifiedBytes, 0);
  assert.equal(damaged.contributionCredit, false);
  assert.equal(damaged.writeAuthorized, false);
  assert.deepEqual(calls, ["id", "pins", [checkpointCid, car.length]]);
  assert.equal(remote, 0);
});

test("retained evidence snapshots the stopped journal before asynchronous comparisons", () => {
  const prior = { schema: 1, head: "a".repeat(64), entries: 1, unresolved: true, recordedBytes: 51 };
  const copy = captureRetainedEvidence(prior);
  prior.unresolved = false;
  prior.head = "b".repeat(64);
  assert.ok(copy.unresolved && Object.isFrozen(copy));
  assert.equal(copy.head, "a".repeat(64));
  for (const changes of [{ entries: 0 }, { entries: 17 }, { head: "x".repeat(64) }, { extra: true },
    { recordedBytes: 0 }, { unresolved: null }, { schema: 2 }])
    assert.throws(() => captureRetainedEvidence({ ...prior, ...changes }));
  assert.throws(() => captureRetainedEvidence(Object.create(prior)));
  assert.throws(() => captureRetainedEvidence(Object.defineProperty({ ...prior }, "entries", { get: () => 1 })));
  assert.equal(captureRetainedEvidence({ ...prior, entries: 0, recordedBytes: 0 }).entries, 0);
});

test("contribution transition separates overlaps, pending aliases and unbound records without credit", async () => {
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  const root = CID.createV1(112, await sha256.digest(Buffer.from("private root")));
  const id = root.toString(), alias = root.toV0().toString(), nodeHash = fingerprint.toString("hex");
  const row = { cid: id, nodeId: peer, confirmedAt: 1200, bytes: "100", label: "private", title: "local" };
  const encode = records => Buffer.from(JSON.stringify({ version: 2, records }));
  const intent = { operation: "pin-recursive", id: "a".repeat(64), nodeHash, cid: alias,
    bytes: 90, issued: 1000, expires: 31000 };
  const pending = { intent, unresolved: true, verifiedAt: null };
  const check = (bytes, changes = {}) => reviewContributionTransition({ bytes, digest: digest(bytes), nodeId: peer,
    nodeHash, now: 5000, records: new Map([[alias, pending]]), ...changes });
  const bytes = encode([row, { ...row, nodeId: null }, { ...row, cid: checkpointCid }]);
  const result = check(bytes);
  assert.deepEqual(result, { overlaps: 1, unbound: 1, unmatched: 1, nativeConfirmed: 0,
    pending: 1, undated: 0, currentUsageBytes: null, contributionCredit: false,
    writeAuthorized: false, removalAuthorized: false });
  const verified = { intent, unresolved: false, verifiedAt: 1300 };
  const confirmed = check(bytes, { records: new Map([[alias, verified]]) });
  assert.equal(confirmed.nativeConfirmed, 1);
  assert.equal(confirmed.overlaps, 1);
  assert.equal(confirmed.contributionCredit, false);
  const view = historicalContributions(new Map([[alias, verified]]), peer, 5000);
  assert.equal(contributionCoverage(view, alias, "verified").verifiedEncodedBytes, 90);
  assert.equal(contributionCoverage(view, id, "verified").verifiedEncodedBytes, 90);
  assert.equal(contributionCoverage(view, alias, "unavailable").verifiedEncodedBytes, null);
  for (const change of [{ digest: "0".repeat(64) }, { nodeHash: "0".repeat(64) },
    { records: new Map([[alias, { ...verified, unresolved: undefined }]]) },
    { records: new Map([[alias, verified], [id, { ...verified, intent: { ...intent, cid: id, id: "b".repeat(64) } }]]) }])
    assert.throws(() => check(bytes, change));
  for (const invalid of [encode([row, row]), encode([{ ...row, confirmedAt: 5001 }]), encode([{ ...row, cid: alias }]),
    encode([{ ...row, nodeId: alias }]), Buffer.from('{"version":2,"version":2,"records":[]}')])
    assert.throws(() => check(invalid));
});

test("saved resource review checks the independent digest and preserves limits without reviving monitoring", () => {
  const now = Date.UTC(2026, 11, 13, 12);
  const sample = { node: peer, at: now - 60000, epoch: 100, incoming: "100", outgoing: "20" };
  const first = emptyAccounting();
  Object.assign(first.settings, { enabled: true, budgetEnabled: true, budgetBytes: "1000" });
  const baseline = advanceAccounting(first, sample).state;
  const state = advanceAccounting(baseline, { ...sample, at: now, incoming: "123", outgoing: "27" },
    { continuous: true }).state;
  const policy = { archiveBytes: 6621, encodedBytes: 6258, blocks: 8, verificationBytes: 19863, milliseconds: 3000 };
  const profile = { version: 1, node: fingerprint.toString("hex"), policy, state };
  const encode = data => Buffer.from(JSON.stringify(data));
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  const review = (data, digest = hash(encode(data)), time = now) =>
    reviewSavedResources(encode(data), fingerprint, digest, "5m", time);
  const result = review(profile);
  const evidence = { legacy: encode(state), profile: encode(profile),
    legacyDigest: hash(encode(state)), profileDigest: hash(encode(profile)) };
  const compare = overrides => reviewHistoryTransition({ ...evidence, ...overrides }, fingerprint, "5m", now);
  const transition = compare();
  const empty = encode({ version: 2, records: [] });
  const journal = { schema: 1, head: "a".repeat(64), entries: 0, unresolved: false, recordedBytes: 0 };
  const floor = { journal, legacyDigest: evidence.legacyDigest, profileDigest: evidence.profileDigest,
    contributionDigest: hash(empty) };
  const snapshot = { records: new Map(), bytes: 0, unresolved: false, head: journal.head };
  const stopped = overrides => reviewStoppedTransition({ history: evidence, evidence: floor,
    contributions: { bytes: empty, digest: hash(empty) }, nodeId: peer, snapshot, range: "5m", now, ...overrides });
  assert.deepEqual(stopped().usage, transition);
  assert.equal(stopped().migrationAuthorized, false);
  assert.throws(() => stopped({ snapshot: { ...snapshot, head: "b".repeat(64) } }));
  assert.throws(() => stopped({ evidence: { ...floor, contributionDigest: hash(encode(state)) } }));
  assert.throws(() => stopped({ nodeId: "different" }));
  assert.deepEqual(transition.saved, result);
  assert.equal(transition.companion.history.combined, "30");
  assert.equal(transition.currentUsageBytes, null);
  assert.equal(transition.monitoringEnabled || transition.contributionCredit ||
    transition.removalAuthorized || transition.writeAuthorized, false);
  assert.ok(!JSON.stringify(transition).includes(peer));
  assert.throws(() => compare({ legacy: encode(baseline) }), /Changed companion/);
  assert.throws(() => compare({ profileDigest: evidence.legacyDigest }), /Invalid saved/);
  assert.throws(() => compare({ legacyDigest: undefined }), /Changed companion/);
  assert.deepEqual(result.preferences, policy);
  assert.equal(result.history.combined, "30");
  assert.equal(result.history.coverage, "partial");
  assert.equal(result.advisory.budgetBytes, "1000");
  assert.equal(result.advisory.enabled, false);
  assert.equal(Object.hasOwn(result.history, "points"), false);
  const extended = structuredClone(profile);
  extended.state.recent[0].privateDetail = peer;
  assert.deepEqual(review(extended), result);
  assert.equal(result.monitoringEnabled, false);
  assert.equal(result.writeAuthorized, false);
  assert.equal(result.currentUsageBytes, null);
  assert.ok(Object.isFrozen(result.preferences) && Object.isFrozen(result.advisory));
  assert.ok(!JSON.stringify(result).includes(peer) && !JSON.stringify(result).includes(profile.node));
  assert.equal(review({ ...profile, state: emptyAccounting() }).history.combined, null);
  assert.throws(() => review({ ...profile, state: baseline }, hash(encode(profile))), /Invalid saved profile/);
  assert.throws(() => review(profile, undefined, now - 1), /Future/);
  assert.throws(() => review({ ...profile, node: "0".repeat(64) }), /policy changed/);
  assert.throws(() => review({ ...profile, policy: { ...policy, blocks: 564 } }), /invalid preservation/);
  assert.throws(() => review({ ...profile, extra: true }), /policy changed/);
});

test("native history review preserves partial coverage and excludes live and identifying data", () => {
  const now = Date.UTC(2026, 11, 13, 12);
  const sample = { node: peer, at: now - 60000, epoch: 100, incoming: "100", outgoing: "20" };
  const first = emptyAccounting();
  Object.assign(first.settings, { enabled: true, budgetEnabled: true, budgetBytes: "1000" });
  const baseline = advanceAccounting(first, sample).state;
  const state = advanceAccounting(baseline, { ...sample, at: now, incoming: "123", outgoing: "27" },
    { continuous: true }).state;
  const read = (value, node = fingerprint, time = now) =>
    reviewLegacyBandwidth(Buffer.from(JSON.stringify(value)), node, "5m", time);
  assert.equal(read(baseline).history.combined, null);
  const report = read(state);
  assert.equal(report.history.coverage, "partial");
  assert.equal(report.history.combined, "30");
  assert.equal(report.history.covered, 60000);
  assert.equal(report.currentUsageBytes, null);
  assert.equal(report.monitoringEnabled, false);
  assert.equal(report.advisoryBudgetBytes, "1000");
  assert.ok(!JSON.stringify(report).includes(peer));
  assert.throws(() => read(state, Buffer.alloc(32)));
  assert.throws(() => read(state, fingerprint, now - 1));
  assert.throws(() => read({ ...state, recent: [...state.recent, ...state.recent] }));
  assert.throws(() => reviewLegacyBandwidth(Buffer.alloc(262145), fingerprint, "5m", now));
  const duplicate = JSON.stringify(state).replace('{"version":1', '{"version":1,"version":1');
  assert.throws(() => reviewLegacyBandwidth(Buffer.from(duplicate), fingerprint, "5m", now));
});
const raw = async index => CID.createV1(0x55, await sha256.digest(Buffer.from([index]))).toString();
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

async function sweep({ share = false, size = 0, count = 0, fault } = {}) {
  const calls = [], output = [];
  const roots = Object.fromEntries(await Promise.all(Array.from({ length: count }, async (_, index) =>
    [await raw(index), { Type: "recursive" }])));
  const values = {
    version: { Version: fault === "legacy" ? "0.36.0" : fault === "unknown" ? "0.43.2" : "0.43.1" },
    roots: { Keys: roots }, direct: { Keys: {} },
    repository: { RepoPath: "private-path", RepoSize: size, StorageMax: 10_000_000_000 }
  };
  const stats = { calls: 0, sent: 400, received: 900, active: 30 };
  await readDetails(fingerprint, share, (...fields) => output.push(fields), { stats, async read(name) {
    calls.push(name);
    stats.calls++;
    if (fault === "oversize" && name === "roots") throw Error("Response");
    if (name === "identity") return { ID: fault === "changed" && calls.length > 2 ? "changed" : peer };
    return values[name];
  } });
  return { calls, frame: output[0] };
}

test("the patched inventory scope distinguishes proven zero from unavailable and strips private RPC fields", async () => {
  const { calls, frame } = await sweep();
  assert.deepEqual(calls, ["version", "identity", "roots", "direct", "repository", "identity"]);
  assert.deepEqual(frame.slice(0, 2), ["details", "0.43.1"]);
  assert.deepEqual(approvedReadings(frame[2], false, null, 100_000).metadata, {
    recursive: { records: 0, count: 0, cids: null }, direct: { records: 0, count: 0, cids: null },
    repository: { bytes: 0, target: 10_000_000_000 }
  });
  assert.equal(approvedReadings("-", false, null, 100_000).metadata, null);
});

test("the optional CID inventory preserves exact counts with a bounded first page", async () => {
  const { frame } = await sweep({ share: true, count: 40, size: 850 });
  const { metadata } = approvedReadings(frame[2], true, null, 100_000);
  assert.ok(Object.isFrozen(metadata.recursive.cids) && Object.isFrozen(metadata.repository));
  assert.throws(() => approvedReadings("A", true, null, 100_000), /Invalid metadata frame/);
  assert.equal(metadata.recursive.count, 40);
  assert.equal(metadata.recursive.cids.length, 24);
  assert.deepEqual(metadata.direct, { records: 0, count: 0, cids: [] });
  assert.equal(metadata.repository.bytes, 850);
  assert.throws(() => approvedReadings(frame[2], false, null, 100_000), /Invalid read-only metadata/);
  assert.throws(() => approvedReadings(encode({ ...metadata, repository: { bytes: 850, target: 0, path: "private" } }),
    true, null, 100_000), /Invalid read-only metadata/);
});

test("CID aliases are two pin records and one unique content root", () => {
  const original = CID.parse("QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy");
  const root = original.toV1().toString();
  const item = { Type: "recursive" };
  const pins = pinInventory({ Keys: { [original.toString()]: item, [root]: item } }, "recursive", true);
  assert.deepEqual(pins, { records: 2, count: 1, cids: [root] });
});

test("legacy and unqualified versions, identity changes and oversized inventory return no readings", async () => {
  for (const [fault, reason, count] of [["legacy", "version", 1], ["unknown", "version", 1],
    ["changed", "mismatch", 6], ["oversize", "roots", 3]]) {
    const { calls, frame } = await sweep({ fault });
    assert.deepEqual(frame.slice(0, 2), ["error", reason]);
    assert.equal(calls.length, count);
  }
  for (const version of ["0.36.0", "0.43.1", "0.43.2"]) {
    assert.notEqual(kuboCompatibility(version)?.terminalWrite, true);
  }
});

test("activity samples are optional and must have valid amounts, a bounded interval and a recent timestamp", () => {
  const valid = { observedAt: 85_000, intervalMs: 60_000, incoming: 0, outgoing: 0 };
  assert.throws(() => approvedReadings("-", false, valid, 100_000), /Invalid activity measurement/);
  assert.throws(() => approvedReadings("-", true, valid, 100_000, false), /Invalid activity measurement/);
  assert.throws(() => approvedReadings("-", false, valid, 100_000, "yes"), /Invalid read-only scope/);
  assert.throws(() => approvedReadings("-", false, valid, NaN, true), /Invalid read-only scope/);
  const reading = approvedReadings("-", false, valid, 100_000, true);
  assert.notEqual(reading.sample, valid);
  assert.ok(Object.isFrozen(reading.sample));
  assert.deepEqual(reading.sample, valid);
  assert.deepEqual(currentReadings(reading, 100_001, 74_999).sample, valid);
  assert.equal(currentReadings(reading, 100_001, 75_000).sample, undefined);
  assert.equal(currentReadings(reading, 175_000, 1).sample, undefined);
  assert.equal(currentReadings(reading, 99_999, 0), undefined);
  assert.equal(currentReadings(reading, 100_001, 90_000), undefined);
  assert.equal(currentReadings(reading, 190_000, 1), undefined);
  assert.deepEqual(reading.sample, valid);
  for (const sample of [false, { ...valid, observedAt: 10_000 }, { ...valid, observedAt: 100_001 },
    { ...valid, incoming: -1 }, { ...valid, intervalMs: 10 }, { ...valid, extra: "synthetic" }]) {
    assert.throws(() => approvedReadings("-", false, sample, 100_000, true), /Invalid activity measurement/);
  }
});
