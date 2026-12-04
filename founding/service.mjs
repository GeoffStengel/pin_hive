import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Buffer } from "node:buffer";
import { createKuboClient } from "../companion/kubo.mjs";
import { MOOP_CONFIG } from "../js/config.js";
import { parseUniqueJson } from "../js/json-input.js";
import { MAX_JSON_BYTES } from "../js/requests.js";
import { createHivePolicy, HiveError, HIVE_LIMITS, MAX_RESERVATION_METADATA } from "./policy.mjs";

const rpcByteLimit = 4_096;
const deadlineMs = 6_000;
const routes = new Set(["/api/hive", "/api/hive/requests", "/api/hive/feed", "/api/hive/manage"]);
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const tokenPattern = /^[a-f0-9]{64}$/;

/* START: Independent, bounded eligibility verification */
export function createMoopCheck(input, fetcher = globalThis.fetch) {
  let endpoint;
  try { endpoint = new URL(input); } catch { throw new Error("Set PINHIVE_ETHEREUM_RPC to a trusted Ethereum mainnet RPC URL."); }
  if ((endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1")) ||
      endpoint.username || endpoint.password || endpoint.hash) {
    throw new Error("Use an HTTPS Ethereum RPC URL or an HTTP RPC on 127.0.0.1.");
  }
  async function rpc(method, params = []) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadlineMs);
    try {
      const response = await fetcher(endpoint, {
        method: "POST", headers: { "content-type": "application/json" }, redirect: "error",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: controller.signal
      });
      if (!response.ok || !response.body || Number(response.headers.get("content-length")) > rpcByteLimit) {
        throw new Error("The Ethereum RPC did not return a valid response.");
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > rpcByteLimit) throw new Error("The Ethereum RPC response is too large.");
        chunks.push(chunk);
      }
      const result = parseUniqueJson(decoder.decode(Buffer.concat(chunks, size)));
      if (result?.jsonrpc !== "2.0" || result.id !== 1 || typeof result.result !== "string" || Object.hasOwn(result, "error")) {
        throw new Error("The Ethereum RPC did not return a result.");
      }
      return result.result;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  return async (wallet) => {
    if (await rpc("eth_chainId") !== "0x1") throw new Error("The configured RPC is not on Ethereum mainnet.");
    const data = `0x70a08231${wallet.slice(2).toLowerCase().padStart(64, "0")}`;
    const result = await rpc("eth_call", [{ to: MOOP_CONFIG.tokenAddress, data }, "latest"]);
    if (!/^0x[0-9a-f]{64}$/i.test(result)) throw new Error("Invalid MOOP balance.");
    return BigInt(result) >= MOOP_CONFIG.minimumTokens * 10n ** BigInt(MOOP_CONFIG.decimals);
  };
}
/* END: Independent, bounded eligibility verification */

/* START: Atomic local persistence */
export async function openHiveLedger(file, maximumBytes) {
  async function read() {
    try {
      if ((await stat(file)).size > maximumBytes) throw new Error("The Founding Hive ledger exceeds its configured bound.");
      const content = await readFile(file, "utf8");
      if (Buffer.byteLength(content) > maximumBytes) throw new Error("The Founding Hive ledger exceeds its configured bound.");
      return content;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  let previous = await read();
  return {
    state: previous === null ? null : JSON.parse(previous),
    async persist(next) {
      const text = JSON.stringify(next);
      if (Buffer.byteLength(text) > maximumBytes) throw new HiveError(507, "The publisher's metadata allowance is full.");
      await mkdir(dirname(file), { recursive: true });
      const lockPath = `${file}.lock`;
      let lock;
      try { lock = await open(lockPath, "wx", 0o600); }
      catch { throw new HiveError(503, "The Hive ledger is busy. Try again or ask the local operator to check it."); }
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        if (await read() !== previous) throw new HiveError(503, "Another process changed the Hive ledger. Restart this publisher.");
        await writeFile(temporary, text, { flag: "wx", mode: 0o600 });
        await rename(temporary, file);
        previous = text;
      } finally {
        await rm(temporary, { force: true }).catch(() => {});
        await lock.close().catch(() => {});
        await rm(lockPath, { force: true }).catch(() => {});
      }
    }
  };
}
/* END: Atomic local persistence */

/* START: Same-origin development HTTP routes */
async function readJsonText(request, maximum) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers["content-type"] ?? "") ||
      request.headers["content-encoding"]) throw new HiveError(415, "Send uncompressed JSON.");
  if (Number(request.headers["content-length"]) > maximum) throw new HiveError(413, "The request is too large.");
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maximum) throw new HiveError(413, "The request is too large.");
    chunks.push(chunk);
  }
  try { return decoder.decode(Buffer.concat(chunks, size)); }
  catch { throw new HiveError(400, "Use valid UTF-8 JSON."); }
}

function send(response, status, payload, text = false) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff"
  });
  return response.end(status === 204 ? undefined : text ? payload : JSON.stringify(payload));
}

