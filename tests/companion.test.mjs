import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CID, digest } from "multiformats/basics";
import { Wallet } from "ethers";
import { startCompanion } from "../companion/server.mjs";
import { requireLoopbackOrigin } from "../companion/kubo.mjs";
import { budgetBytesFromGigabytes, budgetGigabytesFromBytes } from "../js/bandwidth-budget.js";
import { cidIdentity } from "../js/cid.js";
import { COMPANION_API_VERSION, LOCAL_PREVIEW_MAX_BYTES, NODE_ACTIVITY_CAPABILITY } from "../js/companion-config.js";
import { createFeed, identifyFeed, MAX_FEED_BYTES } from "../js/feeds.js";
import { feedBlockCid } from "../js/gateway.js";
import { createRequest, makeSignedEnvelope, parseRequestContent, REQUEST_DOMAIN, REQUEST_TYPES } from "../js/requests.js";

const siteOrigin = "http://127.0.0.1:8000";
const phrase = "test-only phrase for local pairing";
const cid = "bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm";
const otherCid = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const nodeId = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
const rpcWithoutIdentity = ({ route }) => route !== "/api/v0/id";
const compatibilityProbe = { method: "POST", route: "/api/v0/version", query: {} };
const isCompatibilityProbe = ({ route }) => route === compatibilityProbe.route;
const statusPath = (value = cid) => `/pin-status?${new URLSearchParams({ cid: value })}`;

test("companion enforces its authenticated observation budget and advertises Retry-After", async (t) => {
  const { send, pair } = await fixture(t);
  const token = await pair();
  const path = `/cid-size?${new URLSearchParams({ cid })}`;
  for (let check = 0; check < 10; check++) assert.equal((await send(path, { token })).status, 200);
  const blocked = await send(path, { token });
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Cooling down/);
  assert.ok(Number(blocked.headers["retry-after"]) > 0);
  assert.equal((await send(path)).status, 401);
});

test("bandwidth preferences and history require authenticated fixed routes", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-bandwidth-api-"));
  const { send, pair } = await fixture(t, { bandwidthFile: join(directory, "bandwidth.json") });
  t.after(() => rm(directory, { recursive: true, force: true }));
  assert.equal((await send("/health")).body.bandwidthAccounting, "local-v1");
  assert.equal((await send("/bandwidth-accounting")).status, 401);
  const token = await pair();
  assert.equal((await send("/bandwidth-accounting", { token, origin: "https://elsewhere.invalid" })).status, 403);
  for (const query of ["range=anything", "range=1h&range=7d", "target=private"]) {
    assert.equal((await send(`/bandwidth-accounting?${query}`, { token })).status, 400);
  }
  const { body } = await send("/bandwidth-accounting?range=30d", { token });
  assert.equal(body.state, "paused");
  assert.equal(body.billing.combined, null);
  const settings = { enabled: "false", budgetEnabled: "true", budgetBytes: "120000000000", billingDay: "29", alerts: "true" };
  const set = (body) => send("/bandwidth-settings", { method: "POST", token, body });
  assert.equal((await set({ ...settings, billingDay: "32" })).status, 400);
  assert.equal((await set({ ...settings, budgetBytes: "0" })).status, 400);
  assert.equal((await set(settings)).body.settings.budgetBytes, settings.budgetBytes);
  assert.equal((await set({ ...settings, budgetEnabled: "false" })).body.settings.budgetEnabled, false);
  assert.equal((await send("/bandwidth-accounting?range=5m", { token })).body.settings.billingDay, 29);
});

test("an existing byte budget survives a companion restart until the user explicitly saves a decimal GB correction", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-budget-restart-"));
  const bandwidthFile = join(directory, "bandwidth.json");
  const first = await fixture(t, { bandwidthFile });
  t.after(() => rm(directory, { recursive: true, force: true }));
  const preferences = { enabled: "false", budgetEnabled: "true", budgetBytes: "5", billingDay: "31", alerts: "true" };
  const token = await first.pair();
  const saved = await first.send("/bandwidth-settings", { method: "POST", token, body: preferences });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.settings.budgetBytes, "5");
  assert.equal(budgetGigabytesFromBytes(saved.body.settings.budgetBytes), "0.000000005");
  await new Promise((resolve) => first.companion.close(resolve));
  const restarted = await fixture(t, { bandwidthFile });
  const restartedToken = await restarted.pair();
  const get = () => restarted.send("/bandwidth-accounting", { token: restartedToken });
  assert.equal((await get()).body.settings.budgetBytes, "5");
  const body = { ...preferences, budgetBytes: budgetBytesFromGigabytes("5") };
  const updated = await restarted.send("/bandwidth-settings", { token: restartedToken, method: "POST", body });
  assert.equal(updated.body.settings.budgetBytes, "5000000000");
  await new Promise((resolve) => restarted.companion.close(resolve));
  const reopened = await fixture(t, { bandwidthFile });
  const reopenedToken = await reopened.pair();
  const { settings } = (await reopened.send("/bandwidth-accounting", { token: reopenedToken })).body;
  assert.equal(settings.budgetBytes, "5000000000");
  assert.equal(budgetGigabytesFromBytes(settings.budgetBytes), "5");
  assert.equal(settings.billingDay, 31);
});

