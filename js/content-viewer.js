import { cidIdentity, parseCidInput } from "./cid.js";
import { cardIcon, compactAction } from "./content-cards.js";
import { feedBlockCid } from "./gateway.js";
import { reportDiagnostic, reportServiceState } from "./logger.js";
import { parseLocalPreview } from "./preview-text.js";
import { formatStorageSize } from "./storage-size.js";
import { action, contentViewLink, copyText, formatRequestDate, setRequestMetadata, showMessage } from "./ui.js";

const statusMessages = {
  404: ["preview-unavailable", "PinHive could not confirm this file is available locally. Preview uses local files only."],
  413: ["response-too-large", "This file exceeds the 16 KiB preview limit."],
  415: ["preview-unsupported", "This file type is unsupported. Preview supports plain text and JSON."],
  409: ["preview-failed", "IPFS Desktop is busy. Hide the preview and try again shortly."]
};
const previewMessages = new Map([
  ["preview-directory", "Directory detected. Preview supports small text and JSON files. Open the content externally if you trust it."],
  ["preview-local-missing", "Some required blocks are unavailable on your IPFS node. Preview uses local files only."],
  ["preview-node-unavailable", "Your local IPFS node is disconnected. Open IPFS Desktop and check the connection."],
  ["preview-failed", "The offline preview failed. Try again or open Diagnostics for details."]
]);

/* START: Inline read-only Content Viewer */
export function initializeContentViewer(companion, access) {
  const template = document.getElementById("content-viewer-template");
  let active;

  function close({ restoreFocus = false } = {}) {
    if (!active) return;
    const { trigger, labelNode, panel, controller, label, triggerTitle, accessibleName, gatewayLink, gatewayWasHidden } = active;
    active = undefined;
    controller.abort();
    panel.remove();
    if (gatewayLink) gatewayLink.hidden = gatewayWasHidden;
    labelNode.textContent = label;
    if (triggerTitle === null) trigger.removeAttribute("title");
    else trigger.title = triggerTitle;
    if (accessibleName) trigger.setAttribute("aria-label", accessibleName);
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  function begin(trigger, title, kind, cid, mount) {
    if (active?.trigger === trigger && !(mount && active.retry)) {
      if (mount) active.panel.querySelector("h3").focus();
      else close();
      return;
    }
    close();
    const panel = template.content.firstElementChild.cloneNode(true);
    const get = (selector) => panel.querySelector(selector);
    const controller = new AbortController();
    const labelNode = trigger.querySelector("[data-action-label]") ?? trigger;
    const label = labelNode.textContent;
    const accessibleName = trigger.getAttribute("aria-label");
    const gatewayLink = trigger.parentElement.querySelector('a[target="_blank"]');
    const gatewayWasHidden = gatewayLink?.hidden;
    const session = { trigger, labelNode, panel, controller, label, triggerTitle: trigger.getAttribute("title"),
      accessibleName, gatewayLink, gatewayWasHidden, kind,
      identity: cid ? cidIdentity(cid) : null, status: get("#content-viewer-status"), actions: get("#content-viewer-actions"),
      format: get(".preview-format"), metadata: get("#content-viewer-metadata"), contents: get("pre"),
      spinner: get(".loading-indicator"), preservation: get(".preview-preservation") };
    const heading = get("h3");
    heading.textContent = title;
    heading.tabIndex = -1;
    get(".content-card-type-icon").append(cardIcon(kind === "publication" ? "request" : "content"));
    const closeButton = get("#close-content-viewer");
    closeButton.addEventListener("click", () => close({ restoreFocus: true }));
    session.actions.classList.add("compact-toolbar");
    session.actions.append(compactAction(closeButton, "hide", "Hide"));
    panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close({ restoreFocus: true });
    });
    if (!mount) {
      labelNode.textContent = "Hide preview";
      trigger.title = "Hide preview";
      if (accessibleName) trigger.setAttribute("aria-label", "Hide preview");
    }
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", panel.id);
    if (gatewayLink) gatewayLink.hidden = true;
    if (mount) mount.append(panel);
    else trigger.parentElement.after(panel);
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

  async function openCID(input, trigger, { mount } = {}) {
    const { cid } = parseCidInput(input);
    const ticket = access.require();
    if (!ticket) return;
    const session = begin(trigger, mount ? "Content preview" : "Content Viewer", mount ? "input" : "card", cid, mount);
    if (!session) return;
    const { controller, contents, actions, status, spinner, preservation } = session;
    actions.prepend(compactAction(action("Copy Content CID", (event) => void copyText(cid, "CID", event.currentTarget)), "copy", "Copy CID"),
      compactAction(contentViewLink(cid), "view", "View"));
    preservation.append(companion.evidenceBadge(cid, "Local pin status unverified."));
    spinner.hidden = false;
    showMessage(status, "Checking local availability…");
    try {
      const bytes = await companion.previewContent(cid, controller.signal);
      if (!isCurrent(session)) return;
      access.assert(ticket);
      const preview = parseLocalPreview(bytes);
      showMetadata(session, [
        ...(mount ? [] : [["Content CID", cid]]),
        ["File type", preview.type], ["Preview payload", formatStorageSize(bytes.length, { exact: true })]
      ]);
      contents.textContent = preview.text;
      contents.hidden = false;
      actions.prepend(compactAction(action("Copy text", (event) => void copyText(preview.text, "Content", event.currentTarget)), "copy"));
      showMessage(status, "Content available on this device.");
      reportServiceState("content-viewer", "preview-content", "available", "information");
    } catch (error) {
      if (!isCurrent(session)) return;
      session.retry = true;
      const issue = previewMessages.has(error.code) ? [error.code, previewMessages.get(error.code)] : statusMessages[error.status];
      showMessage(status, issue?.[1] ?? error.message, error.code !== "preview-cooldown");
      if (error.code === "preview-cooldown") return;
      if (error.code === "preview-capability-unavailable" || error.code === "preview-connection-unavailable") {
        reportServiceState("content-viewer", "preview-content", error.code, "warning");
      } else {
        reportDiagnostic({ severity: ["preview-unavailable", "preview-directory", "preview-local-missing", "preview-unsupported"]
          .includes(issue?.[0]) ? "information" : "warning",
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
      session.actions.prepend(compactAction(action("Copy Publication CID", (event) => void copyText(cid, "Publication CID", event.currentTarget)), "copy", "Copy CID"),
        compactAction(contentViewLink(cid), "view", "View"));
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
