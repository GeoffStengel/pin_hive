import { reportDiagnostic, reportServiceState } from "./logger.js";
import {
  bandwidthBudgetUsage, bandwidthThresholds, budgetBytesFromGigabytes, budgetGigabytesFromBytes, estimateBillingTraffic,
  isBandwidthBudget, isBandwidthCounter
} from "./bandwidth-budget.js";
import { formatBandwidthRate } from "./bandwidth-format.js";
import { formatStorageSize } from "./storage-size.js";
import { showMessage } from "./ui.js";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const observationFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const graphTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const graphDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const date = (value) => Number.isSafeInteger(value) && value >= 0 && value < 8e15;
const size = (value) => isBandwidthCounter(value) ? formatStorageSize(BigInt(value), { useKilobytes: true }) : "—";
const issues = {
  "accounting-counter-reset": "A daemon restart or counter reset left a gap.",
  "accounting-clock-changed": "A clock change left a gap.",
  "accounting-node-changed": "The history belongs to a different IPFS node.",
  "accounting-persistence-failed": "The accounting file could not be saved or recovered.",
  "accounting-backup-recovered": "Accounting loaded the last valid backup.",
  "accounting-unavailable": "Bandwidth measurement is unavailable."
};

function supportedThreshold(usage, reported) {
  // A browser can run this version while the previously started companion still reports a historic threshold.
  return usage?.threshold && bandwidthThresholds.includes(reported) ? Math.min(usage.threshold, reported) : null;
}

// Draw complete spans as segments and partial aggregates as isolated measurements.
export function accountingHistoryPlot(history) {
  const blank = { ceiling: 0, incoming: "", outgoing: "" };
  if (!date(history?.from) || !date(history?.to) || history.to <= history.from ||
      !Array.isArray(history.points) || history.points.length > 122) return blank;
  const points = history.points.filter((point) => date(point?.from) && date(point?.to) &&
    point.from >= history.from && point.to <= history.to && point.to > point.from &&
    Number.isSafeInteger(point.covered) && point.covered > 0 && point.covered <= point.to - point.from &&
    isBandwidthCounter(point.incoming) && isBandwidthCounter(point.outgoing));
  if (!points.length) return blank;
  const ceiling = Math.max(1, ...points.flatMap((point) =>
    [Number(point.incoming) / point.covered, Number(point.outgoing) / point.covered]));
  const x = (value) => (5 + 990 * (value - history.from) / (history.to - history.from)).toFixed(2);
  const path = (field) => points.map((point) => {
    const y = (169 - 163 * Number(point[field]) / point.covered / ceiling).toFixed(2);
    const start = point.covered === point.to - point.from ? point.from : point.to;
    return `M${x(start)} ${y} L${x(point.to)} ${y}`;
  }).join(" ");
  return { ceiling, incoming: path("incoming"), outgoing: path("outgoing") };
}

function coverageLabel(period) {
  if (!period?.covered) return "No measured intervals";
  if (period.coverage === "complete") return "Complete coverage";
  const percent = Math.min(99, Math.floor(100 * period.covered / (period.to - period.from)));
  return `Partial coverage · ${percent > 0 ? percent : "<1"}% measured`;
}

function averageRate(bytes, covered) {
  if (!isBandwidthCounter(bytes) || !(covered > 0)) return "—";
  return formatBandwidthRate(Number(bytes) * 1000 / covered);
}

