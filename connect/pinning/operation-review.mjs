import { randomBytes } from "node:crypto";
import { getAddress, verifyTypedData } from "../../js/vendor/ethereum-and-cid.js";
import { createMoopCheck } from "../../founding/eligibility.mjs";
import { cidIdentity } from "../../js/cid.js";
import { MOOP_CONFIG } from "../../js/config.js";
import { parseSignedRequestJson, signedRequestFingerprint } from "../../js/requests.js";
import { accessDomain, accessLifetime, accessTypes } from "../../js/wallet.js";
import { contentReview, scopedTrafficSource } from "../observer/review.mjs";
import { pinInventory, unpack, verifyNode } from "../observer/status.mjs";
import { preserveReviewed } from "./coordinator.mjs";
import { integratedOrigin } from "../website/bridge.mjs";
import sessionPolicy from "../website/session-policy.json" with { type: "json" };
import { discardStagedCar, reviewPreferences, reviewRoot } from "./car.mjs";

/* START: Host-only preservation review. No bridge route, transport default or writer. */
function requireReview(condition) {
  if (!condition) throw Error("Review unavailable");
}

// The host supplies live objects from its authenticated tab and selected wallet.
// Revocation or a selection change must also abort the corresponding signal.
// No access decision, endpoint, process epoch or node identity comes from a page.
export function createPreservationSession({ currentLease, currentWallet, expectedNode, source, journal, trafficReader,
  preferences, confirm, ethereum, publication, writer, resources, now = Date.now, monotonic = () => performance.now() }) {
  const lease = currentLease();
  const limits = reviewPreferences(preferences);
  requireReview(lease?.origin === integratedOrigin && lease.signal instanceof AbortSignal &&
    Number.isSafeInteger(lease.expiresAt) && Buffer.isBuffer(expectedNode) && expectedNode.length === 32 &&
    typeof confirm === "function");
  const node = Buffer.from(expectedNode);
  const nodeHash = node.toString("hex");
  const epoch = source.epoch();
  const sessionEnd = lease.expiresAt;
  const opened = now(), tick = monotonic();
  requireReview(!lease.signal.aborted && Number.isSafeInteger(opened) && opened > 0 && Number.isFinite(tick) &&
    Number.isFinite(epoch) && epoch > 0 && sessionEnd > opened &&
    sessionEnd - opened <= sessionPolicy.grantMs && lease.nodeHash === nodeHash && lease.epoch === epoch);
  const retired = new AbortController();
  const leaseSignal = lease.signal;
  const session = AbortSignal.any([retired.signal, leaseSignal, AbortSignal.timeout(sessionEnd - opened)]);
  const host = contentReview({ expectedNode: node, preferences: limits, signal: session });
  const endpoint = ethereum?.endpoint, transport = ethereum?.fetcher;
  const publisher = publication?.publisher;
  const acceptCheckpoint = publication?.acceptCheckpoint === true;
  const previous = publication?.previous === null ? null :
    Object.freeze({ text: publication?.previous?.text, cid: publication?.previous?.cid });
  let challenge, proof, running = false;
  let lastWall = opened, lastTick = tick;

  function guard() {
    let wall, elapsed, valid = false;
    try {
      wall = now();
      elapsed = monotonic();
      valid = !session.aborted && currentLease() === lease && lease.signal === leaseSignal && lease.expiresAt === sessionEnd &&
      lease.origin === integratedOrigin && lease.nodeHash === nodeHash && lease.epoch === epoch &&
      source.epoch() === epoch && Number.isSafeInteger(wall) && wall >= lastWall && wall < sessionEnd &&
      Number.isFinite(elapsed) && elapsed >= lastTick && elapsed - tick < sessionEnd - opened;
    } finally {
      if (!valid) retired.abort();
    }
    requireReview(valid);
    lastWall = wall;
    lastTick = elapsed;
  }

  function checkWallet(record) {
    guard();
    let valid = false;
    try {
      valid = record && currentWallet() === record.wallet && !record.signal.aborted &&
        record.wallet.signal === record.signal && record.wallet.address === record.address && lastWall < record.end &&
        lastTick - record.started < accessLifetime;
    } finally {
      if (!valid && record === proof) proof = undefined;
    }
    requireReview(valid);
  }

  function issueChallenge(nonce = randomBytes(32).toString("hex")) {
    guard();
    requireReview(typeof nonce === "string" && /^[0-9a-f]{64}$/.test(nonce));
    requireReview(!running && typeof transport === "function" && typeof endpoint === "string");
    proof = undefined;
    challenge = undefined;
    const wallet = currentWallet();
    requireReview(wallet?.signal instanceof AbortSignal && !wallet.signal.aborted &&
      typeof wallet.address === "string" && /^0x[0-9a-fA-F]{40}$/.test(wallet.address));
    const expiresAt = Math.floor(Math.min(lastWall + accessLifetime, sessionEnd) / 1000);
    requireReview(expiresAt * 1000 > lastWall);
    const message = Object.freeze({
      purpose: "Verify wallet ownership for PinHive only. No transfer or device access.",
      origin: integratedOrigin, account: getAddress(wallet.address), token: MOOP_CONFIG.tokenAddress,
      expiresAt, nonce: "0x" + nonce
    });
    challenge = { wallet, address: wallet.address, signal: wallet.signal, started: lastTick,
      end: expiresAt * 1000, message };
    return message;
  }

  // Consume the challenge before any asynchronous work. Never import a
  // browser's cached balance, grant, signer assertion or old challenge.
  function acceptOwnership(signature) {
    const record = challenge;
    challenge = undefined;
    checkWallet(record);
    requireReview(!running && typeof signature === "string" && /^0x[0-9a-fA-F]{130}$/.test(signature) &&
      verifyTypedData(accessDomain, accessTypes, record.message, signature) === record.message.account);
    proof = record;
  }

  // Revalidate immediately before each host read, including after a slow
  // journal scan or first export. The delegated reader keeps its own receiver.
  function guardedSource(checkCurrent) {
    const checked = key => (...args) => {
      checkCurrent();
      return source[key](...args);
    };
    return Object.freeze({ epoch: checked("epoch"), identity: checked("identity"),
      recursivePins: checked("recursivePins"), directPins: checked("directPins"),
      openLocalExport: checked("openLocalExport"), openExport: checked("openExport") });
  }

  async function checkBalance(owner, active, checkCurrent) {
    const eligible = createMoopCheck(endpoint, (url, options) => {
      checkCurrent();
      return transport(url, { ...options, signal: AbortSignal.any([active, options.signal]) });
    });
    requireReview(await eligible(owner.message.account));
    checkCurrent();
  }

  async function reviewOperation({ root, retrieval, volunteerRequest }, cancellation, mode) {
    const retrievingView = mode === "view-retrieve";
    const viewing = mode === "view-cache" || retrievingView, contributorCheck = mode === "voluntary-check";
    const verifying = mode === "verify-record" || contributorCheck;
    const preserving = mode === "preserve";
    requireReview(preserving ? writer && retrieval === "retrieve" : mode === "plan" ||
      (retrieval === (retrievingView ? "retrieve" : "cache") && contributorCheck === (volunteerRequest !== undefined)));
    requireReview(!running && cancellation instanceof AbortSignal && !cancellation.aborted &&
      (retrieval === "cache" || retrieval === "retrieve"));
    guard();
    const cid = reviewRoot(root);
    const voluntary = volunteerRequest !== undefined;
    const envelope = voluntary ? parseSignedRequestJson(volunteerRequest, Math.floor(lastWall / 1000)) : null;
    if (voluntary) requireReview(cidIdentity(envelope.request.cid) === cidIdentity(cid));
    const owner = voluntary ? null : proof;
    if (!voluntary) checkWallet(owner);
    const signals = [session, cancellation, AbortSignal.timeout(limits.milliseconds)];
    if (owner) signals.push(owner.signal, AbortSignal.timeout(owner.end - lastWall));
    const active = AbortSignal.any(signals);
    const started = lastTick;
    const checkCurrent = () => {
      active.throwIfAborted();
      guard();
      // parseSignedRequestJson verified this private copy before consent.
      if (voluntary) requireReview(Math.floor(lastWall / 1000) < envelope.request.expiresAt);
      else {
        requireReview(proof === owner);
        checkWallet(owner);
      }
      requireReview(lastTick - started < limits.milliseconds);
    };
    const prompt = Object.freeze({ id: randomBytes(32).toString("hex"), cid, nodeHash, epoch, retrieval,
      limits, operation: mode !== "plan" && !preserving ? mode : voluntary ? "voluntary-review" : "personal-review",
      fingerprint: voluntary ? signedRequestFingerprint(envelope) : null,
      account: owner?.message.account ?? null, writeAuthorized: false });
    let staged;
    return runExclusive(cancellation, active, owner, async () => {
      checkCurrent();
      requireReview(await confirm(prompt, active) === prompt);
      checkCurrent();
      if (owner) await checkBalance(owner, active, checkCurrent);
      let contribution;
      if (contributorCheck) {
        // A contributor may recheck only their exact signed request record.
        // Return no inventory, content, personal history or credit.
        const record = (await journal.scan()).records.get(cid);
        checkCurrent();
        requireReview(record?.intent.scope === "reviewed-car-v1" && record.intent.fingerprint === prompt.fingerprint);
        contribution = record.intent.id;
      }
      if (viewing) {
        const read = retrievingView ? host.reviewViewerRetrieval : host.readViewerCache;
        const bytes = await read(cid, guardedSource(checkCurrent), active);
        try {
          checkCurrent();
          await checkBalance(owner, active, checkCurrent);
          checkCurrent();
          return Object.freeze({ cid, bytes, retrieval, format: "car", writeAuthorized: false, contributionCredit: false });
        } catch (error) {
          bytes.fill(0);
          throw error;
        }
      }
      const plan = retrieval === "cache" ? host.planPreservation : host.planRetrievedPreservation;
      const result = verifying ? await host.verifyRecord(cid, guardedSource(checkCurrent), journal, active, now) :
        await plan(cid, guardedSource(checkCurrent), journal, active, preserving ? handle => {
          checkCurrent();
          requireReview(!staged);
          staged = handle;
        } : undefined);
      checkCurrent();
      // A separate local decision can close an exact uncertain reservation.
      // Never convert the current observation into evidence of who pinned it.
      if (verifying && result.reconciliationRequired && journal.reconcile &&
          result.status === "verified-content" && result.preservation === "verified-recursive") {
        const { records, head } = await journal.scan();
        checkCurrent();
        const pending = records.get(cid);
        if (pending?.unresolved && pending.intent.fingerprint === prompt.fingerprint &&
            (!contributorCheck || pending.intent.id === contribution)) {
          const intent = pending.intent;
          requireReview(result.reviewedHead === head && result.verifiedBytes === intent.bytes &&
            result.summary.blocks === intent.blocks);
          if (owner) await checkBalance(owner, active, checkCurrent);
          const decision = Object.freeze({ ...prompt, id: randomBytes(32).toString("hex"),
            operation: contributorCheck ? "voluntary-reconcile" : "personal-reconcile", bytes: intent.bytes });
          if (await confirm(decision, active) === decision) {
            checkCurrent();
            const fresh = await host.verifyRecord(cid, guardedSource(checkCurrent), journal, active, now);
            requireReview(fresh.reviewedHead === head && fresh.preservation === "verified-recursive" &&
              fresh.verifiedBytes === intent.bytes && fresh.summary.blocks === intent.blocks);
            if (owner) await checkBalance(owner, active, checkCurrent);
            await journal.reconcile(cid, intent.id, head, checkCurrent);
            checkCurrent();
            return Object.freeze({ status: result.status, preservation: result.preservation,
              verifiedBytes: result.verifiedBytes, reconciled: true, reconciliationRequired: false, contributionCredit: false });
          }
          checkCurrent();
          // Declining ends the native scope. Do not disclose personal pin
          // evidence under a balance sampled before a potentially long dialog.
          requireReview(!owner);
          return Object.freeze({ ...result, reconciliationRequired: true, contributionCredit: false });
        }
      }
      if (contributorCheck) {
        const checked = (await journal.scan()).records.get(cid);
        checkCurrent();
        requireReview(checked?.intent.id === contribution && checked.intent.fingerprint === prompt.fingerprint &&
          result.verifiedBytes === checked.intent.bytes && typeof checked.unresolved === "boolean");
        return Object.freeze({ status: result.status, preservation: result.preservation,
          reconciliationRequired: checked.unresolved, contributionCredit: false });
      }
      // Even a blocked review can disclose a prior reservation or pin.
      if (owner) await checkBalance(owner, active, checkCurrent);
      checkCurrent();
      if (preserving && result.status === "reviewed-only") {
        requireReview(result.summary.cid === cid && result.verifiedBytes === result.summary.encodedBytes &&
          result.verificationBytes <= limits.verificationBytes);
        const status = await preserveReviewed({ plan: result, staged, fingerprint: prompt.fingerprint,
          nodeHash, journal, writer, signal: active, wall: now, clock: monotonic,
          current() { checkCurrent(); return true; },
          async authorize(intent, signal) {
            checkCurrent();
            const decision = Object.freeze({ ...prompt, id: intent.id, operation: voluntary ?
              "contribute-recursive" : "personal-recursive", bytes: intent.bytes, blocks: intent.blocks,
              expires: intent.expires, requiresWrite: true });
            requireReview(await confirm(decision, signal) === decision);
            checkCurrent();
            // Check both pin types again after the second, write-specific prompt.
            const client = guardedSource(checkCurrent);
            const identify = async () => {
              const observed = await client.identity(signal);
              verifyNode(observed, node);
              requireReview(observed.version === journal.version);
            };
            await identify();
            for (const type of ["recursive", "direct"]) {
              const bytes = await client[type + "Pins"](signal);
              requireReview(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 1048576);
              const list = unpack(bytes);
              requireReview(list?.Keys && Object.keys(list).length === 1 && Object.keys(list.Keys).length <= 4096);
              pinInventory(list, type, false);
              requireReview(!Object.keys(list.Keys).some(root => cidIdentity(root) === cidIdentity(cid)));
            }
            await identify();
            checkCurrent();
            requireReview(await writer.checkCapacity(intent, signal) === true);
            if (owner) await checkBalance(owner, signal, checkCurrent);
            checkCurrent();
          },
          async verify(intent, signal) {
            const report = await host.verifyPreserved(cid, guardedSource(checkCurrent), signal);
            requireReview(report.preservation === "verified-recursive" && report.verifiedBytes === intent.bytes &&
              report.summary.blocks === intent.blocks && report.summary.archiveBytes === result.summary.archiveBytes);
            if (owner) await checkBalance(owner, signal, checkCurrent);
            checkCurrent();
          } });
        checkCurrent();
        return Object.freeze({ status, contributionCredit: false, reconciliationRequired: status === "unresolved" });
      }
      return result;
    }, () => discardStagedCar(staged));
  }

  // One consent covers exactly one scoped sample. No scheduler or stored opt-in.
  async function sampleTraffic(cancellation) {
    requireReview(!running && cancellation instanceof AbortSignal && !cancellation.aborted &&
      typeof trafficReader === "function");
    guard();
    const duration = Math.min(8000, limits.milliseconds);
    const owner = proof;
    checkWallet(owner);
    const active = AbortSignal.any([session, cancellation, owner.signal,
      AbortSignal.timeout(Math.min(duration, owner.end - lastWall))]);
    const start = lastTick;
    function checkCurrent() {
      active.throwIfAborted();
      requireReview(proof === owner);
      checkWallet(owner);
      requireReview(lastTick - start < duration);
      return epoch;
    }
    return runExclusive(cancellation, active, owner, async () => {
      const prompt = Object.freeze({ id: randomBytes(32).toString("hex"), operation: "traffic-sample",
        nodeHash, epoch, account: owner.message.account, milliseconds: duration, calls: 5, writeAuthorized: false });
      checkCurrent();
      requireReview(await confirm(prompt, active) === prompt);
      checkCurrent();
      await checkBalance(owner, active, checkCurrent);
      const client = trafficReader();
      const reader = { stats: client.stats, read(...args) {
        checkCurrent();
        return client.read(...args);
      } };
      const sample = await host.observeTraffic(reader, checkCurrent, active, now);
      checkCurrent();
      await checkBalance(owner, active, checkCurrent);
      checkCurrent();
      return sample;
    });
  }

  // Only the host chooses the trusted publisher and predecessor. Reading
  // a signed block neither publishes it nor advances the trusted head.
  async function readPublication({ text, cid, feedId }, cancellation) {
    requireReview(!running && cancellation instanceof AbortSignal && !cancellation.aborted &&
      typeof publisher === "string" && (previous === null || typeof previous.text === "string"));
    guard();
    const started = lastTick;
    const active = AbortSignal.any([session, cancellation, AbortSignal.timeout(limits.milliseconds)]);
    const checkCurrent = () => {
      active.throwIfAborted();
      guard();
      const head = publication.previous;
      requireReview(publication.publisher === publisher && (previous === null ? head === null :
        head?.text === previous.text && head.cid === previous.cid));
      requireReview(lastTick - started < limits.milliseconds);
    };
    return runExclusive(cancellation, active, null, async () => {
      checkCurrent();
      // The exact embedded genesis may also be checked on its own. A
      // successor must still prove continuity against the pinned bytes.
      const genesis = acceptCheckpoint && previous?.cid === cid && previous?.text === text;
      const reviewed = await host.reviewPublication({ text, cid, feedId }, publisher, genesis ? null : previous, active);
      checkCurrent();
      const prompt = Object.freeze({ id: randomBytes(32).toString("hex"), operation: "publication-readback",
        cid, feedId, publisher, sequence: reviewed.sequence, bytes: reviewed.bytes, nodeHash, epoch, limits,
        publicationAuthorized: false, writeAuthorized: false });
      requireReview(await confirm(prompt, active) === prompt);
      checkCurrent();
      const result = await host.verifyReviewedPublication(reviewed, text, guardedSource(checkCurrent), active);
      checkCurrent();
      return result;
    });
  }

  async function runExclusive(cancellation, active, owner, perform, release) {
    requireReview(!running && !active.aborted);
    const stopped = Promise.withResolvers();
    const abort = () => stopped.reject(Error("Review stopped"));
    active.addEventListener("abort", abort, { once: true });
    running = true;
    // Keep the session busy until even an uncooperative host callback settles.
    const operation = Promise.resolve().then(perform).finally(() => {
      // A cancelled caller can settle before the transport drains. Never
      // zero an in-flight upload while its writer still owns the buffer.
      release?.();
      running = false;
      active.removeEventListener("abort", abort);
    });
    try { return await Promise.race([operation, stopped.promise]); }
    catch (error) {
      if (owner && owner === proof) proof = undefined;
      const code = cancellation.aborted || session.aborted || owner?.signal.aborted ? "cancelled" :
        active.aborted ? "expired" : error?.code === "busy" ? "busy" : "unavailable";
      throw Object.assign(Error("Preservation review unavailable"), { code });
    }
  }

  // Session-only monitoring. A single sample never implies consent to poll.
  // Each tick uses a fresh scoped reader and the existing accounting store.
  async function startMonitoring(cancellation) {
    const owner = proof;
    requireReview(resources && typeof trafficReader === "function" && !running);
    checkWallet(owner);
    const lifetime = AbortSignal.any([session, owner.signal, AbortSignal.timeout(owner.end - lastWall)]);
    const active = AbortSignal.any([lifetime, cancellation, AbortSignal.timeout(limits.milliseconds)]);
    const checkCurrent = () => { lifetime.throwIfAborted(); requireReview(owner === proof); checkWallet(owner); return epoch; };
    const prompt = Object.freeze({ id: randomBytes(32).toString("hex"), operation: "monitor-session",
      nodeHash, epoch, account: owner.message.account, intervalMs: 60000, expires: owner.end, writeAuthorized: false });
    await runExclusive(cancellation, active, owner, async () => {
      requireReview(await confirm(prompt, active) === prompt);
      checkCurrent();
    });
    return Object.freeze({ signal: lifetime, intervalMs: prompt.intervalMs, checkCurrent, async sample(stop) {
      checkCurrent();
      const tick = AbortSignal.any([lifetime, stop, AbortSignal.timeout(limits.milliseconds)]);
      return runExclusive(stop, tick, owner, async () => {
        await checkBalance(owner, tick, checkCurrent);
        const scoped = scopedTrafficSource(trafficReader(), checkCurrent);
        await resources.sampleTraffic(scoped, tick);
        await checkBalance(owner, tick, checkCurrent);
        checkCurrent();
        return resources.diagnostics("1h");
      });
    } });
  }

  return Object.freeze({ issueChallenge, acceptOwnership, readPublication, sampleTraffic, startMonitoring,
    checkContribution: (request, cancellation) => reviewOperation(request, cancellation, "voluntary-check"),
    preserve: (request, cancellation) => reviewOperation(request, cancellation, "preserve"),
    review: (request, cancellation) => reviewOperation(request, cancellation, "plan"),
    verifyRecord: (request, cancellation) => reviewOperation(request, cancellation, "verify-record"),
    viewCache: (request, cancellation) => reviewOperation(request, cancellation, "view-cache"),
    reviewViewerRetrieval: (request, cancellation) => reviewOperation(request, cancellation, "view-retrieve") });
}
/* END: Host-only preservation review */
