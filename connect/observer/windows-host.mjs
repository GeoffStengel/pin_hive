import { createHash, randomBytes } from "node:crypto";
import { defaultSettings } from "../../companion/bandwidth-history.mjs";
import { FOUNDING_PUBLICATION_SOURCE, MOOP_CONFIG } from "../../js/config.js";
import { checkpointBytes, checkpointCid } from "../../js/founding-checkpoint.js";
import { check, unpack, verifyNode, pinInventory } from "./status.mjs";
import { Readable } from "node:stream";
import { createMoopCheck } from "../../founding/eligibility.mjs";
import { accessDomain, accessTypes, accessLifetime } from "../../js/wallet.js";
import { getAddress, verifyTypedData } from "../../js/vendor/ethereum-and-cid.js";
import { parseSignedRequestJson, signedRequestFingerprint } from "../../js/requests.js";
import { integratedOrigin } from "../website/bridge.mjs";
import { reviewPreservationInput, reviewRoot, compareInventory } from "../pinning/car.mjs";
import { protectedJournal, reservationConflict } from "../pinning/records.mjs";
import { ownerReader } from "./read.mjs";
import { contentReview } from "./review.mjs";
import { openOperationalHost, integratedController } from "./operations.mjs";
import { websiteController } from "../website/controller.mjs";
import compatibility from "../kubo-compatibility.json" with { type: "json" };

const hash = text => createHash("sha256").update(text).digest("hex");
const max = 262144;
const decode = (value, limit = max) => {
  const bytes = Buffer.from(value, "base64");
  check(bytes.length <= limit && bytes.toString("base64") === value, "Invalid native response");
  // A BOM-only protected stream must never decode as a new, empty history.
  const text = new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(bytes);
  check(!text.startsWith("\uFEFF"), "Unexpected native encoding");
  return text;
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
    const large = action === "export" || action === "import";
    const active = AbortSignal.any([signal, lifetime, AbortSignal.timeout(large ? 30000 : 6500)]);
    return new Promise((resolve, reject) => {
      const finish = value => {
        if (current?.id !== id) return;
        active.removeEventListener("abort", abort);
        current = null;
        if (value === undefined) reject(Error("Owner refused request"));
        else resolve(value);
      };
      const abort = () => {
        if (current?.id !== id) return;
        finish();
        try { send("abandon", id); } catch { /* The pipe may already be closed. */ }
      };
      current = { id, action, finish, abort, data: "" };
      active.addEventListener("abort", abort, { once: true });
      // Wait for each pipe write. Revocation or backpressure must not leave
      // a complete command queued behind an interrupted upload.
      async function transmit() {
        if (body !== undefined) {
          const data = Buffer.from(body);
          check(data.length > 0 && data.length <= max, "Storage limit");
          const base64 = data.toString("base64");
          for (let offset = 0; offset < base64.length; offset += 6144) {
            if (current?.id !== id) return;
            await send("data", id, base64.slice(offset, offset + 6144));
          }
        }
        if (current?.id !== id) return;
        await send("broker", id, action, ...fields);
      }
      void transmit().catch(abort);
    });
  }
  function accept(line) {
    const match = /^reply ([a-f0-9]{32}) (deny|done|part [A-Za-z0-9+/=]{1,6144})$/.exec(line);
    if (!match) return false;
    const [, id, frame] = match;
    const [kind, data] = frame.split(" ");
    if (current?.id !== id) return true; // late reply to a cancelled request
    if (kind === "deny") current.finish();
    else {
      const binary = current.action === "export";
      const limit = binary ? privateLimits.archiveBytes : current.action === "read" ? max + 16 : max;
      current.data += data ?? "";
      check(current.data.length <= Math.ceil(limit / 3) * 4, "Response limit");
      if (kind === "done") {
        try {
          if (binary) {
            const bytes = Buffer.from(current.data, "base64");
            check(bytes.length && bytes.length <= limit && bytes.toString("base64") === current.data, "Invalid CAR frame");
            current.finish(bytes);
          } else current.finish(decode(current.data, limit));
        }
        catch { current.finish(); }
      }
    }
    return true;
  }
  return { request, accept, cancel() { current?.abort(); } };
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
  return {
    epoch: () => epoch,
    authorize: () => { throw Error("Worker sockets disabled"); },
    makeReader: () => ownerReader((key, sequence, signal) =>
      request("read", [key, "owner", "-", "-"], signal))
  };
}

