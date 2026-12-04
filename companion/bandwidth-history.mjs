import { isKuboPeerId } from "../js/cid.js";
import { bandwidthBudgetUsage, bandwidthThresholds, isBandwidthBudget, isBandwidthCounter } from "../js/bandwidth-budget.js";

export const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const retention = 32 * day;
export const ranges = Object.freeze({ "5m": 5 * minute, "1h": hour, "24h": day, "7d": 7 * day, "30d": 30 * day });
const graphBins = { "24h": hour, "7d": 6 * hour, "30d": day };
export const defaultSettings = Object.freeze({ enabled: false, budgetEnabled: false, budgetBytes: null, billingDay: 1, alerts: true });
const timestamp = (value) => Number.isSafeInteger(value) && value >= 0 && value < 8e15;
const bucketStart = (time, width) => Math.floor(time / width) * width;

export function validateSettings(settings) {
  if (!settings || ![settings.enabled, settings.budgetEnabled, settings.alerts].every((value) => typeof value === "boolean") ||
      !Number.isInteger(settings.billingDay) || settings.billingDay < 1 || settings.billingDay > 31 ||
      (settings.budgetBytes !== null && !isBandwidthBudget(settings.budgetBytes)) ||
      (settings.budgetEnabled && settings.budgetBytes === null)) throw new Error("Invalid bandwidth settings.");
  const { enabled, budgetEnabled, budgetBytes, billingDay, alerts } = settings;
  return { enabled, budgetEnabled, budgetBytes, billingDay, alerts };
}

export function emptyAccounting() {
  return { version: 1, revision: 0, settings: { ...defaultSettings }, startedAt: null, baseline: null,
    recent: [], hourly: [], alerts: [] };
}

export function billingPeriod(now, billingDay) {
  const year = new Date(now).getUTCFullYear();
  const month = new Date(now).getUTCMonth();
  const start = (offset) => Date.UTC(year, month + offset,
    Math.min(billingDay, new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate()));
  return now < start(0) ? { from: start(-1), to: start(0) } : { from: start(0), to: start(1) };
}

export function validSample(sample) {
  return sample && isKuboPeerId(sample.node) && timestamp(sample.at) && typeof sample.epoch === "number" &&
    Number.isFinite(sample.epoch) && sample.epoch > 0 && sample.epoch * 1000 <= sample.at + 1000 &&
    (sample.readStartedAt === undefined || (timestamp(sample.readStartedAt) && sample.at >= sample.readStartedAt &&
      sample.at - sample.readStartedAt <= 8_000)) &&
    isBandwidthCounter(sample.incoming) && isBandwidthCounter(sample.outgoing);
}

function validHistory(entries, limit, hourly) {
  if (!Array.isArray(entries) || entries.length > limit) return false;
  let previous = 0;
  return entries.every((entry) => {
    if (!entry || !timestamp(entry.from) || !timestamp(entry.to) || entry.from < previous || entry.to <= entry.from ||
        bucketStart(entry.from, day) !== bucketStart(entry.to - 1, day) ||
        !isBandwidthCounter(entry.incoming) || !isBandwidthCounter(entry.outgoing) ||
        !Number.isSafeInteger(entry.covered) || entry.covered <= 0 || entry.covered > entry.to - entry.from ||
        (!hourly && (entry.covered !== entry.to - entry.from || entry.covered > 2 * minute))) return false;
    previous = entry.to;
    return true;
  });
}

export function validateAccounting(state) {
  if (!state || state.version !== 1 || !timestamp(state.revision) ||
      (state.startedAt !== null && !timestamp(state.startedAt)) ||
      (state.baseline !== null && !validSample(state.baseline)) ||
      (state.baseline === null) !== (state.startedAt === null) ||
      (state.baseline && state.startedAt > state.baseline.at) ||
      !validHistory(state.recent, 122, false) || !validHistory(state.hourly, 770, true) ||
      [...state.recent, ...state.hourly].some(({ from, to }) => !state.baseline || from < state.startedAt || to > state.baseline.at) ||
      !Array.isArray(state.alerts) || state.alerts.length > 8 ||
      !state.alerts.every((alert) => timestamp(alert?.from) && bandwidthThresholds.includes(alert.level)) ||
      new Set(state.alerts.map(({ from }) => from)).size !== state.alerts.length) {
    throw new Error("Invalid bandwidth history.");
  }
  validateSettings(state.settings);
  return state;
}

function addCounts(first, second) {
  return { from: first.from, to: second.to, covered: first.covered + second.covered,
    incoming: (BigInt(first.incoming) + BigInt(second.incoming)).toString(),
    outgoing: (BigInt(first.outgoing) + BigInt(second.outgoing)).toString() };
}

