import { parseCid } from "./cid.js";
import { createRemoteReportStore } from "./community-store.js";
import { action, element, formatRequestDate, setRequestMetadata, showMessage } from "./dashboard.js";
import { checkGatewayHealth } from "./gateway.js";
import { describeLocalPin } from "./local-pinning.js";
import { notify } from "./notifications.js";
import { formatStorageSize } from "./storage-size.js";
import { browserRequestBudget, cooldownMessage } from "./resource-protection.js";

const reserveHealth = browserRequestBudget("cid-health", { cooldown: 30_000, limit: 20 });
const reserveMeasure = browserRequestBudget("measure-size", { cooldown: 60_000, limit: 10 });
const reserveMetrics = browserRequestBudget("storage-metrics", { cooldown: 30_000, limit: 20 });

const get = (id) => document.getElementById(id);
const formatDate = (time) => formatRequestDate(Math.floor(time / 1000));
const gatewayLabels = {
  responded: "Successful HEAD probe",
  "rate-limited": "Rate limited",
  "content-unavailable": "Content unavailable from this gateway",
  "http-error": "Gateway HTTP error",
  inconclusive: "Browser check inconclusive",
  timeout: "Timed out",
  redirected: "Redirect not followed",
  unsupported: "Unsupported CID for this gateway"
};
const availabilityLabels = { ...gatewayLabels, responded: "Responded", "http-error": "Gateway returned an error" };

/* START: CID health result cards */
function renderHealthResult(cid, result, pinEvidence, technicalOpen) {
  const content = document.createDocumentFragment();
  const metadata = element("dl", null, "request-metadata");
  const size = result?.size;
  const availability = result?.gateways?.map(({ name, state }) => `${name}: ${availabilityLabels[state]}`).join(" · ");
  setRequestMetadata(metadata, [
    ["Local pin", pinEvidence || result?.localError || "Unchecked"],
    ["Content size", size ? formatStorageSize(size.bytes) : result?.sizeError || "—"],
    ["Public gateways", availability || "Unchecked"],
    ["Verified remote replicas", "Unavailable"]
  ]);
  const technical = element("details", null, "request-import");
  technical.id = "health-technical-details";
  technical.open = technicalOpen;
  const technicalMetadata = element("dl", null, "request-metadata");
  setRequestMetadata(technicalMetadata, [
    ["Local DAG", size ? `${formatStorageSize(size.bytes, { exact: true })} across ${size.blocks} blocks` : result?.sizeError ? "Unavailable" : "—"],
    ["Payload retrieval", "Unverified by HEAD probes"],
    ["Routing providers", "Unchecked"]
  ]);
  technical.append(element("summary", "Technical details and gateway links"), element("code", cid, "cid-value"), technicalMetadata);
  content.append(metadata, technical);
  if (!result?.gateways) return content;
  technical.append(element("p", "HEAD probes check HTTP headers. Payload retrieval and remote retention require separate evidence.", "record-note muted-note"));
  const list = element("ul", null, "feed-report-list gateway-results");
  for (const gateway of result.gateways) {
    const row = element("li");
    const detail = gateway.elapsed == null ? gateway.detail : `${gateway.detail} · ${gateway.elapsed} ms`;
    row.append(element("strong", gateway.name),
      element("p", `${gatewayLabels[gateway.state]} · ${detail}`, "record-note muted-note"),
      element("p", gateway.lastSuccess ? `Last successful check: ${formatDate(gateway.lastSuccess)}` : "Last successful check: none", "record-note muted-note"));
    if (gateway.url) {
      const link = element("a", `Inspect on ${gateway.name}`, "content-gateway-link");
      link.href = gateway.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      row.append(link);
    }
    list.append(row);
  }
  technical.append(list);
  return content;
}
/* END: CID health result cards */