export const privateLimits = Object.freeze({ archiveBytes: 8388608, encodedBytes: 8388608,
  blocks: 256, verificationBytes: 25165824, milliseconds: 30000 });

// One-shot verifier invoked by the Windows owner in a second, networkless
// invocation of the pinned bundle. It receives only data from the owner.
// Keep browser-facing policy and independent dispatch checks on the same
// signature, CID, balance, inventory, CAR and recovery implementations.
export async function verifyOwnerPacket(packet, now = Date.now()) {
  check(Buffer.isBuffer(packet) && packet.length <= 13000000 &&
    packet.every(c => c === 10 || (c >= 32 && c <= 126)), "Invalid verification input");
  const lines = packet.toString("ascii").split("\n");
  check(lines.length === 15 && lines.pop() === "", "Invalid frame count");
  const fields = lines.shift().split("|");
  const [phase, node, root, account, fingerprint, nonce, id, head, digest, size, count, transferId] = fields;
  const writing = phase === "commit" || phase === "confirm";
  const confirming = phase === "confirm";
  const viewing = ["view-local", "view-fetch", "view-downloaded", "view-readback", "view-cached"].includes(phase);
  const historical = ["history-open", "history-check", "history-close"].includes(phase);
  const closing = phase === "history-close";
  const publication = phase === "publication-open" || phase === "publication-check";
  const before = phase === "history-open" || phase === "publication-open" || phase === "prepare" || phase === "view-local" || phase === "view-fetch";
  if (viewing) check(account !== "-" && fingerprint === "-" && head === "-" && digest === "-" &&
    size === String(privateLimits.archiveBytes) && count === "0", "Invalid inspection binding");
  const hex = value => /^[0-9a-f]{64}$/.test(value);
  check(fields.length === 12 && (historical || publication || viewing || writing || phase === "prepare" || phase === "stage") &&
    hex(node) && hex(id) && hex(transferId) && (writing || closing ? id !== transferId : id === transferId) &&
    reviewRoot(root) === root, "Invalid verification binding");
  const [proof, car, version, identity, roots, direct, repository, history, ...eth] = lines.map((line, i) => {
    const bytes = Buffer.from(line, "base64");
    check(bytes.length <= (i === 1 ? privateLimits.archiveBytes : i >= 8 ? 4096 : max) &&
      bytes.toString("base64") === line, "Invalid verification bytes");
    return bytes;
  });
  check(unpack(version).Version === "0.43.1", "Unsupported daemon");
  verifyNode(unpack(identity), Buffer.from(node, "hex"));
  for (const [bytes, type] of [[roots, "recursive"], [direct, "direct"]]) {
    const list = unpack(bytes);
    check(list?.Keys && Object.keys(list).length === 1, "Missing inventory");
    pinInventory(list, type, false);
    if (!viewing) check((compareInventory({ cid: root }, Object.keys(list.Keys)) === "already-listed") ===
      ((confirming || historical || publication) && type === "recursive"), "Conflicting pin");
  }
  const utf8 = b => new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(b);
  const journal = await protectedJournal(node, { load: async () => utf8(history) }).scan();
  const current = journal.records.get(root);
  // Last frame is the authenticated native allowance record. It is never
  // reconstructed from a daemon total or the worker's advisory monitor.
  const usage = utf8(eth.pop()).split("|");
  const [tag, transfer, storage, measured, held, reserved, request, last] = usage;
  const bounded = (text, max) => /^(0|[1-9][0-9]{0,9})$/.test(text) && Number(text) <= max;
  const used = Number(measured) + Number(held), limit = Number(transfer) * 1048576;
  const space = Number(storage) * 1024 - journal.bytes;
  check(usage.length === 8 && tag === "PH1" && bounded(transfer, 1024) && bounded(storage, 1024) &&
    bounded(measured, limit) && bounded(held, limit) && reserved === "0" && used <= limit &&
    bounded(last, Math.min(Number(measured), privateLimits.archiveBytes)) &&
    (last === "0" ? request === "-" : hex(request)) && space >= 0 &&
    (historical || publication || phase === "view-local" || phase === "view-cached" ? request !== transferId :
      before ? request !== transferId && used < limit && (viewing || space > 0) :
      request === transferId && Number(last) > 0 && (phase === "view-readback" || Number(last) === car.length) && car.length > 0), "Invalid Connect allowance");
  // Repository totals include unrelated users of Desktop. Only the owner's
  // physical admission and protected per-node commitments govern this request.
  const { RepoSize, StorageMax } = unpack(repository);
  check([RepoSize, StorageMax].every(v => Number.isSafeInteger(v) && v >= 0), "Invalid repository totals");
  if (publication) {
    check(account === FOUNDING_PUBLICATION_SOURCE.wallet.toLowerCase() && nonce === "-" && fingerprint === "-" &&
      head === journal.head && digest === "-" && eth.every(b => !b.length) && String(proof.length) === size &&
      FOUNDING_PUBLICATION_SOURCE.checkpoint === checkpointCid, "Unbound publication");
    const text = utf8(proof);
    const genesis = root === checkpointCid && text === utf8(checkpointBytes);
    const signal = AbortSignal.timeout(5000);
    const host = contentReview({ expectedNode: Buffer.from(node, "hex"), preferences: privateLimits, signal });
    const review = await host.reviewPublication({ text, cid: root, feedId: unpack(proof).feedId },
      FOUNDING_PUBLICATION_SOURCE.wallet, genesis ? null : { text: utf8(checkpointBytes), cid: checkpointCid }, signal);
    check(String(review.archiveBytes) === count && review.bytes === proof.length, "Publication length");
    // Public signatures have no wallet expiry. The owner enforces a short monotonic consent.
    if (before) {
      check(!car.length, "Unexpected publication bytes");
      return "ready " + Number.MAX_SAFE_INTEGER;
    }
    const { summary } = await reviewPreservationInput(root, Readable.from([car]), privateLimits, signal);
    check(car.length === review.archiveBytes && summary.blocks === 1 && summary.encodedBytes === proof.length,
      "Wrong publication readback");
    return [hash(car), proof.length, 1, Number.MAX_SAFE_INTEGER].join(" ");
  }
  if (historical) {
    const intent = current?.intent;
    check(intent?.scope === "reviewed-car-v1" && journal.head === head && count === "0" &&
      intent.fingerprint === (fingerprint === "-" ? null : fingerprint) &&
      (closing ? current.unresolved && hex(digest) && size === String(intent.bytes) :
        digest === "-" && size === String(privateLimits.archiveBytes)), "Unbound history");
  } else if (writing) {
    const intent = current?.intent;
    check(current?.unresolved && journal.head === head && intent.id === id &&
      intent.bytes === Number(size) && intent.blocks === Number(count) &&
      intent.fingerprint === (fingerprint === "-" ? null : fingerprint) &&
      now >= intent.issued && now < intent.expires && hex(digest) && intent.carDigest === digest, "Unconfirmed reservation");
  } else if (!viewing) {
    check(journal.remainingBytes > 0 && !reservationConflict(journal.records, root), "Prior reservation");
  }
  let until;
  if (account === "-") {
    const signed = parseSignedRequestJson(utf8(proof), Math.floor(now / 1000));
    check(nonce === "-" && signedRequestFingerprint(signed) === fingerprint &&
      compareInventory({ cid: root }, [signed.request.cid]) === "already-listed" &&
      eth.every(b => !b.length), "Unverified contribution");
    until = signed.request.expiresAt * 1000;
  } else {
    const { message, signature } = unpack(proof);
    check(hex(nonce) && fingerprint === "-" && message.nonce === "0x" + nonce &&
      message.account === getAddress(account) && message.token === MOOP_CONFIG.tokenAddress &&
      message.origin === integratedOrigin && message.purpose === "Verify wallet ownership for PinHive only. No transfer or device access." &&
      Number.isSafeInteger(message.expiresAt) && /^0x[0-9a-fA-F]{130}$/.test(signature) &&
      verifyTypedData(accessDomain, accessTypes, message, signature) === message.account, "Unverified ownership");
    until = message.expiresAt * 1000;
    check(until <= now + accessLifetime, "Ownership lifetime");
    const balance = createMoopCheck("https://native.pinhive.invalid/", async () => new Response(eth.shift()));
    check(await balance(account) && !eth.length, "Eligibility lost");
  }
  if (writing) until = Math.min(until, current.intent.expires);
  check(Number.isSafeInteger(until) && until > now, "Expired proof");
  if (before) {
    check(!car.length, "Unexpected staging");
    return "ready " + until;
  }
  const { summary, exceedsVerificationBudget } = await reviewPreservationInput(root, Readable.from([car]),
    privateLimits, AbortSignal.timeout(5000));
  check(!exceedsVerificationBudget, "Verification budget");
  if (historical) {
    const actual = hash(car);
    check(summary.blocks === current.intent.blocks && summary.encodedBytes === current.intent.bytes &&
      (!closing || actual === digest), "Changed historical content");
    return [actual, summary.encodedBytes, summary.blocks, until, current.unresolved ? "pending" : "recorded"].join(" ");
  }
  if (viewing) return [hash(car), summary.encodedBytes, summary.blocks, until].join(" ");
  check(summary.blocks <= 256 && summary.encodedBytes > 0 && summary.encodedBytes <= 1048576 &&
    (writing ? summary.blocks === Number(count) && summary.encodedBytes === Number(size) :
      summary.encodedBytes <= Math.min(space, journal.remainingBytes)), "Invalid staged declaration");
  const actual = hash(car);
  if (phase === "commit") check(actual === digest, "Substituted archive");
  return [actual, summary.encodedBytes, summary.blocks, until].join(" ");
}

