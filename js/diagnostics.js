import { action, copyText, element, setRequestMetadata, showMessage } from "./dashboard.js";
import { clearDiagnosticReports, diagnosticReports, observeDiagnosticReports, reportDiagnostic } from "./logger.js";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
const fieldLabels = {
  component: "Component", operation: "Operation", stage: "Stage", code: "Code", reason: "Reason",
  expected: "Expected", observed: "Observed", httpStatus: "HTTP status", rpcMethod: "Kubo RPC method",
  rpcHttpStatus: "Kubo HTTP status", pinHiveVersion: "PinHive version", kuboVersion: "Last known Kubo version",
  companionApiVersion: "Connection API version", gateway: "Gateway"
};

function exportReports(reports) {
  return JSON.stringify(reports.map(({ id, ...report }) => report), null, 2);
}

export function initializeDiagnostics() {
  const panel = document.getElementById("diagnostics");
  const empty = document.getElementById("diagnostics-empty");
  const list = document.getElementById("diagnostics-reports");
  const copyAll = document.getElementById("copy-diagnostics");
  const clear = document.getElementById("clear-diagnostics");
  const status = document.getElementById("diagnostics-message");

  function reportCard(report) {
    const card = element("li", null, "diagnostic-card");
    card.dataset.reportId = String(report.id);
    const details = element("details", null, "request-import");
    details.append(element("summary", "Technical details"));
    const metadata = element("dl", null, "request-metadata");
    const fields = Object.entries(fieldLabels).flatMap(([field, label]) =>
      Object.hasOwn(report, field) ? [[label, String(report[field])]] : []);
    if (report.occurrences > 1) fields.push(["First seen", dateFormat.format(new Date(report.firstSeen))]);
    setRequestMetadata(metadata, fields);
    details.append(metadata);
    const label = { information: "Information", warning: "Warning", error: "Error" }[report.severity];
    const time = element("time", dateFormat.format(new Date(report.timestamp)));
    time.dateTime = report.timestamp;
    const repeated = report.occurrences > 1 ? ` · ${report.occurrences} occurrences` : "";
    const line = element("p", null, "record-note muted-note");
    line.append(`${label} · `, time, repeated);
    card.append(element("strong", report.code.replaceAll("-", " ")), line, details,
      action("Copy report", (event) => void copyText(exportReports([report]), "Diagnostic report", event.currentTarget)));
    return card;
  }

  function render() {
    const reports = diagnosticReports();
    empty.hidden = reports.length !== 0;
    copyAll.disabled = clear.disabled = !reports.length;
    if (!panel.open) return;
    const previouslyOpen = new Set([...list.querySelectorAll("details[open]")].map((details) =>
      details.closest("[data-report-id]").dataset.reportId));
    const focused = document.activeElement;
    const focusedId = focused.closest("[data-report-id]")?.dataset.reportId;
    const cards = reports.map(reportCard);
    for (const card of cards) card.querySelector("details").open = previouslyOpen.has(card.dataset.reportId);
    list.replaceChildren(...cards);
    if (focusedId) {
      const replacement = cards.find((card) => card.dataset.reportId === focusedId);
      (replacement?.querySelector(focused.tagName === "SUMMARY" ? "summary" : "button") ??
        panel.querySelector("summary")).focus({ preventScroll: true });
    }
  }

  copyAll.addEventListener("click", () => void copyText(exportReports(diagnosticReports()), "Diagnostic reports", copyAll));
  clear.addEventListener("click", () => {
    clearDiagnosticReports();
    panel.querySelector("summary").focus({ preventScroll: true });
    showMessage(status, "Diagnostic reports cleared.");
  });
  panel.addEventListener("toggle", () => {
    showMessage(status, "");
    render();
  });
  observeDiagnosticReports(render);

  const appModules = new URL("./", import.meta.url).href;
  const reportRuntime = (code) => reportDiagnostic({ component: "application", operation: "runtime", stage: "runtime", code });
  window.addEventListener("error", (event) => {
    if (event.filename?.startsWith(appModules)) reportRuntime("runtime-error");
  });
  window.addEventListener("unhandledrejection", () => reportRuntime("unhandled-rejection"));
  render();
}
