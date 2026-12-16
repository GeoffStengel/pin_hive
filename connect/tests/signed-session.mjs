import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { startOperationalWorker } from "../observer/operations.mjs";
import { windowsController } from "../observer/windows-host.mjs";
import { runWebsiteWorker, websiteController } from "../website/controller.mjs";
import { integratedOrigin, pageKey } from "../website/bridge.mjs";
import { requestOperation } from "../website/connect-actions.js";
import { createWalletSession } from "../../js/wallet.js";
import { APP_VERSION } from "../../js/config.js";
import { reviewedIntent, reservationConflict } from "../pinning/journal.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");
const host = "127.0.0.1:49768";
const encoding = { dsaEncoding: "ieee-p1363" };

// Shared synthetic journal and writer, used only by the controlled tests.
export function retainedHost(f) {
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
    async commit(intent, signal, guard, staged) {
      signal.throwIfAborted();
      guard();
      assert.equal(state.records.get(cid).unresolved, true);
      assert.ok(Buffer.isBuffer(staged));
      assert.notEqual(staged, state.cached);
      assert.deepEqual(staged, state.expectedStaging ?? state.cached);
      state.staging = staged;
      state.writes++;
      state.pinned = true;
      if (state.lostAck) throw Error("Lost acknowledgment");
    },
    async drained() { state.drained = true; }
  };
}