// The packaged controller has no override supplied by a page or owner frame.
// Retrieval, publication and all preservation checks depend on safe local export.
function reviewedDesktop(request, epoch, scope) {
  const { windowsX64 } = compatibility;
  // Only the separately pinned development worker contains this branch.
  // The owner requires an additional decision before issuing a binding.
  if (typeof PINHIVE_DEVELOPMENT !== "undefined" && PINHIVE_DEVELOPMENT === true &&
      scope === "trial" && windowsX64.desktop === "0.50.1" && windowsX64.kubo === "0.43.1")
    return preservationDesktop(request, epoch);
  check(scope === "read" || windowsX64.ownerLocalExportQualified === true, "Unqualified daemon capability");
  if (scope === "read") return nativeDesktop(request, epoch);
  check(scope === "write" && windowsX64.ownerImportQualified === true &&
    windowsX64.operationalQualified === true, "Missing approved native content transport");
  return preservationDesktop(request, epoch);
}

// The worker can name a reviewed root and prove it saw the exact staged
// bytes. It has no import upload or network credential capability.
export function preservationDesktop(request, epoch) {
  const capacity = async ({ action, bytes }, signal) =>
    await request("capacity", [action, String(bytes)], signal) === "allowed";
  return { ...nativeDesktop(request, epoch), capacity,
    ownerPolicy: {
      viewer: true, readback: true,
      async publication(text, signal) {
        check(typeof text === "string" && Buffer.byteLength(text) <= max &&
          await request("publication", [], signal, text) === "bound", "Unbound publication");
      },
      challenge: signal => request("challenge", [], signal),
      async bind(proof, signal) {
        check(typeof proof === "string" && Buffer.byteLength(proof) <= 16384 &&
          await request("evidence", [], signal, proof) === "bound", "Unbound preservation");
      }
    },
    ownerTransport(admit) {
      const read = mode => async (cid, cap, signal) => {
        check(reviewRoot(cid) === cid && Number.isSafeInteger(cap) && cap > 0 && cap <= privateLimits.archiveBytes,
          "Unexpected CAR scope");
        if (mode === "retrieve") check(await admit({ action: mode, cid, bytes: cap }, signal), "Capacity");
        const bytes = await request("export", [mode, cid, String(cap)], signal);
        check(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= cap, "Invalid CAR");
        const stream = Object.assign(Readable.from([bytes]), { statusCode: 200, complete: true,
          headers: { "content-length": String(bytes.length) }, trailers: {} });
        stream.once("close", () => bytes.fill(0));
        return stream;
      };
      return { localExport: read("cache"), retrieveExport: read("retrieve"), writer: {
        checkCapacity: (intent, signal) => admit({ action: "pin", bytes: intent.bytes }, signal),
        async commit(intent, signal, guard, bytes) {
          guard();
          check(Buffer.isBuffer(bytes) && intent.scope === "reviewed-car-v1" && hash(bytes) === intent.carDigest &&
            await request("import", [intent.id, intent.cid, intent.carDigest], signal) === "pinned", "Unconfirmed import");
          guard();
        },
        async drained() { /* Native owner serializes transport and cancels on release. */ }
      } };
    }
  };
}

