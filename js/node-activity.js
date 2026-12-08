import { reportServiceState } from "./logger.js";
import { formatBandwidthRate } from "./bandwidth-format.js";
import { formatStorageSize } from "./storage-size.js";

const SAMPLE_INTERVAL_MS = 15_000;
const REPOSITORY_INTERVAL_MS = 60_000;
const OBJECT_INTERVAL_MS = 30_000;
const HISTORY_SPAN_MS = 10 * 60_000;
const HISTORY_LIMIT = 40;
const numberFormat = new Intl.NumberFormat();
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const size = (value) => typeof value === "string" && /^(0|[1-9]\d{0,19})$/.test(value) && BigInt(value) <= 2n ** 64n - 1n ? value : null;
const peerCount = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
const transferRate = (value) => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

/* START: Measured traffic history */
function validBandwidth(sample) {
  return Boolean(size(sample?.totalIn) && size(sample?.totalOut) && transferRate(sample.rateIn) &&
    transferRate(sample.rateOut) && Number.isSafeInteger(sample.sampledAt) && sample.sampledAt > 0 && sample.sampledAt <= 8.64e15);
}

export function appendBandwidthSample(history, sample, gap = false) {
  if (!validBandwidth(sample)) return history;
  const prior = history.at(-1);
  if (prior && sample.sampledAt <= prior.sampledAt) return history;
  const reset = prior && (BigInt(sample.totalIn) < BigInt(prior.totalIn) || BigInt(sample.totalOut) < BigInt(prior.totalOut));
  const breakBefore = !prior || gap || reset || sample.sampledAt - prior.sampledAt > 2 * SAMPLE_INTERVAL_MS;
  return [...history.filter(({ sampledAt }) => sampledAt >= sample.sampledAt - HISTORY_SPAN_MS),
    { ...sample, breakBefore }].slice(-HISTORY_LIMIT);
}

export function activityHistoryPaths(history, now = Date.now()) {
  const samples = history.filter(({ sampledAt }) => sampledAt >= now - HISTORY_SPAN_MS);
  const ceiling = Math.max(1000, ...samples.flatMap(({ rateIn, rateOut }) => [rateIn, rateOut]));
  const path = (field) => samples.map((sample, index) => {
    const x = (995 - 990 * Math.max(0, now - sample.sampledAt) / HISTORY_SPAN_MS).toFixed(2);
    const y = (169 - 163 * sample[field] / ceiling).toFixed(2);
    const point = `${x} ${y}`;
    return index === 0 || sample.breakBefore ? `M${point} L${point}` : `L${point}`;
  }).join(" ");
  return { incoming: path("rateIn"), outgoing: path("rateOut"), ceiling, count: samples.length };
}

/* END: Measured traffic history */