test("node activity exposes only authenticated aggregates and counts objects only on request", async (t) => {
  const { fake, send, pair } = await fixture(t);
  const route = "/node-activity";
  assert.equal((await send("/health")).body.nodeActivity, NODE_ACTIVITY_CAPABILITY);
  assert.equal((await send(route)).status, 401);
  const token = await pair();
  assert.equal((await send(route, { token, origin: "https://other.invalid" })).status, 403);
  assert.equal((await send(route, { token, method: "POST" })).status, 405);
  for (const query of ["repository=private", "repo=full", "repository=size&repository=full"]) {
    assert.equal((await send(`${route}?${query}`, { token })).status, 400);
  }
  assert.deepEqual(fake.calls, []);
  const summary = await send(route + "?repository=size", { token });
  assert.equal(summary.status, 200);
  assert.equal(summary.headers["cache-control"], "no-store");
  assert.deepEqual(summary.body.repository, { bytes: "1200", limit: "10000000000" });
  assert.equal(summary.body.nodeId, nodeId);
  assert.equal(summary.body.peers, 1);
  const { sampledAt, ...traffic } = summary.body.bandwidth;
  assert.ok(Number.isSafeInteger(sampledAt));
  assert.deepEqual(traffic, { totalIn: "0", totalOut: "0", rateIn: 0, rateOut: 0 });
  assert.doesNotMatch(JSON.stringify(summary.body), /C:\/private|\/ip4\//);
  assert.equal((await send(route, { token })).status, 429);
  fake.swarm = { Peers: null };
  fake.bandwidthJson = '{"TotalIn":9223372036854775807,"TotalOut":0,"RateIn":0,"RateOut":0}';
  const counted = await send(route + "?repository=full", { token });
  assert.deepEqual(counted.body.repository, { bytes: "1200", limit: "10000000000", objects: "4" });
  assert.equal(counted.body.bandwidth.totalIn, "9223372036854775807");
  assert.equal(counted.body.peers, 0);
  assert.equal((await send(route + "?repository=full", { token })).status, 429);
  assert.deepEqual(fake.calls.filter(({ route }) => route === "/api/v0/repo/stat").map(({ query }) => query["size-only"]), ["true", "false"]);
  assert.ok(fake.calls.every(({ route, method }) =>
    method === "POST" && ["/api/v0/version", "/api/v0/id", "/api/v0/stats/bw", "/api/v0/swarm/peers", "/api/v0/repo/stat"].includes(route)));
  assert.deepEqual(fake.calls.filter(isCompatibilityProbe), [compatibilityProbe, compatibilityProbe]);
});

test("node activity bounds malformed and oversized results and discards readings from a changed node", async (t) => {
  const { fake, send, pair } = await fixture(t);
  const token = await pair();
  fake.bandwidth = { TotalIn: -1, TotalOut: 0, RateIn: 0, RateOut: 0 };
  fake.swarm = { Peers: [{ Peer: otherCid, Addr: "x".repeat(512 * 1024) }] };
  const { body } = await send("/node-activity", { token });
  assert.deepEqual(body, { nodeId, bandwidth: null, peers: null, repository: null });
  assert.equal(fake.calls.some(({ route }) => route === "/api/v0/repo/stat"), false);
  fake.idReplies = [nodeId, otherCid];
  assert.deepEqual((await send("/node-activity?repository=full", { token })).body, { state: "node-changed", nodeId: otherCid });
});

test("node activity rejects overlap and cancels upstream reads when the browser leaves", async (t) => {
  const { fake, send, pair } = await fixture(t);
  const token = await pair();
  const started = Promise.withResolvers();
  const closed = Promise.withResolvers();
  fake.holdBandwidth = (response) => {
    response.once("close", closed.resolve);
    started.resolve();
  };
  const controller = new AbortController();
  const check = send("/node-activity", { token, signal: controller.signal });
  await started.promise;
  assert.equal((await send("/node-activity?repository=full", { token })).status, 409);
  controller.abort();
  await assert.rejects(check, { name: "AbortError" });
  await closed.promise;
});

test("offline content routes require pairing, reject unsupported data, and bound Kubo reads", async (t) => {
  const { fake, send, pair } = await fixture(t);
  const route = `/content-preview?cid=${otherCid}`;
  assert.equal((await send("/health")).body.localRead, "offline-v1");
  assert.equal((await send(route)).status, 401);
  const token = await pair();
  assert.equal((await send(route, { token, origin: "https://elsewhere.invalid" })).status, 403);
  assert.equal((await send(route + "&other=x", { token })).status, 400);
  assert.equal((await send(`/publication-bytes?cid=${otherCid}`, { token })).status, 400);
  assert.equal(fake.calls.length, 0);
  const missing = await send(route, { token });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.diagnostic.code, "preview-local-missing");
  fake.previewError = "this dag node is a directory";
  const directory = await send(route, { token });
  assert.equal(directory.status, 415);
  assert.equal(directory.body.diagnostic.code, "preview-directory");
  fake.previewError = "this dag node is not a regular file";
  assert.equal((await send(route, { token })).body.diagnostic.code, "preview-unsupported");
  fake.previewError = "unknown failure from a private node path";
  const failed = await send(route, { token });
  assert.equal(failed.status, 502);
  assert.equal(failed.body.diagnostic.code, "preview-failed");
  assert.doesNotMatch(JSON.stringify(failed.body), /private node path/);
  fake.previewError = "";
  fake.files.set(otherCid, Buffer.from("<html>unsafe</html>"));
  assert.equal((await send(route, { token })).status, 415);
  fake.files.set(otherCid, Buffer.alloc(LOCAL_PREVIEW_MAX_BYTES + 1, 65));
  assert.equal((await send(route, { token })).status, 413);
  const bytes = Buffer.from('{"notice":"<script>inert</script>"}');
  fake.files.set(otherCid, bytes);
  const preview = await send(route, { token });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body, bytes);
  assert.equal(preview.headers["content-disposition"], "attachment");
  assert.equal(preview.headers["x-content-type-options"], "nosniff");
  for (let index = 0; index < fake.calls.length; index += 2) {
    assert.deepEqual(fake.calls[index], compatibilityProbe);
    assert.deepEqual(fake.calls[index + 1], { method: "POST", route: "/api/v0/cat",
      query: { offline: "true", timeout: "500ms", length: String(LOCAL_PREVIEW_MAX_BYTES + 1), arg: otherCid } });
  }
  const address = await feedBlockCid(bytes);
  fake.blocks.set(address, bytes);
  const publication = await send(`/publication-bytes?cid=${address}`, { token });
  assert.deepEqual(publication.body, bytes);
  assert.equal(fake.calls.at(-1).route, "/api/v0/block/get");
  assert.equal(fake.calls.at(-1).query.offline, "true");
});

