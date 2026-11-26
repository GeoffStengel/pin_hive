import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { cidIdentity, parseCid } from "../js/cid.js";
import { decodeFeedBytes, MAX_FEED_BYTES, parseFeedJson } from "../js/feeds.js";
import { feedBlockCid } from "../js/gateway.js";
import {
  COMPANION_API_VERSION, COMPANION_HOST, COMPANION_PORT, COMPANION_SERVICE, PIN_ELIGIBLE_STATES
} from "../js/companion-config.js";
import { createKuboClient, requireLoopbackOrigin } from "./kubo.mjs";

const MAX_BODY_BYTES = 2_048;
const PAIRING_WINDOW_MS = 60_000;
const CONFIRMATION_MS = 120_000;
const SESSION_MS = 8 * 60 * 60 * 1_000;
const INVENTORY_PAGE_SIZE = 20;
const methods = new Map([
  ["/health", "GET"], ["/pair", "POST"], ["/node", "GET"],
  ["/metrics", "GET"], ["/cid-size", "GET"], ["/recursive-pins", "GET"],
  ["/pin-status", "GET"], ["/pin-intent", "POST"], ["/pin", "POST"],
  ["/feed-publication-intent", "POST"], ["/feed-publication", "POST"]
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* START: Strict HTTP and pairing boundaries */
export function validPairingPhrase(phrase) {
  return typeof phrase === "string" && phrase.length >= 24 && phrase.length <= 128 &&
    phrase === phrase.trim() && !/[\u0000-\u001f\u007f-\u009f]/u.test(phrase);
}

function hash(value) {
  return createHash("sha256").update(value).digest();
}

function secret() {
  return randomBytes(32).toString("hex");
}

function send(response, status, payload) {
  response.statusCode = status;
  response.setHeader("cache-control", "no-store");
  response.setHeader("x-content-type-options", "nosniff");
  if (status === 204) return response.end();
  response.setHeader("content-type", "application/json; charset=utf-8");
  return response.end(JSON.stringify(payload));
}

async function readJsonBytes(request, limit) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers["content-type"] ?? "")) {
    throw new RequestError(415, "Use an application/json request body.");
  }
  if (request.headers["content-encoding"]) throw new RequestError(415, "Send uncompressed JSON.");
  if (Number(request.headers["content-length"]) > limit) {
    throw new RequestError(413, "The companion request body is too large.");
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) throw new RequestError(413, "The companion request body is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

async function readBody(request, fields) {
  const bytes = await readJsonBytes(request, MAX_BODY_BYTES);
  try {
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === fields.length &&
        fields.every((field) => Object.hasOwn(body, field) && typeof body[field] === "string")) return body;
  } catch {
    // Use the same response for unreadable JSON and invalid body shapes.
  }
  throw new RequestError(400, "The companion request body is invalid.");
}

function checkedCid(value) {
  try {
    return parseCid(value).cid;
  } catch (error) {
    throw new RequestError(400, error.message);
  }
}

function allowBrowser(request, response, siteOrigin, port) {
  if (request.headers.origin !== siteOrigin || request.headersDistinct.origin?.length !== 1 ||
      request.headers.host !== `${COMPANION_HOST}:${port}` || request.headersDistinct.host?.length !== 1) {
    throw new RequestError(403, "The companion rejected this Host or Origin.");
  }
  response.setHeader("access-control-allow-origin", siteOrigin);
  response.setHeader("vary", "Origin");
}

function allowPreflight(request, response, method) {
  const headers = (request.headers["access-control-request-headers"] ?? "").toLowerCase().split(/,\s*/).filter(Boolean);
  if (request.headers["access-control-request-method"] !== method ||
      headers.some((header) => !["authorization", "content-type"].includes(header))) {
    throw new RequestError(403, "The companion rejected this browser preflight.");
  }
  response.setHeader("access-control-allow-methods", method);
  response.setHeader("access-control-allow-headers", "Authorization, Content-Type");
  if (request.headers["access-control-request-private-network"] === "true") {
    response.setHeader("access-control-allow-private-network", "true");
  }
  send(response, 204);
}
/* END: Strict HTTP and pairing boundaries */

