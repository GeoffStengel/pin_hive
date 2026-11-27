import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { Wallet } from "ethers";
import { CID } from "multiformats/basics";
import { APP_CONFIG } from "../js/config.js";
import {
  createFeedStore, createPinContributionStore, createPinTrackingStore, createRemoteReportStore,
  FEED_STORAGE_KEY, LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY, PIN_TRACKING_KEY, pinCommands, readFeedFile
} from "../js/community-store.js";
import { createFeed, identifyFeed, MAX_FEED_BYTES, MAX_FEED_REQUESTS, parseFeedJson } from "../js/feeds.js";
import { checkGatewayHealth, discoverFeed, feedBlockCid, gatewayContentUrl, parseIpnsName } from "../js/gateway.js";
import { createRequestStore } from "../js/request-store.js";
import { nextPublication } from "../js/publication-history.js";
import { formatStorageSize } from "../js/storage-size.js";
import { calculateStoragePlan, parsePlanMegabytes, planMegabytes, readStoragePreference } from "../js/storage-plan.js";
import {
  createRequest, currentUnixTime, makeSignedEnvelope, parseRequestContent,
  REQUEST_DOMAIN, REQUEST_TYPES, requireValidSignature
} from "../js/requests.js";

const cid = "bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm";
const cidV0 = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const wallet = Wallet.createRandom();
const encoder = new TextEncoder();

test("storage planning separates exact measured, remaining and overage bytes", () => {
  assert.equal(calculateStoragePlan(null), null);
  assert.deepEqual(calculateStoragePlan(0n, 20n), {
    capacity: 0n, withinPlan: 0n, remaining: 0n, overage: 20n
  });
  assert.deepEqual(calculateStoragePlan(1_000_000n, 20n), {
    capacity: 1_000_000n, withinPlan: 20n, remaining: 999_980n, overage: 0n
  });
  assert.equal(calculateStoragePlan(500_000_000n, 900_000_000n).overage, 400_000_000n);
});

test("legacy storage preferences retain exact effective plans without writing the original key", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null };
  const legacy = APP_CONFIG.legacyPreferencesStorageKey;
  const current = APP_CONFIG.preferencesStorageKey;
  assert.equal(readStoragePreference(storage).bytes, 250_000_000n);
  for (const [amount, reserve, expected] of [[500, 50, 250_000_000n], [501, 30, 350_700_000n],
    [7, 40, 4_200_000n], [0, 50, 0n], [500, undefined, 250_000_000n]]) {
    const record = JSON.stringify({ storageMb: amount, spareCapacityPercent: reserve });
    values.set(legacy, record);
    assert.equal(readStoragePreference(storage).bytes, expected);
    assert.equal(readStoragePreference(storage).bytes, expected);
    assert.equal(values.get(legacy), record);
    assert.equal(parsePlanMegabytes(planMegabytes(expected)), expected);
  }
  values.set(legacy, JSON.stringify({ storageMb: -1, spareCapacityPercent: 40 }));
  assert.throws(() => readStoragePreference(storage), /could not be migrated/);
  values.set(current, JSON.stringify({ version: 2, planBytes: "500000001", custom: true }));
  assert.deepEqual(readStoragePreference(storage), { bytes: 500_000_001n, custom: true });
  values.set(current, JSON.stringify({ version: 2, planBytes: "10000000000001" }));
  assert.throws(() => readStoragePreference(storage), /could not be read/);
  assert.equal(parsePlanMegabytes("0.000001"), 1n);
  assert.equal(parsePlanMegabytes("500.0000001"), null);
});

test("removing a subscription or publication preserves the other association to the same feed", async () => {
  const saved = new Map();
  const store = createFeedStore(() => ({
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value)
  }), null);
  const feed = await createFeed([await signed("Published and subscribed")]);
  const address = await feedBlockCid(encoder.encode(feed.text));
  const evidence = { cid: address, nodeId: cidV0, observedAt: Date.now() };
  const source = { kind: "ipfs", address, subscribedAt: Date.now() };
  await store.recordPublication(feed.text, evidence);
  await store.save(feed.text, source);
  await store.remove(feed.feed.feedId, "source");
  assert.deepEqual((await store.list())[0].publication, evidence);
  assert.equal((await store.list())[0].source.kind, "local");
  await store.save(feed.text, source);
  await store.remove(feed.feed.feedId, "publication");
  assert.equal((await store.list())[0].publication, undefined);
  assert.deepEqual((await store.list())[0].source, source);
});