export function createHiveHandler({ origin, policy, operatorToken, now = Date.now }) {
  const expectedHost = new URL(origin).host;
  if (operatorToken != null && !tokenPattern.test(operatorToken)) {
    throw new Error("PINHIVE_HIVE_OPERATOR_TOKEN must be 64 lowercase hexadecimal characters.");
  }
  let attempts = [];
  let submissionOpen = false;
  let feedOpen = false;
  function operatorAuthorized(request) {
    const supplied = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization ?? "")?.[1];
    return Boolean(operatorToken && supplied && timingSafeEqual(Buffer.from(operatorToken), Buffer.from(supplied)));
  }
  return async (request, response) => {
    const path = request.url?.split("?")[0];
    if (!routes.has(path)) return false;
    try {
      const allowedOrigin = request.headers.origin === origin && request.headersDistinct.origin?.length === 1;
      if (request.headers.host !== expectedHost || request.headersDistinct.host?.length !== 1 ||
          (request.headers.origin && !allowedOrigin) || request.headers["sec-fetch-site"] === "cross-site" ||
          (request.method === "POST" && !allowedOrigin)) throw new HiveError(403, "Use the local PinHive site.");
      const url = new URL(request.url, origin);
      const query = url.searchParams;
      if (request.method === "GET" && path === "/api/hive" && !url.search) {
        send(response, 200, policy.overview());
      } else if (request.method === "GET" && path === "/api/hive/requests" && query.getAll("wallet").length === 1 &&
          query.getAll("id").length <= 1 && query.getAll("fingerprint").length <= 1 &&
          query.size === 1 + Number(query.has("id")) + Number(query.has("fingerprint"))) {
        send(response, 200, policy.allowance(query.get("wallet"), query.get("id"), query.get("fingerprint")));
      } else if (request.method === "GET" && path === "/api/hive/feed" && !url.search) {
        if (feedOpen) throw new HiveError(429, "A community snapshot is already being prepared.");
        feedOpen = true;
        try {
          const feed = await policy.acceptedFeed();
          send(response, feed === null ? 204 : 200, feed, true);
        } finally { feedOpen = false; }
      } else if (request.method === "POST" && path === "/api/hive/requests" && !url.search) {
        const time = now();
        attempts = attempts.filter((attempt) => time - attempt < 60_000);
        if (submissionOpen || attempts.length >= 20) throw new HiveError(429, "The publisher is busy. Try again shortly.");
        attempts.push(time);
        submissionOpen = true;
        try {
          send(response, 200, await policy.submit(await readJsonText(request, MAX_JSON_BYTES)));
        } finally { submissionOpen = false; }
      } else if (request.method === "POST" && path === "/api/hive/manage" && !url.search) {
        if (!operatorAuthorized(request)) throw new HiveError(403, "This action requires the local publisher operator.");
        let body;
        try { body = parseUniqueJson(await readJsonText(request, 1_024)); }
        catch (error) { if (error instanceof HiveError) throw error; throw new HiveError(400, "Enter a valid operator action."); }
        if (!body || Object.keys(body).length !== 2 || typeof body.action !== "string" || typeof body.value !== "string") {
          throw new HiveError(400, "Enter a valid operator action.");
        }
        send(response, 200, await policy.manage(body.action, body.value));
      } else {
        throw new HiveError(400, "Check the Hive request method and parameters.");
      }
    } catch (error) {
      request.resume();
      if (!response.destroyed && !response.writableEnded) {
        response.setHeader("connection", "close");
        send(response, error instanceof HiveError ? error.status : 503, {
          error: error instanceof HiveError ? error.message : "The local publisher could not complete this action."
        });
      }
    }
    return true;
  };
}
/* END: Same-origin development HTTP routes */

export async function startLocalHive(origin, environment = process.env) {
  const limits = { ...HIVE_LIMITS };
  for (const [name, key] of [["DONATION_BYTES", "donation"], ["INDIVIDUAL_BYTES", "individual"], ["WALLET_BYTES", "wallet"]]) {
    const configured = environment[`PINHIVE_HIVE_${name}`];
    if (configured === undefined) continue;
    if (!/^[1-9]\d{0,17}$/.test(configured)) throw new Error(`PINHIVE_HIVE_${name} must be a positive byte count.`);
    limits[key] = BigInt(configured);
  }
  const metadata = environment.PINHIVE_HIVE_METADATA_BYTES;
  if (metadata !== undefined) {
    if (!/^[1-9]\d{0,6}$/.test(metadata)) throw new Error("PINHIVE_HIVE_METADATA_BYTES must be a positive byte count below 10 MB.");
    limits.metadata = Number(metadata);
  }
  const checkEligibility = createMoopCheck(environment.PINHIVE_ETHEREUM_RPC);
  const kubo = createKuboClient(environment.PINHIVE_KUBO_RPC ?? "http://127.0.0.1:5001");
  const ledger = await openHiveLedger(resolve(environment.PINHIVE_HIVE_LEDGER ?? ".pinhive/founding-ledger.json"),
    limits.metadata + MAX_RESERVATION_METADATA + 128);
  const policy = createHivePolicy({
    initialState: ledger.state, persist: ledger.persist, checkEligibility, limits,
    measureContent: async (cid) => (await kubo.dagSize(cid)).bytes
  });
  return createHiveHandler({ origin, policy, operatorToken: environment.PINHIVE_HIVE_OPERATOR_TOKEN });
}