/* START: Companion service and one-at-a-time pinning */
export async function startCompanion({ siteOrigin, kuboOrigin, phrase, port = COMPANION_PORT, kuboTimeouts }) {
  const allowedOrigin = requireLoopbackOrigin(siteOrigin, "The PinHive site");
  if (!validPairingPhrase(phrase)) throw new Error("Choose a private pairing phrase of 24 to 128 characters.");
  const pairingHash = hash(phrase);
  const kubo = createKuboClient(kuboOrigin, kuboTimeouts);
  let attempts = [];
  let session;
  let activePin = null;
  let uncertainPin = null;
  let diagnosticsBusy = false;
  let preparingPublication = false;
  let publishing = false;

  function assertRoomForPublication() {
    if (publishing || activePin || diagnosticsBusy || uncertainPin) {
      throw new RequestError(409, "Wait for the current local operation or unresolved pin before publishing.");
    }
  }

  function assertRoomForPin() {
    if (publishing) throw new RequestError(409, "A feed publication is in progress.");
    if (activePin) throw new RequestError(409, "Another local pin is in progress.");
    if (uncertainPin) {
      throw new RequestError(409, `The previous pin result is unknown for ${uncertainPin.cid}. Check that CID or restart IPFS Desktop before restarting the companion.`);
    }
  }

  function authorize(request) {
    const supplied = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization ?? "")?.[1];
    if (!session || !supplied || session.expires <= Date.now() ||
        !timingSafeEqual(session.tokenHash, hash(supplied))) {
      throw new RequestError(401, "Pair this browser with the local companion first.");
    }
    return session;
  }

  async function pair(request) {
    const body = await readBody(request, ["phrase"]);
    const now = Date.now();
    attempts = attempts.filter((time) => now - time < PAIRING_WINDOW_MS);
    if (attempts.length >= 5) throw new RequestError(429, "Too many attempts. Wait one minute and try pairing again.");
    if (!validPairingPhrase(body.phrase) || !timingSafeEqual(pairingHash, hash(body.phrase))) {
      attempts.push(now);
      throw new RequestError(401, "The pairing phrase did not match.");
    }
    attempts = [];
    const token = secret();
    session = { tokenHash: hash(token), expires: now + SESSION_MS, intent: null };
    return { token };
  }

  async function nodeStatus() {
    try {
      const [version, nodeId] = await Promise.all([kubo.version(), kubo.peerId()]);
      return { state: "kubo-connected", version, nodeId };
    } catch (error) {
      return { state: "kubo-unavailable", reason: error.reason === "denied" ? "Check local Kubo RPC authorization." : undefined };
    }
  }

  async function lookupPin(cid) {
    try {
      return { state: await kubo.pinState(cid) };
    } catch (error) {
      return { state: error.reason === "unreachable" ? "kubo-unavailable" : "verification-unavailable" };
    }
  }

  async function observePin(cid, expectedNode) {
    try {
      const nodeId = await kubo.peerId();
      if (expectedNode && expectedNode !== nodeId) return { state: "node-changed", nodeId };
      const result = await lookupPin(cid);
      const observedNode = await kubo.peerId();
      return observedNode === nodeId ? { ...result, nodeId } : { state: "node-changed", nodeId: observedNode };
    } catch {
      return { state: "kubo-unavailable" };
    }
  }

  async function checkPin(cid) {
    const identity = cidIdentity(cid);
    if (activePin?.identity === identity) return { state: activePin.phase, nodeId: activePin.nodeId };
    const result = await observePin(cid);
    if (activePin?.identity === identity) return { state: activePin.phase, nodeId: activePin.nodeId };
    if (uncertainPin?.identity !== identity || result.nodeId !== uncertainPin.nodeId) return result;
    if (result.state === "pinned") {
      uncertainPin = null;
      return result;
    }
    return { ...result, uncertain: true };
  }

  async function runPin(cid, intent, request, authorization) {
    const { identity, nodeId } = intent;
    activePin = { identity, nodeId, phase: "checking" };
    try {
      const existing = await observePin(cid, nodeId);
      if (!PIN_ELIGIBLE_STATES.includes(existing.state)) return existing;
      // A session may rotate while the final read-only checks are running.
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      if (intent.expires <= Date.now()) throw new RequestError(409, "Open a fresh confirmation for this CID before pinning.");
      activePin.phase = "pinning";
      try {
        await kubo.pin(cid);
      } catch (error) {
        if (["unreachable", "denied"].includes(error.reason)) return { state: "kubo-unavailable" };
        if (error.reason === "rejected") return { state: "pin-failed", nodeId };
        if (error.reason !== "deadline") uncertainPin = { cid, identity, nodeId };
        return { state: ["timeout", "deadline"].includes(error.reason) ? "pin-timeout" : "verification-unavailable", nodeId };
      }
      activePin.phase = "verifying";
      const result = await observePin(cid, nodeId);
      return result.state === "kubo-unavailable" ? { state: "verification-unavailable", performed: true } :
        { ...result, performed: true };
    } finally {
      activePin = null;
    }
  }

  async function runDiagnostics(route, value) {
    if (diagnosticsBusy || activePin || publishing) throw new RequestError(409, "Wait for the current local operation to finish.");
    diagnosticsBusy = true;
    try {
      let nodeId;
      try {
        nodeId = await kubo.peerId();
      } catch {
        return { state: "kubo-unavailable" };
      }
      let result;
      if (route === "/metrics") result = await kubo.metrics();
      else if (route === "/recursive-pins") {
        const roots = await kubo.recursiveRoots().catch(() => null);
        if (!roots) throw new RequestError(503, "Kubo's bounded recursive pin listing is unavailable.");
        const end = value + INVENTORY_PAGE_SIZE;
        result = { roots: roots.slice(value, end), total: roots.length,
          nextOffset: end < roots.length ? end : null, revision: hash(JSON.stringify(roots)).toString("hex") };
      } else {
        result = { size: await kubo.dagSize(value).catch(() => null) };
      }
      const observedNode = await kubo.peerId().catch(() => null);
      if (!observedNode) return { state: "kubo-unavailable" };
      return observedNode === nodeId ? { ...result, nodeId } : { state: "node-changed", nodeId: observedNode };
    } finally {
      diagnosticsBusy = false;
    }
  }

  async function preparePublication(request, authorization) {
    assertRoomForPublication();
    if (preparingPublication) throw new RequestError(409, "A feed is already being prepared for publication.");
    preparingPublication = true;
    authorization.publication = null;
    try {
      const bytes = await readJsonBytes(request, MAX_FEED_BYTES);
      let report;
      try {
        report = await parseFeedJson(decodeFeedBytes(bytes));
      } catch (error) {
        throw new RequestError(400, error.message);
      }
      if (report.entries.some(({ status }) => !["verified", "expired"].includes(status))) {
        throw new RequestError(400, "Every included request must have a valid signature and a unique identifier.");
      }
      const cid = await feedBlockCid(bytes);
      const nodeId = await kubo.peerId().catch(() => null);
      if (!nodeId) throw new RequestError(503, "IPFS Desktop is unavailable. Check its connection and try again.");
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      assertRoomForPublication();
      const confirmation = secret();
      authorization.publication = { bytes, cid, nodeId, confirmation, expires: Date.now() + CONFIRMATION_MS };
      return { cid, nodeId, confirmation };
    } finally {
      preparingPublication = false;
    }
  }

  async function publishFeed(request, authorization) {
    const body = await readBody(request, ["cid", "confirmation"]);
    if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
    assertRoomForPublication();
    const prepared = authorization.publication;
    if (!prepared || prepared.cid !== body.cid || prepared.confirmation !== body.confirmation || prepared.expires <= Date.now()) {
      throw new RequestError(409, "Review the feed again to get a fresh publication confirmation.");
    }
    authorization.publication = null;
    publishing = true;
    const { bytes, cid, nodeId } = prepared;
    try {
      const existing = await observePin(cid, nodeId);
      if (existing.state === "node-changed") return { state: "node-changed" };
      if (existing.state === "pinned") {
        const verified = await kubo.hasFeedBytes(cid).catch(() => false);
        return verified && await kubo.peerId().catch(() => null) === nodeId
          ? { state: "already-published", cid, nodeId } : { state: "publication-unverified" };
      }
      if (!PIN_ELIGIBLE_STATES.includes(existing.state)) return { state: existing.state };
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      if (prepared.expires <= Date.now()) throw new RequestError(409, "Review the feed again before publication.");
      try {
        await kubo.putFeed(bytes, cid);
      } catch (error) {
        if (["deadline", "timeout"].includes(error.reason)) return { state: "publication-timeout" };
        return { state: error.reason === "rejected" ? "publication-failed" : "publication-unverified" };
      }
      const observed = await observePin(cid, nodeId);
      const verified = observed.state === "pinned" && await kubo.hasFeedBytes(cid).catch(() => false);
      return verified && await kubo.peerId().catch(() => null) === nodeId
        ? { state: "published", cid, nodeId } : { state: "publication-unverified" };
    } finally {
      publishing = false;
    }
  }

  const server = createServer({ headersTimeout: 5_000, requestTimeout: 8_000,
    connectionsCheckingInterval: 1_000, maxHeaderSize: 8_192 }, async (request, response) => {
    try {
      allowBrowser(request, response, allowedOrigin, server.address().port);
      if (!request.url?.startsWith("/") || request.url.startsWith("//") || request.url.includes("\\")) {
        throw new RequestError(400, "Invalid companion request target.");
      }
      const url = new URL(request.url, `http://${COMPANION_HOST}`);
      const route = url.pathname;
      const method = methods.get(route);
      const acceptsCid = route === "/pin-status" || route === "/cid-size";
      if (!method || request.url.split("?")[0] !== route || url.hash ||
          (!acceptsCid && route !== "/recursive-pins" && url.search)) {
        throw new RequestError(404, "Unknown companion endpoint.");
      }
      if (request.method === "OPTIONS") return allowPreflight(request, response, method);
      if (request.method !== method) throw new RequestError(405, "Companion request method is not allowed.");
      if (route === "/health") return send(response, 200, { service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION });
      if (route === "/pair") return send(response, 200, await pair(request));
      const authorization = authorize(request);
      if (route === "/feed-publication-intent") return send(response, 200, await preparePublication(request, authorization));
      if (route === "/feed-publication") return send(response, 200, await publishFeed(request, authorization));
      if (route === "/node") return send(response, 200, await nodeStatus());
      if (route === "/metrics") return send(response, 200, await runDiagnostics(route));
      if (route === "/recursive-pins") {
        const params = [...url.searchParams];
        if (params.length !== 1 || params[0][0] !== "offset" || !/^(0|[1-9]\d{0,5})$/.test(params[0][1])) {
          throw new RequestError(400, "Supply one nonnegative pin inventory offset.");
        }
        return send(response, 200, await runDiagnostics(route, Number(params[0][1])));
      }
      if (acceptsCid) {
        const params = [...url.searchParams];
        if (params.length !== 1 || params[0][0] !== "cid") throw new RequestError(400, "Supply one CID.");
        const cid = checkedCid(params[0][1]);
        return send(response, 200, route === "/pin-status" ? await checkPin(cid) : await runDiagnostics(route, cid));
      }
      const body = await readBody(request, route === "/pin" ? ["cid", "confirmation"] : ["cid"]);
      // A second browser can rotate the session while this request body is still arriving.
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      const cid = checkedCid(body.cid);
      assertRoomForPin();
      if (route === "/pin-intent") {
        authorization.intent = null;
        const observed = await observePin(cid);
        if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
        assertRoomForPin();
        if (!PIN_ELIGIBLE_STATES.includes(observed.state)) return send(response, 200, observed);
        const confirmation = secret();
        authorization.intent = { identity: cidIdentity(cid), nodeId: observed.nodeId, confirmation,
          expires: Date.now() + CONFIRMATION_MS };
        return send(response, 200, { ...observed, cid, confirmation });
      }
      const intent = authorization.intent;
      if (!intent || intent.identity !== cidIdentity(cid) || intent.expires <= Date.now() || intent.confirmation !== body.confirmation) {
        throw new RequestError(409, "Open a fresh confirmation for this CID before pinning.");
      }
      authorization.intent = null;
      return send(response, 200, await runPin(cid, intent, request, authorization));
    } catch (error) {
      request.resume();
      if (response.destroyed || response.writableEnded) return;
      response.setHeader("connection", "close");
      if (error instanceof RequestError) return send(response, error.status, { error: error.message });
      return send(response, 500, { error: "The companion could not process this request." });
    }
  });
  server.maxConnections = 16;
  server.maxRequestsPerSocket = 32;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port, host: COMPANION_HOST, exclusive: true }, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  return server;
}
/* END: Companion service and one-at-a-time pinning */
