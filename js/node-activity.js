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

// Reuse the same precision, unavailable state and target handling for manual snapshots.
function updateRatio(name, part, total, stale) {
  const ring = document.getElementById(`node-${name}-ring`);
  const label = document.getElementById(`node-${name}-share`);
  const ratio = part != null && total != null && total > 0n ? Number((part * 1000n + total / 2n) / total) / 10 : null;
  // Preserve the direction of a near-boundary reading after rounding.
  let formatted = ratio;
  if (ratio === 0 && part > 0n) formatted = "<0.1";
  if (ratio === 100 && part !== total) formatted = part > total ? ">100" : "<100";
  label.textContent = ratio === null ? "—" : `${formatted}%`;
  // Keep the underlying fraction independent of the rounded display text.
  const percent = ratio === null ? 0 : Math.min(Number(part) / Number(total) * 100, 100);
  ring.style.setProperty("--ratio", percent + "%");
  ring.dataset.state = ratio === null ? "unknown" : part > total ? "exceeded" : stale ? "stale" : "measured";
  const description = name === "repository" ? "Of the configured target" : "Of measured IPFS traffic";
  document.getElementById(`node-${name}-share-note`).textContent = stale ? `${description} · historical` : description;
}

// Reuse the terminal dashboard layout without mounting either polling controller.
let personalAccess = () => null;

// Display only. Re-read both issuers because checking freshness can itself revoke a session.
export function dashboardAccess(local, wallet) {
  const lease = local();
  if (typeof lease !== "string" || !lease) return false;
  const proof = wallet();
  return !!proof && typeof proof === "object" && local() === lease && wallet() === proof;
}

export function canReadDashboard(local) { return dashboardAccess(local, personalAccess); }

export function prepareReadOnlyDashboard(access) {
  personalAccess = () => access.current();
  const field = id => document.getElementById(id);
  field("node-activity-intro").textContent = "These readings cover your whole IPFS node. The storage target is separate from your contribution plan and free disk space.";
  const publicSite = document.documentElement.dataset.localPinInterface === "guest";
  field("node-activity-status").textContent = publicSite ?
    "Local activity readings are unavailable on this site." :
    "Open PinHive from PinHive Connect and approve a local tab for readings.";
  // Peers, object scans, disk capacity and uptime are outside the read-only grant.
  for (const [slot, name, label] of [
    ["peers", "recursive", "Recursive pin records"], ["objects", "direct", "Direct pin records"],
    ["free", "unique-recursive", "Unique recursive roots"], ["uptime", "unique-direct", "Unique direct roots"],
    ["target", "target", "IPFS storage target"],
    ["total-in", "total-in", "Received (sample)"], ["total-out", "total-out", "Sent (sample)"],
    ["rate-in", "rate-in", "Average incoming"], ["rate-out", "rate-out", "Average outgoing"]
  ]) {
    const cell = field("node-" + slot);
    cell.id = "node-" + name;
    cell.previousElementSibling.textContent = label;
  }
  for (const id of ["node-live-history", "count-node-objects", "node-scan-help"]) field(id).hidden = true;
  const protection = field("resource-protection");
  for (const child of protection.children) child.hidden = !child.matches("summary, p:first-of-type, #bandwidth-account-status");
  field("accounting-intro").textContent = publicSite ?
    "This site cannot measure your IPFS traffic." : "Each sample includes other IPFS traffic. It cannot tell you how much data PinHive alone used.";
  field("bandwidth-account-status").textContent = "Monthly totals, alerts and live history are unavailable here.";
}

// Called only by the authenticated local page. No timers, RPCs or persistence here.
export function renderNodeSnapshot(metadata, sample, historical, historicalSample) {
  function show(key, value, format, aged = historical) {
    const cell = document.getElementById("node-" + key);
    cell.textContent = value == null ? "—" : format(value);
    cell.dataset.state = value == null ? "unknown" : aged ? "stale" : "measured";
  }
  for (const type of ["recursive", "direct"]) {
    show(type, metadata?.[type].records, numberFormat.format);
    show("unique-" + type, metadata?.[type].count, numberFormat.format);
  }
  const repo = metadata?.repository;
  show("bytes", repo?.bytes, formatStorageSize);
  show("target", repo?.target, formatStorageSize);
  updateRatio("repository", repo && BigInt(repo.bytes), repo && BigInt(repo.target), Boolean(repo && historical));
  const traffic = value => formatStorageSize(value, { useKilobytes: true });
  for (const [key, amount] of [["in", sample?.incoming], ["out", sample?.outgoing]]) {
    show("total-" + key, amount, traffic, historicalSample);
    show("rate-" + key, sample && amount * 1000 / sample.intervalMs, formatBandwidthRate, historicalSample);
  }
  updateRatio("bandwidth", sample && BigInt(sample.incoming), sample && BigInt(sample.incoming + sample.outgoing),
    Boolean(sample && historicalSample));
}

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
    else if (hasMeasurements) message = "";
    if (status.textContent !== message) status.textContent = message;
    status.hidden = !message;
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
  // Do not carry private chart data into another wallet session.
  document.addEventListener("pinhive:access-change", () => {
    if (active) return;
    pending?.controller.abort();
    metrics.clear();
    failedMeasurements.clear();
    history = [];
    repositoryAttempt = countedAt = -Infinity;
    lastOutcome = undefined;
    gap = true;
    render();
  });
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
