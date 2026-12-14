import { parseCid, parseCidInput } from "./cid.js";
import { MAX_FEED_BYTES, decodeFeedBytes, parseFeedJson, sha256 } from "./feeds.js";
import { CID, bases, digest } from "./vendor/ethereum-and-cid.js";
import { reportDiagnostic } from "./logger.js";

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

export async function checkGatewayHealth(input, {
  fetcher = globalThis.fetch, timeoutMs = TIMEOUT_MS, cancellation, cooldowns = publicCooldowns
} = {}) {
  return Promise.all(healthGatewayTargets(input).map(async ({ name, url }) => {
    if (!url) return { name, url, state: "unsupported", detail: "CID exceeds the gateway's DNS label limit." };
    const gateway = { name };
    const nextAt = cooldownUntil(gateway, cooldowns);
    if (nextAt > Date.now()) {
      return { name, url, state: "rate-limited",
        detail: `Try again in ${Math.ceil((nextAt - Date.now()) / 1000)} seconds.` };
    }
    const started = performance.now();
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
    try {
      const response = await fetcher(url, { method: "HEAD", mode: "cors", redirect: "manual",
        credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal });
      const elapsed = Math.round(performance.now() - started);
      if (response.type === "opaqueredirect" || response.redirected || (response.url && response.url !== url) ||
          (response.status >= 300 && response.status < 400)) {
        return { name, url, elapsed, state: "redirected", detail: "Gateway redirected the probe. Open the inspection link to follow it." };
      }
      const state = response.ok ? "responded" : response.status === 429 ? "rate-limited" :
        response.status === 404 || response.status === 410 ? "content-unavailable" : "http-error";
      const retryAfter = response.headers.get("retry-after");
      if (response.status === 429 || (response.status === 503 && retryAfter)) {
        const now = Date.now();
        saveCooldown(gateway, cooldowns, now + retryDelay(retryAfter, now));
      }
      return { name, url, elapsed, state,
        detail: `HTTP ${response.status}` };
    } catch {
      cancellation?.throwIfAborted();
      return { name, url, elapsed: Math.round(performance.now() - started), state: timeout.aborted ? "timeout" : "inconclusive",
        detail: timeout.aborted ? "No response within the probe deadline." : "The browser could not read a response. The inspection link may still load." };
    }
  }));
}
/* END: Public gateway metadata probes */

export async function feedBlockCid(bytes) {
  return CID.createV1(RAW_CODEC, digest.create(SHA256_CODE, await sha256(bytes))).toString();
}

// Shared by the local review dialog and the host's independent readback.
// parseFeedJson bounds the original UTF-8 input before signature checks.
export async function inspectFeedBlock(text) {
  const parsed = await parseFeedJson(text);
  if (parsed.entries.some(({ status }) => status !== "verified" && status !== "expired")) {
    throw new Error("The saved copy contains invalid or conflicting signed requests.");
  }
  const bytes = new TextEncoder().encode(text);
  return Object.freeze({ feedId: parsed.feed.feedId, cid: await feedBlockCid(bytes), bytes: bytes.length,
    signed: Boolean(parsed.publisherAddress), count: parsed.entries.length,
    expired: parsed.entries.filter(entry => entry.status === "expired").length });
}
/* END: Validated gateway addresses */

/* START: Bounded read-only feed discovery */
const primaryGateway = { name: "ipfs.io", origin: GATEWAY_ORIGIN, timeout: 10_000 };
const fallbackGateway = { name: "gateway.pinata.cloud", origin: "https://gateway.pinata.cloud", timeout: 24_000 };
const publicCooldowns = new Map();
const cooldownKey = (gateway) => `pinhive-gateway-cooldown-v1:${gateway.name}`;
export const PUBLICATION_DEADLINE_MS = 40_000;
export const PRESERVATION_AUDIT_MAX_BYTES = 32 * 1024;

class RetrievalError extends Error {
  constructor(message, code, { retry = false, status, reason } = {}) {
    super(message);
    this.code = code;
    this.retry = retry;
    this.status = status;
    this.reason = reason;
  }
}

function reportRetrieval(operation, code, { gateway, httpStatus, severity = "warning", reason } = {}) {
  reportDiagnostic({ severity, component: "discovery", operation, stage: reason === "network-error" ? "transport" : "response",
    code, gateway, httpStatus, reason });
}

function untilAborted(signal, pending) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    Promise.resolve(pending).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

