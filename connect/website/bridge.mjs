import { createServer } from "node:http";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, verify } from "node:crypto";
import { once } from "node:events";
import { parseUniqueJson } from "../../js/json-input.js";
import { cidIdentity, isKuboPeerId } from "../../js/cid.js";
import { kuboCompatibility } from "../kubo-compatibility.mjs";
import sessionPolicy from "./session-policy.json" with { type: "json" };

export const websiteOrigin = "http://127.0.0.1:49769";
export const integratedOrigin = "http://127.0.0.1:49770";
export const bridgePort = 49768;
const loopback = "127.0.0.1";
const protocol = "pinhive-status-1";
const routes = new Set(["/discover", "/challenge", "/review", "/status", "/refresh", "/disconnect"]);
const { approvalMs, freshnessMs, launchMs, grantMs, refreshIntervalMs, refreshTimeoutMs } = sessionPolicy;
const trialApprovalMs = 30_000;
const secret = () => randomBytes(32).toString("hex");
const hash = value => createHash("sha256").update(value).digest("hex");
const hex = (value, length) => typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value);
const exact = (body, ...keys) => keys.length === Object.keys(body).length && keys.every(key => Object.hasOwn(body, key));
const signatureFormat = { dsaEncoding: "ieee-p1363" };
const transferHeaders = ["transfer-encoding", "content-encoding", "expect", "upgrade", "trailer", "authorization"];

export function pageKey(point) {
  if (!hex(point, 130) || !point.startsWith("04")) throw Error("Invalid key");
  const bytes = Buffer.from(point, "hex");
  return createPublicKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", x: bytes.subarray(1, 33).toString("base64url"), y: bytes.subarray(33).toString("base64url")
  } });
}

export const proofMatches = (key, message, proof) => hex(proof, 128) &&
  verify("sha256", Buffer.from(message), { key, ...signatureFormat }, Buffer.from(proof, "hex"));