test("publication versions use only the same wallet's verified, unambiguous retained history", async () => {
  const envelope = await signed("Publication history fixture");
  const secondWallet = Wallet.createRandom();
  async function report(sequence, { parent, publisher = wallet, name = "", source = "local", retained = true } = {}) {
    const { text } = await createFeed([envelope], {
      publisherName: name, publisherAddress: publisher.address, sequence,
      previousSnapshotCid: parent?.publication.cid, previousFeedId: parent?.feed.feedId,
      sign: ({ domain, types, message }) => publisher.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
    });
    return { ...await parseFeedJson(text), source: { kind: source },
      ...(retained ? { publication: { cid: await feedBlockCid(encoder.encode(text)) } } : {}) };
  }
  const first = await report(1);
  const draft = await report(2, { parent: first, retained: false });
  const second = await report(2, { parent: first });
  assert.deepEqual(nextPublication([draft], wallet.address), { sequence: 1, previousSnapshotCid: "", previousFeedId: "" });
  assert.deepEqual(nextPublication([first, draft], wallet.address), {
    sequence: 2, previousSnapshotCid: first.publication.cid, previousFeedId: first.feed.feedId
  });
  assert.deepEqual(nextPublication([second, first], wallet.address), {
    sequence: 3, previousSnapshotCid: second.publication.cid, previousFeedId: second.feed.feedId
  });
  assert.equal(nextPublication([first], secondWallet.address).sequence, 1);
  assert.equal(nextPublication([first, await report(1, { name: "Separate history" })], wallet.address).manual, true);
  assert.equal(nextPublication([await report(2, { parent: first, source: "imported", retained: false })], wallet.address).manual, true);
  assert.equal(nextPublication([{ error: "Saved record could not be read" }], wallet.address).manual, true);
});

test("storage summaries prefer decimal MB and GB while retaining very small and exact byte measurements", () => {
  for (const [value, expected] of [[0, "0 MB"], ["1", "1 byte"], [20n, "20 bytes"], [850, "850 bytes"], [999, "999 bytes"],
    [1_000, "0.001 MB"], [25_000, "0.025 MB"], [850_000, "0.85 MB"], ["6650023", "6.65 MB"],
    [250_000_000, "250 MB"], [500_000_000, "500 MB"], [1_500_000_000n, "1.5 GB"], [1_000_000_000_000n, "1,000 GB"]]) {
    assert.equal(formatStorageSize(value), expected);
  }
  assert.equal(formatStorageSize(1_000_000), "1 MB");
  assert.equal(formatStorageSize(1_000_000_000), "1 GB");
  assert.equal(formatStorageSize(0, { exact: true }), "0 bytes");
  assert.equal(formatStorageSize("6650023", { exact: true }), "6,650,023 bytes");
  for (const invalid of [null, "", -1, 1.5, Infinity]) assert.equal(formatStorageSize(invalid), "Unavailable");
});