async function collectResponse(response, signal, limit) {
  const tooLarge = () => new RetrievalError(`The gateway response exceeds the ${limit / 1024} KiB limit.`, "response-too-large");
  if (Number(response.headers.get("content-length")) > limit) {
    void response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) throw new RetrievalError("The gateway returned no feed content.", "invalid-publication");
  const reader = response.body.getReader();
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await untilAborted(signal, reader.read());
      if (done) return buffer.subarray(0, length);
      if (length + value.byteLength > limit) throw tooLarge();
      buffer.set(value, length);
      length += value.byteLength;
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function retryDelay(value, now) {
  if (!value) return 60_000;
  const milliseconds = /^\d{1,10}$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 60_000;
}

function cooldownUntil(gateway, cooldowns) {
  const memory = cooldowns.get(gateway.name) ?? 0;
  if (cooldowns !== publicCooldowns) return memory;
  try {
    const saved = Number(globalThis.sessionStorage?.getItem(cooldownKey(gateway)));
    return Number.isSafeInteger(saved) && saved > memory ? saved : memory;
  } catch { return memory; }
}

function saveCooldown(gateway, cooldowns, until) {
  cooldowns.set(gateway.name, until);
  if (cooldowns === publicCooldowns) {
    try { globalThis.sessionStorage?.setItem(cooldownKey(gateway), String(until)); }
    catch { /* Keep the cooldown in memory when session storage is unavailable. */ }
  }
}

async function fetchPublication(gateway, kind, address, fetcher, cooldowns, signal, knownCid, limit = MAX_FEED_BYTES) {
  const url = new URL(`/${kind}/${address}`, gateway.origin);
  if (kind === "ipfs") url.searchParams.set("format", "raw");
  const response = await untilAborted(signal, fetcher(url.href, {
    method: "GET", mode: "cors", credentials: "omit", redirect: "error", cache: "no-store",
    referrerPolicy: "no-referrer", signal,
    headers: { Accept: kind === "ipfs" ? "application/vnd.ipld.raw" : "application/json, text/plain;q=0.8, */*;q=0.5" }
  }));
  if (response.redirected || (response.url && response.url !== url.href)) {
    void response.body?.cancel().catch(() => {});
    throw new RetrievalError("The gateway attempted to redirect the feed request.", "gateway-failure");
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    const status = response.status;
    if (status === 429 || (status === 503 && response.headers.get("retry-after"))) {
      const now = Date.now();
      saveCooldown(gateway, cooldowns, now + retryDelay(response.headers.get("retry-after"), now));
    }
    throw new RetrievalError(`The gateway returned HTTP ${status}.`, status === 429 ? "gateway-rate-limited" : "gateway-failure",
      { retry: [403, 404, 410, 429].includes(status) || status >= 500, status });
  }
  let hintedCid;
  if (knownCid) {
    const roots = response.headers.get("x-ipfs-roots");
    // A single canonical raw root can identify a candidate. The header itself proves no IPNS authenticity.
    try { if (roots && parseRawFeedCid(roots) === roots) hintedCid = roots; } catch { /* Use the bounded body. */ }
    if (hintedCid === knownCid) {
      void response.body?.cancel().catch(() => {});
      return { unchangedCid: hintedCid };
    }
  }
  return { bytes: await collectResponse(response, signal, limit), hintedCid };
}

// IPNS responses are routing hints. The caller authenticates each signed audit
// before using any fields. Both gateway hosts are already allowed by the release policy.
export async function* preservationAuditCandidates(kind, address, {
  fetcher = globalThis.fetch, cooldowns = publicCooldowns, signal = AbortSignal.timeout(18_000)
} = {}) {
  const target = kind === "ipns" ? parseIpnsName(address) : parseRawFeedCid(address);
  const operation = kind === "ipns" ? "resolve-ipns" : "retrieve-publication";
  for (const gateway of [primaryGateway, fallbackGateway]) {
    signal.throwIfAborted();
    if (cooldownUntil(gateway, cooldowns) > Date.now()) {
      reportRetrieval(operation, "gateway-cooldown-active", { gateway: gateway.name });
      continue;
    }
    const cleanup = new AbortController();
    const attempt = AbortSignal.any([signal, cleanup.signal, AbortSignal.timeout(4_000)]);
    let bytes;
    try {
      ({ bytes } = await fetchPublication(gateway, kind, target, fetcher, cooldowns, attempt, undefined, PRESERVATION_AUDIT_MAX_BYTES));
      if (kind === "ipfs" && await feedBlockCid(bytes) !== target) {
        throw new RetrievalError("Audit checkpoint bytes do not match the configured CID.", "publication-cid-mismatch");
      }
      attempt.throwIfAborted();
    } catch (error) {
      signal.throwIfAborted();
      reportRetrieval(operation, error instanceof RetrievalError ? error.code :
        attempt.aborted ? "gateway-timeout" : "gateway-failure", {
        gateway: gateway.name, httpStatus: error.status, reason: attempt.aborted ? "timeout" :
          error instanceof RetrievalError ? undefined : "network-error"
      });
      continue;
    } finally { cleanup.abort(); }
    yield { bytes, gateway: gateway.name };
  }
}

async function verifyPublicationBytes(bytes, kind, address, hintedCid) {
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_FEED_BYTES) {
    throw new RetrievalError("The response exceeds the 256 KiB feed limit or has an invalid byte representation.", "response-too-large");
  }
  const expectedCid = kind === "ipfs" ? address : hintedCid;
  if (expectedCid && await feedBlockCid(bytes) !== expectedCid) {
    throw new RetrievalError("The gateway bytes do not match the requested CID.", "publication-cid-mismatch");
  }
  let text;
  try { text = decodeFeedBytes(bytes); }
  catch { throw new RetrievalError("The publication is not valid UTF-8 JSON.", "invalid-publication"); }
  try {
    const report = await parseFeedJson(text);
    if (report.entries.some(({ status }) => !["verified", "expired"].includes(status))) {
      throw new RetrievalError("The publication contains an invalid or conflicting request signature.", "signature-verification-failed");
    }
  } catch (error) {
    if (error instanceof RetrievalError) throw error;
    const signature = /signature|signer/i.test(error.message);
    throw new RetrievalError(signature ? "The publisher signature could not be verified." : "The gateway did not return a valid PinHive publication.",
      signature ? "signature-verification-failed" : "invalid-publication");
  }
  return { text, source: { kind, address } };
}

