import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { cidIdentity, parseCid } from "../js/cid.js";
import { decodeFeedBytes, MAX_FEED_BYTES, parseFeedJson } from "../js/feeds.js";
import { feedBlockCid, parseRawFeedCid } from "../js/gateway.js";
import { parseLocalPreview } from "../js/preview-text.js";
import { parseUniqueJson } from "../js/json-input.js";
import { sanitizeDiagnostic } from "../js/logger.js";
import { createRequestBudget, cooldownMessage } from "../js/resource-protection.js";
import {
  BANDWIDTH_ACCOUNTING_CAPABILITY, COMPANION_API_VERSION, COMPANION_HOST, COMPANION_PORT, COMPANION_SERVICE, NODE_ACTIVITY_CAPABILITY,
  NODE_ACTIVITY_DEADLINE_MS, PIN_ELIGIBLE_STATES
} from "../js/companion-config.js";
import { createKuboClient, requireLoopbackOrigin } from "./kubo.mjs";
import { createBandwidthAccounting } from "./bandwidth-accounting.mjs";
import { ranges, validateSettings } from "./bandwidth-history.mjs";
import { kuboCompatibility } from "../connect/kubo-compatibility.mjs";

const MAX_BODY_BYTES = 2_048;
const PAIRING_WINDOW_MS = 60_000;
const CONFIRMATION_MS = 120_000;
const SESSION_MS = 8 * 60 * 60 * 1_000;
const INVENTORY_PAGE_SIZE = 20;
const methods = new Map([
  ["/health", "GET"], ["/pair", "POST"], ["/node", "GET"],
  ["/metrics", "GET"], ["/node-activity", "GET"], ["/cid-size", "GET"], ["/recursive-pins", "GET"],
  ["/bandwidth-accounting", "GET"], ["/bandwidth-settings", "POST"],
  ["/pin-status", "GET"], ["/pin-intent", "POST"], ["/pin", "POST"],
  ["/feed-publication-intent", "POST"], ["/feed-publication", "POST"],
  ["/publication-bytes", "GET"], ["/content-preview", "GET"]
]);

class RequestError extends Error {
  constructor(status, message, diagnostic) {
    super(message);
    this.status = status;
    this.diagnostic = diagnostic;
  }
}

const publicationStages = {
  before: ["pre-write-node", "existing-pin", "pre-write-node-recheck"],
  after: ["post-write-node", "post-write-pin", "post-write-node-recheck"]
};

function rpcEvidence(error) {
  return { reason: error?.reason ?? "unexpected-failure", rpcMethod: error?.rpcMethod, rpcHttpStatus: error?.rpcHttpStatus };
}

function operationDiagnostic(code, stage, evidence) {
  return stage ? sanitizeDiagnostic({ ...evidence, code, stage }) : undefined;
}

function publicationFailure(state, stage, evidence) {
  return { state, diagnostic: operationDiagnostic(state, stage, evidence) };
}

const previewFailures = new Map([
  ["preview-directory", [415, "preview-directory"]],
  ["preview-unsupported", [415, "preview-unsupported"]],
  ["preview-local-missing", [404, "preview-local-missing"]],
  ["response-too-large", [413, "response-too-large"]],
  ["unreachable", [503, "preview-node-unavailable"]],
  ["timeout", [504, "preview-failed"]],
  ["deadline", [504, "preview-failed"]]
]);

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

