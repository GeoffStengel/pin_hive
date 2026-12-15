import { accountingView, advanceAccounting, emptyAccounting, ranges, validSample,
  validateAccounting, validateSettings } from "../../companion/bandwidth-history.mjs";
import { captureViewerResponse, compareInventory, exportLength, reviewKuboResponse, reviewPreferences, reviewRoot, stageVerifiedCar } from "../pinning/car.mjs";
import { requireStableJournal, reservationConflict } from "../pinning/records.mjs";
import { kuboCompatibility } from "../kubo-compatibility.mjs";
import { historicalContributions, contributionCoverage } from "../pinning/contributions.mjs";
import { check, counters, pinInventory, unpack, verifyNode } from "./status.mjs";
import { verifyPublisherSnapshot } from "../../js/followed-feed.js";
import { CID } from "../../js/vendor/ethereum-and-cid.js";
/* START: Development profile for already-authorized local observations */
const reviewingNodes = new Set();

// Share admission between handles in this worker. A late source keeps its
// slot until settlement, even after the caller has stopped waiting.
async function withReviewSlot(node, session, cancellation, milliseconds, operation) {
  if (session.aborted || !cancellation || cancellation.aborted || reviewingNodes.has(node)) {
    const code = session.aborted || cancellation?.aborted ? "cancelled" : !cancellation ? "unavailable" : "busy";
    throw Object.assign(Error("Review unavailable"), { code });
  }
  const timeout = AbortSignal.timeout(milliseconds);
  const signal = AbortSignal.any([session, cancellation, timeout]);
  const deadline = performance.now() + milliseconds;
  const stopped = Promise.withResolvers();
  const abort = () => stopped.reject(Object.assign(Error("Review unavailable"),
    { code: timeout.aborted ? "expired" : "cancelled" }));
  signal.addEventListener("abort", abort, { once: true });
  reviewingNodes.add(node);
  const work = Promise.resolve().then(() => operation(signal, deadline)).finally(() => {
    reviewingNodes.delete(node);
    signal.removeEventListener("abort", abort);
  });
  return Promise.race([work, stopped.promise]);
}
function profileEncoder(node, policy) {
  return state => JSON.stringify({ version: 1, node: node.toString("hex"), policy, state });
}

export function decodeProfile(text, node) {
  const saved = unpack(Buffer.from(text));
  const policy = reviewPreferences(saved.policy);
  const state = validateAccounting(saved.state);
  const advisory = validateSettings(state.settings);
  check(profileEncoder(node, policy)(state) === text &&
    JSON.stringify(state.settings) === JSON.stringify(advisory), "Resource policy changed");
  if (state.baseline) verifyNode({ ID: state.baseline.node }, node);
  return { policy, state, advisory };
}

export async function loadProfile({ parent, expectedNode, preferences, settings }, create, storage) {
  check(Buffer.isBuffer(expectedNode) && expectedNode.length === 32, "Invalid resource binding");
  const node = Buffer.from(expectedNode);
  const policy = reviewPreferences(preferences);
  const advisory = validateSettings(settings);
  const encode = profileEncoder(node, policy);
  const initial = { ...emptyAccounting(), settings: advisory };
  const store = await storage(parent, create === true ? encode(initial) : undefined);
  const { state } = decodeProfile(store.text, node);
  check(encode(state) === store.text && JSON.stringify(state.settings) === JSON.stringify(advisory),
    "Resource policy changed");
  return { store, state, node, policy, advisory, encode };
}

const supportedDaemon = version => version === "0.43.1" && kuboCompatibility(version)?.connectRead === true;

