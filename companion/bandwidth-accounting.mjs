import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import {
  accountingView, advanceAccounting, emptyAccounting, minute, validateAccounting, validateSettings, withBudgetAlert
} from "./bandwidth-history.mjs";

const limit = 256 * 1024;

/* START: Private, bounded accounting storage */
async function readState(path) {
  let file;
  try {
    file = await open(path, "r");
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) throw new Error("Invalid history file.");
    const buffer = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error("Unstable history file.");
    return { state: validateAccounting(JSON.parse(buffer.subarray(0, offset))) };
  } catch (error) {
    return { problem: error.code === "ENOENT" ? "missing" : "invalid" };
  } finally {
    await file?.close();
  }
}

export async function loadBandwidthFile(path) {
  const current = await readState(path);
  if (current.state) return current;
  const backup = await readState(`${path}.backup`);
  if (backup.state) return { state: backup.state, recovered: true };
  if (current.problem === "missing" && backup.problem === "missing") return { state: emptyAccounting() };
  return { problem: "accounting-persistence-failed" };
}

async function atomicReplace(path, state) {
  const data = JSON.stringify(state);
  if (Buffer.byteLength(data) > limit) throw new Error("Bandwidth history is over its storage limit.");
  // The caller holds the ledger lock, including for the backup's temporary file.
  const temporary = `${path}.tmp`;
  let file;
  try {
    await rm(temporary, { force: true });
    file = await open(temporary, "wx", 0o600);
    await file.writeFile(data);
    await file.sync();
    await file.close();
    file = null;
    await rename(temporary, path);
  } finally {
    await file?.close().catch(() => {});
    await rm(temporary, { force: true }).catch(() => {});
  }
}

async function writeState(path, previous, next) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const lockPath = `${path}.lock`;
  const lock = await open(lockPath, "wx", 0o600);
  try {
    const current = await loadBandwidthFile(path);
    if (!current.state || current.state.revision !== previous.revision) throw new Error("Bandwidth history changed in another process.");
    if (current.state.revision > 0 && !current.recovered) await atomicReplace(`${path}.backup`, current.state);
    await atomicReplace(path, validateAccounting({ ...next, revision: previous.revision + 1 }));
  } finally {
    await lock.close().catch(() => {});
    await rm(lockPath, { force: true }).catch(() => {});
  }
  return { ...next, revision: previous.revision + 1 };
}
/* END: Private, bounded accounting storage */

/* START: One background sampler independent of browser polling */
export async function createBandwidthAccounting({
  path, readSample, now = Date.now, monotonic = () => performance.now(), interval = minute
}) {
  const loaded = await loadBandwidthFile(path);
  let state = loaded.state;
  let issue = loaded.problem ?? (loaded.recovered ? "accounting-backup-recovered" : null);
  let lastObservation;
  let timer;
  let checking;
  let generation = 0;
  let running = false;
  let offlineAttempts = 0;
  let events = issue ? [{ code: issue, at: now() }] : [];
  let mutations = Promise.resolve();

  function setIssue(next) {
    if (next && next !== issue) events = [...events, { code: next, at: now() }].slice(-16);
    if (!next && issue) events = [...events, { code: "service-recovered", at: now() }].slice(-16);
    issue = next;
  }

  function serialize(operation) {
    const result = mutations.then(operation);
    mutations = result.catch(() => {});
    return result;
  }

  function schedule(delay = interval) {
    clearTimeout(timer);
    if (!running || !state?.settings.enabled || checking) return;
    timer = setTimeout(() => void sample(), delay);
    timer.unref();
  }

  async function sample() {
    if (!running || !state?.settings.enabled || checking) return;
    const controller = new AbortController();
    checking = controller;
    const epoch = generation;
    try {
      const readings = await readSample(controller.signal);
      const captured = now();
      const at = readings?.at ?? captured;
      const lag = captured - at;
      const elapsed = monotonic() - lag;
      await serialize(async () => {
        if (controller.signal.aborted || epoch !== generation || !state.settings.enabled) return;
        if (!Number.isFinite(lag) || lag < 0 || lag > 8_000) {
          setIssue("accounting-clock-changed");
          lastObservation = undefined;
          return;
        }
        const clockShift = Boolean(lastObservation &&
          Math.abs((at - lastObservation.at) - (elapsed - lastObservation.elapsed)) > 2_000);
        const result = advanceAccounting(state, { ...readings, at }, { continuous: Boolean(lastObservation), clockShift });
        if (result.state !== state) {
          try { state = await writeState(path, state, result.state); }
          catch {
            setIssue("accounting-persistence-failed");
            lastObservation = undefined;
            return;
          }
        }
        setIssue(result.issue);
        lastObservation = result.state.baseline?.at === at ? { at, elapsed } : undefined;
      });
    } catch {
      if (!controller.signal.aborted) {
        lastObservation = undefined;
        setIssue("accounting-unavailable");
      }
    } finally {
      checking = undefined;
      offlineAttempts = epoch === generation && issue === "accounting-unavailable" ? Math.min(offlineAttempts + 1, 4) : 0;
      const delay = interval * Math.min(5, 2 ** Math.max(0, offlineAttempts - 1));
      schedule(epoch === generation ? delay : 0);
    }
  }

  return {
    start() { running = true; schedule(0); },
    async stop() {
      running = false;
      clearTimeout(timer);
      checking?.abort();
      await mutations;
    },
    async save(settings) {
      const proposed = validateSettings(settings);
      return serialize(async () => {
        if (!state) throw new Error("Saved accounting history requires recovery.");
        const changed = state.settings.enabled !== proposed.enabled;
        try { state = await writeState(path, state, withBudgetAlert({ ...state, settings: proposed }, now())); }
        catch (error) { setIssue("accounting-persistence-failed"); throw error; }
        if (changed) {
          generation++;
          offlineAttempts = 0;
          lastObservation = undefined;
          checking?.abort();
          schedule(0);
        }
      });
    },
    view(range) {
      const result = state ? accountingView(state, range, now(), issue) : { state: "unavailable", issue, settings: null };
      return { ...result, events };
    }
  };
}
/* END: One background sampler independent of browser polling */