// Only compare canonical, fixed-width tokens. Hex decoding by itself
// accepts truncated input and would also accept a different letter case.
function matchesConfirmation(expected, supplied) {
  const valid = value => typeof value === "string" && value.length === 64 && /^[0-9a-f]+$/.test(value);
  return valid(expected) && valid(supplied) &&
    timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"));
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
    const body = parseUniqueJson(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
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
export async function startCompanion({ siteOrigin, kuboOrigin, phrase, port = COMPANION_PORT, kuboTimeouts, bandwidthFile, isolatedFixture = false }) {
  if (isolatedFixture && (!process.env.NODE_TEST_CONTEXT || port !== 0 || new URL(kuboOrigin).port === "5001")) {
    throw new Error("Legacy fixtures require the Node test runner and an isolated RPC listener.");
  }
  const allowedOrigin = requireLoopbackOrigin(siteOrigin, "The PinHive site");
  if (!validPairingPhrase(phrase)) throw new Error("Choose a private pairing phrase of 24 to 128 characters.");
  const pairingHash = hash(phrase);
  const kubo = createKuboClient(kuboOrigin, kuboTimeouts);
  async function requireKuboCapability(capability) {
    let version;
    try { version = await kubo.version(); }
    catch { throw new RequestError(503, "IPFS Desktop is unavailable. Check the connection and try again."); }
    const profile = kuboCompatibility(version, isolatedFixture);
    if (profile?.[capability] !== true) {
      throw new RequestError(409, `Kubo ${version} has no approved ${capability === "terminalWrite" ? "pin or publication" : "terminal read"} profile. Check for a supported IPFS Desktop version.`);
    }
  }
  const accounting = bandwidthFile ? await createBandwidthAccounting({ path: bandwidthFile, readSample: async (signal) => {
    await requireKuboCapability("terminalRead");
    signal.throwIfAborted();
    return kubo.bandwidthSample(signal);
  } }) : null;
  const observations = new Map(Object.entries({
    "/node": 48, "/metrics": 20, "/cid-size": 10, "/recursive-pins": 30,
    "/pin-status": 40, "/content-preview": 30, "/publication-bytes": 20, "/node-activity": 60
  }).map(([route, limit]) => [route, createRequestBudget({ cooldown: 0, limit })]));
  function reserveObservation(route) {
    const nextAt = observations.get(route)?.();
    if (nextAt) {
      const error = new RequestError(429, cooldownMessage(nextAt));
      error.retryAfter = Math.max(1, Math.ceil((nextAt - Date.now()) / 1000));
      throw error;
    }
  }
  let attempts = [];
  let session;
  let activePin = null;
  let uncertainPin = null;
  let diagnosticsBusy = false;
  const activityStarted = { sample: -Infinity, full: -Infinity };
  let preparingPublication = false;
  let publishing = false;
  let readingContent = false;
  let savingBandwidth = false;

  async function readContent(route, cid, request, response, authorization) {
    if (readingContent || activePin || diagnosticsBusy || publishing || preparingPublication) {
      throw new RequestError(409, "Wait for the current local operation to finish.");
    }
    const publication = route === "/publication-bytes";
    if (publication) {
      try { parseRawFeedCid(cid); }
      catch { throw new RequestError(400, "Supply a raw SHA-256 publication CID."); }
    }
    reserveObservation(route);
    readingContent = true;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    response.once("close", cancel);
    try {
      await requireKuboCapability("terminalRead");
      if (response.destroyed) return;
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      let bytes;
      try { bytes = await (publication ? kubo.readFeedBytes(cid, controller.signal) : kubo.readPreview(cid, controller.signal)); }
      catch (error) {
        if (response.destroyed) return;
        if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
        if (!publication) {
          const [status, code] = previewFailures.get(error.reason) ?? [502, "preview-failed"];
          throw new RequestError(status, "The local preview did not complete.",
            operationDiagnostic(code, "response", rpcEvidence(error)));
        }
        const oversize = error.reason === "response-too-large";
        const status = oversize ? 413 : ["timeout", "deadline"].includes(error.reason) ? 504 : 404;
        throw new RequestError(status, "The requested bytes could not be read within the offline limits.",
          operationDiagnostic(oversize ? "response-too-large" : "preview-unavailable", "response", rpcEvidence(error)));
      }
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      if (!publication) {
        try { parseLocalPreview(bytes); }
        catch (error) { throw new RequestError(415, error.message, operationDiagnostic("preview-unsupported", "response")); }
      }
      if (response.destroyed) return;
      response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": bytes.length,
        "Content-Disposition": "attachment", "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      response.end(bytes);
    } finally {
      response.removeListener("close", cancel);
      readingContent = false;
    }
  }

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

  async function sendObservation(request, response, authorization, pending) {
    const result = await pending;
    if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
    return send(response, 200, result);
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
      const version = await kubo.version();
      const profile = kuboCompatibility(version, isolatedFixture);
      if (profile?.terminalRead !== true) return { state: "kubo-unavailable", reason: "unsupported-version", version };
      const nodeId = await kubo.peerId();
      return { state: "kubo-connected", version, nodeId };
    } catch (error) {
      const reason = error.reason === "unreachable" ? "not-listening" :
        error.reason === "denied" ? "access-denied" : undefined;
      return { state: "kubo-unavailable", reason, diagnostic: operationDiagnostic("kubo-unavailable", "response", {
        ...rpcEvidence(error), expected: "valid-node-id", observed: "unavailable"
      }) };
    }
  }

  async function observePin(cid, expectedNode, publicationPhase) {
    const [identityStage, pinStage, recheckStage] = publicationStages[publicationPhase] ?? [];
    let stage = identityStage;
    function changedNode(nodeId) {
      return { state: "node-changed", nodeId, diagnostic: operationDiagnostic("node-changed", stage, {
        rpcMethod: "id", reason: "node-mismatch", expected: "same-node", observed: "node-changed"
      }) };
    }
    try {
      const nodeId = await kubo.peerId();
      if (expectedNode && expectedNode !== nodeId) return changedNode(nodeId);
      let result;
      try {
        result = { state: await kubo.pinState(cid) };
      } catch (error) {
        const state = error.reason === "unreachable" ? "kubo-unavailable" : "verification-unavailable";
        result = publicationFailure(state, pinStage, { ...rpcEvidence(error), expected: "pin-status" });
      }
      stage = recheckStage;
      const observedNode = await kubo.peerId();
      return observedNode === nodeId ? { ...result, nodeId } : changedNode(observedNode);
    } catch (error) {
      return publicationFailure("kubo-unavailable", stage, {
        ...rpcEvidence(error), expected: stage === recheckStage ? "same-node" : "valid-node-id"
      });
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
      await requireKuboCapability("terminalWrite");
      const existing = await observePin(cid, nodeId);
      if (!PIN_ELIGIBLE_STATES.includes(existing.state)) return existing;
      await requireKuboCapability("terminalWrite");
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

  async function runDiagnostics(route, value, signal) {
    if (diagnosticsBusy || activePin || publishing) throw new RequestError(409, "Wait for the current local operation to finish.");
    reserveObservation(route);
    diagnosticsBusy = true;
    try {
      await requireKuboCapability("terminalRead");
      let nodeId;
      try {
        nodeId = await kubo.peerId(signal);
      } catch {
        return { state: "kubo-unavailable" };
      }
      let result;
      if (route === "/metrics") result = await kubo.metrics();
      else if (route === "/node-activity") result = await kubo.activity(value, signal);
      else if (route === "/recursive-pins") {
        const { offset, explicit } = value;
        const pins = await (explicit ? kubo.explicitPins() : kubo.recursiveRoots()).catch(() => null);
        if (!pins) throw new RequestError(503, "Kubo's bounded pin inventory is unavailable.");
        const end = offset + INVENTORY_PAGE_SIZE;
        result = { [explicit ? "pins" : "roots"]: pins.slice(offset, end), total: pins.length,
          nextOffset: end < pins.length ? end : null, revision: hash(JSON.stringify(pins)).toString("hex") };
      } else {
        result = { size: await kubo.dagSize(value).catch(() => null) };
      }
      const observedNode = await kubo.peerId(signal).catch(() => null);
      if (!observedNode) return { state: "kubo-unavailable" };
      return observedNode === nodeId ? { ...result, nodeId } : { state: "node-changed", nodeId: observedNode };
    } finally {
      diagnosticsBusy = false;
    }
  }

  async function readNodeActivity(url, request, response, authorization) {
    const params = [...url.searchParams];
    const repository = url.searchParams.get("repository");
    if (params.length && (params.length !== 1 || !["size", "full"].includes(repository))) {
      throw new RequestError(400, "Choose a supported repository measurement.");
    }
    if (diagnosticsBusy || activePin || publishing || preparingPublication || readingContent) {
      throw new RequestError(409, "Wait for the current local operation to finish.");
    }
    const bucket = repository === "full" ? "full" : "sample";
    const now = performance.now();
    if (now - activityStarted[bucket] < (bucket === "full" ? 30_000 : 3_000)) {
      throw new RequestError(429, "Wait before checking node activity again.");
    }
    activityStarted[bucket] = now;
    const cancellation = new AbortController();
    const deadline = AbortSignal.timeout(NODE_ACTIVITY_DEADLINE_MS);
    const close = () => cancellation.abort();
    response.once("close", close);
    try {
      const result = await runDiagnostics("/node-activity", repository, AbortSignal.any([deadline, cancellation.signal]));
      if (cancellation.signal.aborted) return;
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      if (deadline.aborted) throw new RequestError(504, "The node activity check timed out.");
      return send(response, 200, result);
    } finally {
      response.off("close", close);
    }
  }

  async function saveBandwidthSettings(request, response, authorization) {
    const body = await readBody(request, ["enabled", "budgetEnabled", "budgetBytes", "billingDay", "alerts"]);
    if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
    let settings;
    try {
      if (![body.enabled, body.budgetEnabled, body.alerts].every((value) => /^(true|false)$/.test(value))) throw new Error();
      if (!/^[1-9]\d?$/.test(body.billingDay)) throw new Error();
      settings = validateSettings({ enabled: body.enabled === "true", budgetEnabled: body.budgetEnabled === "true",
        budgetBytes: body.budgetBytes || null, billingDay: Number(body.billingDay), alerts: body.alerts === "true" });
    } catch {
      throw new RequestError(400, "Enter valid bandwidth settings.");
    }
    if (savingBandwidth) throw new RequestError(409, "Wait for the current settings save to finish.");
    savingBandwidth = true;
    try { await accounting.save(settings); }
    catch { throw new RequestError(503, "Bandwidth settings could not be saved. The existing history was kept."); }
    finally { savingBandwidth = false; }
    return send(response, 200, accounting.view("1h"));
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
      await requireKuboCapability("terminalWrite");
      let nodeId;
      try {
        nodeId = await kubo.peerId();
      } catch (error) {
        throw new RequestError(503, "IPFS Desktop is unavailable. Check its connection and try again.",
          operationDiagnostic("kubo-unavailable", "prepare-node", { ...rpcEvidence(error), expected: "valid-node-id" }));
      }
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      assertRoomForPublication();
      const confirmation = secret();
      authorization.publication = { bytes, cid, nodeId, confirmation, expires: Date.now() + CONFIRMATION_MS };
      return { cid, nodeId, confirmation };
    } finally {
      preparingPublication = false;
    }
  }

  async function verifyFeedReadback(cid, nodeId, alreadyPinned) {
    const unverified = "publication-unverified";
    const stage = alreadyPinned ? "existing-readback" : "written-readback";
    const identityStage = alreadyPinned ? "existing-final-node" : "written-final-node";
    try {
      if (!await kubo.hasFeedBytes(cid)) {
        return publicationFailure(unverified, stage, {
          rpcMethod: "block/get", reason: "hash-mismatch", expected: "matching-feed-bytes", observed: "hash-mismatch"
        });
      }
    } catch (error) {
      return publicationFailure(unverified, stage, { ...rpcEvidence(error), expected: "matching-feed-bytes" });
    }
    try {
      if (await kubo.peerId() !== nodeId) {
        return publicationFailure(unverified, identityStage, {
          rpcMethod: "id", reason: "node-mismatch", expected: "same-node", observed: "node-changed"
        });
      }
    } catch (error) {
      return publicationFailure(unverified, identityStage, { ...rpcEvidence(error), expected: "same-node" });
    }
    return { state: alreadyPinned ? "already-published" : "published", cid, nodeId };
  }

  async function publishFeed(request, authorization) {
    const body = await readBody(request, ["cid", "confirmation"]);
    if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
    assertRoomForPublication();
    const prepared = authorization.publication;
    if (!prepared || prepared.cid !== body.cid || prepared.expires <= Date.now() ||
        !matchesConfirmation(prepared.confirmation, body.confirmation)) {
      throw new RequestError(409, "Review the feed again to get a fresh publication confirmation.");
    }
    authorization.publication = null;
    publishing = true;
    const { bytes, cid, nodeId } = prepared;
    try {
      await requireKuboCapability("terminalWrite");
      const existing = await observePin(cid, nodeId, "before");
      if (existing.state === "pinned") return await verifyFeedReadback(cid, nodeId, true);
      if (!PIN_ELIGIBLE_STATES.includes(existing.state)) return { state: existing.state, diagnostic: existing.diagnostic };
      await requireKuboCapability("terminalWrite");
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      if (prepared.expires <= Date.now()) throw new RequestError(409, "Review the feed again before publication.");
      try {
        await kubo.putFeed(bytes, cid);
      } catch (error) {
        const state = ["deadline", "timeout"].includes(error.reason) ? "publication-timeout" :
          error.reason === "rejected" ? "publication-failed" : "publication-unverified";
        return publicationFailure(state, "write", { ...rpcEvidence(error), expected: "matching-write-cid" });
      }
      const observed = await observePin(cid, nodeId, "after");
      if (observed.state !== "pinned") {
        return publicationFailure("publication-unverified", observed.diagnostic?.stage ?? "post-write-pin", {
          ...observed.diagnostic, expected: observed.diagnostic?.expected ?? "recursive-pin", observed: observed.state
        });
      }
      return await verifyFeedReadback(cid, nodeId, false);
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
      const readsContent = route === "/publication-bytes" || route === "/content-preview";
      const acceptsCid = route === "/pin-status" || route === "/cid-size" || readsContent;
      if (!method || request.url.split("?")[0] !== route || url.hash ||
          (!acceptsCid && !["/recursive-pins", "/node-activity", "/bandwidth-accounting"].includes(route) && url.search)) {
        throw new RequestError(404, "Unknown companion endpoint.");
      }
      if (request.method === "OPTIONS") return allowPreflight(request, response, method);
      if (request.method !== method) throw new RequestError(405, "Companion request method is not allowed.");
      if (route === "/health") return send(response, 200, {
        service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, pinInventory: "explicit", localRead: "offline-v1",
        nodeActivity: NODE_ACTIVITY_CAPABILITY,
        ...(accounting ? { bandwidthAccounting: BANDWIDTH_ACCOUNTING_CAPABILITY } : {})
      });
      if (route === "/pair") return send(response, 200, await pair(request));
      const authorization = authorize(request);
      if (route === "/bandwidth-settings" || route === "/bandwidth-accounting") {
        if (!accounting) throw new RequestError(404, "Bandwidth accounting is unavailable.");
        if (route === "/bandwidth-settings") return await saveBandwidthSettings(request, response, authorization);
        const params = [...url.searchParams];
        const range = url.searchParams.get("range") ?? "1h";
        if ((params.length && (params.length !== 1 || params[0][0] !== "range")) || !Object.hasOwn(ranges, range)) {
          throw new RequestError(400, "Choose a supported bandwidth history range.");
        }
        return send(response, 200, accounting.view(range));
      }
      if (route === "/feed-publication-intent") return send(response, 200, await preparePublication(request, authorization));
      if (route === "/feed-publication") return send(response, 200, await publishFeed(request, authorization));
      if (route === "/node") {
        reserveObservation(route);
        return await sendObservation(request, response, authorization, nodeStatus());
      }
      if (route === "/node-activity") return await readNodeActivity(url, request, response, authorization);
      if (route === "/metrics") return await sendObservation(request, response, authorization, runDiagnostics(route));
      if (route === "/recursive-pins") {
        const params = [...url.searchParams];
        const offset = url.searchParams.get("offset");
        const explicit = url.searchParams.get("types") === "explicit";
        if (!/^(0|[1-9]\d{0,5})$/.test(offset ?? "") || params.length !== (explicit ? 2 : 1)) {
          throw new RequestError(400, "Supply one nonnegative pin inventory offset and an optional explicit pin scope.");
        }
        return await sendObservation(request, response, authorization, runDiagnostics(route, { offset: Number(offset), explicit }));
      }
      if (acceptsCid) {
        const params = [...url.searchParams];
        if (params.length !== 1 || params[0][0] !== "cid") throw new RequestError(400, "Supply one CID.");
        const cid = checkedCid(params[0][1]);
        if (readsContent) return await readContent(route, cid, request, response, authorization);
        if (route === "/pin-status") {
          reserveObservation(route);
          await requireKuboCapability("terminalRead");
          if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
        }
        return await sendObservation(request, response, authorization,
          route === "/pin-status" ? checkPin(cid) : runDiagnostics(route, cid));
      }
      const body = await readBody(request, route === "/pin" ? ["cid", "confirmation"] : ["cid"]);
      // A second browser can rotate the session while this request body is still arriving.
      if (authorize(request) !== authorization) throw new RequestError(401, "Pair this browser again.");
      const cid = checkedCid(body.cid);
      assertRoomForPin();
      if (route === "/pin-intent") {
        authorization.intent = null;
        await requireKuboCapability("terminalWrite");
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
      if (!intent || intent.identity !== cidIdentity(cid) || intent.expires <= Date.now() ||
          !matchesConfirmation(intent.confirmation, body.confirmation)) {
        throw new RequestError(409, "Open a fresh confirmation for this CID before pinning.");
      }
      authorization.intent = null;
      return send(response, 200, await runPin(cid, intent, request, authorization));
    } catch (error) {
      request.resume();
      if (response.destroyed || response.writableEnded) return;
      response.setHeader("connection", "close");
      if (error instanceof RequestError) {
        if (error.retryAfter) response.setHeader("Retry-After", error.retryAfter);
        return send(response, error.status, { error: error.message, diagnostic: error.diagnostic });
      }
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
  if (accounting) {
    server.once("close", () => void accounting.stop());
    accounting.start();
  }
  return server;
}
/* END: Companion service and one-at-a-time pinning */