// Adapt one fresh, host-authorized fixed-path reader. A new reader is
// necessary for each sample. No endpoint, secret or polling loop is supplied here.
export function scopedTrafficSource(client, epoch) {
  const order = ["version", "identity", "traffic", "version", "identity"];
  let index = 0, pending = false;
  const read = async (name, signal) => {
    signal.throwIfAborted();
    const stats = client.stats;
    check(!pending && index < order.length && order[index] === name && stats.calls === index,
      "Unexpected observer operation");
    pending = true;
    const result = await client.read(name, signal, { requireScoped: true });
    signal.throwIfAborted();
    check(stats.calls === ++index && Number.isSafeInteger(stats.sent) && stats.sent >= 0 &&
      Number.isSafeInteger(stats.received) && stats.received >= 0 && stats.sent + stats.received <= 1048576 &&
      Number.isFinite(stats.active) && stats.active >= 0 && stats.active <= 20000, "Observer budget exceeded");
    pending = false;
    return result;
  };
  return Object.freeze({ epoch,
    async identity(signal) {
      const { Version: version } = await read("version", signal);
      check(supportedDaemon(version), "Unexpected daemon");
      const { ID } = await read("identity", signal);
      return { ID, version };
    },
    traffic: signal => read("traffic", signal)
  });
}

// One host-only observation. The caller owns consent, the exclusive slot and persistence.
export async function readTrafficSample(source, expectedNode, active, deadline, now = Date.now) {
  const node = Buffer.from(expectedNode);
  const guard = () => {
    active.throwIfAborted();
    check(performance.now() < deadline, "Sample expired");
  };
  guard();
  const readStartedAt = now();
  const epoch = source.epoch();
  check(Number.isFinite(epoch) && epoch > 0 && epoch * 1000 <= readStartedAt + 1000, "No process epoch");
  const identify = async () => {
    const { ID, version } = await source.identity(active);
    guard();
    verifyNode({ ID }, node);
    check(supportedDaemon(version) && source.epoch() === epoch, "Process changed");
    return ID;
  };
  const peer = await identify();
  const totals = counters(await source.traffic(active));
  guard();
  check(source.epoch() === epoch && await identify() === peer, "Process changed");
  const at = now();
  check(at >= readStartedAt && at - readStartedAt <= 8000, "Sample expired");
  return Object.freeze({ node: peer, epoch, readStartedAt, at,
    incoming: String(totals.incoming), outgoing: String(totals.outgoing) });
}