/* START: Voluntary checks and report management */
export function initializeCidHealth(localPinning, openHealth, resolveCidInput, access) {
  const form = get("cid-health-form");
  const input = get("cid-input");
  const check = form.querySelector('button[type="submit"]');
  const measure = get("cid-health-measure");
  const message = get("cid-health-message");
  const output = get("cid-health-result");
  const metrics = get("refresh-kubo-metrics");
  const metricsMessage = get("kubo-metrics-message");
  const metricsOutput = get("kubo-metrics-result");
  const reports = createRemoteReportStore();
  const reportPanel = get("remote-pin-reports");
  const reportForm = get("remote-report-form");
  const operator = get("remote-report-operator");
  const reportStatus = get("remote-report-message");
  const results = new Map();
  let current = null;
  let checking;
  let reporting = false;

  function renderEvidence() {
    output.hidden = !current;
    measure.hidden = !current || Boolean(localPinning.publicOnly);
    if (!current) return;
    const technicalOpen = get("health-technical-details")?.open ?? false;
    output.replaceChildren(renderHealthResult(current, results.get(current), localPinning.pinEvidence(current), technicalOpen));
  }

  function renderReports() {
    reportPanel.hidden = !current;
    if (!current) return;
    const list = get("remote-report-list");
    list.replaceChildren();
    const selected = current;
    try {
      const saved = reports.list(selected);
      for (const report of saved) {
        const row = element("li");
        row.append(element("strong", report.operator),
          element("p", `Self-reported · recorded ${formatRequestDate(report.savedAt)}`, "record-note muted-note"),
          action("Remove report", async (event) => {
            const button = event.currentTarget;
            if (button.disabled) return;
            button.disabled = true;
            try { await reports.remove(selected, report.operator); renderReports(); renderEvidence(); get("remote-report-operator").focus(); }
            catch (error) { showMessage(reportStatus, error.message, true); }
            finally { button.disabled = false; }
          }));
        list.append(row);
      }
      if (!saved.length) list.append(element("li", "No remote pin reports for this CID."));
    } catch (error) {
      showMessage(reportStatus, error.message, true);
    }
  }

  function select(value, focus = false) {
    if (checking) return;
    current = parseCid(value).cid;
    input.value = current;
    showMessage(message, "");
    showMessage(reportStatus, "");
    operator.value = "";
    renderEvidence();
    renderReports();
    if (focus) input.focus();
  }

  function saveResult(cid, value) {
    results.delete(cid);
    results.set(cid, value);
    if (results.size > 50) results.delete(results.keys().next().value);
    renderEvidence();
  }

  async function runCheck(operation, progress) {
    if (checking) return;
    const ticket = access.require();
    if (!ticket) return;
    const target = resolveCidInput(message);
    if (!target) return;
    select(target.cid);
    const selected = current;
    const controller = new AbortController();
    checking = controller;
    check.disabled = measure.disabled = true;
    form.setAttribute("aria-busy", "true");
    showMessage(message, progress);
    const stop = notify(progress, { pending: true, key: "health-progress", announce: false });
    try { await operation(selected, controller.signal, ticket); }
    catch (error) {
      if (checking === controller && selected === current) {
        showMessage(message, error.message, true);
        notify(error.message, { type: "error", key: "health-result", announce: false });
      }
    }
    finally {
      stop();
      if (checking === controller) finishCheck();
    }
  }

  function checkHealth() {
    return runCheck(async (cid, cancellation, ticket) => {
      const nextAt = await reserveHealth({}, cancellation);
      if (nextAt) {
        showMessage(message, cooldownMessage(nextAt));
        return;
      }
      await access.recheck(ticket);
      cancellation.throwIfAborted();
      access.assert(ticket);
      const [gateways, local] = await Promise.all([
        checkGatewayHealth(cid, { cancellation }), localPinning.checkHealthPin(cid, cancellation).catch((error) => ({ error: error.message }))
      ]);
      cancellation.throwIfAborted();
      await access.recheck(ticket);
      cancellation.throwIfAborted();
      access.assert(ticket);
      const previous = results.get(cid);
      const successful = gateways.filter((item) => item.state === "responded").length;
      const stamped = gateways.map((gateway) => ({ ...gateway, lastSuccess: gateway.state === "responded" ? Date.now() :
        previous?.gateways?.find(({ name }) => name === gateway.name)?.lastSuccess }));
      const unavailable = ["kubo-unavailable", "verification-unavailable", "node-changed"].includes(local.state);
      const localError = local.error ?? (unavailable ? describeLocalPin(local.state) : "");
      saveResult(cid, { ...previous, gateways: stamped, localError });
      if (current !== cid) return;
      const summary = `${successful} of ${gateways.length} gateways responded successfully.${localError ? ` ${localError}` : ""}`;
      showMessage(message, summary);
      notify(summary, { type: successful === gateways.length && !localError ? "success" : "warning",
        key: "health-result", announce: false });
    }, "Checking CID health…");
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void checkHealth();
  });

  measure.addEventListener("click", () => void runCheck(async (cid, cancellation, ticket) => {
    const nextAt = await reserveMeasure({ scope: cid }, cancellation);
    if (nextAt) {
      showMessage(message, cooldownMessage(nextAt));
      return;
    }
    await access.recheck(ticket);
    cancellation.throwIfAborted();
    access.assert(ticket);
    const result = await localPinning.measure(cid, cancellation).catch((error) => ({ error: error.message }));
    cancellation.throwIfAborted();
    access.assert(ticket);
    const sizeError = result.error ?? (result.size ? null : "Measurement incomplete. The full content size could not be verified from local blocks.");
    saveResult(cid, { ...results.get(cid), size: result.size, sizeError });
    if (current !== cid) return;
    showMessage(message, sizeError || `Content size measured on this device: ${formatStorageSize(result.size.bytes)}.`, Boolean(sizeError));
    notify(message.textContent, { type: sizeError ? "warning" : "success", key: "health-result", announce: false });
  }, "Measuring content size…"));

  metrics.addEventListener("click", async () => {
    if (metrics.disabled) return;
    const ticket = access.require();
    if (!ticket) return;
    metrics.disabled = true;
    showMessage(metricsMessage, "Reading local storage metrics…");
    const stop = notify(metricsMessage.textContent, { pending: true, key: "metrics-progress", announce: false });
    try {
      const nextAt = await reserveMetrics();
      if (nextAt) {
        showMessage(metricsMessage, cooldownMessage(nextAt));
        return;
      }
      await access.recheck(ticket);
      access.assert(ticket);
      const { repository, pins, state } = await localPinning.metrics();
      access.assert(ticket);
      if (state) throw new Error(describeLocalPin(state));
      const metadata = element("dl", null, "request-metadata");
      setRequestMetadata(metadata, [
        ["Repository usage", formatStorageSize(repository?.bytes, { exact: true })],
        ["Kubo storage setting (StorageMax)", formatStorageSize(repository?.limit, { exact: true })],
        ["Explicit pinned roots", pins ? `${pins.count} (${pins.recursive} recursive, ${pins.direct} direct-only)` : "Unavailable"],
        ["Checked", formatDate(Date.now())]
      ]);
      metricsOutput.replaceChildren(metadata);
      if (pins?.roots?.length) {
        const list = element("ul", null, "feed-report-list");
        for (const { cid, type } of pins.roots) {
          const row = element("li");
          row.append(element("code", cid, "cid-value"), element("span", type, "record-note muted-note"),
            action("Inspect CID", () => openHealth(cid)));
          list.append(row);
        }
        metricsOutput.append(element("h4", "Known local roots"), list);
      }
      if (pins && pins.count > pins.roots.length) metricsOutput.append(element("p", `Showing ${pins.roots.length} of ${pins.count} roots.`, "record-note muted-note"));
      metricsOutput.hidden = false;
      showMessage(metricsMessage, repository && pins ? "Local storage metrics refreshed." : "Some local storage metrics are unavailable.");
    } catch (error) {
      showMessage(metricsMessage, (metricsOutput.hidden ? "" : "Showing the last successful check. ") + error.message, true);
      notify(error.message, { type: "error", key: "metrics-error", announce: false });
    } finally { stop(); metrics.disabled = false; }
  });

  reportForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!current || reporting) return;
    reporting = true;
    const button = reportForm.querySelector("button");
    button.disabled = true;
    try {
      await reports.save(current, operator.value);
      operator.value = "";
      renderReports(); renderEvidence();
      showMessage(reportStatus, "Self-reported pin recorded locally.");
    } catch (error) { showMessage(reportStatus, error.message, true); }
    finally { reporting = false; button.disabled = false; }
  });
  function finishCheck() {
    checking = undefined;
    check.disabled = measure.disabled = false;
    form.removeAttribute("aria-busy");
  }

  function reset() {
    checking?.abort();
    finishCheck();
    current = null;
    operator.value = "";
    renderEvidence();
    renderReports();
    showMessage(message, "");
    showMessage(reportStatus, "");
  }

  input.addEventListener("input", reset);
  localPinning.onEvidence(renderEvidence);
  return {
    select: (cid) => select(cid, true),
    check: checkHealth,
    reset,
    revokeAccess() {
      this.clearLocalMetrics();
      results.clear();
      reset();
      output.replaceChildren();
    },
    clearLocalMetrics() {
      metricsOutput.hidden = true;
      metricsOutput.replaceChildren();
      showMessage(metricsMessage, "");
    }
  };
}
/* END: Voluntary checks and report management */
