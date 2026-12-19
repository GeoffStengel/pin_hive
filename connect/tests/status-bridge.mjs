import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { once, EventEmitter } from "node:events";
import { request } from "node:http";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { test } from "node:test";
import { integratedOrigin, openStatusBridge, websiteOrigin } from "../website/bridge.mjs";
import { openTrialSite } from "../website/site.mjs";
import policy from "../website/session-policy.json" with { type: "json" };

const protocol = "pinhive-status-1";
const version = "0.9.31";
const observedAt = 1_800_000_000_000;
const nonce = "a".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");
const signatureFormat = { dsaEncoding: "ieee-p1363" };

async function exercise(t, snapshot, requestReading, operations, details) {
  const events = new EventEmitter();
  let time = 0;
  const site = snapshot ? integratedOrigin : websiteOrigin;
  const bridge = await openStatusBridge({
    site, port: operations ? undefined : 0, operations, nodeHash:operations?.nodeHash, ...details,
    version, snapshot, requestReading, report: state => events.emit(state.state, state), now: () => time, wall: () => observedAt + time
  });
  t.after(() => bridge.close());
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const page = keys.publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("hex");
  const raw = Buffer.from(bridge.point, "hex");
  const verifier = createPublicKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url")
  } });
  const instance = hash(bridge.point);
  const transcript = (action, id, number, challenge = "") =>
    JSON.stringify([protocol, site, bridge.api, instance, action, page, id, number, challenge]);
  const signPage = value => sign("sha256", Buffer.from(value), { key: keys.privateKey, ...signatureFormat }).toString("hex");
  const signed = (action, id, number) => ({ id, number, proof: signPage(transcript(action, id, number)) });
  const advance = ms => { time += ms; };

  function send(route, body, origin = site) {
    return fetch(bridge.api + route, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      headers: { Origin: origin, "Content-Type": "application/json" } });
  }
  function checkProof(route, body, response, bytes) {
    const message = JSON.stringify([protocol, site, bridge.api, instance, route, JSON.stringify(body), response.status, bytes]);
    assert.match(response.headers.get("X-PinHive-Proof") ?? "", /^[0-9a-f]{128}$/);
    return verify("sha256", Buffer.from(message), { key: verifier, ...signatureFormat }, Buffer.from(response.headers.get("X-PinHive-Proof"), "hex"));
  }
  async function review() {
    const start = { launch: bridge.launch, instance, page };
    const response = await send("/challenge", start);
    assert.equal(response.status, 200);
    const bytes = await response.text();
    assert.ok(checkProof("/challenge", start, response, bytes));
    const challenge = JSON.parse(bytes).nonce;
    const message = transcript("connect", "", 0, challenge);
    const body = { nonce: challenge, proof: signPage(message) };
    const prompt = once(events, "approval");
    const decision = send("/review", body);
    const [shown] = await prompt;
    assert.equal(shown.code, hash(message).slice(0, 8).toUpperCase());
    return { decision, shown, body };
  }
  async function connect(readings) {
    const { decision, shown, body } = await review();
    bridge.decide("allow", "f".repeat(64)); // Wrong native approval ID must not decide.
    bridge.decide("allow", shown.id); // Deliberate comparison interval has not elapsed.
    assert.equal((await send("/status", signed("status", "d".repeat(64), 1))).status, 401);
    advance(1000);
    bridge.decide("allow", shown.id, readings);
    const response = await decision;
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const first = await reader.read();
    const bytes = Buffer.from(first.value).toString();
    assert.ok(checkProof("/review", body, response, bytes));
    const result = JSON.parse(bytes);
    assert.equal(result.seconds, snapshot ? policy.grantMs / 1000 : 60);
    assert.equal(result.expiresAt, snapshot ? observedAt + time + policy.grantMs : undefined);
    assert.equal(Object.hasOwn(result, "idleSeconds"), false);
    assert.match(result.id, /^[0-9a-f]{64}$/);
    assert.equal((await send("/review", body)).status, 409);
    return { id: result.id, reader };
  }
  async function terminal(reader, id, reason) {
    const record = await reader.read();
    assert.equal(record.done, false);
    const ended = JSON.parse(Buffer.from(record.value).toString());
    assert.equal(ended.reason, reason);
    const message = JSON.stringify([protocol, site, bridge.api, instance, "ended", id, reason]);
    assert.ok(verify("sha256", Buffer.from(message), { key: verifier, ...signatureFormat }, Buffer.from(ended.proof, "hex")));
    assert.equal((await reader.read()).done, true);
  }
  return { bridge, advance, send, checkProof, signed, review, connect, terminal };
}

