import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Buffer } from "node:buffer";
import { createKuboClient } from "../companion/kubo.mjs";
import { createMoopCheck } from "./eligibility.mjs";
export { createMoopCheck };
import { parseUniqueJson } from "../js/json-input.js";
import { MAX_JSON_BYTES } from "../js/requests.js";
import { createHivePolicy, HiveError, HIVE_LIMITS, MAX_RESERVATION_METADATA } from "./policy.mjs";

const routes = new Set(["/api/hive", "/api/hive/requests", "/api/hive/feed", "/api/hive/manage"]);
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const tokenPattern = /^[a-f0-9]{64}$/;

/* START: Atomic local persistence */
export async function openHiveLedger(file, maximumBytes) {
  async function read() {
    try {
      if ((await stat(file)).size > maximumBytes) throw new Error("The Founding Hive ledger exceeds its configured bound.");
      const content = decoder.decode(await readFile(file));
      if (Buffer.byteLength(content) > maximumBytes) throw new Error("The Founding Hive ledger exceeds its configured bound.");
      return content;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  let previous = await read();
  return {
    state: previous === null ? null : parseUniqueJson(previous, "Invalid Hive ledger."),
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
      await writeFile(temporary, text, { flag: "wx", mode: 0o600, flush: true });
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
        if (submissionOpen || attempts.length >= 20) {
          const seconds = attempts.length >= 20 ? Math.max(1, Math.ceil((attempts[0] + 60_000 - time) / 1000)) : 1;
          response.setHeader("Retry-After", String(Math.min(60, seconds)));
          throw new HiveError(429, "The publisher is busy. Try again shortly.");
        }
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
    if (key !== "donation" && limits[key] > HIVE_LIMITS[key])
      throw Error("Community request limits cannot exceed 100,000,000 bytes.");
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