test("health probes are HEAD-only, do not follow redirects, and differentiate HTTP failure and timeout", async () => {
  const calls = [];
  const result = await checkGatewayHealth(cid, { fetcher: (url, options) => {
    calls.push([url, options.method, options.credentials, options.redirect]);
    return Promise.resolve(new Response(null, { status: url.includes("ipfs.io") ? 200 : 302 }));
  } });
  assert.deepEqual(result.map(({ state }) => state), ["responded", "redirected"]);
  assert.match(result[1].detail, /redirected/);
  assert.deepEqual(calls, [[`https://ipfs.io/ipfs/${cid}`, "HEAD", "omit", "manual"],
    [`https://${cid}.ipfs.dweb.link/`, "HEAD", "omit", "manual"]]);
  await assert.rejects(checkGatewayHealth("http://127.0.0.1:5001", { fetcher: () => assert.fail("Unsafe URL fetched") }), /CID/);
  const failure = await checkGatewayHealth(cid, { timeoutMs: 1, fetcher: async (url, { signal }) => {
    if (url.includes("ipfs.io")) return new Response(null, { status: 429 });
    await new Promise((resolve) => setTimeout(resolve, 15));
    signal.throwIfAborted();
  } });
  assert.equal(failure[0].detail, "HTTP 429");
  assert.deepEqual(failure.map(({ state }) => state), ["rate-limited", "timeout"]);
  const ambiguous = await checkGatewayHealth(cid, { fetcher: async (url) => {
    if (url.includes("ipfs.io")) return new Response(null, { status: 503 });
    throw new TypeError("Failed to fetch");
  } });
  assert.deepEqual(ambiguous.map(({ state }) => state), ["http-error", "inconclusive"]);
  assert.match(ambiguous[1].detail, /inspection link may still load/);
});

test("remote pin reports stay local, deduplicate by label and CID, and can be removed", async () => {
  const storage = memoryStorage();
  const reports = createRemoteReportStore(() => storage, null);
  await reports.save(cidV0, "Operator A");
  await reports.save(CID.parse(cidV0).toV1().toString(), "operator a");
  assert.equal(reports.list(cidV0).length, 1);
  assert.equal(reports.list(cid).length, 0);
  assert.throws(() => reports.save(cid, "\u202eunsafe"), /operator label/);
  await reports.remove(cidV0, "operator a");
  assert.equal(reports.list(cidV0).length, 0);
});

async function signed(title, overrides = {}) {
  const request = { ...createRequest(parseRequestContent(cid, title), wallet.address), ...overrides };
  return makeSignedEnvelope(request, await wallet.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request));
}

function record(envelope) {
  return { requestId: envelope.request.requestId, envelope };
}

async function feedWith(records, fields = {}) {
  const content = { formatVersion: 1, createdAt: currentUnixTime(), requests: records, ...fields };
  return JSON.stringify({ ...content, feedId: await identifyFeed(content) });
}

function memoryStorage() {
  const records = new Map();
  return { getItem: (key) => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) };
}

test("contribution history separates nodes, deduplicates aliases, and preserves unassigned v1 history", async () => {
  const storage = memoryStorage();
  const nodeId = cidV0;
  const otherNode = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const alias = CID.parse(cidV0).toV1().toString();
  const legacy = JSON.stringify({ version: 1, records: [{ cid: alias, confirmedAt: 123, bytes: "6650023" }] });
  storage.setItem(LEGACY_PIN_CONTRIBUTIONS_KEY, legacy);
  const contributions = createPinContributionStore(() => storage, null);
  await contributions.measure(cidV0, nodeId, "130");
  assert.equal(contributions.list()[0].nodeId, null);
  assert.equal(contributions.list()[0].bytes, "6650023");
  assert.equal(storage.getItem(PIN_CONTRIBUTIONS_KEY), null);
  await contributions.record(cidV0, { nodeId, title: "<img src=x>" });
  assert.equal(contributions.list()[0].bytes, null);
  await contributions.measure(cidV0, nodeId, "18446744073709551616");
  assert.equal(contributions.list()[0].bytes, null);
  await contributions.measure(cidV0, nodeId, "130");
  await contributions.setLabel(alias, nodeId, " My pin ");
  assert.throws(() => contributions.setLabel(alias, nodeId, "bad\u202elabel"), /label/);
  await contributions.record(alias, { nodeId });
  await contributions.record(alias, { nodeId: otherNode, bytes: "260" });
  const restored = createPinContributionStore(() => storage, null);
  assert.deepEqual(restored.list().map(({ nodeId, bytes, label }) => [nodeId, bytes, label]), [
    [otherNode, "260", ""], [nodeId, "130", "My pin"], [null, "6650023", ""]
  ]);
  assert.equal(restored.list()[1].title, "<img src=x>");
  assert.equal(storage.getItem(LEGACY_PIN_CONTRIBUTIONS_KEY), legacy);
  const corrupted = JSON.stringify({ version: 1, records: [{ cid: cidV0, confirmedAt: 1, bytes: "130" }] });
  storage.setItem(PIN_CONTRIBUTIONS_KEY, corrupted);
  await assert.rejects(contributions.record(cid, { nodeId }), /could not be read/);
  assert.equal(storage.getItem(PIN_CONTRIBUTIONS_KEY), corrupted);
});

