import { randomBytes } from "node:crypto";
import { tierFor, siteTiming, fixedGraph, directoryCid, nestedGraph, nestedCid, importCid, importGraph, importProfile } from "./graph.mjs";
import { isDisposable, readbackFailure, reviewDisposable } from "./disposable.mjs";
import { nativeApproval, openJournal, requireStableJournal } from "./journal.mjs";
import { parseRawFeedCid, feedBlockCid } from "../../js/gateway.js";
import { kuboCompatibility } from "../kubo-compatibility.mjs";
import { verifyNode } from "../observer/status.mjs";
import { contributionCoverage, historicalContributions } from "./contributions.mjs";
import { authenticatedBinding, bridgePort, integratedOrigin, pageKey, proofMatches } from "../website/bridge.mjs";

/* START: Isolated fixed-content qualification path. No listener, RPC client or production grant. */
const scope = "pinhive-pin-recursive-fixture-v1";
const maxBytes = 262144;
const testHost = "127.0.0.1:" + bridgePort;
import { lifetime, coordinate, operationActive, operationWindow, dispatchReserved, bounded } from "./coordinator.mjs";
export { operationWindow, coordinateObservation, preserveReviewed } from "./coordinator.mjs";
function requireState(condition, message) { if (!condition) throw Error(message); }

// Enforce exact payload length independently of the transport.
async function stage(source, intent, signal) {
  signal.throwIfAborted();
  const bytes = Buffer.alloc(intent.bytes);
  let offset = 0;
  const reader = source.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      requireState(value instanceof Uint8Array && value.length && value.length <= bytes.length - offset, "Staging limit");
      bytes.set(value, offset);
      offset += value.length;
    }
    requireState(offset === bytes.length && (intent.blocks === 1
      ? await feedBlockCid(bytes) === intent.cid
      : (intent.blocks === 5 && intent.cid === directoryCid && bytes.equals((await fixedGraph(true)).bytes)) ||
        (intent.blocks === 8 && intent.cid === nestedCid && bytes.equals((await nestedGraph()).bytes)) ||
        (intent.blocks === importProfile.blocks && intent.cid === importCid &&
          bytes.equals((await importGraph()).bytes))), "Content mismatch");
    return bytes;
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

