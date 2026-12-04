import { CID } from "../js/vendor/ethereum-and-cid.js";
import { cidIdentity, isKuboPeerId, parseCid } from "../js/cid.js";
import { COMPANION_HOST, KUBO_FEED_TIMEOUT_MS, KUBO_PIN_TIMEOUT_MS, KUBO_READ_TIMEOUT_MS,
  LOCAL_PREVIEW_MAX_BYTES } from "../js/companion-config.js";
import { MAX_FEED_BYTES } from "../js/feeds.js";
import { feedBlockCid } from "../js/gateway.js";

const MAX_RPC_BYTES = 32 * 1024;
const MAX_PIN_LIST_BYTES = 256 * 1024;
const MAX_SWARM_LIST_BYTES = 512 * 1024;
const MAX_DAEMON_METRIC_BYTES = 1024 * 1024;
const PIN_PREVIEW_LIMIT = 20;

/* START: Fixed loopback RPC transport */
export function requireLoopbackOrigin(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be an HTTP origin on 127.0.0.1 with an explicit port.`);
  }
  if (url.protocol !== "http:" || url.hostname !== COMPANION_HOST || !url.port || url.origin !== value) {
    throw new Error(`${label} must be an HTTP origin on 127.0.0.1 with an explicit port.`);
  }
  return url.origin;
}

class RpcError extends Error {
  constructor(reason, rpcMethod, rpcHttpStatus) {
    super("The local Kubo RPC did not complete normally.");
    this.reason = reason;
    this.rpcMethod = rpcMethod;
    this.rpcHttpStatus = rpcHttpStatus;
  }
}

async function readRpcBytes(response, maxBytes) {
  if (!response.body) throw new RpcError("missing-body");
  if (Number(response.headers.get("content-length")) > maxBytes) throw new RpcError("response-too-large");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new RpcError("response-too-large");
      chunks.push(value);
    }
    return Buffer.concat(chunks, length);
  } finally {
    reader.releaseLock();
  }
}

async function readRpcJson(response, maxBytes, revive) {
  const bytes = await readRpcBytes(response, maxBytes);
  try {
    return JSON.parse(bytes, revive);
  } catch {
    throw new RpcError("invalid-json");
  }
}

export function createKuboClient(origin, {
  readTimeoutMs = KUBO_READ_TIMEOUT_MS, pinTimeoutMs = KUBO_PIN_TIMEOUT_MS, feedTimeoutMs = KUBO_FEED_TIMEOUT_MS
} = {}) {
  const rpcOrigin = requireLoopbackOrigin(origin, "The Kubo RPC endpoint");

  async function rpc(command, params, timeoutMs, maxBytes = MAX_RPC_BYTES, { body, raw = false, cancellation } = {}) {
    const url = new URL(`/api/v0/${command}`, rpcOrigin);
    url.search = new URLSearchParams(params).toString();
    const controller = new AbortController();
    const signal = cancellation ? AbortSignal.any([controller.signal, cancellation]) : controller.signal;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let httpStatus;
    try {
      const response = await fetch(url, { method: "POST", body, redirect: "error", signal });
      httpStatus = response.status;
      if (raw && response.ok) return await readRpcBytes(response, maxBytes);
      let data;
      try {
        data = await readRpcJson(response, maxBytes, command === "stats/bw" ? bandwidthCounter : undefined);
      } catch (error) {
        if (response.status === 401 || response.status === 403) throw new RpcError("denied");
        throw error;
      }
      if (!response.ok) {
        const message = typeof data?.Message === "string" ? data.Message : "";
        const missingPath = /^path ['"]([^'"]+)['"] is not pinned\.?$/i.exec(message.trim())?.[1];
        if (command === "pin/ls" && response.status === 500 && missingPath &&
            sameCid(params.arg, missingPath.replace(/^\/ipfs\//, ""))) {
          return { Keys: {} };
        }
        // Kubo 0.36 reports these different offline cat outcomes through the same HTTP status.
        if (command === "cat" && response.status === 500) {
          if (message === "this dag node is a directory") throw new RpcError("preview-directory");
          if (message === "this dag node is not a regular file") throw new RpcError("preview-unsupported");
          if (/^block was not found locally \(offline\): ipld: could not find [a-z0-9]+$/i.test(message)) {
            throw new RpcError("preview-local-missing");
          }
        }
        if (response.status === 401 || response.status === 403) throw new RpcError("denied");
        if (!message || response.status === 404 || response.status === 405) throw new RpcError("bad-response");
        throw new RpcError(/deadline exceeded/i.test(message) ? "deadline" : "rejected");
      }
      return data;
    } catch (error) {
      const reason = controller.signal.aborted ? "timeout" : error instanceof RpcError ? error.reason :
        error.cause?.code === "ECONNREFUSED" ? "unreachable" : "connection-lost";
      throw new RpcError(reason, command, httpStatus);
    } finally {
      clearTimeout(timeout);
      controller.abort();
    }
  }
  /* END: Fixed loopback RPC transport */

  /* START: Bounded local diagnostics */
  async function localRead(command, params, maxBytes, options) {
    return rpc(command, { ...params, offline: "true", timeout: `${readTimeoutMs}ms` }, readTimeoutMs, maxBytes, options);
  }

  async function pinnedRoots(type, includeNames = false) {
    const result = await localRead("pin/ls", { type, stream: "false", ...(includeNames ? { names: "true" } : {}) }, MAX_PIN_LIST_BYTES);
    const roots = new Map();
    // Kubo 0.36 returns an empty object when a filtered list has no roots.
    if (result && typeof result === "object" && !Array.isArray(result) && !Object.keys(result).length) return roots;
    for (const [cid, info] of pinEntries(result)) {
      if (info?.Type !== type) throw new RpcError("bad-response");
      const name = typeof info.Name === "string" && info.Name.length <= 80 &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(info.Name) ? info.Name.trim() : "";
      const key = cidIdentity(cid);
      roots.set(key, { cid: parseCid(cid).cid, type, name: roots.get(key)?.name || name });
    }
    return roots;
  }

  async function repositorySize({ full = false, cancellation } = {}) {
    const report = await localRead("repo/stat", { "size-only": String(!full), human: "false" }, undefined, { cancellation });
    const values = report?.SizeStat ?? report;
    return { bytes: readMetric(values?.RepoSize), limit: readMetric(values?.StorageMax),
      ...(full ? { objects: readMetric(report?.NumObjects) } : {}) };
  }

  async function connectedPeers(cancellation) {
    const timeout = Math.min(readTimeoutMs, 3_000);
    const result = await rpc("swarm/peers", { verbose: "false", timeout: `${timeout}ms` },
      timeout, MAX_SWARM_LIST_BYTES, { cancellation });
    // Kubo encodes an empty peer list as either an array or null.
    if (result?.Peers === null) return 0;
    if (!Array.isArray(result?.Peers) || !result.Peers.every(({ Peer } = {}) => isKuboPeerId(Peer))) {
      throw new RpcError("bad-response");
    }
    return new Set(result.Peers.map(({ Peer }) => Peer)).size;
  }

  async function bandwidth(cancellation) {
    const timeout = Math.min(readTimeoutMs, 3_000);
    const report = await rpc("stats/bw", { poll: "false", timeout: `${timeout}ms` }, timeout, MAX_RPC_BYTES, { cancellation });
    const { TotalIn, TotalOut, RateIn, RateOut } = report ?? {};
    if (![RateIn, RateOut].every((value) => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER)) {
      throw new RpcError("bad-response");
    }
    return { totalIn: readMetric(TotalIn), totalOut: readMetric(TotalOut), rateIn: RateIn, rateOut: RateOut, sampledAt: Date.now() };
  }

  async function daemonStart(signal) {
    const url = new URL("/debug/metrics/prometheus", rpcOrigin);
    const response = await fetch(url, { redirect: "error", signal });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new RpcError("bad-response");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let consumed = 0;
    let partial = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        consumed += value.byteLength;
        if (consumed > MAX_DAEMON_METRIC_BYTES) throw new RpcError("response-too-large");
        const text = partial + decoder.decode(value, { stream: true });
        const boundary = text.lastIndexOf("\n") + 1;
        partial = text.slice(boundary);
        const match = /^process_start_time_seconds ([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)\r?$/m.exec(text.slice(0, boundary));
        if (match && Number.isFinite(Number(match[1])) && Number(match[1]) > 0) return Number(match[1]);
      }
      throw new RpcError("bad-response");
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  async function pinStateForSpelling(cid) {
    const result = await localRead("pin/ls", { arg: cid, type: "all", stream: "false" });
    let entries;
    try {
      entries = pinEntries(result);
    } catch (error) {
      if (!(error instanceof RpcError)) throw error;
      throw new RpcError(error.reason, "pin/ls");
    }
    if (!entries.length) return "not-pinned";
    const match = entries.find(([key]) => sameCid(cid, key));
    const type = match?.[1]?.Type;
    if (type === "recursive") return "pinned";
    if (type === "direct" || type === "indirect") return type;
    if (typeof type === "string" && type.startsWith("indirect through ")) {
      try {
        const root = parseCid(type.slice("indirect through ".length)).cid;
        if (!sameCid(cid, root)) return "indirect";
      } catch {
        // A malformed ancestor is an unrecognized pin listing.
      }
    }
    throw new RpcError("unexpected-pin-state", "pin/ls");
  }
  /* END: Bounded local diagnostics */

  /* START: Existing node and local pin records */
  return {
    readFeedBytes: (cid, cancellation) => localRead("block/get", { arg: cid }, MAX_FEED_BYTES, { raw: true, cancellation }),
    readPreview: (cid, cancellation) => localRead("cat", { arg: cid, length: LOCAL_PREVIEW_MAX_BYTES + 1 },
      LOCAL_PREVIEW_MAX_BYTES, { raw: true, cancellation }),
    async putFeed(bytes, expectedCid) {
      const body = new FormData();
      body.append("file", new Blob([bytes], { type: "application/octet-stream" }), "pinhive-feed.json");
      const { Key: cid } = await rpc("block/put", {
        "cid-codec": "raw", mhtype: "sha2-256", pin: "true", timeout: `${feedTimeoutMs}ms`
      }, feedTimeoutMs + 1_000, MAX_RPC_BYTES, { body }) ?? {};
      if (!sameCid(expectedCid, cid)) throw new RpcError("cid-mismatch", "block/put");
    },
    async hasFeedBytes(cid) {
      const bytes = await localRead("block/get", { arg: cid }, MAX_FEED_BYTES, { raw: true });
      return await feedBlockCid(bytes) === cid;
    },
    async peerId(cancellation) {
      const { ID: id } = await localRead("id", {}, undefined, { cancellation }) ?? {};
      if (!isKuboPeerId(id)) throw new RpcError("bad-response", "id");
      return id;
    },
    async version() {
      const { Version: version } = await rpc("version", {}, readTimeoutMs) ?? {};
      if (typeof version !== "string" || !/^[0-9]+\.[0-9]+\.[0-9]+[a-zA-Z0-9.+-]{0,48}$/.test(version)) {
        throw new RpcError("bad-response");
      }
      return version;
    },
    async pin(cid) {
      const canonical = cidIdentity(cid);
      const { Pins: pins } = await rpc("pin/add", {
        arg: canonical, recursive: "true", progress: "false", timeout: `${pinTimeoutMs}ms`
      }, pinTimeoutMs + readTimeoutMs) ?? {};
      if (!Array.isArray(pins) || !pins.some((pin) => sameCid(canonical, pin))) throw new RpcError("bad-response");
    },
    async pinState(cid) {
      const root = CID.parse(cidIdentity(cid));
      if (root.code !== 0x70 || root.multihash.code !== 0x12 || root.multihash.size !== 32) {
        return pinStateForSpelling(root.toString());
      }
      // Kubo can store CIDv0 and CIDv1 pin keys separately for the same DAG-PB root.
      const results = await Promise.allSettled([pinStateForSpelling(root.toString()), pinStateForSpelling(root.toV0().toString())]);
      const states = results.map((result) => result.value);
      if (states.includes("pinned")) return "pinned";
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      if (states.includes("direct")) return "direct";
      return states.includes("indirect") ? "indirect" : "not-pinned";
    },
    async explicitPins() {
      const [recursive, direct] = await Promise.all([pinnedRoots("recursive", true), pinnedRoots("direct", true)]);
      for (const [cid, entry] of recursive) {
        recursive.set(cid, { ...entry, name: entry.name || direct.get(cid)?.name || "" });
        direct.delete(cid);
      }
      return [...recursive, ...direct].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([cid, { type, name }]) => ({ cid, type, ...(name ? { name } : {}) }));
    },
    async recursiveRoots() {
      return [...(await pinnedRoots("recursive")).keys()].sort();
    },
    async activity(repository, cancellation) {
      const [traffic, peers, storage] = await Promise.all([
        bandwidth(cancellation).catch(() => null),
        connectedPeers(cancellation).catch(() => null),
        repository ? repositorySize({ full: repository === "full", cancellation }).catch(() => null) : null
      ]);
      return { bandwidth: traffic, peers, repository: storage };
    },
    async bandwidthSample(cancellation) {
      const signal = AbortSignal.any([cancellation, AbortSignal.timeout(8_000)]);
      const epoch = await daemonStart(signal);
      const readStartedAt = Date.now();
      const [traffic, node] = await Promise.all([bandwidth(signal), this.peerId(signal)]);
      if (await daemonStart(signal) !== epoch) throw new RpcError("node-mismatch");
      return { node, epoch, at: traffic.sampledAt, readStartedAt, incoming: traffic.totalIn, outgoing: traffic.totalOut };
    },
    async metrics() {
      const [repository, recursive, direct] = await Promise.allSettled([
        repositorySize(), pinnedRoots("recursive"), pinnedRoots("direct")
      ]);
      let pins = null;
      if (recursive.status === "fulfilled" && direct.status === "fulfilled") {
        for (const cid of recursive.value.keys()) direct.value.delete(cid);
        const count = recursive.value.size + direct.value.size;
        pins = { count, recursive: recursive.value.size, direct: direct.value.size,
          roots: [...recursive.value.values(), ...direct.value.values()].slice(0, PIN_PREVIEW_LIMIT).map(({ cid, type }) => ({ cid, type })) };
      }
      return { repository: repository.status === "fulfilled" ? repository.value : null, pins };
    },
    async dagSize(cid) {
      const result = await localRead("dag/stat", { arg: parseCid(cid).cid, progress: "false" });
      let stats = result;
      if (result && Object.hasOwn(result, "DagStats")) {
        if (!Array.isArray(result.DagStats) || result.DagStats.length !== 1) throw new RpcError("bad-response");
        [stats] = result.DagStats;
      }
      if (!sameCid(cid, stats?.Cid)) throw new RpcError("bad-response");
      const blocks = readMetric(stats.NumBlocks);
      if (blocks === "0") throw new RpcError("bad-response");
      return { bytes: readMetric(stats.Size), blocks };
    }
  };
  /* END: Existing node and local pin records */
}

function pinEntries(result) {
  const response = result?.PinLsList ?? result;
  if (!response || !Object.hasOwn(response, "Keys")) throw new RpcError("bad-response");
  const { Keys: keys } = response;
  if (keys === null) return [];
  if (typeof keys !== "object" || Array.isArray(keys)) throw new RpcError("bad-response");
  return Object.entries(keys);
}

function readMetric(value) {
  const digits = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof digits !== "string" || !/^(0|[1-9][0-9]{0,19})$/.test(digits) || BigInt(digits) > 2n ** 64n - 1n) {
    throw new RpcError("bad-response");
  }
  return digits;
}

function bandwidthCounter(key, value, context) {
  return (key === "TotalIn" || key === "TotalOut") && typeof value === "number" ? context?.source ?? value : value;
}

function sameCid(expected, candidate) {
  try {
    return cidIdentity(expected) === cidIdentity(candidate);
  } catch {
    return false;
  }
}