async function fixture(t, { readTimeoutMs = 500, pinTimeoutMs = 1_000, feedTimeoutMs = 500, bandwidthFile, isolatedFixture = true } = {}) {
  const fake = { calls: [], pins: new Map(), blocks: new Map(), files: new Map(), published: [], pinMode: "success", statusMode: "normal",
    reachable: true, nodeId };
  const announced = Promise.withResolvers();
  const release = Promise.withResolvers();
  fake.pinStarted = announced.promise;
  fake.releasePin = release.resolve;
  const verification = Promise.withResolvers();
  const verificationRelease = Promise.withResolvers();
  fake.verificationStarted = verification.promise;
  fake.releaseVerification = verificationRelease.resolve;
  const rpc = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    fake.calls.push({ method: req.method, route: url.pathname, query: Object.fromEntries(url.searchParams) });
    const reply = (code, value) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (url.pathname === "/debug/metrics/prometheus") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      return res.end("process_start_time_seconds 1.7e+09\n");
    }
    if (!fake.reachable) return reply(503, { Message: "Kubo unavailable" });
    if (url.pathname === "/api/v0/id") {
      const id = fake.idReplies?.length ? fake.idReplies.shift() : fake.nodeId;
      return id ? reply(200, { ID: id, Addresses: ["/ip4/127.0.0.1"] }) : reply(503, { Message: "Identity lookup failed" });
    }
    if (url.pathname === "/api/v0/version") return reply(200, { Version: fake.version ?? "0.36.0" });
    const target = url.searchParams.get("arg");
    if (url.pathname === "/api/v0/block/put") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const upload = await new Response(Buffer.concat(chunks), { headers: req.headers }).formData();
      const bytes = Buffer.from(await upload.get("file").arrayBuffer());
      const cid = await feedBlockCid(bytes);
      fake.published.push(bytes);
      if (fake.feedMode === "reject") return reply(500, { Message: "block rejected" });
      if (fake.feedMode === "timeout") return reply(500, { Message: "context deadline exceeded" });
      fake.blocks.set(cid, bytes);
      if (fake.feedMode !== "unpinned") fake.pins.set(cid, "recursive");
      if (fake.feedMode === "node-changed-after-write") fake.nodeId = otherCid;
      if (fake.feedMode === "wrong-cid") return reply(200, { Key: otherCid });
      return reply(200, { Key: cid, Size: bytes.length });
    }
    if (url.pathname === "/api/v0/block/get") {
      if (!fake.blocks.has(target)) return reply(404, { Message: "block missing" });
      res.writeHead(200, { "Content-Type": "application/vnd.ipld.raw" });
      return res.end(fake.feedMode === "wrong-bytes" ? Buffer.from("corrupt") : fake.blocks.get(target));
    }
    if (url.pathname === "/api/v0/cat") {
      if (fake.previewError) return reply(500, { Message: fake.previewError });
      if (!fake.files.has(target)) return reply(500, { Message: `block was not found locally (offline): ipld: could not find ${target}` });
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      return res.end(fake.files.get(target));
    }
    if (url.pathname === "/api/v0/repo/stat") {
      if (fake.waitForRepository) await fake.waitForRepository();
      return reply(200, { RepoPath: "C:/private",
        NumObjects: url.searchParams.get("size-only") === "true" ? 0 : 4, SizeStat: { RepoSize: 1200, StorageMax: "10000000000" } });
    }
    if (url.pathname === "/api/v0/stats/bw") {
      if (fake.holdBandwidth) return fake.holdBandwidth(res);
      if (fake.bandwidthJson) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(fake.bandwidthJson);
      }
      return reply(200, fake.bandwidth ?? { TotalIn: 0, TotalOut: 0, RateIn: 0, RateOut: 0 });
    }
    if (url.pathname === "/api/v0/swarm/peers") return reply(200, fake.swarm ?? {
      Peers: [{ Peer: otherCid, Addr: "/ip4/127.0.0.1/tcp/4001" }, { Peer: otherCid, Addr: "/ip4/127.0.0.1/tcp/4002" }]
    });
    if (url.pathname === "/api/v0/dag/stat") return reply(200, fake.dagStats ?? { DagStats: [{ Cid: target, Size: "600", NumBlocks: 7 }] });
    if (url.pathname === "/api/v0/pin/ls") {
      if (!target) {
        if (fake.badMetrics && url.searchParams.get("type") === "direct") return reply(200, { Keys: [] });
        if (fake.emptyDirect && url.searchParams.get("type") === "direct") return reply(200, {});
        const type = url.searchParams.get("type");
        const roots = type === "recursive" ? fake.roots ?? [cid] : fake.directRoots ?? [otherCid];
        return reply(200, { Keys: Object.fromEntries(roots.map((root) => [root, { Type: type, Name: "Private name" }])) });
      }
      if (fake.holdVerification && fake.pins.get(target) === "recursive") {
        verification.resolve();
        await verificationRelease.promise;
      }
      if (fake.statusMode === "malformed") return reply(200, { Keys: [] });
      if (fake.statusMode === "hold-until-timeout") return;
      if (fake.statusMode === "error") return reply(500, { Message: "failed to open local repository at C:/private/" });
      if (fake.statusMode === "wrong-target") return reply(500, { Message: `path '${otherCid}' is not pinned` });
      if (!fake.pins.has(target)) return reply(500, { Message: `path '/ipfs/${target}' is not pinned` });
      const listing = { Keys: { [target]: { Type: fake.pins.get(target) } } };
      return reply(200, fake.statusMode === "wrapped" ? { PinLsList: listing } : listing);
    }
    if (url.pathname === "/api/v0/pin/add") {
      announced.resolve();
      if (fake.pinMode === "hang") return;
      if (fake.pinMode === "hold") await release.promise;
      if (fake.pinMode === "fail") return reply(500, { Message: "could not retrieve a block" });
      if (fake.pinMode !== "missing-after-add") fake.pins.set(target, "recursive");
      if (fake.nodeAfterPin) fake.nodeId = fake.nodeAfterPin;
      if (fake.statusAfterPin) fake.statusMode = fake.statusAfterPin;
      return reply(200, { Pins: [target] });
    }
    return reply(404, { Message: "Unexpected mock operation" });
  });
  rpc.listen(0, "127.0.0.1");
  await once(rpc, "listening");
  const companion = await startCompanion({ siteOrigin, kuboOrigin: `http://127.0.0.1:${rpc.address().port}`,
    phrase, port: 0, kuboTimeouts: { readTimeoutMs, pinTimeoutMs, feedTimeoutMs }, bandwidthFile, isolatedFixture });
  t.after(async () => {
    release.resolve();
    verificationRelease.resolve();
    const close = (server) => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await Promise.all([close(rpc), close(companion)]);
  });

  function send(path, { method = "GET", body, token, origin = siteOrigin, headers = {}, signal } = {}) {
    const payload = typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body);
    const outgoing = {
      ...(origin === null ? {} : { Origin: origin }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
      ...headers
    };
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: companion.address().port, path, method, headers: outgoing, signal }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const raw = Buffer.concat(chunks);
          const body = res.headers["content-type"] === "application/octet-stream" ? raw : raw.length ? JSON.parse(raw) : undefined;
          resolve({ status: res.statusCode, headers: res.headers, body });
        });
        res.on("error", reject);
      });
      req.on("error", reject);
      req.end(payload);
    });
  }

  async function pair() {
    const result = await send("/pair", { method: "POST", body: { phrase } });
    assert.equal(result.status, 200);
    assert.equal(result.headers["cache-control"], "no-store");
    assert.match(result.body.token, /^[a-f0-9]{64}$/);
    return result.body.token;
  }

  async function intent(token, target = cid) {
    const result = await send("/pin-intent", { method: "POST", token, body: { cid: target } });
    assert.equal(result.status, 200);
    const { cid: confirmedCid, confirmation } = result.body;
    assert.equal(confirmedCid, target);
    assert.match(confirmation, /^[a-f0-9]{64}$/);
    return { cid: confirmedCid, confirmation };
  }

  function pin(token, body) {
    return send("/pin", { method: "POST", token, body });
  }

  return { send, pair, intent, pin, fake, companion };
}