test("builds a versioned feed and round-trips exact v1 envelopes through JSON", async () => {
  const [first, second] = await Promise.all([signed("First"), signed("Second")]);
  const previousFeedId = `sha256:${"a".repeat(64)}`;
  const { feed, text } = await createFeed([first, second], { publisherName: " Local volunteer ", previousFeedId });
  assert.deepEqual(feed.publisher, { name: "Local volunteer" });
  assert.equal(feed.previousFeedId, previousFeedId);
  const { entries } = await parseFeedJson(text);
  assert.deepEqual(entries.map(({ envelope }) => envelope), [first, second]);
  entries.forEach(({ status, envelope }) => {
    assert.equal(status, "verified");
    assert.equal(requireValidSignature(envelope), wallet.address);
  });
  const reordered = { requests: feed.requests.map(({ requestId, envelope }) => ({ envelope, requestId })),
    previousFeedId, feedId: feed.feedId, publisher: feed.publisher, createdAt: feed.createdAt, formatVersion: 1 };
  assert.equal((await parseFeedJson(JSON.stringify(reordered))).feed.feedId, feed.feedId);
  assert.notEqual(await identifyFeed({ ...feed, requests: [...feed.requests].reverse() }), feed.feedId);
  const digest = createHash("sha256").update('{"a":[{"b":"é","c":null},true],"z":1}').digest("hex");
  assert.equal(await identifyFeed({ z: 1, feedId: "excluded", a: [{ c: null, b: "é" }, true] }), `sha256:${digest}`);
});

test("signed snapshots bind metadata and retain independent request verification", async () => {
  const publisher = Wallet.createRandom();
  const envelope = await signed("A request from another wallet");
  const previous = await createFeed([envelope]);
  const previousSnapshotCid = await feedBlockCid(encoder.encode(previous.text));
  let typedData;
  const result = await createFeed([envelope], {
    publisherAddress: publisher.address, publisherName: "Community library", sequence: 2, previousSnapshotCid,
    async sign(payload) {
      typedData = payload;
      return publisher.signTypedData(payload.domain, { FeedSnapshot: payload.types.FeedSnapshot }, payload.message);
    }
  });
  const { feed } = result;
  assert.equal(feed.formatVersion, 2);
  assert.equal(feed.previousSnapshotCid, previousSnapshotCid);
  assert.equal(result.publisherAddress, publisher.address);
  assert.equal(requireValidSignature(result.entries[0].envelope), wallet.address);
  assert.equal(typedData.domain.name, "PinHive Feed Snapshot");
  assert.equal(typedData.primaryType, "FeedSnapshot");
  assert.equal(typedData.message.digest, `0x${feed.feedId.slice(7)}`);
  assert.equal((await parseFeedJson(JSON.stringify(feed))).publisherAddress, publisher.address);
  assert.notEqual(await feedBlockCid(encoder.encode(JSON.stringify(feed))), await feedBlockCid(encoder.encode(result.text)));
  await assert.rejects(parseFeedJson(JSON.stringify({ ...feed, sequence: 3 })), /identifier does not match/);
  const forged = { ...feed, publisher: { address: wallet.address } };
  forged.feedId = await identifyFeed(forged);
  await assert.rejects(parseFeedJson(JSON.stringify(forged)), /does not match the publisher/);
  const invalid = { ...envelope, request: { ...envelope.request, title: "Changed request" } };
  const signedInvalid = { ...feed, requests: [record(invalid)] };
  signedInvalid.feedId = await identifyFeed(signedInvalid);
  signedInvalid.publisherSignature = await publisher.signTypedData(typedData.domain,
    { FeedSnapshot: typedData.types.FeedSnapshot }, { digest: `0x${signedInvalid.feedId.slice(7)}` });
  const checked = await parseFeedJson(JSON.stringify(signedInvalid));
  assert.equal(checked.publisherAddress, publisher.address);
  assert.equal(checked.entries[0].status, "invalid");
  await assert.rejects(createFeed([envelope], {
    publisherAddress: publisher.address, sequence: 1, previousSnapshotCid,
    sign: () => assert.fail("Invalid metadata reached the wallet")
  }), /sequence of at least 2/);
});