// Exercise actual controller commands and signed HTTP bodies in memory.
// Stub only OS I/O, the wallet extension, host capabilities and the clock.
export async function linkedPage(t, fixture, restricted = false) {
  const { options, state, sign: signWallet } = fixture;
  let route, frame, number = 0, id = "";
  const channel = "4".repeat(64);
  const stdin = new EventEmitter(), stdout = new EventEmitter();
  let sent = 0, received = 0;
  const dispatch = async command => {
    stdin.emit("data", Buffer.from([channel, ++sent, command].join("|") + "\n"));
    await new Promise(resolve => setImmediate(resolve));
  };
  const worker = { dispatch };
  const io = { version: APP_VERSION, stdin, stdout, now: options.monotonic, wall: options.now,
    intercept: handle => { route = handle; }, exit: code => assert.equal(code, 0),
    openSite: async integrated => { assert.ok(integrated); return { close() {} }; } };
  stdout.write = (line, flushed) => {
    const [nonce, serial, ...message] = line.trimEnd().split("|");
    assert.equal(nonce, channel);
    assert.equal(serial, String(++received));
    frame = message;
    if (message[0] === "read-request" && fixture.refresh) {
      const details = fixture.refresh();
      void dispatch(details ? "reading " + message[1] + " " + details : "skip " + message[1]);
    }
    if (flushed) setImmediate(flushed);
    if (fixture.windows && ["broker", "data", "release", "abandon"].includes(message[0]))
      return fixture.windows.exchange(message, dispatch);
    if (message[0] === "operation-review") {
      const [, token, operation, nodeHash, cid] = message;
      assert.equal(nodeHash, state.lease.nodeHash);
      assert.equal(message.length, 10);
      const [, , , , , account, fingerprint, mode, size, blocks] = message;
      const traffic = ["monitor-session", "traffic-sample"].includes(operation);
      const write = operation.endsWith("-recursive");
      const retrieving = write || ["personal-review", "voluntary-review", "view-retrieve"].includes(operation);
      assert.equal(mode, retrieving ? "retrieve" : "cache");
      assert.equal(traffic, cid === "-");
      assert.equal(traffic, size === "0");
      assert.equal(write, Number(blocks) > 0);
      assert.equal(fingerprint === "-", account !== "-");
      if (account !== "-") assert.match(account, /^0x[0-9a-fA-F]{40}$/);
      else assert.match(fingerprint, /^0x[0-9a-f]{64}$/);
      state.calls.push("consent");
      const allowed = state.consent({ id:token, operation, cid, requiresWrite: operation.endsWith("-recursive") });
      void worker.dispatch("decision yes " + "0".repeat(64));
      void worker.dispatch("decision " + (allowed ? "yes " : "no ") + token);
    }
  };
  const processHost = fixture.windows ? runWebsiteWorker({ ...io, createController: control =>
    windowsController({ ...control, intercept: io.intercept, now: io.now, wall: io.wall }, fixture.windows.desktop) }) :
    restricted ? runWebsiteWorker({ ...io, createController: control =>
    websiteController({ ...control, intercept: io.intercept, now: io.now, wall: io.wall }) }) :
    startOperationalWorker(io, options);
  t.after(() => processHost.stop());
  stdin.emit("data", Buffer.from("HELLO " + channel + " STATIC\n"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(frame, ["site"]);
  if (fixture.windows) await dispatch("owner " + state.lease.nodeHash + " 1700000000 " +
    (fixture.windows.grants ?? "write chain") + (fixture.windows.hold ? " hold" : " ready"));
  await worker.dispatch("launch " + state.now + " 90000 0.43.1");
  let [ready, point, launch] = frame;
  assert.equal(ready, "ready");
  const instance = hash(point);
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const page = keys.publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("hex");
  const prefix = ["pinhive-status-1", integratedOrigin, "http://" + host, instance];
  const proof = (action, n, nonce) => sign("sha256", Buffer.from(JSON.stringify([...prefix, action, page, id, n, nonce])),
    { key: keys.privateKey, ...encoding }).toString("hex");

  async function post(path, body, override = {}, signal, onEnd) {
    const responseKey = point, responsePrefix = [...prefix];
    const serialized = JSON.stringify(body);
    const headers = { host, origin: integratedOrigin, "content-type": "application/json",
      "content-length": String(Buffer.byteLength(serialized)), ...override };
    const req = Object.assign(Readable.from([Buffer.from(serialized)]), { url: path, method: "POST", headers,
      headersDistinct: Object.fromEntries(Object.entries(headers).map(([k,v]) => [k,[v]])),
      complete: true, socket: { remoteAddress: "127.0.0.1" } });
    let signature, code, value;
    const res = Object.assign(new EventEmitter(), {
      setHeader(k, v) { if (k === "X-PinHive-Proof") signature = v; },
      setTimeout() {}, writeHead(status) { code = status; return this; },
      write(payload) { value ??= payload; },
      end(payload) {
        signal?.removeEventListener("abort", cancel);
        if (path === "/review" && value !== undefined) onEnd?.(payload);
        this.write(payload);
        this.writableEnded = true;
      }
    });
    const cancel = () => res.emit("close");
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      await route(req, res);
      if (path === "/review" && !code) {
        assert.equal(frame[0], "approval");
        const [, decision, comparison] = frame;
        const answer = fixture.review ? await fixture.review(comparison) : "allow";
        assert.ok(["allow", "reject"].includes(answer));
        state.tick += 1000;
        await worker.dispatch(answer === "reject" ? "reject " + decision :
          "allow " + decision + (fixture.readings ? " " + fixture.readings : ""));
      }
      if (code === 200 || signature) {
        const signed = JSON.stringify([...responsePrefix, path, serialized, code, value]);
        assert.ok(verify("sha256", Buffer.from(signed), { key: pageKey(responseKey), ...encoding }, Buffer.from(signature, "hex")));
      }
      return { code, result: value && JSON.parse(value), signature, value };
    } finally {
      // An approved review response stays open for the lifetime of the page.
      if (path !== "/review" || code !== 200 || res.writableEnded) signal?.removeEventListener("abort", cancel);
    }
  }
  if (fixture.browser) return {
    get fragment() { return "#connect=" + point + "." + launch; },
    post, worker,
    async relaunch() {
      await worker.dispatch("launch " + options.now() + " 90000 0.43.1");
      [ready, point, launch] = frame;
      assert.equal(ready, "ready");
      prefix[3] = hash(point);
    }
  };
  const nonce = "e".repeat(64);
  assert.equal((await post("/discover", { launch, nonce })).result.nonce, nonce);
  const challenge = (await post("/challenge", { launch, instance, page })).result;
  const grant = await post("/review", { nonce: challenge.nonce, proof: proof("connect", 0, challenge.nonce) });
  id = grant.result.id;
  const { result } = await post("/status", { id, number: ++number, proof: proof("status", number, "") });
  assert.equal(result.state, "ready");
  const envelope = command => ({ command, id, number: ++number,
    proof: proof("operation", number, hash(JSON.stringify(command))) });
  const send = async (command, signal) => {
    const response = await post("/operation", envelope(command), {}, signal);
    if (response.code !== 200) throw Error("Refused " + response.code);
    return response.result;
  };
  const wallet = createWalletSession({ on() {}, request({ method, params }) {
    if (method === "eth_accounts") return [state.wallet.address];
    if (method === "eth_chainId") return "0x1";
    if (method === "eth_call") return "0x" + (params[0].data === "0x313ce567" ? 18n : state.balance).toString(16).padStart(64, "0");
    assert.equal(method, "eth_signTypedData_v4");
    return signWallet(JSON.parse(params[1]).message);
  } }, () => {}, async () => null, { origin: integratedOrigin, now: options.now, monotonic: options.monotonic });
  t.after(() => wallet.disconnectLocally());
  const personal = async (command, signal = new AbortController().signal) => {
    if (!wallet.hasAccess()) { await wallet.start(); await wallet.verifyAccess(); }
    const access = { assert: ticket => assert.ok(ticket && wallet.snapshot().grant === ticket) };
    return requestOperation(send, wallet, access, command, wallet.snapshot().grant, signal);
  };
  return { post, envelope, send, personal, worker, wallet, capabilities: result.operations };
}