export function initializeBandwidthDashboard(companion, access) {
  const get = (id) => document.getElementById(id);
  const panel = get("node-activity");
  const protection = get("resource-protection");
  const range = get("bandwidth-range");
  const form = get("bandwidth-settings");
  const inputs = {
    enabled: get("bandwidth-enabled"), budgetEnabled: get("bandwidth-budget-enabled"),
    budgetBytes: get("bandwidth-budget-amount"), billingDay: get("bandwidth-billing-day"), alerts: get("bandwidth-alerts")
  };
  for (let day = 1; day <= 31; day++) inputs.billingDay.add(new Option(day, day));
  let active = false;
  let view;
  let historyRange;
  let pending;
  let timer;
  let dirty = false;
  let saving = false;
  let failed = false;
  let checkedOnce = false;
  const alertsSeen = new Map();
  const eventsSeen = new Set();

  function visible() {
    return active && (protection.open && get("contributor-tools").open ||
      panel.open && access.current() && range.value !== "live") &&
      !document.hidden && companion.canReadBandwidthAccounting;
  }

  function render() {
    const paired = companion.canReadBandwidthAccounting;
    const supported = companion.supportsBandwidthAccounting;
    const selection = range.value;
    get("bandwidth-range-field").hidden = !supported;
    get("node-live-history").hidden = !get("bandwidth-range-field").hidden && selection !== "live";
    get("accounting-history").hidden = !get("node-live-history").hidden;
    const history = paired && access.current() && historyRange === selection ? view?.history : null;
    const plot = accountingHistoryPlot(history);
    get("accounting-plot-in").setAttribute("d", plot.incoming);
    get("accounting-plot-out").setAttribute("d", plot.outgoing);
    get("accounting-scale").textContent = plot.ceiling ? formatBandwidthRate(plot.ceiling * 1000) : "—";
    const graphLabel = ["5m", "1h"].includes(selection) ? graphTime : graphDate;
    for (const edge of ["from", "to"]) get(`accounting-graph-${edge}`).textContent = date(history?.[edge])
      ? graphLabel.format(history[edge]) : "—";
    get("accounting-plot").setAttribute("aria-label", plot.ceiling
      ? `Measured average transfer rates from ${observationFormat.format(history.from)} to ${observationFormat.format(history.to)} UTC`
      : "Measured average transfer rates. No samples in this window.");
    for (const field of ["incoming", "outgoing", "combined"]) get(`accounting-${field}`).textContent = size(history?.[field]);
    get("accounting-average").textContent = averageRate(history?.combined, history?.covered);
    get("accounting-average-parts").textContent = history?.covered > 0
      ? `${averageRate(history.incoming, history.covered)} in · ${averageRate(history.outgoing, history.covered)} out` : "";
    const nodeStopped = view?.nodeId && !companion.activityNode;
    const state = failed ? (view?.sampledAt ? "stale" : "unavailable") :
      nodeStopped && view?.state === "measured" ? "stale" : view?.state;
    const otherNode = Boolean(view?.nodeId && companion.activityNode && view.nodeId !== companion.activityNode);
    get("accounting-coverage").textContent = !paired ? "Pair IPFS Desktop to view collected history." :
      !history && pending ? "Loading bandwidth history…" : state === "unavailable" ? "Bandwidth history is unavailable." :
        `${state === "stale" || state === "paused" ? "Stale · " : ""}${coverageLabel(history)}`;
    let message = "Pair IPFS Desktop to use bandwidth accounting.";
    if (paired) {
      message = { paused: view?.startedAt ? "Accounting is paused. Saved history is available." : "Accounting is off.",
        loading: "Waiting for the first measured interval.",
        measured: "Accounting is running.", stale: "Showing stale accounting readings.",
        unavailable: "Bandwidth accounting is unavailable." }[state] ?? "Loading accounting settings…";
      if (Object.hasOwn(issues, view?.issue)) message += ` ${issues[view.issue]}`;
      else if (otherNode) message = issues["accounting-node-changed"];
    } else if (!supported) message = "The current local connection service is required for accounting.";
    const status = get("bandwidth-account-status");
    if (status.textContent !== message) status.textContent = message;
    const settings = paired ? view?.settings : null;
    form.hidden = !settings;
    get("bandwidth-fields").disabled = saving || !settings;
    if (settings && !dirty) {
      inputs.enabled.checked = settings.enabled;
      inputs.budgetEnabled.checked = settings.budgetEnabled;
      inputs.budgetBytes.value = budgetGigabytesFromBytes(settings.budgetBytes);
      inputs.billingDay.value = String(settings.billingDay);
      inputs.alerts.checked = settings.alerts;
    }
    const savedAmount = get("bandwidth-saved-amount");
    const smallBudget = isBandwidthBudget(settings?.budgetBytes) && BigInt(settings.budgetBytes) < 1_000_000n;
    savedAmount.hidden = !smallBudget;
    savedAmount.textContent = smallBudget
      ? `Saved data allowance is ${formatStorageSize(settings.budgetBytes, { exact: true })}. Enter the intended amount in GB and save to change it.`
      : "";
    const billing = settings ? view.billing : null;
    const daily = settings ? view.daily : null;
    get("bandwidth-periods").hidden = !billing;
    for (const [label, period] of [["today", daily], ["billing", billing]]) {
      get(`bandwidth-${label}`).textContent = size(period?.combined);
      get(`bandwidth-${label}-parts`).textContent = period
        ? `${size(period.incoming)} in · ${size(period.outgoing)} out` : "";
      get(`bandwidth-${label}-coverage`).textContent = period ? coverageLabel(period) : "";
    }
    get("bandwidth-period-date").textContent = date(billing?.from) && date(billing?.endsAt)
      ? `Tracking period began ${dateFormat.format(billing.from)} · monthly reset date ${dateFormat.format(billing.endsAt)}` : "";
    get("bandwidth-start-date").textContent = settings && date(view.startedAt) ? `Accounting began ${dateFormat.format(view.startedAt)} UTC` : "";
    get("bandwidth-as-of").textContent = settings && date(view.sampledAt)
      ? `Last observation · ${observationFormat.format(view.sampledAt)} UTC${state === "stale" || state === "paused" ? " · stale" : ""}` : "";
    const usage = !otherNode && settings?.budgetEnabled ? bandwidthBudgetUsage(billing?.combined, settings.budgetBytes) : null;
    const estimate = state === "measured" && view?.nodeId === companion.activityNode && view?.nodeId
      ? estimateBillingTraffic(billing, Date.now(), usage?.remaining) : null;
    const projection = get("bandwidth-projection");
    projection.hidden = !estimate;
    projection.textContent = estimate
      ? `Estimated data usage · ${size(estimate.daily)} per day and ${size(estimate.projected)} this tracking period at the measured average.` : "";
    const budget = get("bandwidth-budget-card");
    budget.hidden = !usage;
    if (usage) {
      const { percent, remaining, overage } = usage;
      const ring = get("bandwidth-budget-ring");
      ring.style.setProperty("--ratio", percent >= 100n ? "100%" : `${percent}%`);
      ring.dataset.state = percent >= 100n ? "exceeded" : percent >= 75n ? "caution" : "measured";
      const displayShare = percent === 0n && billing.combined !== "0" ? "<1" : percent;
      get("bandwidth-budget-share").textContent = percent > 999n ? "999%+" : `${displayShare}%`;
      get("bandwidth-budget-detail").textContent =
        `${size(billing.combined)} measured of ${size(settings.budgetBytes)} · ${coverageLabel(billing)}${state === "stale" ? " · stale" : ""}`;
      get("bandwidth-budget-remaining").textContent = overage === "0"
        ? `Data allowance remaining · ${size(remaining)} based on measured traffic`
        : `${size(overage)} above your data allowance based on measured traffic`;
      const pace = get("bandwidth-budget-pace");
      pace.hidden = estimate?.budgetPace == null || remaining === "0";
      pace.textContent = pace.hidden ? "" :
        `Suggested rate based on recorded traffic. Average ${formatBandwidthRate(estimate.budgetPace)} or less until the reset.`;
    }
    const advisory = get("bandwidth-advisory");
    const level = settings?.alerts ? supportedThreshold(usage, billing?.threshold) : null;
    advisory.hidden = !level;
    advisory.textContent = level ? `Measured IPFS traffic reached ${level}% of your data allowance.` : "";
    advisory.dataset.exceeded = String(level === 100);
  }

  function stopRead() {
    clearTimeout(timer);
    timer = undefined;
    pending?.abort();
    pending = undefined;
  }

  async function load() {
    timer = undefined;
    if (!visible() || saving || pending) return;
    const request = new AbortController();
    pending = request;
    const ticket = access.current();
    const selection = !ticket || range.value === "live" ? "1h" : range.value;
    render();
    try {
      const response = await companion.bandwidthAccounting(selection, request.signal);
      if (request !== pending || !visible()) return;
      view = ticket && access.current() === ticket ? response : { ...response, history: null };
      historyRange = view.history ? selection : null;
      failed = false;
      for (const event of Array.isArray(response?.events) ? response.events.slice(-16) : []) {
        if (!date(event?.at) || (!Object.hasOwn(issues, event.code) && event.code !== "service-recovered")) continue;
        const key = `${event.at}:${event.code}`;
        if (eventsSeen.has(key)) continue;
        eventsSeen.add(key);
        if (eventsSeen.size > 32) eventsSeen.delete(eventsSeen.values().next().value);
        reportDiagnostic({ severity: event.code === "service-recovered" ? "information" : "warning",
          component: "bandwidth-accounting", operation: "account-bandwidth", stage: "response", code: event.code });
      }
      if (response?.state === "stale" && !response.issue) {
        reportServiceState("bandwidth-accounting", "account-bandwidth", "accounting-stale", "warning");
      } else if (["measured", "paused", "loading"].includes(response?.state)) {
        reportServiceState("bandwidth-accounting", "account-bandwidth", "available", "information");
      }
      const settings = response?.settings;
      const billing = response?.billing;
      const usage = bandwidthBudgetUsage(billing?.combined, settings?.budgetBytes);
      const threshold = settings?.budgetEnabled && settings.alerts ? supportedThreshold(usage, billing?.threshold) : null;
      const recorded = billing?.recordedThreshold ?? billing?.threshold;
      const period = response?.billing?.from;
      if (bandwidthThresholds.includes(recorded) && date(period) && recorded > (alertsSeen.get(period) ?? 0)) {
        alertsSeen.set(period, recorded);
        if (alertsSeen.size > 8) alertsSeen.delete(alertsSeen.keys().next().value);
        if (checkedOnce && threshold === recorded) {
          get("bandwidth-alert-status").textContent = `IPFS data usage reached ${threshold}% of your allowance this tracking period.`;
        }
      }
      checkedOnce = true;
    } catch {
      if (request !== pending) return;
      failed = true;
      reportServiceState("bandwidth-accounting", "account-bandwidth", "accounting-unavailable", "warning");
    } finally {
      if (request === pending) {
        pending = undefined;
        if (visible() && !saving) timer = setTimeout(() => void load(), 30_000);
        render();
      }
    }
  }

  function synchronize() {
    if (!visible()) stopRead();
    else if (!pending && timer === undefined && !saving) void load();
    render();
  }

  form.addEventListener("input", () => { dirty = true; });
  inputs.budgetBytes.addEventListener("input", () => inputs.budgetBytes.removeAttribute("aria-invalid"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!visible() || !protection.open || saving) return;
    const status = get("bandwidth-settings-message");
    const amount = inputs.budgetBytes.value.trim();
    const bytes = budgetBytesFromGigabytes(amount);
    if ((inputs.budgetEnabled.checked || amount) && bytes === null) {
      showMessage(status, "Enter a data allowance from 0.000000001 to 1,000,000 GB. Use a decimal point and up to nine decimal places.", true);
      inputs.budgetBytes.setAttribute("aria-invalid", "true");
      inputs.budgetBytes.focus();
      return;
    }
    const data = { enabled: String(inputs.enabled.checked), budgetEnabled: String(inputs.budgetEnabled.checked),
      budgetBytes: bytes ?? "", billingDay: inputs.billingDay.value, alerts: String(inputs.alerts.checked) };
    stopRead();
    saving = true;
    render();
    showMessage(status, "Saving bandwidth settings…");
    try {
      const saved = await companion.saveBandwidthSettings(data);
      view = { ...saved, history: view?.history };
      dirty = false;
      showMessage(status, "Bandwidth settings saved.");
    } catch {
      showMessage(status, "Bandwidth settings could not be saved. Try again from a paired tab.", true);
      reportServiceState("bandwidth-accounting", "account-bandwidth", "accounting-persistence-failed", "warning");
    } finally {
      saving = false;
      synchronize();
    }
  });
  range.addEventListener("change", () => { stopRead(); synchronize(); });
  panel.addEventListener("toggle", synchronize);
  get("contributor-tools").addEventListener("toggle", synchronize);
  document.addEventListener("pinhive:access-change", () => {
    stopRead();
    historyRange = null;
    if (view) view = { ...view, history: null };
    synchronize();
  });
  protection.addEventListener("toggle", synchronize);
  document.addEventListener("visibilitychange", synchronize);
  let session = companion.accountingSession;
  companion.onBandwidthConnection(() => {
    if (session !== companion.accountingSession) {
      session = companion.accountingSession;
      stopRead();
      historyRange = view = undefined;
      alertsSeen.clear();
      eventsSeen.clear();
      checkedOnce = false;
    }
    synchronize();
  });
  render();
  return { setActive(value) { active = value; synchronize(); } };
}
