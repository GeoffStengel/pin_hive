import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { test } from "node:test";
import { CID, digest } from "multiformats/basics";
import { Wallet } from "ethers";
import { startCompanion } from "../companion/server.mjs";
import { requireLoopbackOrigin } from "../companion/kubo.mjs";
import { cidIdentity } from "../js/cid.js";
import { COMPANION_API_VERSION } from "../js/companion-config.js";
import { createFeed, identifyFeed, MAX_FEED_BYTES } from "../js/feeds.js";
import { feedBlockCid } from "../js/gateway.js";
import { createRequest, makeSignedEnvelope, parseRequestContent, REQUEST_DOMAIN, REQUEST_TYPES } from "../js/requests.js";

const siteOrigin = "http://127.0.0.1:8000";
const phrase = "test-only phrase for local pairing";
const cid = "bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm";
const otherCid = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const nodeId = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
const rpcWithoutIdentity = ({ route }) => route !== "/api/v0/id";
const statusPath = (value = cid) => `/pin-status?${new URLSearchParams({ cid: value })}`;

async function fixture(t, { readTimeoutMs = 500, pinTimeoutMs = 1_000, feedTimeoutMs = 500 } = {}) {
  const fake = { calls: [], pins: new Map(), blocks: new Map(), published: [], pinMode: "success", statusMode: "normal",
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
    if (!fake.reachable) return reply(503, { Message: "Kubo unavailable" });
    if (url.pathname === "/api/v0/id") return reply(200, { ID: fake.nodeId, Addresses: ["/ip4/127.0.0.1"] });
    if (url.pathname === "/api/v0/version") return reply(200, { Version: "0.36.0" });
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
      if (fake.feedMode === "wrong-cid") return reply(200, { Key: otherCid });
      return reply(200, { Key: cid, Size: bytes.length });
    }
    if (url.pathname === "/api/v0/block/get") {
      if (!fake.blocks.has(target)) return reply(404, { Message: "block missing" });
      res.writeHead(200, { "Content-Type": "application/vnd.ipld.raw" });
      return res.end(fake.feedMode === "wrong-bytes" ? Buffer.from("corrupt") : fake.blocks.get(target));
    }
    if (url.pathname === "/api/v0/repo/stat") return reply(200, { RepoPath: "C:/private", SizeStat: { RepoSize: 1200, StorageMax: "10000000000" } });
    if (url.pathname === "/api/v0/dag/stat") return reply(200, { DagStats: [{ Cid: target, Size: "600", NumBlocks: 7 }] });
    if (url.pathname === "/api/v0/pin/ls") {
      if (!target) {
        if (fake.badMetrics && url.searchParams.get("type") === "direct") return reply(200, { Keys: [] });
        if (fake.emptyDirect && url.searchParams.get("type") === "direct") return reply(200, {});
        const type = url.searchParams.get("type");
        const roots = type === "recursive" ? fake.roots ?? [cid] : [otherCid];
        return reply(200, { Keys: Object.fromEntries(roots.map((root) => [root, { Type: type, Name: "Private name" }])) });
      }
      if (fake.holdVerification && fake.pins.get(target) === "recursive") {
        verification.resolve();
        await verificationRelease.promise;
      }
      if (fake.statusMode === "malformed") return reply(200, { Keys: [] });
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
    phrase, port: 0, kuboTimeouts: { readTimeoutMs, pinTimeoutMs, feedTimeoutMs } });
  t.after(async () => {
    release.resolve();
    verificationRelease.resolve();
    const close = (server) => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await Promise.all([close(rpc), close(companion)]);
  });

  function send(path, { method = "GET", body, token, origin = siteOrigin, headers = {} } = {}) {
    const payload = typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body);
    const outgoing = {
      ...(origin === null ? {} : { Origin: origin }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
      ...headers
    };
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: companion.address().port, path, method, headers: outgoing }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString();
          resolve({ status: res.statusCode, headers: res.headers, body: raw ? JSON.parse(raw) : undefined });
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
  for (const [mode, expected] of [["timeout", "publication-timeout"], ["wrong-cid", "publication-unverified"],
    ["unpinned", "publication-unverified"], ["wrong-bytes", "publication-unverified"]]) {
    fake.blocks.clear();
    fake.pins.clear();
    fake.feedMode = mode;
    prepared = (await prepare(feed)).body;
    assert.equal((await publish(prepared)).body.state, expected);
  }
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

test("manual one-use CID confirmation invokes one recursive pin and then verifies it through Kubo", async (t) => {
  const { pair, intent, pin, fake } = await fixture(t);
  const token = await pair();
  assert.equal((await pin(token, { cid, confirmation: "0".repeat(64) })).status, 409);
  const review = await intent(token);
  assert.equal((await pin(token, { ...review, cid: otherCid })).status, 409);
  const lookup = { method: "POST", route: "/api/v0/pin/ls", query: {
    arg: cid, type: "all", stream: "false", offline: "true", timeout: "500ms"
  } };
  assert.deepEqual(fake.calls.filter(rpcWithoutIdentity), [lookup]);
  assert.deepEqual((await pin(token, review)).body, { state: "pinned", nodeId, performed: true });
  assert.equal((await pin(token, review)).status, 409);
  assert.deepEqual(fake.calls.filter(rpcWithoutIdentity), [
    lookup, lookup,
    { method: "POST", route: "/api/v0/pin/add", query: { arg: cid, recursive: "true", progress: "false", timeout: "1000ms" } },
    lookup
  ]);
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
  assert.ok(fake.calls.every(({ route, query, method }) => ["/api/v0/id", "/api/v0/repo/stat", "/api/v0/dag/stat", "/api/v0/pin/ls"].includes(route) &&
    method === "POST" && query.offline === "true"));
  fake.emptyDirect = true;
  assert.equal((await send("/metrics", { token })).body.pins.count, 1);
  fake.badMetrics = true;
  assert.equal((await send("/metrics", { token })).body.pins, null);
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
  assert.ok(fake.calls.filter(rpcWithoutIdentity).every(({ route }) => route === "/api/v0/pin/ls"));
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
  assert.ok(fake.calls.filter(rpcWithoutIdentity).every(({ route }) => route === "/api/v0/pin/ls"));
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
