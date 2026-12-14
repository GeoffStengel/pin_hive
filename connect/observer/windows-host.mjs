import { createHash, randomBytes } from "node:crypto";
import { defaultSettings } from "../../companion/bandwidth-history.mjs";
import { FOUNDING_PUBLICATION_SOURCE, MOOP_CONFIG } from "../../js/config.js";
import { checkpointBytes, checkpointCid } from "../../js/founding-checkpoint.js";
import { check } from "./status.mjs";
import { openOperationalHost, integratedController } from "./operations.mjs";
import { websiteController } from "../website/controller.mjs";

const hash = text => createHash("sha256").update(text).digest("hex");
const max = 262144;
const decode = value => {
  const bytes = Buffer.from(value, "base64");
  check(bytes.length <= max && bytes.toString("base64") === value, "Invalid native response");
  return new TextDecoder("utf8", { fatal: true }).decode(bytes);
};

// One outstanding broker exchange per bound process. The control pipe
// carries no browser endpoints, filesystem paths or generic RPC commands.
export function ownerPipe(send, lifetime) {
  let current;
  function request(action, fields, signal = lifetime, body) {
    signal.throwIfAborted();
    lifetime.throwIfAborted();
    check(!current, "Broker busy");
    const id = randomBytes(16).toString("hex");
    const active = AbortSignal.any([signal, lifetime, AbortSignal.timeout(6500)]);
    return new Promise((resolve, reject) => {
      const finish = value => {
        active.removeEventListener("abort", abort);
        current = null;
        if (value === undefined) reject(Error("Owner refused request"));
        else resolve(value);
      };
      const abort = () => { finish(); send("abandon", id); };
      current = { id, action, finish, data: "" };
      active.addEventListener("abort", abort, { once: true });
      try {
        if (body !== undefined) {
          const data = Buffer.from(body);
          check(data.length > 0 && data.length <= max, "Storage limit");
          const base64 = data.toString("base64");
          for (let offset = 0; offset < base64.length; offset += 6144)
            send("data", id, base64.slice(offset, offset + 6144));
        }
        send("broker", id, action, ...fields);
      } catch { finish(); }
    });
  }
  function accept(line, secret) {
    const match = /^reply ([a-f0-9]{32}) (deny|part|done|key)(?: ([A-Za-z0-9+/=]{1,6144}))?$/.exec(line);
    if (!match) return false;
    const [, id, kind, data] = match;
    if (current?.id !== id) return true; // late reply to a cancelled request
    if (kind === "deny") current.finish();
    else if (kind === "key") {
      check(current.action === "socket" && !data && secret?.length === 64, "Invalid socket proof");
      current.finish(Buffer.from(secret));
    } else {
      check(!secret && current.action !== "socket", "Invalid response kind");
      current.data += data ?? "";
      check(current.data.length <= 349528, "Response limit");
      if (kind === "done") current.finish(decode(current.data));
    }
    return true;
  }
  return { request, accept, cancel() { current?.finish(); } };
}

export function protectedStorage(request) {
  const store = name => ({
    load: () => request("load", [name]),
    async replace(head, value) {
      const actual = await request("save", [name, head], undefined, value);
      check(actual === hash(value), "Unconfirmed durable replacement");
    }
  });
  return { journal: store("journal"), settings: { ...defaultSettings, enabled: true },
    async profile(_, initial) {
      const data = store("traffic");
      let text = await data.load();
      if (!text) { await data.replace(hash(""), initial); text = initial; }
      return { text, async replace(next) { await data.replace(hash(text), next); text = next; } };
    } };
}

// Translate the independent verifier's three read methods to a closed
// vocabulary. Only the Windows owner knows the enrolled HTTPS endpoint.
export function nativeEthereum(request) {
  const endpoint = "https://native.pinhive.invalid/";
  return { endpoint, async fetcher(url, options) {
    const { method, params } = JSON.parse(options.body);
    check(url.href === endpoint && options.method === "POST" && options.redirect === "error" &&
      Array.isArray(params), "Unexpected chain transport");
    let op;
    if (method === "eth_chainId" && params.length === 0) op = "chain";
    else {
      check(method === "eth_call" && params.length === 2 && params[1] === "latest" &&
        params[0].to === MOOP_CONFIG.tokenAddress, "Unexpected contract");
      const { data } = params[0];
      if (data === "0x313ce567") op = "decimals";
      else {
        check(/^0x70a082310{24}[0-9a-f]{40}$/.test(data), "Unexpected method");
        op = data.slice(-40);
      }
    }
    const text = await request("ethereum", [op], options.signal);
    check(Buffer.byteLength(text) <= 4096, "Oversized balance response");
    return new Response(text);
  } };
}

export function nativeDesktop(request, epoch) {
  const socket = (scope, port, signal, cid = "-", intent = "-") =>
    request("socket", [scope, String(port), cid, intent], signal);
  return {
    epoch: () => epoch,
    authorize: (key, sequence, port, signal) => socket(key, port, signal),
    authorizeCache: ({ cid }, port, signal) => socket("cache", port, signal, cid),
    authorizeRetrieval: ({ cid }, port, signal) => socket("retrieve", port, signal, cid),
    authorizePin: ({ intent }, port, signal) => socket("pin", port, signal, intent.cid, intent.id),
    capacity: async ({ action, bytes }, signal) =>
      await request("capacity", [action, String(bytes)], signal) === "allowed"
  };
}

export const privateLimits = Object.freeze({ archiveBytes: 8388608, encodedBytes: 8388608,
  blocks: 256, verificationBytes: 25165824, milliseconds: 30000 });

export function windowsController(control, createDesktop = nativeDesktop) {
  check(control.integrated, "Unexpected worker mode");
  let inner = websiteController(control), lifetime, pipe;
  async function close(notify = true) {
    lifetime?.abort();
    pipe = undefined;
    await inner.close(notify);
  }
  async function dispatch(line, secret) {
    if (pipe?.accept(line, secret)) return;
    check(!secret, "Unexpected proof");
    const bind = /^owner ([0-9a-f]{64}) ([1-9][0-9]{9,12}) (cache|retrieve|write) (local|chain)$/.exec(line);
    if (bind) {
      await close(false);
      lifetime = new AbortController();
      const { signal } = lifetime;
      pipe = ownerPipe(control.send, signal);
      check(FOUNDING_PUBLICATION_SOURCE.checkpoint === checkpointCid, "Unreviewed publisher checkpoint");
      const desktop = createDesktop(pipe.request, Number(bind[2]));
      if (bind[3] !== "write") delete desktop.authorizePin;
      if (bind[3] === "cache") delete desktop.authorizeRetrieval;
      const host = await openOperationalHost({ signal, expectedNode: Buffer.from(bind[1], "hex"),
        storage: protectedStorage(pipe.request), desktop,
        ethereum: bind[4] === "chain" ? nativeEthereum(pipe.request) : undefined, preferences: privateLimits,
        publication: { publisher: FOUNDING_PUBLICATION_SOURCE.wallet, acceptCheckpoint: true,
          previous: { cid: checkpointCid, text: new TextDecoder("utf8", { fatal: true }).decode(checkpointBytes) } } });
      const bound = pipe;
      inner = integratedController({ ...control, send(type, ...fields) {
        if (pipe !== bound) return;
        if (type === "release") bound.cancel();
        control.send(type, ...fields);
      } }, { ...host, now: control.wall, monotonic: control.now });
      return;
    }
    if (line === "revoke" || line === "revoke node-changed") lifetime?.abort();
    return inner.dispatch(line);
  }
  return Object.freeze({ dispatch, close });
}