async function signedFeed() {
  const signer = Wallet.createRandom();
  const request = createRequest(parseRequestContent(cid, "Community snapshot fixture"), signer.address);
  const envelope = makeSignedEnvelope(request, await signer.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request));
  const report = await createFeed([envelope], {
    publisherAddress: signer.address, sequence: 1,
    sign: ({ domain, types, message }) => signer.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
  });
  return { ...report, signer };
}

test("feed publication requires a same-session confirmation and verifies the exact retained block without duplicate writes", async (t) => {
  const { send, pair, fake } = await fixture(t);
  const { text: original } = await signedFeed();
  const text = `\n${original}\r\n`;
  const expected = await feedBlockCid(Buffer.from(text));
  const prepare = (token, body = text, origin) => send("/feed-publication-intent", { method: "POST", token, body, origin });
  const publish = (token, body) => send("/feed-publication", { method: "POST", token, body });
  assert.equal((await prepare(undefined)).status, 401);
  const firstToken = await pair();
  assert.equal((await prepare(firstToken, text, "https://unrelated.example")).status, 403);
  assert.equal((await prepare(firstToken, " ".repeat(MAX_FEED_BYTES + 1))).status, 413);
  assert.equal((await prepare(firstToken, "{}")).status, 400);
  assert.equal((await publish(firstToken, { cid: expected, confirmation: "a".repeat(64) })).status, 409);
  const first = await prepare(firstToken);
  assert.deepEqual(fake.published, []);
  assert.equal(first.body.cid, expected);
  assert.equal(first.body.nodeId, nodeId);
  const confirmation = { cid: first.body.cid, confirmation: first.body.confirmation };
  const token = await pair();
  assert.equal((await publish(firstToken, confirmation)).status, 401);
  assert.equal((await publish(token, confirmation)).status, 409);
  const next = await prepare(token);
  const approved = { cid: next.body.cid, confirmation: next.body.confirmation };
  assert.equal((await publish(token, { ...approved, cid: otherCid })).status, 409);
  assert.deepEqual((await publish(token, approved)).body, { state: "published", cid: expected, nodeId });
  const beforeWrite = fake.calls.slice(0, fake.calls.findIndex(({ route }) => route === "/api/v0/block/put"));
  assert.deepEqual(beforeWrite.find(({ route }) => route === "/api/v0/pin/ls")?.query,
    { arg: expected, type: "all", stream: "false", offline: "true", timeout: "500ms" });
  assert.deepEqual(fake.published, [Buffer.from(text)]);
  assert.equal((await publish(token, approved)).status, 409);
  const retry = await prepare(token);
  assert.deepEqual((await publish(token, { cid: expected, confirmation: retry.body.confirmation })).body,
    { state: "already-published", cid: expected, nodeId });
  assert.equal(fake.published.length, 1);
  assert.ok(fake.calls.some(({ route, query }) => route === "/api/v0/block/get" && query.offline === "true"));
  assert.deepEqual(fake.calls.find(({ route }) => route === "/api/v0/block/put").query,
    { "cid-codec": "raw", mhtype: "sha2-256", pin: "true", timeout: "500ms" });
});

test("publication rejects invalid request or publisher signatures, a changed node, mismatched readback, and a timeout", async (t) => {
  const { send, pair, fake } = await fixture(t);
  const { feed, signer } = await signedFeed();
  const token = await pair();
  const prepare = (body) => send("/feed-publication-intent", { method: "POST", token, body });
  const publish = (prepared) => send("/feed-publication", { method: "POST", token,
    body: { cid: prepared.cid, confirmation: prepared.confirmation } });
  assert.equal((await prepare({ ...feed, publisherSignature: `0x${"0".repeat(130)}` })).status, 400);
  const record = feed.requests[0];
  const tampered = { ...feed, requests: [{ ...record, envelope: { ...record.envelope,
    request: { ...record.envelope.request, title: "A different title" } } }] };
  tampered.feedId = await identifyFeed(tampered);
  tampered.publisherSignature = await signer.signTypedData({ name: "PinHive Feed Snapshot", version: "1", chainId: 1 },
    { FeedSnapshot: [{ name: "digest", type: "bytes32" }] }, { digest: `0x${tampered.feedId.slice(7)}` });
  const invalidRequest = await prepare(tampered);
  assert.equal(invalidRequest.status, 400);
  assert.match(invalidRequest.body.error, /Every included request/);
  let prepared = (await prepare(feed)).body;
  fake.nodeId = otherCid;
  assert.equal((await publish(prepared)).body.state, "node-changed");
  assert.equal(fake.published.length, 0);
  fake.nodeId = nodeId;
  for (const [mode, expected, stage] of [
    ["reject", "publication-failed", "write"], ["timeout", "publication-timeout", "write"],
    ["wrong-cid", "publication-unverified", "write"], ["unpinned", "publication-unverified", "post-write-pin"],
    ["wrong-bytes", "publication-unverified", "written-readback"], ["node-changed-after-write", "publication-unverified", "post-write-node"]
  ]) {
    fake.blocks.clear();
    fake.pins.clear();
    fake.feedMode = mode;
    prepared = (await prepare(feed)).body;
    const { body } = await publish(prepared);
    assert.equal(body.state, expected);
    assert.equal(body.diagnostic.stage, stage);
    assert.equal(body.diagnostic.code, expected);
    if (mode === "wrong-bytes") assert.equal(body.diagnostic.reason, "hash-mismatch");
    if (mode === "node-changed-after-write") assert.equal(body.diagnostic.observed, "node-changed");
  }
});