export function windowsController(control, createDesktop = reviewedDesktop) {
  check(control.integrated, "Unexpected worker mode");
  let inner = websiteController(control), lifetime, pipe;
  async function close(notify = true) {
    lifetime?.abort();
    pipe = undefined;
    await inner.close(notify);
  }
  async function dispatch(line) {
    if (line.startsWith("reply ")) {
      // Late nonsecret replies may follow cancellation and channel teardown.
      if (pipe) check(pipe.accept(line), "Unexpected owner reply");
      return;
    }
    const bind = /^owner ([0-9a-f]{64}) ([1-9][0-9]{9,12}) (read|cache|retrieve|write|trial) (local|chain) (ready|hold)$/.exec(line);
    check(!line.startsWith("owner ") || bind, "Incomplete owner binding");
    if (bind) {
      await close(false);
      if (bind[3] === "read" && bind[4] === "local") {
        // An enrolled status-only grant does not require a provider or
        // authorize any operational route. Discard any previous controller.
        inner = websiteController(control);
        return;
      }
      lifetime = new AbortController();
      const { signal } = lifetime;
      pipe = ownerPipe(control.send, signal);
      check(FOUNDING_PUBLICATION_SOURCE.checkpoint === checkpointCid, "Unreviewed publisher checkpoint");
      const desktop = createDesktop(pipe.request, Number(bind[2]), bind[3]);
      if (bind[3] === "trial") {
        check(typeof PINHIVE_DEVELOPMENT !== "undefined" && PINHIVE_DEVELOPMENT === true &&
          bind[4] === "chain" && bind[5] === "ready", "Private owner required");
        bind[3] = "write";
      }
      if (bind[3] !== "write") delete desktop.authorizePin;
      if (bind[3] === "cache" || bind[3] === "read") delete desktop.authorizeRetrieval;
      if (bind[3] === "read") delete desktop.authorizeCache;
      const continuous = bind[5] === "ready";
      check((!desktop.ownerTransport || continuous && bind[3] === "write") &&
        (continuous || !desktop.authorizeRetrieval), "Missing continuity");
      const host = await openOperationalHost({ signal, expectedNode: Buffer.from(bind[1], "hex"),
        storage: continuous ? protectedStorage(pipe.request) : undefined, desktop,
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
