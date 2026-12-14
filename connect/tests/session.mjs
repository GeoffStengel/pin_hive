import { coordinateObservation } from "../pinning/intent.mjs";
import assert from "node:assert/strict";
import { createHash, randomBytes, webcrypto } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { approvedReadings, integratedOrigin, openStatusBridge, pageKey, proofMatches } from "../website/bridge.mjs";

/* START: Isolated protocol client. Status consent cannot approve a pin. */
const protocol = "pinhive-status-1";
const hash = value => createHash("sha256").update(value).digest("hex");
const hex = bytes => Buffer.from(bytes).toString("hex");

async function localKeys() {
  const { subtle } = webcrypto;
  const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  assert.equal(keys.privateKey.extractable, false);
  const page = hex(await subtle.exportKey("raw", keys.publicKey));
  const sign = async message => hex(await subtle.sign({ name: "ECDSA", hash: "SHA-256" },
    keys.privateKey, Buffer.from(message)));
  return { page, sign };
}

export async function qualificationBridge(nodeHash, observe, port = 0) {
  const pending = Promise.withResolvers();
  const site = integratedOrigin;
  let binding;
  const readings = () => approvedReadings("-", false, undefined, Date.now(), false);
  const requestReading = observe && (token => {
    coordinateObservation(() => binding?.current(), observe).then(
      result => bridge.completeReading(token, result.exitCode === 0 ? readings() : undefined),
      () => bridge.completeReading(token, undefined));
  });
  const bridge = await openStatusBridge({ site, port, version: "0.9.31", nodeHash, requestReading,
    snapshot: { observedAt: Date.now(), remainingMs: 90000, kuboVersion: "0.43.1" },
    report: state => { if (state.state === "approval") pending.resolve(state); } });
  return { bridge, pending, allow: id => bridge.decide("allow", id, observe ? readings() : undefined),
    bind: (page, id) => (binding = bridge.bindPage(page, id)) };
}

export async function testPage(nodeHash, observe, browser, review) {
  const { page, sign } = browser ?? await localKeys();
  const site = integratedOrigin;
  const { bridge, pending, allow, bind } = await qualificationBridge(nodeHash, observe);
  const verifier = pageKey(bridge.point);
  const prefix = [protocol, site, bridge.api, hash(bridge.point)];
  const transcript = (action, id, number, nonce = "") =>
    JSON.stringify([...prefix, action, page, id, number, nonce]);
  let reader, sequence = 0;
  async function post(path, body, expected = 200) {
    const serialized = JSON.stringify(body);
    if (browser) {
      const { status, payload, proof } = await browser.post(bridge.api, path, serialized);
      assert.equal(status, expected);
      assert.ok(proofMatches(verifier, JSON.stringify([...prefix, path, serialized, status, payload]), proof));
      return JSON.parse(payload);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(bridge.api + path, { method: "POST", redirect: "error", credentials: "omit",
        signal: controller.signal, headers: { Origin: site, "Content-Type": "application/json" }, body: serialized });
      assert.equal(response.status, expected);
      const stream = response.body.getReader();
      const { value } = await stream.read();
      const payload = Buffer.from(value).toString();
      assert.ok(value.length <= 4096 && proofMatches(verifier,
        JSON.stringify([...prefix, path, serialized, response.status, payload]), response.headers.get("X-PinHive-Proof")));
      if (path === "/review") reader = stream;
      else assert.equal((await stream.read()).done, true);
      return JSON.parse(payload);
    } catch (error) { controller.abort(); throw error; }
    finally { clearTimeout(timer); }
  }
  async function close() {
    await reader?.cancel().catch(() => {});
    await bridge.close();
  }
  try {
    const nonce = randomBytes(32).toString("hex");
    const discovery = await post("/discover", { launch: bridge.launch, nonce });
    assert.equal(discovery.nonce, nonce);
    assert.equal(discovery.mode, "verified-local");
    const challenge = await post("/challenge", { launch: bridge.launch, instance: prefix[3], page });
    const message = transcript("connect", "", 0, challenge.nonce);
    const decision = post("/review", { nonce: challenge.nonce, proof: await sign(message) });
    const shown = await Promise.race([pending.promise, decision.then(() => { throw Error("No status review"); })]);
    assert.equal(shown.code, hash(message).slice(0, 8).toUpperCase());
    if (review !== undefined) {
      // Never fall back to a fixture decision on denial, timeout or lost pipe.
      const answer = await Promise.race([review(shown, message), decision.then(() => { throw Error("Review ended"); })]);
      if (answer !== shown.id) throw Error("Native status denied");
    } else await delay(950);
    allow(shown.id);
    const { id } = await decision;
    const action = async (name, expected) => {
      const number = ++sequence;
      return post("/" + name, { id, number, proof: await sign(transcript(name, id, number)) }, expected);
    };
    assert.throws(() => bridge.bindPage(page, id));
    assert.equal((await action("status")).state, "ready");
    const binding = bind(page, id);
    assert.throws(() => bridge.bindPage(page, "0".repeat(64)));
    return { binding, action, close, revoke: () => bridge.decide("revoke"),
      request: async challenge => ({ host: binding.host, origin: site, remoteAddress: "127.0.0.1",
        proof: await sign(challenge) }) };
  } catch (error) { await close(); throw error; }
}
/* END: Isolated protocol client */