export async function discoverFeed(kind, input, {
  fetcher = globalThis.fetch, readLocal, signal, onProgress = () => {}, cooldowns = publicCooldowns,
  timeoutMs = PUBLICATION_DEADLINE_MS, knownCid, configuredName
} = {}) {
  if (!["ipfs", "ipns"].includes(kind)) throw new Error("Choose IPFS CID or IPNS name.");
  const address = kind === "ipfs" ? parseRawFeedCid(input) : parseIpnsName(input);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  const overall = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  try {
    return await retrievePublication(kind, address, { fetcher, readLocal, signal, onProgress, cooldowns, overall,
      knownCid: kind === "ipns" && knownCid ? parseRawFeedCid(knownCid) : undefined, configuredName });
  } finally {
    clearTimeout(timer);
  }
}

async function retrievePublication(kind, address, { fetcher, readLocal, signal, onProgress, cooldowns, overall, knownCid, configuredName }) {
  const resolvingName = kind === "ipns";
  // Only the configured public checkpoint can disclose its name to a second route.
  // Either response is a hint. The caller verifies signer and predecessor continuity.
  const singleName = resolvingName && (!knownCid || address !== configuredName);
  const attempts = singleName ? [primaryGateway] : [primaryGateway, fallbackGateway];
  const operation = resolvingName ? "resolve-ipns" : "retrieve-publication";
  const deadlineError = () => new RetrievalError("Publication retrieval timed out.", "gateway-timeout");
  const checkDeadline = () => {
    if (signal?.aborted) throw new Error("Publication lookup cancelled.");
    if (overall.aborted) {
      reportRetrieval(operation, "gateway-timeout");
      throw deadlineError();
    }
  };
  checkDeadline();
  if (kind === "ipfs" && readLocal) {
    onProgress("Checking local publication copies…");
    let local;
    try {
      const localSignal = AbortSignal.any([overall, AbortSignal.timeout(5_000)]);
      local = await untilAborted(localSignal, readLocal(address, localSignal));
    } catch { checkDeadline(); }
    if (local) {
      try {
        const verified = await untilAborted(overall, verifyPublicationBytes(local, kind, address));
        checkDeadline();
        return verified;
      } catch (error) {
        checkDeadline();
        reportRetrieval(operation, error.code, { severity: "error" });
        throw error;
      }
    }
  }
  let failure;
  for (const gateway of attempts) {
    checkDeadline();
    if (cooldownUntil(gateway, cooldowns) > Date.now()) {
      failure ??= new RetrievalError("The gateway is rate limited. Try again later.", "gateway-rate-limited");
      reportRetrieval(operation, "gateway-cooldown-active", { gateway: gateway.name });
      continue;
    }
    onProgress(resolvingName ? `Resolving the publisher name through ${gateway.name}…` :
      `Retrieving publication from ${gateway.name}…`);
    const cleanup = new AbortController();
    const attempt = AbortSignal.any([overall, cleanup.signal, AbortSignal.timeout(resolvingName ? 10_000 : gateway.timeout)]);
    try {
      const { bytes, hintedCid, unchangedCid } = await fetchPublication(gateway, kind, address, fetcher, cooldowns, attempt, knownCid);
      const result = unchangedCid ? { unchangedCid } :
        await untilAborted(overall, verifyPublicationBytes(bytes, kind, address, hintedCid));
      checkDeadline();
      if (gateway === fallbackGateway) reportRetrieval(operation, "gateway-fallback-succeeded", {
        gateway: gateway.name, severity: "information"
      });
      return result;
    } catch (error) {
      checkDeadline();
      failure = attempt.aborted ? new RetrievalError(deadlineError().message, "gateway-timeout", { retry: true }) :
        error instanceof RetrievalError ? error : new RetrievalError(
          "The gateway could not be reached. The browser could not distinguish a network, access, or gateway failure.",
          "gateway-failure", { retry: true, reason: "network-error" });
      const failedOperation = ["response-too-large", "invalid-publication", "publication-cid-mismatch",
        "signature-verification-failed"].includes(failure.code) ? "retrieve-publication" : operation;
      reportRetrieval(failedOperation, failure.code, { gateway: gateway.name, httpStatus: failure.status,
        severity: failure.retry ? "warning" : "error", reason: failure.reason });
      if (!failure.retry) throw failure;
    } finally {
      cleanup.abort();
    }
  }
  throw failure;
}
/* END: Bounded read-only feed discovery */