test("launch-bound signed discovery rejects forged origin, Host and preflight", { timeout: 7000 }, async t => {
  const { bridge, send, checkProof } = await exercise(t);
  const body = { launch: bridge.launch, nonce };
  const blocked = await send("/discover", body, "https://pinhive.xyz");
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await send("/discover", { launch: nonce, nonce })).status, 401);
  const wrongHost = await new Promise((resolve, reject) => {
    const req = request(bridge.api + "/discover", { headers: { Host: "localhost:49768", Origin: websiteOrigin } },
      response => { response.resume(); resolve(response); });
    req.on("error", reject);
    req.end();
  });
  assert.equal(wrongHost.statusCode, 403);
  const preflight = headers => fetch(bridge.api + "/discover", { method: "OPTIONS", headers: {
    Origin: websiteOrigin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type", ...headers
  } });
  const allowed = await preflight({});
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), websiteOrigin);
  assert.equal((await preflight({ "Access-Control-Request-Private-Network": "true" })).status, 403);
  assert.equal((await preflight({ "Access-Control-Request-Headers": "authorization" })).status, 403);
  const response = await send("/discover", body);
  const bytes = await response.text();
  assert.deepEqual(JSON.parse(bytes), { service: "PinHive Connect", protocol, mode: "synthetic", nonce });
  assert.ok(checkProof("/discover", body, response, bytes));
  assert.equal(checkProof("/discover", { ...body, nonce: "b".repeat(64) }, response, bytes), false);
});

test("native consent grants only synthetic status to the signing page, with replay protection and revocation", { timeout: 7000 }, async t => {
  const { bridge, advance, send, signed, checkProof, connect } = await exercise(t);
  const { id, reader } = await connect();
  assert.equal((await send("/discover", { launch: bridge.launch, nonce })).status, 401);
  assert.equal((await send("/pin", signed("status", id, 1))).status, 404);
  assert.equal((await send("/api/v0/pin/add", signed("status", id, 1))).status, 404);
  assert.equal((await send("/status", { ...signed("status", id, 1), cid: "extra" })).status, 401);
  assert.equal((await send("/status", { ...signed("status", id, 1), proof: "a".repeat(128) })).status, 401);
  assert.equal((await send("/status", signed("status", id, 2))).status, 409);
  const read = signed("status", id, 1);
  const response = await send("/status", read);
  const bytes = await response.text();
  assert.ok(checkProof("/status", read, response, bytes));
  assert.deepEqual(JSON.parse(bytes), { state: "ready", version, observedAt });
  assert.equal((await send("/status", read)).status, 409);
  advance(30_000);
  assert.deepEqual(await (await send("/status", signed("status", id, 2))).json(), { state: "stale", version, observedAt });
  bridge.decide("revoke");
  assert.equal((await reader.read()).done, true);
  assert.equal((await send("/status", signed("status", id, 3))).status, 401);
});

test("explicit rejection and expired approval never grant access", { timeout: 7000 }, async t => {
  for (const reject of [true, false]) {
    const { bridge, advance, review, send, signed } = await exercise(t);
    const { shown, decision } = await review();
    advance(reject ? 1000 : 31_000);
    bridge.decide(reject ? "reject" : "allow", shown.id);
    assert.equal((await decision).status, reject ? 403 : 408);
    assert.equal((await send("/status", signed("status", "a".repeat(64), 1))).status, 401);
  }
});

test("closing the bridge with approval pending prevents any subsequent grant", { timeout: 7000 }, async t => {
  const { bridge, advance, review } = await exercise(t);
  const { shown, decision } = await review();
  const result = decision.then(response => response.status, () => null);
  advance(1000);
  bridge.close();
  bridge.decide("allow", shown.id);
  // A signed refusal or a closed socket is safe. Neither may open a session.
  assert.ok([403, null].includes(await result));
});

