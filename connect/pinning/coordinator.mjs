import { randomBytes } from "node:crypto";
import { siteTiming } from "./limits.mjs";
import { reviewedIntent } from "./records.mjs";
import { checkStagedCar, dispatchStagedCar } from "./car.mjs";

export const lifetime = 30_000;

// Transition only after the exclusive slot is durable. Replace the approval
// timeout alone. The original cancellation and binding signals stay attached.
export function operationWindow({ intent, start, deadline }, controls, current, wall, clock) {
  let signal = AbortSignal.any([...controls, deadline]);
  let since = intent.issued, tick = start, duration = lifetime, executionStarted;
  const guard = () => {
    signal.throwIfAborted();
    const time = wall(), elapsed = clock() - tick;
    requireState(current() === true && time >= since && time - since < duration &&
      elapsed >= 0 && elapsed < duration, "Access expired");
    return time;
  };
  return {
    guard,
    get signal() { return signal; },
    get executionStarted() { return executionStarted; },
    begin() {
      const time = guard();
      if (intent.executionMs === undefined) return signal;
      const timing = siteTiming(intent.cid);
      requireState(timing && executionStarted === undefined && intent.executionMs === timing.executionMs &&
        intent.importMs === timing.importMs && time < intent.expires, "Invalid execution window");
      executionStarted = since = time;
      tick = clock();
      duration = timing.executionMs;
      signal = AbortSignal.any([...controls, AbortSignal.timeout(duration)]);
      guard();
      return signal;
    }
  };
}
// One coordinator across page sessions and restart probes in this worker.
let active = false;
// Challenge creation must respect the same lease as dispatch and observation.
export function operationActive() { return active; }
export async function coordinate(current, fixture, action) {
  requireState(!active && current() === true, "Operation unavailable");
  active = true;
  const revoked = new AbortController();
  const timer = setInterval(() => {
    try { if (current() === true) return; } catch {}
    revoked.abort();
  }, 100);
  try { return await action(revoked.signal); }
  finally {
    clearInterval(timer);
    // An abort can settle a caller before the socket's close event. Hold the
    // coordinator until the transport has charged that final exchange.
    try { await fixture.drained?.(); }
    finally { active = false; }
  }
}

// The isolated driver places the retained observer under the same lease.
// Keep it until that worker has exited even if its caller disconnects.
export function coordinateObservation(current, observe) {
  return coordinate(current, {}, async signal => {
    const result = await observe(signal);
    signal.throwIfAborted();
    requireState(current() === true, "Access expired");
    return result;
  });
}

function requireState(condition, message) {
  if (!condition) throw Error(message);
}

// Stop waiting even if a test double ignores cancellation. This cannot undo
// dispatch, so an interrupted commit retains its exclusive unresolved slot.
export async function bounded(signal, start) {
  signal.throwIfAborted();
  const stopped = Promise.withResolvers();
  const abort = () => stopped.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try { return await Promise.race([stopped.promise, Promise.resolve().then(() => {
    signal.throwIfAborted();
    return start();
  })]); }
  finally { signal.removeEventListener("abort", abort); }
}
// Cross the irreversible boundary only after the exclusive intent is durable.
// A lost acknowledgment or receipt must never cause automatic redispatch.
export async function dispatchReserved({ window, persist, commit, verify, wall, failed }) {
  const { guard } = window;
  guard();
  const finish = await persist(guard);
  let phase = "dispatch";
  try {
    const active = window.begin();
    await bounded(active, () => commit(active, guard));
    phase = "preservation verification";
    guard();
    await verify(active);
    phase = "receipt confirmation";
    guard();
    await finish(wall(), window.executionStarted);
    return true;
  } catch (error) {
    failed?.(error, phase);
    return false;
  }
}

// Only a host with a retained journal and independently supplied writer
// can reach this path. The fixture and disposable adapters remain separate.
export function preserveReviewed({ plan, staged, nodeHash, fingerprint, journal, writer, current, signal,
  authorize, verify, wall = Date.now, clock = () => performance.now() }) {
  requireState(plan.status === "reviewed-only" && plan.inventory === "not-listed" &&
    plan.passes === 2 &&
    plan.writeAuthorized === false && journal.retained === true &&
    journal.nodeHash === nodeHash && journal.version === "0.43.1" &&
    typeof writer.drained === "function" && typeof writer.commit === "function", "Preservation unavailable");
  const carDigest = checkStagedCar(staged, plan.summary);
  const intent = reviewedIntent({ scope: "reviewed-car-v1", id: randomBytes(32).toString("hex"),
    cid: plan.summary.cid, bytes: plan.verifiedBytes, blocks: plan.summary.blocks, issued: wall(), carDigest, fingerprint },
    nodeHash, journal.version);
  const start = clock(), deadline = AbortSignal.timeout(lifetime);
  return coordinate(current, writer, async revoked => {
    const window = operationWindow({ intent, start, deadline }, [signal, revoked], current, wall, clock);
    const guard = window.guard;
    guard();
    const persist = await journal.reserve(intent);
    guard();
    await authorize(intent, window.signal);
    const complete = await dispatchReserved({ window, persist, wall,
      commit: (active, check) => {
        check();
        return dispatchStagedCar(staged, plan.summary, bytes => writer.commit(intent, active, check, bytes));
      },
      verify: active => verify(intent, active) });
    return complete ? "verified-recursive" : "unresolved";
  });
}