// The host supplies a fresh session signal and a separately approved policy
// on each open. Stored values cannot opt in, expand limits or start polling.
export async function openResourceReview({ parent, expectedNode, preferences, settings, signal,
    create = false, now = Date.now, monotonic = () => performance.now(), storage }) {
  signal.throwIfAborted();
  const { store, state: loaded, node, policy, advisory, encode } =
    await loadProfile({ parent, expectedNode, preferences, settings }, create, storage);
  let state = loaded;
  signal.throwIfAborted();
  const key = node.toString("hex");
  let busy = false, last, issue = "awaiting-sample";

  async function observe(sample, active = signal) {
    signal.throwIfAborted();
    active.throwIfAborted();
    check(advisory.enabled && !busy, "Monitoring disabled or busy");
    busy = true;
    try {
      const captured = now();
      check(validSample(sample) && Number.isSafeInteger(sample.readStartedAt) &&
        captured >= sample.at && captured - sample.readStartedAt <= 8000 &&
        (!state.baseline || sample.at > state.baseline.at), "Unavailable observation");
      verifyNode({ ID: sample.node }, node);
      const { at, epoch, incoming, outgoing, readStartedAt } = sample;
      const elapsed = monotonic() - (captured - at);
      check(Number.isFinite(elapsed), "Unavailable clock");
      const clockShift = !!last && Math.abs(at - last.at - (elapsed - last.elapsed)) > 2000;
      const next = advanceAccounting(state, { node: sample.node, at, epoch, incoming, outgoing, readStartedAt },
        { continuous: !!last, clockShift });
      const proposed = validateAccounting({ ...next.state, revision: state.revision + 1 });
      signal.throwIfAborted();
      active.throwIfAborted();
      await store.replace(encode(proposed));
      state = proposed;
      signal.throwIfAborted();
      active.throwIfAborted();
      issue = next.issue;
      last = { at, elapsed };
    } catch {
      last = undefined;
      issue = "observation-unavailable";
      throw Error("Observation not confirmed");
    } finally { busy = false; }
  }

  // Host-initiated only. All RPCs must prove the same held process on
  // their connected sockets. Never use peer-filtered totals, persisted
  // epochs, website timestamps or observations from a different daemon.
  async function sampleTraffic(source, cancellation) {
    check(advisory.enabled && !busy, "Monitoring disabled or busy");
    return withReviewSlot(key, signal, cancellation, Math.min(8000, policy.milliseconds), async (active, deadline) => {
      try {
        const sample = await readTrafficSample(source, node, active, deadline, now);
        active.throwIfAborted();
        check(performance.now() < deadline, "Sample expired");
        await observe(sample, active);
        active.throwIfAborted();
        check(performance.now() < deadline, "Sample expired");
      } catch {
        last = undefined;
        issue = "observation-unavailable";
        throw Error("Observation not confirmed");
      }
    });
  }

  function diagnostics(range) {
    signal.throwIfAborted();
    check(typeof range === "string" && Object.hasOwn(ranges, range), "Invalid history range");
    const view = accountingView(state, range, now(), issue);
    return Object.freeze({ state: advisory.enabled ? view.state : "paused", issue: advisory.enabled ? issue : null,
      sampledAt: view.sampledAt, covered: view.history.covered, coverage: view.history.coverage,
      combined: view.history.combined, billingBytes: view.billing.combined, threshold: view.billing.threshold,
      advisoryBudgetBytes: advisory.budgetEnabled ? advisory.budgetBytes : null });
  }

  async function review(root, response, cancellation) {
    if (reviewingNodes.has(key) || signal.aborted || !cancellation || cancellation.aborted) {
      response.destroy();
      const code = signal.aborted || cancellation?.aborted ? "cancelled" : reviewingNodes.has(key) ? "busy" : "unavailable";
      throw Object.assign(Error("Review unavailable"), { code });
    }
    reviewingNodes.add(key);
    try {
      return await reviewKuboResponse(root, response, policy, AbortSignal.any([signal, cancellation]));
    } finally { reviewingNodes.delete(key); }
  }

  async function recordSample(sample) {
    check(!reviewingNodes.has(key), "Monitoring disabled or busy");
    reviewingNodes.add(key);
    try { await observe(sample); }
    finally { reviewingNodes.delete(key); }
  }
  return Object.freeze({ observe: recordSample, sampleTraffic, diagnostics, review,
    ...contentReview({ expectedNode: node, preferences: policy, signal }) });
}

function publicationSize(cid, text, policy) {
  const bytes = Buffer.from(text);
  const archiveBytes = exportLength(cid, [{ cid: CID.parse(cid), bytes }]);
  check(bytes.length <= policy.encodedBytes && archiveBytes <= policy.archiveBytes &&
    3 * archiveBytes <= policy.verificationBytes, "Publication exceeds budget");
  return archiveBytes;
}