test("malformed manifests, hash mismatches, unsupported versions and oversized feeds are rejected", async () => {
  const request = await signed("Valid");
  const { feed } = await createFeed([request]);
  await assert.rejects(parseFeedJson("{"), /valid JSON/);
  await assert.rejects(parseFeedJson("[]"), /schema/);
  await assert.rejects(parseFeedJson(JSON.stringify({ ...feed, publisher: { name: "Changed" } })), /does not match/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { formatVersion: 3 })), /unsupported/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { formatVersion: 2 })), /signed feed publisher/);
  await assert.rejects(parseFeedJson(await feedWith([], { previousFeedId: "bad" })), /1 to 100/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { previousFeedId: "bad" })), /previous feed/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { publisher: { name: "bad\nname" } })), /single-line publisher/);
  await assert.rejects(parseFeedJson(await feedWith(Array(MAX_FEED_REQUESTS + 1).fill(null))), /1 to 100/);
  await assert.rejects(parseFeedJson("é".repeat(MAX_FEED_BYTES / 2 + 1)), /256 KiB/);
  await assert.rejects(readFeedFile(new Blob([new Uint8Array(MAX_FEED_BYTES + 1)])), /256 KiB/);
  await assert.rejects(readFeedFile(new Blob([Uint8Array.of(0xc0)])), /valid UTF-8/);
  await assert.rejects(createFeed([request, request]), /already appears/);
});

test("valid records survive tampered, duplicate, malformed and expired records in one feed", async () => {
  const now = currentUnixTime();
  const [valid, tampered, expired] = await Promise.all([
    signed("Genuine"), signed("Before tampering"), signed("Expired", { createdAt: now - 20, expiresAt: now - 1 })
  ]);
  const changed = { ...tampered, request: { ...tampered.request, title: "After tampering" } };
  const report = await parseFeedJson(await feedWith([null, record(valid), record(changed), record(valid), record(expired)]), now);
  assert.deepEqual(report.entries.map(({ status }) => status), ["invalid", "verified", "invalid", "duplicate", "expired"]);
  assert.deepEqual(report.entries[1].envelope, valid);
  assert.match(report.entries[2].message, /does not match the requester/);
  assert.equal(report.entries[2].envelope, undefined);
});

test("distinct signed payloads with the same nonce conflict and the local store never overwrites the original", async () => {
  const first = await signed("First variant");
  const second = await signed("Second variant", { requestId: first.request.requestId });
  const unrelated = await signed("Other good request");
  const report = await parseFeedJson(await feedWith([record(first), record(unrelated), record(second)]));
  assert.deepEqual(report.entries.map(({ status }) => status), ["conflict", "verified", "conflict"]);

  const storage = memoryStorage();
  const requests = createRequestStore(() => storage, null);
  const legacy = JSON.stringify([{ title: "Legacy data", cid: cidV0 }]);
  storage.setItem(APP_CONFIG.catalogStorageKey, legacy);
  await requests.initialize();
  await requests.saveSigned(first, { sourceFeedId: report.feed.feedId });
  await assert.rejects(requests.saveSigned(first), /already saved locally/);
  await assert.rejects(requests.saveSigned(second), /different signed payload/);
  assert.equal(requests.list()[0].sourceFeedId, report.feed.feedId);
  assert.deepEqual(requests.list()[0].envelope, first);
  assert.equal(requests.list()[1].title, "Legacy data");
  assert.equal(storage.getItem(APP_CONFIG.catalogStorageKey), legacy);
});