/* START: Storage workspace activity disclosure */
export function initializeNodeActivity(companion) {
  const get = (id) => document.getElementById(id);
  const panel = get("node-activity");
  const status = get("node-activity-status");
  const countObjects = get("count-node-objects");
  const readings = [
    ["peers", numberFormat.format], ["objects", (value) => numberFormat.format(BigInt(value))],
    ["bytes", formatStorageSize], ["target", formatStorageSize],
    ["total-in", (value) => formatStorageSize(value, { useKilobytes: true })],
    ["total-out", (value) => formatStorageSize(value, { useKilobytes: true })],
    ["rate-in", formatBandwidthRate], ["rate-out", formatBandwidthRate]
  ].map(([key, format]) => {
    const value = document.createElement("span");
    const qualifier = document.createElement("small");
    const cell = get(`node-${key}`);
    cell.replaceChildren(value, qualifier);
    return { key, format, cell, value, qualifier };
  });
  const plot = get("node-history-plot");
  const metrics = new Map();
  const failedMeasurements = new Set();
  let active = false;
  let node;
  let historyNode;
  let pending;
  let timer;
  let history = [];
  let gap = true;
  let waitUntil = 0;
  let repositoryAttempt = -Infinity;
  let countedAt = -Infinity;
  let lastOutcome;

  function monitoring() {
    return active && panel.open && !document.hidden && node && companion.supportsNodeActivity;
  }

  function remember(key, value, now) {
    const previous = metrics.get(key);
    if (value !== null) {
      failedMeasurements.delete(key);
      metrics.set(key, { value, now });
    } else {
      failedMeasurements.add(key);
      metrics.set(key, { value: previous?.value ?? null, stale: previous?.value != null, now: previous?.now });
    }
  }

  function isStale(key, reading, now) {
    const repository = ["bytes", "target", "objects"].includes(key);
    return reading?.value != null && (reading.stale || now - reading.now > (repository ? 90_000 : 35_000));
  }

  function updateRatio(name, part, total, stale) {
    const ring = get(`node-${name}-ring`);
    const label = get(`node-${name}-share`);
    const ratio = part != null && total != null && total > 0n ? Number((part * 1000n + total / 2n) / total) / 10 : null;
    const formatted = ratio !== null && ratio < 0.1 && part > 0n ? "<0.1" : ratio;
    label.textContent = ratio === null ? "—" : `${formatted}%`;
    ring.style.setProperty("--ratio", `${Math.min(ratio ?? 0, 100)}%`);
    ring.dataset.state = ratio === null ? "unknown" : stale ? "stale" : ratio > 100 ? "exceeded" : "measured";
    const description = name === "repository" ? "Of the configured target" : "Of measured IPFS traffic";
    get(`node-${name}-share-note`).textContent = stale ? `${description} · stale` : description;
  }

  function render() {
    const now = Date.now();
    const hasMeasurements = [...metrics.values()].some(({ value }) => value != null);
    for (const { key, format, cell, value, qualifier } of readings) {
      const reading = metrics.get(key);
      value.textContent = reading?.value != null ? format(reading.value) : reading ? "Unavailable" : "—";
      const stale = isStale(key, reading, now);
      qualifier.textContent = stale ? "Stale" : "";
      cell.dataset.state = reading?.value != null ? (stale ? "stale" : "measured") : reading ? "unavailable" : "unknown";
    }
    let message = "Waiting for the first reading.";
    if (!node) message = hasMeasurements ? "IPFS Desktop disconnected. Showing stale readings." : "Connect IPFS Desktop to measure activity.";
    else if (!companion.supportsNodeActivity) message = "Restart PinHive’s connection service to enable activity.";
    else if (pending && (!hasMeasurements || pending.full)) message = "Measuring node activity…";
    else if (lastOutcome === "activity-unavailable") message = "Node activity is unavailable.";
    else if (lastOutcome === "activity-stale") message = "Some readings are stale or unavailable.";
    else if (hasMeasurements) message = "Showing the latest node readings.";
    if (status.textContent !== message) status.textContent = message;
    status.dataset.state = lastOutcome === "activity-unavailable" || lastOutcome === "activity-disconnected" ? "unavailable" : "";
    countObjects.disabled = !monitoring() || Boolean(pending) || performance.now() - countedAt < OBJECT_INTERVAL_MS;

    const quantity = (key) => metrics.get(key)?.value == null ? null : BigInt(metrics.get(key).value);
    const stale = (...keys) => keys.some((key) => isStale(key, metrics.get(key), now));
    const incoming = quantity("total-in");
    const outgoing = quantity("total-out");
    updateRatio("repository", quantity("bytes"), quantity("target"), stale("bytes", "target"));
    updateRatio("bandwidth", incoming, incoming === null || outgoing === null ? null : incoming + outgoing, stale("total-in", "total-out"));
    const plotted = activityHistoryPaths(history, now);
    get("node-history-in").setAttribute("d", plotted.incoming);
    get("node-history-out").setAttribute("d", plotted.outgoing);
    get("node-rate-scale").textContent = plotted.count ? formatBandwidthRate(plotted.ceiling) : "—";
    const graphStale = stale("rate-in", "rate-out");
    const historyTime = plotted.count ? `${graphStale ? "Stale · " : ""}${timeFormat.format(history.at(-1).sampledAt)}` : "No samples in this window";
    get("node-history-updated").textContent = plotted.count ? `Latest · ${historyTime}` : historyTime;
    plot.setAttribute("aria-label", plotted.count
      ? `Bandwidth history with ${plotted.count} measured samples. Latest sample: ${historyTime}.`
      : "Bandwidth history. No samples in this window.");
  }

  function reportOutcome(code) {
    lastOutcome = code;
    reportServiceState("node-activity", "measure-activity", code, code === "available" ? "information" : "warning");
  }

  function markStale() {
    gap = true;
    for (const reading of metrics.values()) reading.stale = true;
  }

  async function measure(full = false) {
    if (!monitoring() || pending) return;
    clearTimeout(timer);
    timer = undefined;
    const controller = new AbortController();
    const requestNode = node;
    const started = performance.now();
    const repository = full ? "full" : started - repositoryAttempt >= REPOSITORY_INTERVAL_MS ? "size" : null;
    if (full) countedAt = started;
    pending = { controller, full };
    waitUntil = started + 3_000;
    render();
    try {
      const result = await companion.nodeActivity(repository, controller.signal);
      if (controller.signal.aborted || requestNode !== node || !monitoring()) return;
      if (!result || result.state || result.nodeId !== requestNode) throw new Error("Unavailable node activity");
      const now = Date.now();
      const candidate = result.bandwidth?.sampledAt <= now + 1000 ? result.bandwidth : null;
      const updated = appendBandwidthSample(history, candidate, gap);
      const bandwidth = updated === history ? null : result.bandwidth;
      history = updated;
      gap = !bandwidth;
      const peers = peerCount(result.peers);
      remember("peers", peers, now);
      remember("total-in", bandwidth?.totalIn ?? null, now);
      remember("total-out", bandwidth?.totalOut ?? null, now);
      remember("rate-in", bandwidth?.rateIn ?? null, now);
      remember("rate-out", bandwidth?.rateOut ?? null, now);
      const bytes = size(result.repository?.bytes);
      const target = size(result.repository?.limit);
      const objects = size(result.repository?.objects);
      if (repository) {
        repositoryAttempt = started;
        remember("bytes", bytes, now);
        remember("target", target, now);
      }
      if (full) remember("objects", objects, now);
      const received = peers !== null || bandwidth || (repository && (bytes !== null || target !== null));
      reportOutcome(failedMeasurements.size === 0 ? "available" : received ? "activity-stale" : "activity-unavailable");
    } catch {
      if (!controller.signal.aborted && requestNode === node && monitoring()) {
        markStale();
        for (const key of ["peers", "total-in", "total-out", "rate-in", "rate-out"]) remember(key, null);
        if (repository) for (const key of ["bytes", "target"]) remember(key, null);
        if (full) remember("objects", null);
        reportOutcome("activity-unavailable");
      }
    } finally {
      pending = undefined;
      if (monitoring()) {
        const delay = controller.signal.aborted ? Math.max(0, waitUntil - performance.now()) : SAMPLE_INTERVAL_MS;
        timer = setTimeout(() => void measure(), delay);
      }
      render();
    }
  }

  function synchronize() {
    if (!monitoring()) {
      clearTimeout(timer);
      timer = undefined;
      pending?.controller.abort();
      markStale();
    } else if (!pending && timer === undefined) {
      timer = setTimeout(() => void measure(), Math.max(0, waitUntil - performance.now()));
    }
    render();
  }

  panel.addEventListener("toggle", synchronize);
  document.addEventListener("visibilitychange", synchronize);
  countObjects.addEventListener("click", () => void measure(true));
  render();
  return {
    setActive(value) {
      active = value;
      synchronize();
    },
    setNode(value) {
      if (node && !value && panel.open && active) reportOutcome("activity-disconnected");
      if (value && value !== historyNode) {
        metrics.clear();
        failedMeasurements.clear();
        history = [];
        repositoryAttempt = countedAt = -Infinity;
        lastOutcome = undefined;
        historyNode = value;
      }
      if (node !== value) pending?.controller.abort();
      node = value;
      synchronize();
    },
    capabilityChanged: synchronize
  };
}
/* END: Storage workspace activity disclosure */