test("session expiry, page loss and signed disconnect close access", { timeout: 8000 }, async t => {
  for (const action of ["expiry", "page loss", "disconnect"]) {
    const { advance, send, signed, connect } = await exercise(t);
    const { id, reader } = await connect();
    if (action === "expiry") {
      advance(60_000);
      assert.equal((await send("/status", signed("status", id, 1))).status, 401);
      assert.equal((await reader.read()).done, true);
    } else if (action === "page loss") {
      await reader.cancel();
      // Await socket-close handling before asserting the server state.
      let code;
      for (let retry = 0; retry < 8; retry++) {
        code = (await send("/status", signed("status", id, 1))).status;
        if (code === 401) break;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(code, 401);
    } else {
      assert.equal((await send("/disconnect", signed("status", id, 1))).status, 401);
      assert.equal((await send("/disconnect", signed("disconnect", id, 1))).status, 200);
      assert.equal((await reader.read()).done, true);
      assert.equal((await send("/status", signed("status", id, 2))).status, 401);
    }
  }
});

test("the integrated profile grants only the recent allowlisted snapshot to the exact local app", { timeout: 7000 }, async t => {
  const { bridge, advance, send, signed, connect } = await exercise(t, { observedAt, remainingMs: 3000, kuboVersion: "0.43.1" });
  const body = { launch: bridge.launch, nonce };
  assert.equal((await send("/discover", body, websiteOrigin)).status, 403);
  assert.equal((await send("/discover", body, "https://pinhive.xyz")).status, 403);
  const discovered = await (await send("/discover", body)).json();
  assert.equal(discovered.mode, "verified-local");
  assert.equal((await send("/status", signed("status", nonce, 1))).status, 401);
  const { id, reader } = await connect();
  assert.equal((await send("/api/v0/id", signed("status", id, 1))).status, 404);
  assert.deepEqual(await (await send("/status", signed("status", id, 1))).json(),
    { state: "ready", version, observedAt, kuboVersion: "0.43.1", validForMs: 2000 });
  advance(2000);
  assert.deepEqual(await (await send("/status", signed("status", id, 2))).json(),
    { state: "stale", version, observedAt, kuboVersion: "0.43.1", validForMs: 0 });
  assert.equal(bridge.refresh({ observedAt: observedAt + 3000, remainingMs: 90000, kuboVersion: "0.36.0" }), false);
  assert.equal(bridge.refresh({ observedAt: observedAt + 3000, remainingMs: 90000, kuboVersion: "0.43.1" }), true);
  assert.equal((await (await send("/status", signed("status", id, 3))).json()).state, "ready");
  await reader.cancel();
});

test("Peer ID is bound to the enrolled hash and only shared in recent authorized status", async t => {
  const peerId = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const snapshot = { observedAt, remainingMs: 3000, kuboVersion: "0.43.1" };
  const details = { peerId, buildVersion: version + ".58", nodeHash: hash(peerId) };
  for (const changed of [{ nodeHash: nonce }, { peerId: "invalid" }, { buildVersion: "9.9.9.9" }]) {
    await assert.rejects(openStatusBridge({ site: integratedOrigin, port: 0, version, snapshot,
      wall: () => observedAt, ...details, ...changed }), /Invalid node details/);
  }
  const { bridge, advance, send, signed, connect } = await exercise(t, snapshot, null, null, details);
  const discovery = await send("/discover", { launch: bridge.launch, nonce });
  assert.ok(!(await discovery.text()).includes(peerId));
  const { id, reader } = await connect();
  const status = await (await send("/status", signed("status", id, 1))).json();
  assert.equal(status.peerId, peerId);
  assert.equal(status.buildVersion, details.buildVersion);
  assert.ok(!JSON.stringify(status).includes(details.nodeHash));
  advance(2000);
  assert.equal((await (await send("/status", signed("status", id, 2))).json()).peerId, undefined);
  await reader.cancel();
});

test("launch diagnostics distinguish invalid shape, clock, age and unsupported Kubo without accepting skew", async () => {
  const base = { observedAt, remainingMs: 90000, kuboVersion: "0.43.1" };
  for (const [change, reason] of [[{ extra: true }, "snapshot-rejected"], [{ observedAt: observedAt + 1 }, "snapshot-clock"],
    [{ observedAt: observedAt - 90000 }, "snapshot-expired"], [{ kuboVersion: "0.43.2" }, "snapshot-version"]]) {
    await assert.rejects(openStatusBridge({ site: integratedOrigin, port: 0, version,
      snapshot: { ...base, ...change }, wall: () => observedAt }), { code: "INVALID_SNAPSHOT", reason });
  }
});

test("a missing, overbroad or expired snapshot cannot be used to approve a local connection", { timeout: 7000 }, async t => {
  for (const snapshot of [undefined, { observedAt: observedAt - 90_000, remainingMs: 1, kuboVersion: "0.43.1" },
    { observedAt, remainingMs: 90001, kuboVersion: "0.43.1" }, { observedAt, remainingMs: 1000, peer: "extra", kuboVersion: "0.43.1" },
    { observedAt, remainingMs: 1000, kuboVersion: "0.43.2" }]) {
    await assert.rejects(openStatusBridge({ site: integratedOrigin, port: 0, version, snapshot, wall: () => observedAt }),
      snapshot ? { code: "INVALID_SNAPSHOT", message: "Unverified node snapshot" } : /Unexpected trial configuration/);
  }
  const { bridge, advance, review } = await exercise(t, { observedAt, remainingMs: 1500, kuboVersion: "0.43.1" });
  const { shown, decision } = await review();
  advance(1500);
  bridge.decide("allow", shown.id);
  assert.equal((await decision).status, 412);
});

test("an expired operation grant ends with signed expiry and never alleges an identity change", { timeout: 7000 }, async t => {
  const operations = { nodeHash: nonce, bind: () => ({ capabilities: ["contribute"] }) };
  const snapshot = { observedAt, remainingMs: 90000, kuboVersion: "0.43.1" };
  const { advance, send, signed, connect, terminal } = await exercise(t, snapshot, undefined, operations);
  const { id, reader } = await connect();
  assert.deepEqual((await (await send("/status", signed("status", id, 1))).json()).operations, ["contribute"]);
  advance(89000);
  assert.equal((await send("/status", signed("status", id, 2))).status, 401);
  await terminal(reader, id, "readings-expired");
});

test("approved metadata is page-bound and cannot outlive its freshness when the identity is refreshed", { timeout: 7000 }, async t => {
  const { bridge, advance, send, signed, connect, terminal } = await exercise(t, { observedAt, remainingMs: 90000, kuboVersion: "0.43.1" });
  const readings = { observedAt: observedAt + 1000, shareCids: false, metadata: null, sample: null };
  const { id, reader } = await connect(readings);
  const request = signed("status", id, 1);
  assert.deepEqual((await (await send("/status", request)).json()).readings, readings);
  assert.equal((await send("/status", request)).status, 409);
  assert.equal((await send("/status", signed("status", nonce, 2))).status, 401);
  advance(90000);
  assert.ok(bridge.refresh({ observedAt: observedAt + 91000, remainingMs: 90000, kuboVersion: "0.43.1" }));
  assert.equal(Object.hasOwn(await (await send("/status", signed("status", id, 2))).json(), "readings"), false);
  bridge.decide("revoke", "node-changed");
  await terminal(reader, id, "node-changed");
  assert.equal((await send("/status", signed("status", id, 3))).status, 401);
});

test("a fresh native check can approve after the initial observation expires, up to the approval deadline", { timeout: 7000 }, async t => {
  const snapshot = { observedAt, remainingMs: policy.freshnessMs, kuboVersion: "0.43.1" };
  const delayed = await exercise(t, snapshot);
  const { shown, decision } = await delayed.review();
  assert.equal(shown.seconds, policy.approvalMs / 1000);
  delayed.advance(policy.approvalMs - 1);
  assert.ok(delayed.bridge.refresh({ ...snapshot, observedAt: observedAt + policy.approvalMs - 1 }));
  delayed.bridge.decide("allow", shown.id);
  const response = await decision;
  assert.equal(response.status, 200);
  await response.body.cancel();

  const expired = await exercise(t, snapshot);
  const request = await expired.review();
  expired.advance(policy.approvalMs);
  assert.equal(expired.bridge.refresh({ ...snapshot, observedAt: observedAt + policy.approvalMs }), false);
  expired.bridge.decide("allow", request.shown.id);
  assert.equal((await request.decision).status, 408);
});

test("deliberate refresh uses one read request and rejects any change to the original privacy scope", { timeout: 7000 }, async t => {
  const snapshot = { observedAt, remainingMs: policy.freshnessMs, kuboVersion: "0.43.1" };
  const reading = { observedAt: observedAt + 1000, shareCids: false, shareActivity: false, metadata: null, sample: null };
  const observed = new EventEmitter();
  const { bridge, advance, send, signed, connect } = await exercise(t, snapshot, token => observed.emit("check", token));
  const { id, reader } = await connect(reading);
  const issue = async (number, changed) => {
    const started = once(observed, "check");
    const response = send("/refresh", signed("refresh", id, number));
    const [token] = await started;
    bridge.completeReading("f".repeat(64), reading);
    bridge.completeReading(token, changed);
    return response;
  };
  assert.equal((await issue(1, { ...reading, shareCids: true })).status, 503);
  assert.equal((await send("/refresh", signed("refresh", id, 2))).status, 429);
  advance(policy.refreshIntervalMs);
  assert.equal((await issue(3, { ...reading, shareActivity: true })).status, 503);
  advance(policy.refreshIntervalMs);
  const updated = { ...reading, observedAt: observedAt + 2 * policy.refreshIntervalMs + 1000 };
  assert.deepEqual((await (await issue(4, updated)).json()).readings, updated);
  assert.equal((await send("/refresh", signed("refresh", id, 4))).status, 409);
  await reader.cancel();
});

test("historical observations and prolonged inactivity preserve access up to the absolute limit", { timeout: 7000 }, async t => {
  const snapshot = { observedAt, remainingMs: 90000, kuboVersion: "0.43.1" };
  const idle = await exercise(t, snapshot);
  const first = await idle.connect();
  idle.advance(policy.grantMs - 1);
  const response = await idle.send("/status", idle.signed("status", first.id, 1));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).state, "stale");
  idle.advance(1);
  assert.equal((await idle.send("/status", idle.signed("status", first.id, 2))).status, 401);
  await idle.terminal(first.reader, first.id, "absolute-expiry");
  const absolute = await exercise(t, snapshot);
  const second = await absolute.connect();
  const period = 60 * 60_000;
  const checks = Math.floor((policy.grantMs - 1) / period);
  for (let sequence = 1; sequence <= checks; sequence++) {
    absolute.advance(period);
    const proof = absolute.signed("refresh", second.id, sequence);
    assert.equal((await absolute.send("/refresh", proof)).status, 200);
    assert.equal((await absolute.send("/refresh", proof)).status, 409);
  }
  absolute.advance(policy.grantMs - period * checks);
  assert.equal((await absolute.send("/refresh", absolute.signed("refresh", second.id, checks + 1))).status, 401);
  await absolute.terminal(second.reader, second.id, "absolute-expiry");
});