test("feed import persistence rejects concurrent duplicate feeds and preserves stored data during quota and corruption errors", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const { text, feed } = await createFeed([await signed("Saved record")]);
  const other = await createFeed([await signed("Second record")]);
  const results = await Promise.allSettled([store.save(text, { kind: "local" }), store.save(text, { kind: "imported" })]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.match(results.find(({ status }) => status === "rejected").reason.message, /already saved/);
  assert.equal((await store.list())[0].feed.feedId, feed.feedId);

  const raw = storage.getItem(FEED_STORAGE_KEY);
  const decoded = JSON.parse(raw);
  decoded.records.push({ id: other.feed.feedId, text: "damaged JSON" });
  storage.setItem(FEED_STORAGE_KEY, JSON.stringify(decoded));
  const read = await store.list();
  assert.equal(read[0].feed.feedId, feed.feedId);
  assert.match(read[1].error, /valid JSON/);
  await store.remove(other.feed.feedId);
  assert.equal((await store.list()).length, 1);

  const set = storage.setItem;
  storage.setItem = () => { throw new Error("QuotaExceededError"); };
  await assert.rejects(store.save(other.text, { kind: "imported" }), /storage quota/);
  assert.equal((await store.list())[0].feed.feedId, feed.feedId);
  storage.setItem = set;
  storage.setItem(FEED_STORAGE_KEY, "corrupted root");
  await assert.rejects(store.save(other.text, { kind: "imported" }), /original browser data was kept/);
  assert.equal(storage.getItem(FEED_STORAGE_KEY), "corrupted root");
});

test("snapshot refresh preserves the selected publisher and immutable bytes and cannot recreate a removed subscription", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const envelope = await signed("Subscribed snapshot");
  const { text, feed } = await createFeed([envelope], {
    publisherAddress: wallet.address, sequence: 1,
    sign: ({ domain, types, message }) => wallet.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
  });
  const source = { kind: "ipfs", address: await feedBlockCid(encoder.encode(text)) };
  const pinnedSource = { ...source, subscribedAt: 1_000, lastRefreshAt: 1_000, expectedPublisher: wallet.address };
  await store.save(text, { kind: "imported" });
  await assert.rejects(store.save(text, { ...pinnedSource, expectedPublisher: Wallet.createRandom().address }), /selected publisher/);
  assert.equal((await store.list())[0].source.kind, "imported");
  await store.save(text, pinnedSource);
  const [previous] = await store.list();
  assert.deepEqual(previous.source, pinnedSource);
  await assert.rejects(store.refresh(previous, `${text}\n`, source, 1_500), /immutable feed/);
  assert.equal((await store.list())[0].source.lastRefreshAt, 1_000);
  await store.refresh(previous, text, source, 2_000);
  await store.refresh(previous, text, source, 1_500);
  const [updated] = await createFeedStore(() => storage, null).list();
  assert.deepEqual(updated.source, { ...pinnedSource, lastRefreshAt: 2_000 });
  assert.equal(updated.text, text);
  await store.remove(feed.feedId);
  await assert.rejects(store.refresh(updated, text, source, 3_000), /subscription changed/);
  assert.deepEqual(await store.list(), []);
});

test("keeps publication evidence distinct from discovery and preserves the exact saved snapshot", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const { text } = await createFeed([await signed("Published snapshot")]);
  const cid = await feedBlockCid(encoder.encode(text));
  const evidence = { cid, nodeId: cidV0, observedAt: 2_000 };
  await assert.rejects(store.recordPublication(text, { ...evidence, cid: cidV0 }), /publication evidence is invalid/);
  await store.recordPublication(text, evidence);
  const [beforeDiscovery] = await store.list();
  assert.equal(beforeDiscovery.source.kind, "local");
  assert.deepEqual(beforeDiscovery.publication, evidence);
  await store.save(text, { kind: "ipfs", address: cid, subscribedAt: 3_000, lastRefreshAt: 3_000 });
  const [afterDiscovery] = await store.list();
  assert.equal(afterDiscovery.source.kind, "ipfs");
  assert.deepEqual(afterDiscovery.publication, evidence);
  assert.equal(afterDiscovery.text, text);
});