// All dependencies here are trusted harness inputs, never fields from the page.
export async function pinQualification({ simulation = false, directory, nodeHash, version, page, session, binding, trustedPrefix, retained,
  current, approve = nativeApproval, fixture, wall = Date.now, clock = () => performance.now() }) {
  const disposable = isDisposable(fixture);
  if (binding !== undefined || disposable) {
    requireState(authenticatedBinding(binding) && binding.nodeHash === nodeHash && binding.version === version &&
      page === undefined && session === undefined && current === undefined, "Unauthenticated page");
    ({ page, session, current } = binding);
  }
  const host = binding?.host ?? testHost;
  requireState(((simulation === true && fixture?.synthetic === true && !disposable) ||
    (disposable && !simulation && approve === nativeApproval && directory === fixture.directory &&
      nodeHash === fixture.nodeHash)) &&
    version === "0.43.1" && kuboCompatibility(version)?.connectRead === true, "Pinning disabled");
  requireState(/^[a-f0-9]{64}$/.test(nodeHash) && /^[a-f0-9]{64}$/.test(session), "Invalid binding");
  const journal = await openJournal(directory, nodeHash, version, fixture, trustedPrefix, retained);
  const key = pageKey(page);
  const expected = Buffer.from(nodeHash, "hex");
  let pending;

  const message = intent => JSON.stringify([binding ? scope + "-session" : scope, integratedOrigin, host, session, page, intent]);
  const canonical = cid => disposable ? cid === fixture.cid : typeof cid === "string" && cid.length <= 100 && parseRawFeedCid(cid) === cid;
  function checkNode(state) {
    verifyNode(state, expected);
    requireState(state.version === version, "Version changed");
  }
  async function verify(intent, signal, initial) {
    const state = initial ?? await bounded(signal, () => fixture.inspect(intent.cid, signal));
    signal.throwIfAborted();
    checkNode(state);
    requireState(state.pin === "recursive", "Recursive pin unconfirmed");
    if (disposable && tierFor(intent.cid)) {
      const observed = await bounded(signal, () => fixture.readSite(signal));
      requireState(observed.cid === intent.cid && observed.encodedBytes === intent.bytes &&
        observed.blocks === intent.blocks, "Content mismatch");
    } else await stage(fixture.offline(intent.cid, signal, intent.bytes), intent, signal);
    signal.throwIfAborted();
    const final = await bounded(signal, () => fixture.inspect(intent.cid, signal));
    checkNode(final);
    requireState(final.pin === "recursive", "Pin state changed");
    signal.throwIfAborted();
  }
  function challenge(cid, bytes) {
    requireState(!operationActive() && current() === true && canonical(cid) && Number.isSafeInteger(bytes) &&
      bytes > 0 && (bytes <= maxBytes || (disposable &&
        bytes === (cid === importCid ? importProfile : tierFor(cid))?.encodedBytes)), "Unsupported pin request");
    if (disposable) requireState(cid === fixture.cid && bytes === fixture.bytes, "Wrong disposable block");
    const issued = wall();
    requireState(Number.isSafeInteger(issued) && issued >= 0 && Number.isSafeInteger(issued + lifetime), "Invalid clock");
    const intent = Object.freeze({ operation: "pin-recursive", id: randomBytes(32).toString("hex"),
      nodeHash, version, cid, bytes, blocks: disposable ? fixture.count : 1, issued, expires: issued + lifetime,
      ...(disposable ? siteTiming(cid) : {}) });
    pending = { intent, start: clock(), deadline: AbortSignal.timeout(lifetime) };
    return message(intent);
  }
  async function execute(request, cancellation) {
    requireState(!operationActive() && pending && request.origin === integratedOrigin && request.host === host &&
      request.remoteAddress === "127.0.0.1" && proofMatches(key, message(pending.intent), request.proof),
    "Unauthorized pin request");
    const { intent, start, deadline } = pending;
    pending = undefined; // consume before awaiting a native decision
    return coordinate(current, fixture, async revoked => {
      const window = operationWindow({ intent, start, deadline },
        [cancellation, revoked, ...(binding ? [binding.signal] : [])], current, wall, clock);
      const guard = window.guard;
      let signal = window.signal;
      guard();
      const persist = await journal.reserve(intent);
      guard();
      const decision = await bounded(signal, () => disposable
        ? reviewDisposable(fixture, intent, signal) : approve(intent, signal));
      requireState(decision === intent.id, "Native approval denied");
      guard();
      const before = await bounded(signal, () => fixture.inspect(intent.cid, signal));
      checkNode(before);
      guard();
      if (before.pin === "recursive") return "already-pinned";
      requireState(before.pin === "unpinned", "Unexpected pin state");
      const bytes = disposable && tierFor(intent.cid) ? await bounded(signal, () => fixture.prepareSite(signal)) :
        await stage(fixture.retrieve(intent.cid, signal, intent.bytes), intent, signal);
      guard();
      const last = await bounded(signal, () => fixture.inspect(intent.cid, signal));
      checkNode(last);
      requireState(last.pin === "unpinned", "Pin state changed");
      guard();
      const complete = await dispatchReserved({ window, persist, wall,
        commit: (active, check) => {
          signal = active;
          return fixture.commit(intent, bytes, active, check);
        },
        verify: active => verify(intent, active),
        failed(error, phase) {
          if (!disposable) return;
          const elapsed = Math.round(clock() - start);
          const reason = signal.reason?.name === "TimeoutError" || error.message === "Access expired" ? "deadline elapsed" :
            signal.aborted ? "cancelled or revoked" : readbackFailure(error);
          console.log("Unresolved during", phase, elapsed, "ms", reason);
        }
      });
      return complete ? (disposable ? "verified-disposable" : "verified-fixture") : "unresolved";
    });
  }
  function history() {
    return coordinate(current, fixture, async () => {
      const { records } = await journal.scan();
      requireState(current() === true, "Access expired");
      return Array.from(records, ([cid, entry]) => ({ cid, unresolved: entry.unresolved }));
    });
  }
  // Both reads can outlive a concurrent receipt or a damaged checkpoint.
  // scan() authenticates the existing prefix. Also refuse valid appends or
  // changes of resolution until the caller requests a fresh observation.
  async function recheckRecords(records, signal) {
    signal.throwIfAborted();
    requireState(current() === true, "Access expired");
    const latest = (await journal.scan()).records;
    signal.throwIfAborted();
    requireState(current() === true, "Access expired");
    requireStableJournal(records, latest);
    return latest;
  }
  async function reconcile(cid, cancellation = new AbortController().signal) {
    requireState(canonical(cid), "Invalid reconciliation");
    return coordinate(current, fixture, async revoked => {
      const signal = AbortSignal.any([cancellation, revoked, AbortSignal.timeout(lifetime), ...(binding ? [binding.signal] : [])]);
      const { records } = await journal.scan();
      const entry = records.get(cid);
      requireState(entry && current() === true, "Bad recorded intent");
      try {
        signal.throwIfAborted();
        await verify(entry.intent, signal);
        await recheckRecords(records, signal);
        signal.throwIfAborted();
        if (current() !== true) return "unresolved";
      } catch { return "unresolved"; }
      return "observed-only"; // Later presence never establishes attribution.
    });
  }
  // Read-only migration of Verify Pin for the bounded, recorded targets only.
  // Fresh presence cannot turn an incomplete operation into contribution credit.
  async function verifyPin(cid, cancellation = new AbortController().signal) {
    requireState(canonical(cid), "Invalid verification");
    return coordinate(current, fixture, async revoked => {
      const signal = AbortSignal.any([cancellation, revoked, AbortSignal.timeout(lifetime),
        ...(binding ? [binding.signal] : [])]);
      const { records } = await journal.scan();
      const entry = records.get(cid);
      requireState(entry && current() === true, "Unknown operation");
      const state = await bounded(signal, () => fixture.inspect(cid, signal));
      checkNode(state);
      let presence = "unavailable";
      if (state.pin === "unpinned") presence = "unpinned";
      if (state.pin === "recursive") {
        try {
          await verify(entry.intent, signal, state);
          presence = "verified";
        } catch (error) {
          signal.throwIfAborted();
          if (disposable) console.log("Offline recheck unavailable:", readbackFailure(error));
        }
      }
      const latest = await recheckRecords(records, signal);
      signal.throwIfAborted();
      requireState(current() === true, "Access expired");
      const checkedAt = wall();
      const contributions = historicalContributions(latest, state.ID, checkedAt);
      return { presence, checkedAt, unresolved: entry.unresolved, contributions,
        currentContributions: contributionCoverage(contributions, cid, presence) };
    });
  }
  return { challenge, execute, reconcile, verifyPin, history };
}
/* END: Isolated fixed-content qualification path */
