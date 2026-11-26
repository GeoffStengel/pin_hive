import { parseCid, parseCidInput } from "./cid.js";
import { MAX_FEED_BYTES, decodeFeedBytes, sha256 } from "./feeds.js";
import { CID, bases, digest } from "./vendor/ethereum-and-cid.js";

export const GATEWAY_ORIGIN = "https://ipfs.io";
const RAW_CODEC = 0x55;
const PEER_KEY_CODEC = 0x72;
const SHA256_CODE = 0x12;
const TIMEOUT_MS = 12_000;
const privateSuffixes = new Set(["localhost", "local", "internal", "test", "invalid", "example", "onion", "arpa"]);

/* START: Validated gateway addresses */
function isSha256(hash) {
  return hash.code === SHA256_CODE && hash.size === 32;
}

export function parseIpnsName(input) {
  const name = typeof input === "string" ? input.trim() : "";
  if (name && name.length <= 253 && /^[A-Za-z0-9.-]+$/.test(name)) {
    if (name.includes(".")) {
      const labels = name.toLowerCase().split(".");
      const topLevel = labels.at(-1);
      if (labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
          /^[a-z][a-z0-9-]{1,62}$/.test(topLevel) && !privateSuffixes.has(topLevel)) {
        return labels.join(".");
      }
    } else {
      try {
        let hash;
        if (name.startsWith("12D3") || name.startsWith("16Uiu") || name.startsWith("Qm")) {
          const parsed = digest.decode(bases.base58btc.decode(`z${name}`));
          hash = digest.create(parsed.code, parsed.digest);
          if (bases.base58btc.encode(hash.bytes) !== `z${name}`) throw new Error("Invalid peer ID");
        } else {
          const cid = CID.parse(parseCid(name).cid);
          if (cid.version !== 1 || cid.code !== PEER_KEY_CODEC) throw new Error("Invalid peer key codec");
          hash = cid.multihash;
        }
        if (isSha256(hash) || (hash.code === 0 && hash.size > 0 && hash.size <= 42)) {
          return CID.createV1(PEER_KEY_CODEC, hash).toString(bases.base36.encoder);
        }
      } catch {
        // The input did not represent a peer key.
      }
    }
  }
  throw new Error("Enter an IPNS peer key or public DNSLink name without a URL, port, or path.");
}

export function parseRawFeedCid(input) {
  const target = parseCidInput(input);
  if (target.nestedPath) throw new Error("Use a feed link to the raw CID, without a file path.");
  const cid = CID.parse(target.cid);
  if (cid.version !== 1 || cid.code !== RAW_CODEC || !isSha256(cid.multihash)) {
    throw new Error("Use a raw SHA-256 feed CID for verified IPFS discovery. The feed export shows this CID.");
  }
  return cid.toString();
}

export function gatewayContentUrl(input) {
  const { cid } = parseCid(input);
  return new URL(`/ipfs/${cid}`, GATEWAY_ORIGIN).href;
}

/* START: Public gateway metadata probes */
export function healthGatewayTargets(input) {
  const { cid } = parseCid(input);
  const label = CID.parse(cid).toV1().toString();
  return [
    { name: "ipfs.io", url: gatewayContentUrl(cid) },
    { name: "dweb.link", url: label.length <= 63 ? `https://${label}.ipfs.dweb.link/` : null }
  ];
}

export async function checkGatewayHealth(input, { fetcher = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  return Promise.all(healthGatewayTargets(input).map(async ({ name, url }) => {
    if (!url) return { name, url, state: "unsupported", detail: "CID exceeds the gateway's DNS label limit." };
    const started = performance.now();
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetcher(url, { method: "HEAD", mode: "cors", redirect: "manual",
        credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal });
      const elapsed = Math.round(performance.now() - started);
      if (response.type === "opaqueredirect" || response.redirected || (response.url && response.url !== url) ||
          (response.status >= 300 && response.status < 400)) {
        return { name, url, elapsed, state: "redirected", detail: "Gateway redirected the probe. Open the inspection link to follow it." };
      }
      return { name, url, elapsed, state: response.ok ? "responded" : response.status === 429 ? "rate-limited" : "http-error",
        detail: `HTTP ${response.status}` };
    } catch {
      return { name, url, elapsed: Math.round(performance.now() - started), state: signal.aborted ? "timeout" : "inconclusive",
        detail: signal.aborted ? "No response within the probe deadline." : "The browser could not read a response. The inspection link may still load." };
    }
  }));
}
/* END: Public gateway metadata probes */

export async function feedBlockCid(bytes) {
  return CID.createV1(RAW_CODEC, digest.create(SHA256_CODE, await sha256(bytes))).toString();
}
/* END: Validated gateway addresses */

/* START: Bounded read-only feed discovery */
async function collectResponse(response) {
  if (Number(response.headers.get("content-length")) > MAX_FEED_BYTES) {
    throw new Error("The gateway response exceeds the 256 KiB feed limit.");
  }
  if (!response.body) throw new Error("The gateway returned no feed content.");
  const reader = response.body.getReader();
  const buffer = new Uint8Array(MAX_FEED_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return buffer.subarray(0, length);
      if (length + value.byteLength > MAX_FEED_BYTES) {
        throw new Error("The gateway response exceeds the 256 KiB feed limit.");
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function discoverFeed(kind, input, { fetcher = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  if (!["ipfs", "ipns"].includes(kind)) throw new Error("Choose IPFS CID or IPNS name.");
  const address = kind === "ipfs" ? parseRawFeedCid(input) : parseIpnsName(input);
  const url = new URL(`/${kind}/${address}`, GATEWAY_ORIGIN);
  if (kind === "ipfs") url.searchParams.set("format", "raw");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let bytes;
  try {
    const response = await fetcher(url.href, {
      method: "GET", credentials: "omit", redirect: "error", cache: "no-store",
      referrerPolicy: "no-referrer", signal: controller.signal,
      headers: { Accept: kind === "ipfs" ? "application/vnd.ipld.raw" : "application/json, text/plain;q=0.8, */*;q=0.5" }
    });
    if (response.redirected || (response.url && response.url !== url.href)) {
      throw new Error("The gateway attempted to redirect the feed request.");
    }
    if (!response.ok) throw new Error(`The gateway returned HTTP ${response.status}.`);
    bytes = await collectResponse(response);
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The gateway request timed out.");
    if (error instanceof TypeError) throw new Error("The gateway could not be reached. Check connectivity, browser access, or gateway availability.");
    throw error;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
  if (kind === "ipfs" && await feedBlockCid(bytes) !== address) {
    throw new Error("The gateway bytes do not match the requested CID.");
  }
  return { text: decodeFeedBytes(bytes), source: { kind, address } };
}
/* END: Bounded read-only feed discovery */