export function approvedReadings(frame, shareCids, sample, observedAt, shareActivity = false) {
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  if (typeof shareCids !== "boolean" || typeof shareActivity !== "boolean" || !integer(observedAt) || !observedAt)
    throw Error("Invalid read-only scope or time");
  const validPins = pins => pins && exact(pins, "records", "count", "cids") &&
    integer(pins.records) && integer(pins.count) && pins.count <= pins.records && pins.records <= 262144 &&
    (shareCids ? Array.isArray(pins.cids) && pins.cids.length === Math.min(24, pins.count) &&
      pins.cids.every((cid, index) => typeof cid === "string" && cid.length <= 160 &&
        (!index || pins.cids[index - 1] < cid) && cidIdentity(cid) === cid) : pins.cids === null);
  let metadata = null;
  if (frame !== "-") {
    if (typeof frame !== "string" || !/^[A-Za-z0-9_-]{1,11200}$/.test(frame)) throw Error("Invalid metadata frame");
    const raw = Buffer.from(frame, "base64url");
    if (raw.toString("base64url") !== frame) throw Error("Invalid metadata frame");
    metadata = parseUniqueJson(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (!metadata || !exact(metadata, "recursive", "direct", "repository") ||
        !validPins(metadata.recursive) || !validPins(metadata.direct) || !metadata.repository ||
        !exact(metadata.repository, "bytes", "target") ||
        ![metadata.repository.bytes, metadata.repository.target].every(integer)) throw Error("Invalid read-only metadata");
  }
  if (sample != null && (!shareActivity || !exact(sample, "observedAt", "intervalMs", "incoming", "outgoing") ||
      !Object.values(sample).every(integer) || sample.observedAt <= 0 || sample.observedAt > observedAt ||
      observedAt - sample.observedAt >= freshnessMs || sample.intervalMs < 59950 || sample.intervalMs > 63000 ||
      !integer(sample.incoming + sample.outgoing))) throw Error("Invalid activity measurement");
  if (metadata) {
    for (const group of [metadata.direct, metadata.recursive]) {
      if (group.cids) Object.freeze(group.cids);
      Object.freeze(group);
    }
    Object.freeze(metadata.repository);
    Object.freeze(metadata);
  }
  return Object.freeze({ observedAt, shareCids, shareActivity, metadata,
    sample: sample == null ? sample : Object.freeze({ ...sample }) });
}

// A sample can already be nearly 90 seconds old when the status grant starts.
// Preserve its original age even if the wall clock subsequently falls behind.
export function currentReadings(readings, time, elapsed) {
  if (!readings || !Number.isSafeInteger(time) || !Number.isFinite(elapsed) || elapsed < 0 ||
      time < readings.observedAt) return;
  const age = Math.max(elapsed, time - readings.observedAt);
  if (age >= freshnessMs) return;
  const { sample } = readings;
  if (sample && (!readings.shareActivity || readings.observedAt - sample.observedAt + age >= freshnessMs))
    return { ...readings, sample: undefined };
  return { ...readings };
}

// Optional in-process observation of a verified page. Never serialized to HTTP.
// Only the native owner can supply the node binding, independent of page data.
const bindings = new WeakSet();
export const authenticatedBinding = value => bindings.has(value) && value.current();

// Only the host supplies an operation capability. Never infer authority from
// a launch fragment, browser flag, cookie, request field or environment.
export async function openStatusBridge({ site = websiteOrigin, port = bridgePort, version, report, snapshot, requestReading,
  nodeHash, peerId, buildVersion, operations, intercept, now = () => performance.now(), wall = Date.now }) {
  const verified = snapshot !== undefined;
  if (peerId !== undefined || buildVersion !== undefined) {
    if (!verified || !isKuboPeerId(peerId) || hash(peerId) !== nodeHash ||
        typeof buildVersion !== "string" || !buildVersion.startsWith(version + ".") ||
        !/^\d+\.\d+\.\d+\.\d{1,5}$/.test(buildVersion)) throw Error("Invalid node details");
  }
  const mode = verified ? "verified-local" : "synthetic";
  if (site !== (verified ? integratedOrigin : websiteOrigin) || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) {
    throw Error("Unexpected trial configuration");
  }
  const openedAt = wall();
  if (operations && (!verified || site !== integratedOrigin || port !== bridgePort ||
      !hex(nodeHash, 64) || operations.nodeHash !== nodeHash || typeof operations.bind !== "function"))
    throw Error("Invalid operation host");
  // Validate and bound the observation against the same clock sample. Report
  // fixed categories to the native owner, never snapshot contents or timestamps.
  function snapshotFailure(value, at) {
    if (!value || !exact(value, "observedAt", "remainingMs", "kuboVersion") ||
        !Number.isSafeInteger(value.observedAt) || value.observedAt <= 0 ||
        !Number.isSafeInteger(value.remainingMs) || value.remainingMs > freshnessMs ||
        !Number.isSafeInteger(at)) return "snapshot-rejected";
    if (kuboCompatibility(value.kuboVersion)?.connectRead !== true) return "snapshot-version";
    if (value.observedAt > at) return "snapshot-clock";
    if (value.remainingMs <= 0 || at - value.observedAt >= freshnessMs) return "snapshot-expired";
  }
  const reason = verified && snapshotFailure(snapshot, openedAt);
  if (reason) {
    throw Object.assign(Error("Unverified node snapshot"), { code: "INVALID_SNAPSHOT", reason });
  }
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const point = keys.publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("hex");
  const instance = hash(point);
  const launch = secret();
  let observedAt = verified ? snapshot.observedAt : openedAt;
  let observed = now();
  const approval = verified ? approvalMs : trialApprovalMs;
  const freshness = verified ? freshnessMs : trialApprovalMs;
  let monotonicWindow = verified ? Math.min(snapshot.remainingMs, freshness - (openedAt - observedAt)) : freshness;
  const absoluteMs = verified ? grantMs : 60_000;
  const end = duration => ({ until: wall() + duration, deadline: now() + duration });
  const running = end(verified ? launchMs + approvalMs + grantMs + 5_000 : 15 * 60_000);
  const handoff = end(verified ? launchMs : 15 * 60_000);
  let api, ticket, pending, session, consumed = false, claimed = false, stopped = false, interval, closing;
  let historical = false;
  const attempts = [];
  const active = entry => !!entry && wall() < entry.until && now() < entry.deadline;
  const transcript = (action, page, id, number, nonce) =>
    JSON.stringify([protocol, site, api, instance, action, page, id, number, nonce]);
  const launched = value => !consumed && active(handoff) && hex(value, 64) && timingSafeEqual(Buffer.from(value, "hex"), Buffer.from(launch, "hex"));
  const stale = () => {
    const time = wall();
    historical ||= time < observedAt || time - observedAt >= freshness || now() - observed >= monotonicWindow;
    return historical;
  };
  const publish = () => report(pending ? {
    state: "approval", id: pending.id, code: pending.code,
    seconds: Math.max(0, Math.ceil(Math.min(pending.until - wall(), pending.deadline - now()) / 1000))
  } : { state: session ? "connected" : consumed ? "ended" : "waiting" });

  function signedHeaders(res, status, payload) {
    if (!res.binding) return;
    const message = JSON.stringify([protocol, site, api, instance, ...res.binding, status, payload]);
    res.setHeader("X-PinHive-Proof", sign("sha256", Buffer.from(message), { key: keys.privateKey, ...signatureFormat }).toString("hex"));
    res.setHeader("Access-Control-Expose-Headers", "X-PinHive-Proof, Retry-After");
  }

  function reply(res, status, body = {}) {
    if (res.destroyed || res.writableEnded) return;
    const payload = status === 204 ? "" : JSON.stringify(body);
    signedHeaders(res, status, payload);
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(payload);
  }

  function revoke(status = 403, reason = "native-revoked") {
    const request = pending;
    const grant = session;
    ticket = pending = session = null;
    if (request) reply(request.res, status);
    if (grant) {
      grant.ended.abort();
      grant.check?.finish(401);
      if (verified && !grant.res.destroyed && !grant.res.writableEnded) {
        const message = JSON.stringify([protocol, site, api, instance, "ended", grant.id, reason]);
        const proof = sign("sha256", Buffer.from(message), { key: keys.privateKey, ...signatureFormat }).toString("hex");
        grant.res.end(JSON.stringify({ reason, proof }) + "\n");
      } else grant.res.end();
    }
    publish();
  }

  function expire() {
    if (ticket && !active(ticket)) ticket = null;
    if (!consumed && !active(handoff)) {
      consumed = true;
      return revoke(408);
    }
    if (pending && !active(pending)) revoke(408);
    if (session && !active(session)) revoke(401, "absolute-expiry");
    // Refresh cannot revive an operation after the prior owner proof lapsed.
    if (session?.host && stale()) revoke(401, "readings-expired");
  }

  function decide(action, id, readings) {
    expire();
    if (action === "revoke") {
      consumed = true;
      revoke(403, id === "node-changed" ? id : "native-revoked");
    } else if (pending?.id === id && ["allow", "reject"].includes(action)) {
      if (action === "allow" && now() - pending.displayed < 900) return;
      const { page, key, res } = pending;
      pending = null;
      if (action === "reject" || res.destroyed || res.writableEnded || (verified && stale())) {
        reply(res, action === "allow" && verified && stale() ? 412 : 403);
      } else {
        const grant = session = { page, key, res, ended: new AbortController(), id: secret(), last: 0, ...end(absoluteMs),
          readingsAt: now(), nextCheck: -Infinity,
          readings: verified && kuboCompatibility(snapshot.kuboVersion)?.connectInventory ? readings : undefined };
        const payload = JSON.stringify({ id: grant.id, seconds: absoluteMs / 1000,
          ...(verified ? { expiresAt: grant.until } : {}) }) + "\n";
        signedHeaders(res, 200, payload);
        if (verified) res.setTimeout(absoluteMs + 5000);
        res.once("close", () => { if (session === grant) revoke(); });
        res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        res.write(payload);
      }
      publish();
    }
  }

  function checkNow(grant, res) {
    if (grant.check || now() < grant.nextCheck) return Promise.resolve(429);
    const token = secret();
    grant.nextCheck = now() + refreshIntervalMs;
    return new Promise(resolve => {
      const finish = status => {
        if (grant.check?.token !== token) return;
        grant.check = null;
        clearTimeout(timer);
        resolve(status);
      };
      const timer = setTimeout(() => finish(503), refreshTimeoutMs);
      timer.unref();
      grant.check = { token, finish };
      res.once("close", () => finish(503));
      requestReading(token);
    });
  }

  function completeReading(token, readings) {
    expire();
    const check = session?.check;
    if (check?.token !== token) return;
    if (!readings || readings.shareCids !== session.readings?.shareCids ||
        readings.shareActivity !== session.readings?.shareActivity || stale()) return check.finish(503);
    session.readings = readings;
    session.readingsAt = now();
    check.finish(200);
  }

  async function handle(req, res) {
    res.setHeader("Connection", "close");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const headers = req.headersDistinct;
    const host = api?.slice("http://".length);
    if (!host || stopped || !active(running) || req.socket.remoteAddress !== loopback ||
        headers.host?.length !== 1 || req.headers.host !== host ||
        headers.origin?.length !== 1 || req.headers.origin !== site) return reply(res, 403);
    const command = req.url === "/operation" && !!operations;
    if ((!routes.has(req.url) && !command) || (!verified && req.url === "/refresh")) return reply(res, 404);
    res.setHeader("Access-Control-Allow-Origin", site);
    res.setHeader("Vary", "Origin");
    while (attempts.length && now() - attempts[0] >= 60_000) attempts.shift();
    if (attempts.length >= 60) {
      res.setHeader("Retry-After", "60");
      return reply(res, 429);
    }
    attempts.push(now());
    if (transferHeaders.some(name => Object.hasOwn(headers, name))) return reply(res, 400);
    if (req.method === "OPTIONS") {
      if (headers["access-control-request-method"]?.length !== 1 || headers["access-control-request-headers"]?.length !== 1 ||
          req.headers["access-control-request-method"] !== "POST" ||
          req.headers["access-control-request-headers"]?.toLowerCase() !== "content-type" ||
          Object.hasOwn(headers, "access-control-request-private-network") ||
          (req.headers["content-length"] ?? "0") !== "0") return reply(res, 403);
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      return reply(res, 204);
    }
    if (req.method !== "POST" || headers["content-type"]?.length !== 1 || req.headers["content-type"] !== "application/json") return reply(res, 400);
    const length = Number(req.headers["content-length"]);
    if (headers["content-length"]?.length !== 1 || !/^[1-9][0-9]{0,5}$/.test(req.headers["content-length"]) ||
        length > (command ? 384 * 1024 : 512)) return reply(res, 413);
    const chunks = [];
    let received = 0;
    for await (const chunk of req) {
      received += chunk.length;
      if (received > length) return reply(res, 413);
      chunks.push(chunk);
    }
    if (!req.complete || received !== length || !active(running)) return reply(res, 400);
    const serialized = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    const body = parseUniqueJson(serialized);
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply(res, 400);
    res.binding = [req.url, serialized];
    expire();

    if (req.url === "/discover") {
      if (!exact(body, "launch", "nonce") || !hex(body.nonce, 64) || !launched(body.launch)) return reply(res, 401);
      return reply(res, 200, { service: "PinHive Connect", protocol, mode, nonce: body.nonce });
    }
    if (req.url === "/challenge") {
      if (!exact(body, "launch", "instance", "page") || body.instance !== instance || !launched(body.launch)) return reply(res, 401);
      if (verified && stale()) return reply(res, 412);
      if (ticket || pending || session || (verified && claimed)) return reply(res, 409);
      const key = pageKey(body.page);
      const nonce = secret();
      const message = transcript("connect", body.page, "", 0, nonce);
      claimed = true;
      ticket = { key, page: body.page, nonce, message, code: hash(message).slice(0, 8).toUpperCase(), ...end(approval) };
      return reply(res, 200, { nonce });
    }
    if (req.url === "/review") {
      if (!exact(body, "nonce", "proof") || !ticket || body.nonce !== ticket.nonce || consumed) return reply(res, 409);
      if (!proofMatches(ticket.key, ticket.message, body.proof)) return reply(res, 401);
      if (verified && stale()) return reply(res, 412);
      pending = { ...ticket, ...(verified ? end(approval) : {}), id: secret(), res, displayed: now() };
      if (verified) res.setTimeout(approval + 5000);
      consumed = true;
      ticket = null;
      res.once("close", () => { if (pending?.res === res) revoke(); });
      return publish();
    }
    if (!(command ? exact(body, "id", "number", "proof", "command") : exact(body, "id", "number", "proof")) ||
        !session || body.id !== session.id) return reply(res, 401);
    if (!Number.isSafeInteger(body.number) || body.number !== session.last + 1) return reply(res, 409);
    const action = req.url.slice(1);
    const commitment = command ? hash(JSON.stringify(body.command)) : "";
    if (!proofMatches(session.key, transcript(action, session.page, session.id, body.number, commitment), body.proof)) return reply(res, 401);
    session.last = body.number;
    if (command) {
      const grant = session;
      const stop = new AbortController();
      res.once("close", () => stop.abort());
      const active = AbortSignal.any([grant.ended.signal, stop.signal, AbortSignal.timeout(35000)]);
      if (!grant.host || ((grant.check || stale()) && body.command?.action !== "stop")) return reply(res, 412);
      try {
        const result = await grant.host.run(body.command, active);
        expire();
        if (session !== grant || stale() || active.aborted) return reply(res, 401);
        return reply(res, 200, result);
      } catch (error) {
        return reply(res, error?.code === "busy" ? 409 : active.aborted ? 408 : 403);
      }
    }
    if (action === "disconnect") {
      revoke(403, "browser-disconnected");
      return reply(res, 200);
    }
    if (action === "refresh") {
      const grant = session;
      if (requestReading && grant.readings) {
        const outcome = await checkNow(grant, res);
        expire();
        if (session !== grant) return reply(res, 401);
        if (outcome !== 200) return reply(res, outcome);
      }
    }
    const state = stale() ? "stale" : "ready";
    const status = { state, version, observedAt };
    if (verified) {
      status.kuboVersion = snapshot.kuboVersion;
      if (state === "ready" && peerId) Object.assign(status, { peerId, buildVersion });
      status.validForMs = state === "stale" ? 0 :
        Math.max(0, Math.floor(Math.min(monotonicWindow - (now() - observed), freshness - (wall() - observedAt))));
      if (state === "ready") status.readings = currentReadings(session.readings, wall(), now() - session.readingsAt);
      if (operations && state === "ready") {
        session.host ??= operations.bind(bindPage(session.page, session.id));
        status.operations = session.host.capabilities;
      }
    }
    return reply(res, 200, status);
  }

  const server = createServer({ requestTimeout: 4500, headersTimeout: 3500, connectionsCheckingInterval: 500, maxHeaderSize: 4096 },
    (req, res) => handle(req, res).catch(() => reply(res, 400)));
  server.maxConnections = 12;
  server.maxRequestsPerSocket = 1;
  server.setTimeout(65_000, socket => socket.destroy());
  server.on("checkContinue", (_, res) => reply(res, 417));
  server.on("checkExpectation", (_, res) => reply(res, 417));
  const close = (notify = true) => {
    if (stopped) return closing;
    stopped = consumed = true;
    clearInterval(interval);
    if (notify) revoke(403, "desktop-exit");
    else {
      if (pending) reply(pending.res, 403);
      session?.ended.abort();
      session?.check?.finish(401);
      session?.res.end();
      ticket = pending = session = null;
    }
    closing = new Promise(resolve => {
      const deadline = setTimeout(() => server.closeAllConnections(), 300);
      deadline.unref();
      server.close(() => {
        clearTimeout(deadline);
        resolve();
      });
    });
    return closing;
  };
  // Offline qualification drives the same HTTP handler without a listener.
  // Detached bindings must never qualify the disposable native driver.
  if (typeof PINHIVE_PACKAGED === "undefined" && intercept) {
    api = `http://${loopback}:${port}`;
    intercept((req, res) => handle(req, res).catch(() => reply(res, 400)));
  } else {
    server.listen({ host: loopback, port, exclusive: true });
    await once(server, "listening");
    api = `http://${loopback}:${server.address().port}`;
  }
  interval = setInterval(() => { if (!active(running)) close(); else expire(); }, 250);
  interval.unref();
  function refresh(value) {
    expire();
    const at = wall();
    if ((!session && !pending) || !verified || snapshotFailure(value, at) || value.kuboVersion !== snapshot.kuboVersion ||
        value.observedAt <= observedAt) return false;
    observedAt = value.observedAt;
    observed = now();
    monotonicWindow = Math.min(value.remainingMs, freshness - (at - observedAt));
    historical = false;
    return true;
  }
  function bindPage(page, id) {
    const grant = session;
    if (!verified || !hex(nodeHash, 64) || !grant || grant.page !== page || grant.id !== id ||
        grant.last < 1) throw Error("Unverified page");
    const current = () => !stopped && session === grant && active(grant) && !stale() &&
      !grant.res.destroyed && !grant.res.writableEnded && !grant.ended.signal.aborted;
    if (!current()) throw Error("Inactive page");
    const binding = Object.freeze({ page, session: id, nodeHash, host: new URL(api).host,
      version: snapshot.kuboVersion, expiresAt: grant.until, current, signal: grant.ended.signal });
    if (typeof PINHIVE_PACKAGED !== "undefined" || !intercept) bindings.add(binding);
    return binding;
  }
  return { api, point, launch, decide, close, refresh, completeReading, bindPage };
}