test("closing the desktop sends one signed exit reason and releases the listener", { timeout: 7000 }, async t => {
  const connection = await exercise(t, { observedAt, remainingMs: 90000, kuboVersion: "0.43.1" });
  const { id, reader } = await connection.connect();
  const closing = connection.bridge.close();
  await connection.terminal(reader, id, "desktop-exit");
  await closing;
});

test("an unused launch ticket expires and a consumed launch never authorizes again", { timeout: 7000 }, async t => {
  const snapshot = { observedAt, remainingMs: 90000, kuboVersion: "0.43.1" };
  const { bridge, advance, send } = await exercise(t, snapshot);
  const body = { launch: bridge.launch, nonce };
  advance(119999);
  assert.equal((await send("/discover", body)).status, 200);
  advance(1);
  assert.equal((await send("/discover", body)).status, 401);
});

test("local page uses inert assets, a narrow header policy and fixed routes", { timeout: 7000 }, async t => {
  const read = file => readFile(new URL(file, import.meta.url));
  const [html, script, style, logo] = await Promise.all([
    read("../website/index.html"), read("../website/status.js.txt"), read("../help/compact.css"), read("../../images/pin_hive_logo_128.png")
  ]);
  assert.doesNotThrow(() => new Script(script.toString("utf8")));
  const site = await openTrialSite({ html, script, style, logo }, 0);
  t.after(() => site.close());
  const response = await fetch(site.origin + "/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Security-Policy"), /connect-src http:\/\/127\.0\.0\.1:49768; frame-ancestors 'none'/);
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), html);
  for (const route of ["/status.js", "/compact.css", "/logo.png"]) {
    assert.equal((await fetch(site.origin + route, { method: "HEAD" })).status, 200);
  }
  for (const route of ["/.env", "/connect/website/worker.mjs", "/api/v0/id", "/index.html"]) {
    assert.equal((await fetch(site.origin + route)).status, 404);
  }
});