test("followed publisher refresh accepts signed succession and retains the checkpoint after rollback, fork, or failure", async () => {
  const signer = Wallet.createRandom();
  const untrusted = Wallet.createRandom();
  const envelope = await signed("Followed community archive");
  async function snapshot(sequence, previousSnapshotCid = "", publisher = signer) {
    const { text } = await createFeed([envelope], {
      sequence, previousSnapshotCid, publisherAddress: publisher.address,
      sign: ({ domain, types, message }) => publisher.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
    });
    return { text, cid: await feedBlockCid(encoder.encode(text)) };
  }
  const first = await snapshot(1);
  const second = await snapshot(2, first.cid);
  const third = await snapshot(3, second.cid);
  const fork = await snapshot(2);
  const spoof = await snapshot(4, third.cid, untrusted);
  const distant = await snapshot(9, third.cid);
  let resolved = third.text;
  const resolvedName = parseIpnsName(cidV0);
  const byCid = new Map([[first.cid, first.text], [second.cid, second.text], [third.cid, third.text]]);
  const calls = [];
  const lookup = async (kind, address, { timeoutMs }) => {
    calls.push({ kind, address });
    assert.ok(timeoutMs <= 6_000);
    if (kind === "ipns") {
      assert.equal(address, resolvedName);
      if (!resolved) throw new Error("Gateway unavailable");
      return { text: resolved };
    }
    return { text: byCid.get(address) };
  };
  const store = createFeedStore(() => memory, null);
  const memory = memoryStorage();
  const followed = await store.follow(cidV0, signer.address, first.cid, lookup);
  assert.equal(followed.source.cid, first.cid);
  resolved = fork.text;
  await assert.rejects(store.refreshPublisher(followed, lookup), /does not link/);
  resolved = third.text;
  await store.refreshPublisher(followed, lookup);
  assert.ok(calls.some(({ address }) => address === second.cid));
  const [latest] = await store.list();
  assert.equal(latest.feed.sequence, 3);
  assert.equal(latest.source.cid, third.cid);
  for (const [text, error] of [[first.text, /older or conflicting/], [spoof.text, /not signed by the selected publisher/],
    [distant.text, /more than four/], [null, /Gateway unavailable/]]) {
    resolved = text;
    await assert.rejects(store.refreshPublisher(latest, lookup), error);
    assert.equal((await store.list())[0].source.cid, third.cid);
  }
});

test("pin status persists across instances, tracks equivalent CIDs once, and rejects invalid status and command input", async () => {
  const storage = memoryStorage();
  const createStore = () => createPinTrackingStore(() => storage, null);
  const store = createStore();
  const equivalent = CID.parse(cidV0).toV1().toString();
  await store.set(cidV0, "interested");
  assert.equal(createStore().statusFor(equivalent), "interested");
  await store.set(equivalent, "planning");
  await store.set(cidV0, "attempted");
  assert.equal(store.countPinned(), 0);
  await store.set(equivalent, "pinned");
  assert.equal(createStore().countPinned(), 1);
  assert.deepEqual(pinCommands(cidV0), [`ipfs pin add ${cidV0}`, `ipfs pin ls ${cidV0}`, "ipfs pin verify"]);
  assert.throws(() => pinCommands(`${cid}; ipfs daemon`), /valid CID/);
  assert.throws(() => store.set(cid, "replica-confirmed"), /valid personal pin status/);
  await store.set(equivalent, "");
  assert.equal(store.statusFor(cidV0), "");
  storage.setItem(PIN_TRACKING_KEY, '{"version":1,"records":[{"cid":"bad","status":"pinned"}]}');
  assert.throws(() => store.countPinned(), /original browser data was kept/);
});