// One implementation for hosts with or without saved monitoring history.
// Only the host supplies the session, expected identity, policy and transport.
export function contentReview({ expectedNode, preferences, signal }) {
  signal.throwIfAborted();
  check(Buffer.isBuffer(expectedNode) && expectedNode.length === 32, "Invalid resource binding");
  const node = Buffer.from(expectedNode);
  const key = node.toString("hex");
  const policy = reviewPreferences(preferences);
  const publications = new WeakMap();
  async function observeTraffic(client, epoch, cancellation, now) {
    return withReviewSlot(key, signal, cancellation, Math.min(policy.milliseconds, 8000), async (active, deadline) => {
      const sample = await readTrafficSample(scopedTrafficSource(client, epoch), node, active, deadline, now);
      active.throwIfAborted();
      return Object.freeze({ at: sample.at, incoming: sample.incoming, outgoing: sample.outgoing,
        currentUsageBytes: null, monitoringStarted: false, writeAuthorized: false });
    });
  }
  // Host supplies a separately selected signer and the last trusted signed
  // snapshot, or explicit null for a new history. No gateway or IPNS lookup.
  async function reviewPublication({ text, cid, feedId }, publisher, previous, cancellation) {
    const priorText = previous?.text, priorCid = previous?.cid;
    return withReviewSlot(key, signal, cancellation, policy.milliseconds, async (active, deadline) => {
      const guard = () => {
        active.throwIfAborted();
        check(performance.now() < deadline, "Publication review expired");
      };
      guard();
      check(previous === null || (typeof priorText === "string" && typeof priorCid === "string"),
        "Missing publication history");
      check(typeof text === "string" && Buffer.byteLength(text) <= policy.encodedBytes &&
        (previous === null || Buffer.byteLength(priorText) <= policy.encodedBytes), "Publication exceeds budget");
      const current = await verifyPublisherSnapshot(text, publisher);
      guard();
      const { feed } = current;
      check(current.cid === cid && feed.feedId === feedId, "Unexpected publication");
      const archiveBytes = publicationSize(cid, text, policy);
      if (previous === null) {
        check(feed.sequence === 1 && !feed.previousSnapshotCid && !feed.previousFeedId, "Missing publication history");
      } else {
        check(priorCid && feed.previousSnapshotCid === priorCid, "Changed publication history");
        const prior = await verifyPublisherSnapshot(priorText, publisher);
        guard();
        check(prior.cid === priorCid && feed.sequence === prior.feed.sequence + 1 &&
          (!feed.previousFeedId || feed.previousFeedId === prior.feed.feedId), "Changed publication history");
      }
      const review = Object.freeze({ status: "reviewed-only", cid, feedId, sequence: feed.sequence,
        bytes: Buffer.byteLength(text), archiveBytes, verificationBytes: 3 * archiveBytes,
        count: current.entries.length, expired: current.entries.filter(entry => entry.status === "expired").length,
        publicationAuthorized: false, writeAuthorized: false, contributionCredit: false });
      publications.set(review, publisher);
      return review;
    });
  }
  // Host-only transport contract. Never accept an endpoint, authorization
  // header, request mode or replacement limits from a website.
  async function readContent(root, source, cancellation, mode, { publication, journal, now, retain } = {}) {
    const verification = mode === "verify-record";
    const retrievingView = mode === "view-retrieve";
    const viewing = mode === "view-cache" || retrievingView;
    const cacheReview = mode === "retrieve-and-review";
    const planning = mode === "plan" || cacheReview;
    const local = mode !== "retrieve";
    const version = "0.43.1";
    const cid = reviewRoot(root);
    let cap = Math.min(policy.archiveBytes, Math.floor(policy.verificationBytes / 3));
    if (viewing) cap = Math.min(cap, 8 * 1024 * 1024);
    check(cap > 0, "Insufficient verification budget");
    return withReviewSlot(key, signal, cancellation, policy.milliseconds, async (active, deadline) => {
      const guard = () => {
        active.throwIfAborted();
        check(performance.now() < deadline, "Review expired");
      };
      guard();
      let limits = viewing ? { ...policy, archiveBytes: cap, blocks: Math.min(policy.blocks, 256) } : policy;
      if (publication) {
        // A valid signature from an arbitrary publisher is insufficient.
        check(typeof publication.text === "string" && Buffer.byteLength(publication.text) <= policy.encodedBytes,
          "Publication exceeds budget");
        const snapshot = await verifyPublisherSnapshot(publication.text, publication.publisher);
        guard();
        check(mode === "publication" && root === cid && snapshot.cid === cid, "Unexpected publication");
        cap = publicationSize(cid, publication.text, policy);
        limits = { ...policy, archiveBytes: cap, encodedBytes: Buffer.byteLength(publication.text), blocks: 1 };
      }
      const epoch = source.epoch();
      check(Number.isFinite(epoch) && epoch > 0, "No process epoch");
      const sameProcess = () => {
        guard();
        check(epoch === source.epoch(), "Daemon changed");
      };
      let peer;
      const identity = async () => {
        sameProcess();
        const result = await source.identity(active);
        sameProcess();
        verifyNode(result, node);
        peer = result.ID;
        check(result.version === version && supportedDaemon(result.version), "Daemon changed");
      };
      // Only a complete recursive listing can establish presence. Never use
      // the truncated website sample or fall back to a retrieving export.
      const listed = async type => {
        sameProcess();
        const bytes = type === "recursive" ? await source.recursivePins(active) : await source.directPins(active);
        sameProcess();
        check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 1048576,
          "Inventory unavailable");
        const list = unpack(bytes);
        check(list?.Keys && Object.keys(list).length === 1 &&
          Object.keys(list.Keys).length <= 4096, "Inventory incomplete");
        pinInventory(list, type, false);
        const present = compareInventory({ cid }, Object.keys(list.Keys)) === "already-listed";
        sameProcess();
        return present;
      };
      const inventory = async () => {
        const recursive = await listed("recursive");
        if (!planning) {
          check(recursive, "Recursive pin unavailable");
          return "recursive";
        }
        const direct = await listed("direct");
        check(!direct || !recursive, "Conflicting pin state");
        return recursive ? "recursive" : direct ? "direct" : "not-listed";
      };
      // A host-selected retained journal is mandatory for this preflight.
      // No reservation, prompt or mutation can be issued from this module.
      const blocked = reason => Object.freeze({ status: "blocked", reason, writeAuthorized: false,
        verifiedBytes: 0, contributionCredit: false });
      async function scanHistory() {
        check(journal?.retained === true && journal.nodeHash === key && journal.version === version,
          "Journal binding unavailable");
        const { records, head, remainingBytes } = await journal.scan();
        sameProcess();
        check(records instanceof Map && typeof head === "string" && /^[a-f0-9]{64}$/.test(head) &&
          journal.retained === true && journal.nodeHash === key && journal.version === version, "Invalid journal scan");
        return { records, head, remainingBytes };
      }
      let before;
      if (planning || verification) {
        before = await scanHistory();
        const conflict = planning && reservationConflict(before.records, cid);
        if (conflict) return blocked(conflict);
        if (planning && before.remainingBytes !== undefined) {
          check(Number.isSafeInteger(before.remainingBytes) && before.remainingBytes >= 0, "Invalid allowance");
          if (!before.remainingBytes) return blocked("journal-full");
          limits = { ...limits, encodedBytes: Math.min(limits.encodedBytes, before.remainingBytes) };
        }
        // A provider may reuse its mutable result while we await the export.
        before.records = structuredClone(before.records);
      }
      await identity();
      const prior = local && !viewing ? await inventory() : null;
      if (planning && prior !== "not-listed") return blocked("already-" + prior);
      sameProcess();
      // A retrieving review consumes one pass. Require a second independently
      // parsed export through the host's non-retrieving adapter. Never retry it.
      const response = local && !cacheReview && !retrievingView ? await source.openLocalExport(cid, cap, active) :
        await source.openExport(cid, cap, active);
      try {
        sameProcess();
        if (viewing) {
          // A separately approved retrieval must survive a second, cache-only
          // verification. Never silently turn a cache miss into a network read.
          let cache = response;
          if (retrievingView) {
            const first = await reviewKuboResponse(cid, response, limits, active);
            sameProcess();
            check(first.status === "verified-content" && first.summary.blocks <= 256, "Unsupported viewer export");
            await identity();
            sameProcess();
            cache = await source.openLocalExport(cid, cap, active);
          }
          let bytes;
          try {
            sameProcess();
            check(!retrievingView || cache !== response, "Reused viewer export");
            bytes = await captureViewerResponse(cid, cache, limits, active);
            await identity();
            sameProcess();
            return bytes;
          } catch (error) {
            bytes?.fill(0);
            throw error;
          } finally { if (cache && !cache.destroyed) cache.destroy(); }
        }
        const report = await reviewKuboResponse(cid, response, limits, active);
        sameProcess();
        if (report.status === "verified-content") {
          if (cacheReview) {
            await identity();
            const second = await source.openLocalExport(cid, cap, active);
            try {
              sameProcess();
              check(second !== response, "Reused export");
              const copy = retain ?
                await stageVerifiedCar(cid, second, limits, active, report.summary.archiveBytes, retain) :
                await reviewKuboResponse(cid, second, limits, active);
              sameProcess();
              check(copy.status === "verified-content" &&
                Object.keys(report.summary).every(name => copy.summary[name] === report.summary[name]),
                "Independent readback unavailable");
            } finally { if (!second.destroyed) second.destroy(); }
          }
          if (publication) check(report.summary.blocks === 1 && report.summary.archiveBytes === cap &&
            report.verifiedBytes === limits.encodedBytes, "Unexpected publication");
          if (local) check(await inventory() === prior, "Pin state changed");
          await identity();
          if (planning || verification) {
            const after = await scanHistory();
            requireStableJournal(before.records, after.records);
            check(before.head === after.head, "Journal changed");
            // Scanning a retained journal can itself outlast a node change.
            await identity();
            sameProcess();
            if (verification) {
              const rows = historicalContributions(before.records, peer, now());
              const coverage = contributionCoverage(rows, cid, "verified");
              check(coverage.verifiedEncodedBytes === null || coverage.verifiedEncodedBytes === report.verifiedBytes,
                "Inconsistent contribution size");
              return Object.freeze({ ...report, coverage: Object.freeze(coverage), reviewedHead: after.head,
                preservation: "verified-recursive", reconciliationRequired: before.records.get(cid)?.unresolved === true,
                contributionCredit: false });
            }
            return Object.freeze({ ...report, status: "reviewed-only", inventory: prior,
              verificationBytes: 3 * report.summary.archiveBytes, limits: policy,
              passes: cacheReview ? 2 : 1, reviewedArchiveBytes: report.summary.archiveBytes * (cacheReview ? 2 : 1),
              preservation: "unconfirmed", contributionCredit: false });
          }
        }
        sameProcess();
        if (local) return Object.freeze({ ...report,
          preservation: report.status === "verified-content" ? "verified-recursive" : "unavailable",
          contributionCredit: false });
        return report;
      } finally { if (!response.destroyed) response.destroy(); }
    }).catch(error => {
      const code = ["busy", "cancelled", "expired"].includes(error?.code) ? error.code : "unavailable";
      throw Object.assign(Error("Review unavailable"), { code });
    });
  }
  return Object.freeze({
    reviewPublication, observeTraffic,
    verifyRecord: (root, source, journal, cancellation, now) =>
      readContent(root, source, cancellation, "verify-record", { journal, now }),
    // Only the exact preflight from this handle links continuity to readback.
    // Reverify bytes and signer before touching the host's local reader.
    async verifyReviewedPublication(review, text, source, cancellation) {
      const publisher = publications.get(review);
      check(publisher, "Missing publication review");
      const result = await readContent(review.cid, source, cancellation, "publication",
        { publication: { text, publisher } });
      return Object.freeze({ ...result, sequence: review.sequence, feedId: review.feedId,
        publicationAuthorized: false });
    },
    requestReview: (root, source, cancellation) => readContent(root, source, cancellation, "retrieve"),
    readViewerCache: (root, source, cancellation) => readContent(root, source, cancellation, "view-cache"),
    reviewViewerRetrieval: (root, source, cancellation) => readContent(root, source, cancellation, "view-retrieve"),
    planPreservation: (root, source, journal, cancellation) =>
      readContent(root, source, cancellation, "plan", { journal }),
    planRetrievedPreservation: (root, source, journal, cancellation, retain) =>
      readContent(root, source, cancellation, "retrieve-and-review", { journal, retain }),
    verifyPreserved: (root, source, cancellation) => readContent(root, source, cancellation, "verify"),
    verifyPublication: (root, text, source, cancellation, publisher) =>
      readContent(root, source, cancellation, "publication", { publication: { text, publisher } }) });
}
/* END: Development profile for already-authorized local observations */