export function advanceAccounting(state, sample, { continuous, clockShift = false } = {}) {
  if (!validSample(sample)) return { state, issue: "accounting-unavailable" };
  const prior = state.baseline;
  if (prior && prior.node !== sample.node) return { state, issue: "accounting-node-changed" };
  if (prior && sample.at <= prior.at) return { state, issue: sample.at < prior.at ? "accounting-clock-changed" : null };
  let issue = clockShift ? "accounting-clock-changed" : null;
  let recent = state.recent.filter(({ to }) => to > sample.at - 2 * hour);
  let hourly = state.hourly.filter(({ to }) => to > sample.at - retention);
  if (prior) {
    const elapsed = sample.at - prior.at;
    if (sample.epoch !== prior.epoch || BigInt(sample.incoming) < BigInt(prior.incoming) ||
        BigInt(sample.outgoing) < BigInt(prior.outgoing)) issue = "accounting-counter-reset";
    // The remote counter snapshot can occur anywhere within its RPC request window.
    const readFrom = prior.readStartedAt ?? prior.at;
    if (!issue && continuous && elapsed <= 2 * minute && bucketStart(readFrom, day) === bucketStart(sample.at - 1, day)) {
      const interval = { from: prior.at, to: sample.at, covered: elapsed,
        incoming: (BigInt(sample.incoming) - BigInt(prior.incoming)).toString(),
        outgoing: (BigInt(sample.outgoing) - BigInt(prior.outgoing)).toString() };
      recent = [...recent, interval].slice(-122);
      const last = hourly.at(-1);
      if (last && bucketStart(last.from, hour) === bucketStart(interval.from, hour)) hourly[hourly.length - 1] = addCounts(last, interval);
      else hourly.push(interval);
      hourly = hourly.slice(-770);
    }
  }
  const updated = { ...state, startedAt: state.startedAt ?? sample.at, baseline: sample, recent, hourly };
  return { state: withBudgetAlert(updated, sample.at), issue };
}

function summarize(entries, from, to) {
  let incoming = 0n;
  let outgoing = 0n;
  let covered = 0;
  for (const entry of entries) {
    if (entry.from < from || entry.to > to) continue;
    incoming += BigInt(entry.incoming);
    outgoing += BigInt(entry.outgoing);
    covered += entry.covered;
  }
  return { from, to, covered, incoming: covered ? incoming.toString() : null,
    outgoing: covered ? outgoing.toString() : null, combined: covered ? (incoming + outgoing).toString() : null,
    coverage: !covered ? "unknown" : covered === to - from ? "complete" : "partial" };
}

export function withBudgetAlert(state, now) {
  const { budgetEnabled, budgetBytes, billingDay, alerts } = state.settings;
  if (!budgetEnabled || !alerts || !state.baseline) return state;
  const period = billingPeriod(now, billingDay);
  const { combined } = summarize(state.hourly, period.from, Math.min(now, period.to));
  const level = bandwidthBudgetUsage(combined, budgetBytes)?.threshold;
  const previous = state.alerts.find(({ from }) => from === period.from);
  if (!level || (previous && previous.level >= level)) return state;
  const updated = state.alerts.filter(({ from }) => from !== period.from && from > now - 70 * day);
  return { ...state, alerts: [...updated, { from: period.from, level }].slice(-8) };
}

export function accountingView(state, range, now, issue) {
  const { baseline, settings } = state;
  const asOf = Math.min(baseline?.at ?? now, now);
  const today = bucketStart(now, day);
  const period = billingPeriod(now, settings.billingDay);
  const from = asOf - ranges[range];
  const width = graphBins[range];
  const recordedThreshold = state.alerts.find(({ from }) => from === period.from)?.level ?? null;
  const billing = summarize(state.hourly, period.from, Math.max(period.from, asOf));
  // Keep the period high-water mark for deduplication, but display only thresholds supported by the current budget.
  const currentThreshold = bandwidthBudgetUsage(billing.combined, settings.budgetBytes)?.threshold;
  const threshold = settings.budgetEnabled && settings.alerts && recordedThreshold && currentThreshold
    ? Math.min(recordedThreshold, currentThreshold) : null;
  const history = (width ? state.hourly : state.recent).filter((entry) => entry.from >= from && entry.to <= asOf);
  const points = [];
  for (const entry of history) {
    const previous = points.at(-1);
    if (width && previous && bucketStart(previous.from, width) === bucketStart(entry.from, width)) {
      points[points.length - 1] = addCounts(previous, entry);
    } else points.push(entry);
  }
  return { settings, startedAt: state.startedAt, sampledAt: baseline?.at ?? null,
    nodeId: baseline?.node ?? null, issue,
    state: issue ? (baseline ? "stale" : "unavailable") : !settings.enabled ? "paused" :
      !baseline ? "loading" : baseline.at > now || now - baseline.at > 2 * minute ? "stale" : "measured",
    daily: summarize(state.hourly, today, Math.max(today, asOf)),
    billing: { ...billing, endsAt: period.to, recordedThreshold, threshold },
    history: { ...summarize(history, from, asOf), points } };
}