test("discovery validates IPFS and IPNS and refuses unsafe destinations before fetching", async () => {
  const avoided = () => assert.fail("An unsafe address reached fetch");
  for (const invalid of ["file:///tmp/feed", "https://ipfs.io/path", "10.0.0.1", "news.local", "localhost",
    "x@y.example.com", "a..example.com", "good.example.com:443", "example.com%2F..", "a.example.com?query", cid]) {
    await assert.rejects(discoverFeed("ipns", invalid, { fetcher: avoided }), /IPNS peer key or public DNSLink/);
  }
  for (const invalid of [`ipfs://${cid}/asset`, "http://127.0.0.1:5001", cidV0, cid + "/hidden"]) {
    await assert.rejects(discoverFeed("ipfs", invalid, { fetcher: avoided }), /valid CID|raw SHA-256|without a file path/);
  }
  await assert.rejects(discoverFeed("https", cid, { fetcher: avoided }), /IPFS CID or IPNS name/);
  assert.equal(parseIpnsName("Example.COM"), "example.com");
  const peer = parseIpnsName(cidV0);
  assert.match(peer, /^k51|^k2/);
  assert.equal(parseIpnsName(peer), peer);
  assert.equal(gatewayContentUrl(cid), `https://ipfs.io/ipfs/${cid}`);
  assert.throws(() => gatewayContentUrl("javascript:alert(1)"), /valid CID/);
});

test("raw IPFS discovery verifies exact bytes, while IPNS only records an unverified source", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const { text } = await createFeed([await signed("Gateway feed")]);
  const rawCid = await feedBlockCid(encoder.encode(text));
  const result = await discoverFeed("ipfs", rawCid, { fetcher: async (url, options) => {
    assert.equal(url, `https://ipfs.io/ipfs/${rawCid}?format=raw`);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Accept, "application/vnd.ipld.raw");
    return new Response(text);
  } });
  assert.deepEqual(result, { text, source: { kind: "ipfs", address: rawCid } });
  await store.save(result.text, result.source);
  assert.deepEqual((await store.list())[0].source, result.source);
  await assert.rejects(discoverFeed("ipfs", rawCid, { fetcher: async () => new Response(`${text}\n`) }), /bytes do not match/);
  await assert.rejects(store.save(`${text}\n`, result.source), /source information is invalid/);
  const ipns = await discoverFeed("ipns", "example.com", { fetcher: async (url) => {
    assert.equal(url, "https://ipfs.io/ipns/example.com");
    return new Response(text);
  } });
  assert.deepEqual(ipns.source, { kind: "ipns", address: "example.com" });
});

test("discovery extracts CID share links and always uses the configured HTTPS gateway", async () => {
  const { text } = await createFeed([await signed("Shared archive")]);
  const address = await feedBlockCid(encoder.encode(text));
  const fetcher = async (url) => {
    assert.equal(url, `https://ipfs.io/ipfs/${address}?format=raw`);
    return new Response(text);
  };
  for (const input of [address, `ipfs://${address}`,
    `https://gateway.example/ipfs/${address}?query=ignored#fragment`, `https://${address}.ipfs.dweb.link/`]) {
    assert.deepEqual(await discoverFeed("ipfs", input, { fetcher }), { text, source: { kind: "ipfs", address } });
  }
});

test("gateway response sizes, redirects, HTTP errors, network failures, and timeouts are bounded", async () => {
  const get = (fetcher, timeoutMs) => discoverFeed("ipns", "example.com", { fetcher, timeoutMs });
  await assert.rejects(get(async () => new Response("x", { headers: { "content-length": String(MAX_FEED_BYTES + 1) } })), /exceeds/);
  await assert.rejects(get(async () => new Response(new Uint8Array(MAX_FEED_BYTES + 1))), /exceeds/);
  await assert.rejects(get(async () => ({ redirected: true })), /redirect/);
  await assert.rejects(get(async () => new Response("missing", { status: 404 })), /HTTP 404/);
  await assert.rejects(get(async () => { throw new TypeError("offline"); }), /could not be reached/);
  await assert.rejects(get(async (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }), 10), /timed out/);
});