test("publication diagnostics distinguish Kubo pin-lookup and identity failures before any write", async (t) => {
  const { send, pair, fake } = await fixture(t, { readTimeoutMs: 180 });
  const { text } = await signedFeed();
  const token = await pair();
  const prepare = () => send("/feed-publication-intent", { method: "POST", token, body: text });
  const publish = ({ cid, confirmation }, origin, supplied = token) =>
    send("/feed-publication", { method: "POST", token: supplied, origin, body: { cid, confirmation } });

  fake.idReplies = [null];
  const failedPreparation = await prepare();
  assert.equal(failedPreparation.status, 503);
  assert.deepEqual(failedPreparation.body.diagnostic, {
    stage: "prepare-node", code: "kubo-unavailable", reason: "rejected", rpcMethod: "id",
    rpcHttpStatus: 503, expected: "valid-node-id"
  });
  for (const [mode, reason, status] of [
    ["wrong-target", "rejected", 500], ["error", "rejected", 500], ["malformed", "bad-response", undefined],
    ["hold-until-timeout", "timeout", undefined]
  ]) {
    const prepared = (await prepare()).body;
    fake.statusMode = mode;
    const denied = await publish(prepared, "https://unrelated.example");
    assert.equal(denied.status, 403);
    assert.equal(denied.body.diagnostic, undefined);
    const expired = await publish(prepared, siteOrigin, "a".repeat(64));
    assert.equal(expired.status, 401);
    assert.equal(expired.body.diagnostic, undefined);
    const response = await publish(prepared);
    assert.equal(response.body.state, "verification-unavailable");
    const diagnostic = response.body.diagnostic;
    assert.deepEqual(diagnostic, {
      stage: "existing-pin", code: "verification-unavailable", reason, rpcMethod: "pin/ls", expected: "pin-status",
      ...(status ? { rpcHttpStatus: status } : {})
    });
    assert.doesNotMatch(JSON.stringify(response.body), /C:\/private|Bearer|confirmation/);
    assert.equal((await publish(prepared)).status, 409);
  }
  fake.statusMode = "normal";
  const prepared = (await prepare()).body;
  fake.idReplies = [nodeId, null];
  const { body } = await publish(prepared);
  assert.equal(body.state, "kubo-unavailable");
  assert.equal(body.diagnostic.stage, "pre-write-node-recheck");
  assert.equal(body.diagnostic.rpcMethod, "id");
  assert.equal(body.diagnostic.rpcHttpStatus, 503);
  assert.deepEqual(fake.published, []);
  assert.ok(fake.calls.every(({ route }) => ["/api/v0/version", "/api/v0/id", "/api/v0/pin/ls"].includes(route)));
});

test("only exact IPv4 loopback origins with explicit ports are accepted", () => {
  assert.equal(requireLoopbackOrigin(siteOrigin, "Site"), siteOrigin);
  for (const origin of ["http://localhost:8000", "http://127.1:8000", "http://0.0.0.0:8000",
    "http://192.168.1.2:5001", "https://127.0.0.1:8000", "http://127.0.0.1:8000/",
    "http://user@127.0.0.1:8000", "http://127.0.0.1:8000/path", "http://127.0.0.1"]) {
    assert.throws(() => requireLoopbackOrigin(origin, "Site"), /must be an HTTP origin/);
  }
});

test("blocks unrelated origins, rebinding Host, missing Origin, and unexpected proxy requests", async (t) => {
  const { send, fake, companion } = await fixture(t);
  assert.equal(companion.address().address, "127.0.0.1");
  const good = await send("/health");
  assert.equal(good.status, 200);
  assert.equal(good.headers["access-control-allow-origin"], siteOrigin);
  assert.equal(good.body.apiVersion, COMPANION_API_VERSION);
  for (const options of [
    { origin: "https://remote.invalid" }, { origin: "http://127.0.0.1:8001" }, { origin: null },
    { headers: { Host: `rebound.invalid:${companion.address().port}` } }, { headers: { Host: "127.0.0.1" } }
  ]) {
    const denied = await send("/health", options);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers["access-control-allow-origin"], undefined);
  }
  const preflight = { method: "OPTIONS", headers: { "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization, content-type", "Access-Control-Request-Private-Network": "true" } };
  assert.equal((await send("/pin", preflight)).status, 204);
  assert.equal((await send("/pin", { ...preflight, origin: "https://remote.invalid" })).status, 403);
  assert.equal((await send("/pin", { ...preflight, headers: { ...preflight.headers, "Access-Control-Request-Headers": "x-client" } })).status, 403);
  assert.equal((await send("/api/v0/config/show", { method: "POST", body: {} })).status, 404);
  assert.equal((await send("/ignored/../pin", { method: "POST", body: {} })).status, 404);
  assert.equal((await send("//private.invalid/pin", { method: "POST", body: {} })).status, 400);
  assert.deepEqual(fake.calls, []);
});

test("pairing, request bounds, bearer authorization and session rotation prevent unauthorized pins", async (t) => {
  const { send, pair, pin, fake } = await fixture(t);
  assert.equal((await pin(undefined, { cid, confirmation: "0".repeat(64) })).status, 401);
  assert.equal((await send("/pair", { method: "POST", body: { phrase: "incorrect pairing phrase" } })).status, 401);
  assert.equal((await send("/pair", { method: "POST", body: { phrase: "a".repeat(2050) } })).status, 413);
  assert.equal((await send("/pair", { method: "POST", body: "{" })).status, 400);
  const token = await pair();
  assert.equal((await send("/node", { token: "0".repeat(64) })).status, 401);
  assert.equal((await pin("0".repeat(64), { cid, confirmation: "0".repeat(64) })).status, 401);
  assert.equal((await send("/pin-intent", { method: "POST", token, body: { cid, recursive: "false" } })).status, 400);
  assert.equal((await send("/pin-intent", { method: "POST", token, body: { cid: "ipfs://" + cid } })).status, 400);
  const second = await pair();
  assert.notEqual(second, token);
  assert.equal((await send(statusPath(), { token })).status, 401);
  assert.deepEqual(fake.calls, []);
});

