import { cidIdentity, parseCidInput } from "./cid.js";
import { cardIcon } from "./content-cards.js";
import { feedBlockCid } from "./gateway.js";
import { reportDiagnostic, reportServiceState } from "./logger.js";
import { parseLocalPreview } from "./preview-text.js";
import { formatStorageSize } from "./storage-size.js";
import { action, contentViewLink, copyText, formatRequestDate, setRequestMetadata, showMessage } from "./ui.js";

const statusMessages = {
  404: ["preview-unavailable", "This file is unavailable on your IPFS node. Preview uses local files only."],
  413: ["response-too-large", "This file exceeds the 16 KiB preview limit."],
  415: ["preview-unsupported", "This file type is unsupported. Preview supports plain text and JSON."],
  409: ["preview-failed", "IPFS Desktop is busy. Hide the preview and try again shortly."]
};

/* START: Inline read-only Content Viewer */
export function initializeContentViewer(companion) {
  const template = document.getElementById("content-viewer-template");
  let active;

  function close({ restoreFocus = false } = {}) {
    if (!active) return;
    const { trigger, panel, controller, label, gatewayLink, gatewayWasHidden } = active;
    active = undefined;
    controller.abort();
    panel.remove();
    if (gatewayLink) gatewayLink.hidden = gatewayWasHidden;
    trigger.textContent = label;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  function begin(trigger, title, kind, cid) {
    if (active?.trigger === trigger) {
      close();
      return;
    }
    close();
    const panel = template.content.firstElementChild.cloneNode(true);
    const get = (selector) => panel.querySelector(selector);
    const controller = new AbortController();
    const label = trigger.textContent;
    const gatewayLink = trigger.parentElement.querySelector('a[target="_blank"]');
    const gatewayWasHidden = gatewayLink?.hidden;
    const session = { trigger, panel, controller, label, gatewayLink, gatewayWasHidden, kind,
      identity: cid ? cidIdentity(cid) : null, status: get("#content-viewer-status"), actions: get("#content-viewer-actions"),
      format: get(".preview-format"), metadata: get("#content-viewer-metadata"), contents: get("pre"),
      spinner: get(".loading-indicator"), preservation: get(".preview-preservation") };
    get("h3").textContent = title;
    get(".content-card-type-icon").append(cardIcon(kind === "publication" ? "request" : "content"));
    get("#close-content-viewer").addEventListener("click", () => close({ restoreFocus: true }));
    panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close({ restoreFocus: true });
    });
    trigger.textContent = "Hide preview";
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", panel.id);
    if (gatewayLink) gatewayLink.hidden = true;
    trigger.parentElement.after(panel);
    active = session;
    return session;
  }

  function isCurrent(session) {
    if (active !== session) return false;
    if (session.panel.isConnected && !session.panel.closest("[hidden], details:not([open])")) return true;
    close();
    return false;
  }

  function showMetadata(session, fields) {
    setRequestMetadata(session.metadata, fields);
    session.format.hidden = false;
  }

  async function openCID(input, trigger, { inInput = false } = {}) {
    const { cid } = parseCidInput(input);
    const session = begin(trigger, inInput ? "Content preview" : "Content Viewer", inInput ? "input" : "card", cid);
    if (!session) return;
    const { controller, contents, actions, status, spinner, preservation } = session;
    actions.append(action("Copy Content CID", (event) => void copyText(cid, "CID", event.currentTarget)), contentViewLink(cid));
    preservation.append(companion.evidenceBadge(cid, "Local pin status unverified."));
    spinner.hidden = false;
    showMessage(status, "Checking local availability…");
    try {
      const bytes = await companion.previewContent(cid, controller.signal);
      if (!isCurrent(session)) return;
      const preview = parseLocalPreview(bytes);
      showMetadata(session, [
        ...(inInput ? [] : [["Content CID", cid]]),
        ["File type", preview.type], ["Preview payload", formatStorageSize(bytes.length, { exact: true })]
      ]);
      contents.textContent = preview.text;
      contents.hidden = false;
      actions.prepend(action("Copy content", (event) => void copyText(preview.text, "Content", event.currentTarget)));
      showMessage(status, "Content available on this device.");
      reportServiceState("content-viewer", "preview-content", "available", "information");
    } catch (error) {
      if (!isCurrent(session)) return;
      const issue = statusMessages[error.status];
      showMessage(status, issue?.[1] ?? error.message, true);
      if (error.code === "preview-capability-unavailable" || error.code === "preview-connection-unavailable") {
        reportServiceState("content-viewer", "preview-content", error.code, "warning");
      } else {
        reportDiagnostic({ severity: issue?.[0] === "preview-unavailable" ? "information" : "warning",
          component: "content-viewer", operation: "preview-content", stage: "response",
          code: issue?.[0] ?? "preview-failed", httpStatus: error.status });
      }
    } finally {
      spinner.hidden = true;
    }
  }

  async function openPublication(report, trigger) {
    const session = begin(trigger, "Publication details", "publication");
    if (!session) return;
    const { feed, text, entries, publisherAddress } = report;
    try {
      const bytes = new TextEncoder().encode(text);
      const cid = await feedBlockCid(bytes);
      if (!isCurrent(session)) return;
      showMetadata(session, [
        ["Publication CID", cid], ["Publisher", feed.publisher?.name || "Unnamed"],
        ["Publisher signature", publisherAddress ? "Verified" : "Unsigned"],
        ["Created", formatRequestDate(feed.createdAt)], ["Format", String(feed.formatVersion)],
        ["Sequence", String(feed.sequence ?? "Unversioned")], ["Publication size", formatStorageSize(bytes.length, { exact: true })],
        ["Active signed requests", String(entries.filter(({ status }) => status === "verified").length)],
        ["Expired signed requests", String(entries.filter(({ status }) => status === "expired").length)]
      ]);
      session.actions.append(action("Copy Publication CID", (event) => void copyText(cid, "Publication CID", event.currentTarget)), contentViewLink(cid));
      showMessage(session.status, "Metadata from the exact publication bytes.");
    } catch {
      if (!isCurrent(session)) return;
      showMessage(session.status, "Publication metadata could not be read.", true);
      reportDiagnostic({ severity: "warning", component: "content-viewer", operation: "preview-content",
        stage: "response", code: "preview-failed" });
    }
  }

  document.addEventListener("click", (event) => {
    const trigger = event.target.closest("button[data-content-preview]");
    if (trigger) void openCID(trigger.dataset.contentPreview, trigger);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && active?.trigger === event.target) {
      event.preventDefault();
      close({ restoreFocus: true });
    }
  });
  document.addEventListener("pinhive:reset-preview", (event) => {
    if (active && event.target.contains(active.panel)) close();
  });
  document.addEventListener("toggle", (event) => {
    if (active && event.target instanceof HTMLDetailsElement && !event.target.open && event.target.contains(active.panel)) close();
  }, true);
  return {
    openCID, openPublication,
    inputChanged(input) {
      if (active?.kind !== "input") return;
      try {
        const target = parseCidInput(input);
        if (!target.nestedPath && cidIdentity(target.cid) === active.identity) return;
      } catch { /* Clear the previous result for incomplete or invalid input. */ }
      close();
    },
    nodeChanged() {
      if (active && active.kind !== "publication") close({ restoreFocus: active.panel.contains(document.activeElement) });
    }
  };
}
/* END: Inline read-only Content Viewer */