test("queries all local pin types offline and distinguishes unknown lookups from verified absence", async (t) => {
  const { send, pair, fake } = await fixture(t);
  const token = await pair();
  assert.deepEqual((await send("/node", { token })).body, { state: "kubo-connected", version: "0.36.0", nodeId });
  assert.equal((await send(statusPath("../etc/passwd"), { token })).status, 400);
  assert.equal((await send(`${statusPath()}&cid=${otherCid}`, { token })).status, 400);
  assert.equal((await send(statusPath(), { token })).body.state, "not-pinned");
  fake.pins.set(cid, "direct");
  assert.equal((await send(statusPath(), { token })).body.state, "direct");
  fake.pins.set(cid, "indirect");
  assert.equal((await send(statusPath(), { token })).body.state, "indirect");
  fake.pins.set(cid, `indirect through ${otherCid}`);
  assert.equal((await send(statusPath(), { token })).body.state, "indirect");
  fake.pins.set(cid, "recursive");
  assert.equal((await send(statusPath(), { token })).body.state, "pinned");
  fake.statusMode = "wrapped";
  assert.equal((await send(statusPath(), { token })).body.state, "pinned");
  fake.statusMode = "malformed";
  assert.equal((await send(statusPath(), { token })).body.state, "verification-unavailable");
  fake.statusMode = "error";
  assert.deepEqual((await send(statusPath(), { token })).body, { state: "verification-unavailable", nodeId });
  fake.statusMode = "wrong-target";
  assert.deepEqual((await send(statusPath(), { token })).body, { state: "verification-unavailable", nodeId });
  fake.reachable = false;
  assert.equal((await send("/node", { token })).body.state, "kubo-unavailable");
  assert.ok(fake.calls.filter(rpcWithoutIdentity).every(({ route }) => ["/api/v0/version", "/api/v0/pin/ls"].includes(route)));
  assert.ok(fake.calls.filter(({ route }) => route === "/api/v0/pin/ls")
    .every(({ query }) => query.type === "all" && query.offline === "true" && query.arg === cid));
});

for (const publication of [false, true]) {
  test("confirmation validation and expiry protect " + (publication ? "feed publication" : "pinning"), async t => {
    const { pair, intent, pin, send, fake } = await fixture(t);
    const token = await pair();
    const prepare = async () => {
      if (!publication) return intent(token);
      const response = await send("/feed-publication-intent", {
        method: "POST", token, body: (await signedFeed()).text
      });
      assert.equal(response.status, 200);
      const { cid, confirmation } = response.body;
      return { cid, confirmation };
    };
    const submit = body => publication ? send("/feed-publication", { method: "POST", token, body }) : pin(token, body);
    const approved = await prepare();
    const key = approved.confirmation;
    const flip = c => c === "0" ? "1" : "0";
    const before = fake.calls.length;
    for (const confirmation of ["", key.slice(1), key + "0", key + "\n", "A" + key.slice(1),
        "é" + key.slice(1), "g" + key.slice(1), flip(key[0]) + key.slice(1),
        key.slice(0, 63) + flip(key[63]), null, 42, [key]]) {
      const result = await submit({ ...approved, confirmation });
      assert.equal(result.status, typeof confirmation === "string" ? 409 : 400);
    }
    assert.equal(fake.calls.length, before);
    const now = Date.now();
    const clock = t.mock.method(Date, "now", () => now + 120_000);
    assert.equal((await submit(approved)).status, 409);
    assert.equal(fake.calls.length, before);
    clock.mock.restore();
    const next = await prepare();
    assert.equal((await submit(approved)).status, 409);
    assert.equal((await submit(next)).status, 200);
    const count = fake.calls.length;
    assert.equal((await submit(next)).status, 409);
    assert.equal(fake.calls.length, count);
  });
}

test("manual one-use CID confirmation invokes one recursive pin and then verifies it through Kubo", async (t) => {
  const { pair, intent, pin, fake } = await fixture(t);
  const token = await pair();
  assert.equal((await pin(token, { cid, confirmation: "0".repeat(64) })).status, 409);
  const review = await intent(token);
  assert.equal((await pin(token, { ...review, cid: otherCid })).status, 409);
  const lookup = { method: "POST", route: "/api/v0/pin/ls", query: {
    arg: cid, type: "all", stream: "false", offline: "true", timeout: "500ms"
  } };
  assert.deepEqual(fake.calls.filter(rpcWithoutIdentity), [compatibilityProbe, lookup]);
  assert.deepEqual((await pin(token, review)).body, { state: "pinned", nodeId, performed: true });
  assert.equal((await pin(token, review)).status, 409);
  assert.deepEqual(fake.calls.filter(rpcWithoutIdentity), [
    compatibilityProbe, lookup, compatibilityProbe, lookup, compatibilityProbe,
    { method: "POST", route: "/api/v0/pin/add", query: { arg: cid, recursive: "true", progress: "false", timeout: "1000ms" } },
    lookup
  ]);
});

test("an unqualified Kubo can report its version but cannot use terminal operations", async (t) => {
  const { fake, pair, send, intent, pin } = await fixture(t);
  const token = await pair();
  const review = await intent(token, cid);
  fake.calls.length = 0;
  fake.version = "0.43.1";
  assert.equal((await pin(token, review)).status, 409);
  for (const version of ["0.43.1", "0.43.2", "0.43.1-rc1"]) {
    fake.version = version;
    assert.deepEqual((await send("/node", { token })).body, {
      state: "kubo-unavailable", reason: "unsupported-version", version
    });
    assert.equal((await send("/metrics", { token })).status, 409);
    const response = await send("/pin-intent", { token, method: "POST", body: { cid } });
    assert.equal(response.status, 409);
    assert.equal(response.body.confirmation, undefined);
  }
  assert.ok(fake.calls.every(isCompatibilityProbe));
  assert.equal(fake.calls.some(({ route }) => route === "/api/v0/pin/add"), false);
});

test("an installed legacy Kubo reports the version without any terminal operational access", async (t) => {
  const { fake, pair, send } = await fixture(t, { isolatedFixture: false });
  const token = await pair();
  assert.deepEqual((await send("/node", { token })).body, {
    state: "kubo-unavailable", reason: "unsupported-version", version: "0.36.0"
  });
  assert.equal((await send("/metrics", { token })).status, 409);
  assert.equal((await send("/pin-intent", { token, method: "POST", body: { cid } })).status, 409);
  assert.ok(fake.calls.every(isCompatibilityProbe));
});

test("incomplete or ambiguous DAG statistics never become measurements", async (t) => {
  const { fake, send, pair } = await fixture(t);
  const token = await pair();
  const complete = { Cid: cid, Size: "600", NumBlocks: 7 };
  for (const DagStats of [[], [{ ...complete, NumBlocks: 0 }], [{ ...complete, Cid: otherCid }],
    [complete, complete], [{ ...complete, Size: "-1" }]]) {
    fake.dagStats = { DagStats };
    assert.deepEqual((await send("/cid-size?cid=" + cid, { token })).body, { nodeId, size: null });
  }
  const measurements = fake.calls.filter(({ route }) => route === "/api/v0/dag/stat");
  assert.equal(measurements.length, 5);
  for (const { method, query } of measurements) {
    assert.equal(method, "POST");
    assert.deepEqual(query, { arg: cid, progress: "false", offline: "true", timeout: "500ms" });
  }
  assert.ok(fake.calls.every(({ route }) => ["/api/v0/version", "/api/v0/id", "/api/v0/dag/stat"].includes(route)));
});

test("diagnostics require pairing, limit each RPC, and return only typed storage evidence", async (t) => {
  const { send, pair, fake } = await fixture(t);
  assert.equal((await send("/metrics")).status, 401);
  assert.equal((await send("/recursive-pins?offset=0")).status, 401);
  assert.equal((await send(`/cid-size?cid=${cid}`)).status, 401);
  assert.deepEqual(fake.calls, []);
  const token = await pair();
  assert.equal((await send("/metrics?path=repo/stat", { token })).status, 404);
  assert.equal((await send("/cid-size?cid=https://127.0.0.1", { token })).status, 400);
  assert.deepEqual((await send("/metrics", { token })).body, {
    nodeId,
    repository: { bytes: "1200", limit: "10000000000" },
    pins: { count: 2, recursive: 1, direct: 1, roots: [{ cid, type: "recursive" }, { cid: otherCid, type: "direct" }] }
  });
  assert.deepEqual((await send(`/cid-size?cid=${cid}`, { token })).body, { nodeId, size: { bytes: "600", blocks: "7" } });
  assert.deepEqual(fake.calls.filter(isCompatibilityProbe), [compatibilityProbe, compatibilityProbe]);
  assert.ok(fake.calls.filter(call => !isCompatibilityProbe(call)).every(({ route, query, method }) => ["/api/v0/id", "/api/v0/repo/stat", "/api/v0/dag/stat", "/api/v0/pin/ls"].includes(route) &&
    method === "POST" && query.offline === "true"));
  fake.emptyDirect = true;
  assert.equal((await send("/metrics", { token })).body.pins.count, 1);
  fake.badMetrics = true;
  assert.equal((await send("/metrics", { token })).body.pins, null);
});

test("a completed observation cannot return protected data to a replaced session", async (t) => {
  const { send, pair, fake } = await fixture(t);
  const oldToken = await pair();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  t.after(release.resolve);
  fake.waitForRepository = async () => {
    started.resolve();
    await release.promise;
  };
  const observation = send("/metrics", { token: oldToken });
  await started.promise;
  const newToken = await pair();
  release.resolve();
  const result = await observation;
  assert.equal(result.status, 401);
  assert.deepEqual(Object.keys(result.body), ["error"]);
  assert.equal((await send("/metrics", { token: newToken })).body.repository.bytes, "1200");
});

test("an existing recursive pin prevents confirmation, including one added after consent was prepared", async (t) => {
  const { send, pair, intent, pin, fake } = await fixture(t);
  const token = await pair();
  const prepare = () => send("/pin-intent", { method: "POST", token, body: { cid } });
  fake.pins.set(cid, "recursive");
  assert.deepEqual((await prepare()).body, { state: "pinned", nodeId });
  fake.pins.set(cid, `indirect through ${otherCid}`);
  const reviewed = await intent(token);
  fake.pins.set(cid, "recursive");
  assert.deepEqual((await pin(token, reviewed)).body, { state: "pinned", nodeId });
  assert.equal((await pin(token, reviewed)).status, 409);
  assert.ok(fake.calls.filter(rpcWithoutIdentity).every(({ route }) => ["/api/v0/version", "/api/v0/pin/ls"].includes(route)));
});

test("Kubo can store only one CID spelling and equivalent DAG-PB roots still suppress confirmation", async (t) => {
  const { send, pair, fake, intent, pin } = await fixture(t);
  const token = await pair();
  const alias = cidIdentity(otherCid);
  fake.pins.set(otherCid, "recursive");
  assert.deepEqual((await send(statusPath(alias), { token })).body, { state: "pinned", nodeId });
  assert.deepEqual((await send("/pin-intent", { method: "POST", token, body: { cid: alias } })).body, { state: "pinned", nodeId });
  assert.ok(fake.calls.some(({ query }) => query.arg === alias));
  assert.ok(fake.calls.some(({ query }) => query.arg === otherCid));
  assert.equal(fake.calls.some(({ route }) => route.endsWith("/pin/add")), false);
  fake.pins.clear();
  const review = await intent(token, otherCid);
  fake.pins.set(alias, "recursive");
  assert.deepEqual((await pin(token, { ...review, cid: alias })).body, { state: "pinned", nodeId });
});

test("a confirmation is bound to the original node and the write must be verified on that same node", async (t) => {
  const { send, pair, intent, pin, fake } = await fixture(t);
  const token = await pair();
  const prepared = await intent(token);
  fake.nodeId = otherCid;
  assert.deepEqual((await pin(token, prepared)).body, { state: "node-changed", nodeId: otherCid });
  assert.equal(fake.calls.some(({ route }) => route.endsWith("/pin/add")), false);
  assert.deepEqual((await send("/node", { token })).body, { state: "kubo-connected", version: "0.36.0", nodeId: otherCid });
  const preparedAgain = await intent(token);
  fake.nodeAfterPin = nodeId;
  assert.deepEqual((await pin(token, preparedAgain)).body, { state: "node-changed", nodeId, performed: true });
});

test("recursive inventory is bounded, paged, and deduplicates CID aliases", async (t) => {
  const { send, pair, fake } = await fixture(t);
  const token = await pair();
  const roots = Array.from({ length: 24 }, (_, index) =>
    CID.createV1(0x55, digest.create(0x12, new Uint8Array(32).fill(index))).toString());
  fake.roots = [...roots, otherCid, cidIdentity(otherCid)];
  for (const query of ["", "?offset=-1", "?offset=0&offset=1", "?offset=012", "?host=example.com"]) {
    assert.equal((await send(`/recursive-pins${query}`, { token })).status, 400);
  }
  const first = (await send("/recursive-pins?offset=0", { token })).body;
  const second = (await send("/recursive-pins?offset=20", { token })).body;
  assert.equal(first.nodeId, nodeId);
  assert.equal(first.total, 25);
  assert.equal(first.nextOffset, 20);
  assert.equal(second.nextOffset, null);
  assert.equal(first.revision, second.revision);
  assert.deepEqual([...first.roots, ...second.roots], [...roots, cidIdentity(otherCid)].sort());
  fake.roots.pop();
  assert.equal((await send("/recursive-pins?offset=0", { token })).body.revision, first.revision);
  fake.roots.shift();
  assert.notEqual((await send("/recursive-pins?offset=0", { token })).body.revision, first.revision);
});

test("explicit inventory is paired, canonical, sorted, and separate from the legacy recursive page", async (t) => {
  const { send, pair, fake } = await fixture(t);
  const path = "/recursive-pins?offset=0&types=explicit";
  assert.equal((await send("/health")).body.pinInventory, "explicit");
  assert.equal((await send(path)).status, 401);
  assert.equal(fake.calls.length, 0);
  const token = await pair();
  const canonical = cidIdentity(otherCid);
  fake.roots = [otherCid, canonical];
  fake.directRoots = [canonical, cid];
  const response = await send(path, { token });
  assert.equal(response.status, 200);
  assert.equal(response.body.total, 2);
  assert.equal(response.body.nextOffset, null);
  assert.deepEqual(response.body.pins.find((root) => root.cid === canonical), { cid: canonical, type: "recursive", name: "Private name" });
  assert.deepEqual(response.body.pins.find((root) => root.cid === cid), { cid, type: "direct", name: "Private name" });
  assert.equal(fake.calls.filter(({ query }) => query.names === "true").length, 2);
  assert.deepEqual((await send("/recursive-pins?offset=0", { token })).body.roots, [canonical]);
  assert.equal((await send(path + "&types=explicit", { token })).status, 400);
  fake.badMetrics = true;
  assert.equal((await send(path, { token })).status, 503);
  assert.ok(fake.calls.filter(({ route }) => route === "/api/v0/pin/ls").every(({ query }) => query.offline === "true" &&
    ["recursive", "direct"].includes(query.type)));
});

test("unknown pin status blocks both preparation and the final write until Kubo can verify again", async (t) => {
  const { send, pair, intent, pin, fake } = await fixture(t);
  const token = await pair();
  fake.statusMode = "error";
  const result = await send("/pin-intent", { method: "POST", token, body: { cid } });
  assert.deepEqual(result.body, { state: "verification-unavailable", nodeId });
  fake.statusMode = "normal";
  const reviewed = await intent(token);
  fake.statusMode = "error";
  assert.deepEqual((await pin(token, reviewed)).body, { state: "verification-unavailable", nodeId });
  assert.ok(fake.calls.filter(rpcWithoutIdentity).every(({ route }) => ["/api/v0/version", "/api/v0/pin/ls"].includes(route)));
});

test("pin outcomes distinguish Kubo rejection from missing or unavailable verification", async (t) => {
  const { pair, intent, pin, fake } = await fixture(t);
  const token = await pair();
  fake.pinMode = "fail";
  assert.equal((await pin(token, await intent(token))).body.state, "pin-failed");
  fake.pinMode = "missing-after-add";
  assert.equal((await pin(token, await intent(token))).body.state, "not-pinned");
  fake.pinMode = "success";
  fake.statusAfterPin = "error";
  assert.equal((await pin(token, await intent(token))).body.state, "verification-unavailable");
});

test("an active pin blocks concurrent confirmations and reports in-progress on a read-only check", async (t) => {
  const { send, pair, intent, pin, fake } = await fixture(t);
  fake.pinMode = "hold";
  fake.holdVerification = true;
  const token = await pair();
  const review = await intent(token);
  const first = pin(token, review);
  await fake.pinStarted;
  assert.deepEqual((await send(statusPath(), { token })).body, { state: "pinning", nodeId });
  const second = await pair();
  assert.equal((await send("/pin-intent", { method: "POST", token: second, body: { cid: otherCid } })).status, 409);
  assert.equal((await pin(second, review)).status, 409);
  fake.releasePin();
  await fake.verificationStarted;
  assert.deepEqual((await send(statusPath(), { token: second })).body, { state: "verifying", nodeId });
  fake.releaseVerification();
  assert.equal((await first).body.state, "pinned");
  assert.equal(fake.calls.filter(({ route }) => route === "/api/v0/pin/add").length, 1);
});

test("network timeout keeps an uncertain pin from overlapping another until it can be verified", async (t) => {
  const { send, pair, intent, pin, fake } = await fixture(t, { readTimeoutMs: 180, pinTimeoutMs: 80 });
  fake.pinMode = "hang";
  const token = await pair();
  assert.equal((await pin(token, await intent(token))).body.state, "pin-timeout");
  assert.deepEqual((await send(statusPath(), { token })).body, { state: "not-pinned", nodeId, uncertain: true });
  const blocked = await send("/pin-intent", { method: "POST", token, body: { cid: otherCid } });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /previous pin result is unknown/);
  fake.pins.set(cid, "recursive");
  assert.equal((await send(statusPath(), { token })).body.state, "pinned");
  assert.equal((await intent(token, otherCid)).cid, otherCid);
});
