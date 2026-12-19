import { gatewayContentUrl } from "./gateway.js";
import { reportDiagnostic } from "./logger.js";
import { notify } from "./notifications.js";

/* START: Shared interface utilities */
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const clipboardAttempts = new WeakMap();
let announcementTimer;

export function formatRequestDate(seconds) {
  if (!Number.isSafeInteger(seconds)) return "Unavailable";
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : "Unavailable";
}

export function showMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function setRequestMetadata(list, fields) {
  list.replaceChildren(...fields.map(([label, value]) => {
    const row = element("div");
    row.append(element("dt", label), element("dd", value));
    return row;
  }));
}

function confirmCopy(button, attempt, label) {
  const announcer = document.getElementById("clipboard-status");
  if (announcer) {
    clearTimeout(announcementTimer);
    announcer.textContent = "";
    announcementTimer = setTimeout(() => { announcer.textContent = `${label} copied.`; }, 20);
  }
  if (!button?.isConnected) return;
  button.classList.add("clipboard-confirmed");
  const original = button.hasAttribute("data-copy-corner") ? null : button.querySelector("svg");
  const check = original?.cloneNode(false);
  if (check) {
    check.setAttribute("viewBox", "0 0 24 24");
    check.setAttribute("data-copy-check", "");
    check.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(check.namespaceURI, "path");
    path.setAttribute("d", "M4 12.5L9.25 17.75L20 7");
    check.append(path);
    original.replaceWith(check);
  }
  const restore = () => {
    button.classList.remove("clipboard-confirmed");
    check?.replaceWith(original);
  };
  const timer = setTimeout(restore, 2000);
  attempt.reset = () => { clearTimeout(timer); restore(); };
}

export async function copyText(value, label, anchor = document.activeElement) {
  clearTimeout(announcementTimer);
  const announcer = document.getElementById("clipboard-status");
  if (announcer) announcer.textContent = "";
  const button = anchor instanceof HTMLButtonElement ? anchor : null;
  const attempt = {};
  if (button) {
    clipboardAttempts.get(button)?.reset?.();
    clipboardAttempts.set(button, attempt);
  }
  try {
    await navigator.clipboard.writeText(value);
    if (!button || clipboardAttempts.get(button) === attempt) confirmCopy(button, attempt, label);
    return true;
  } catch (error) {
    if (button && clipboardAttempts.get(button) !== attempt) return false;
    reportDiagnostic({ severity: "warning", component: "application", operation: "copy", stage: "write", code: "clipboard-failed",
      reason: !navigator.clipboard ? "clipboard-unavailable" : error?.name === "NotAllowedError" ? "clipboard-denied" : "unexpected-failure" });
    notify("Clipboard access failed. Select the text manually or use JSON export when available.",
      { type: "error", duration: 6500, key: "clipboard-error", overlay: true, anchor });
    return false;
  }
}

function downloadBlob(blob, filename) {
  const link = element("a");
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadJson(text, filename) {
  downloadBlob(new Blob([text], { type: "application/json" }), filename);
}

// Never let archive names or MIME hints select a local handler or a path.
export function saveViewerBytes(bytes, cid) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 2 * 1024 * 1024 ||
      !/^[a-zA-Z0-9]{32,160}$/.test(cid)) throw Error("Unsupported file");
  downloadBlob(new Blob([bytes], { type: "application/octet-stream" }), "pinhive-" + cid + ".bin");
}
export function action(label, handler) {
  const button = element("button", label, "button button-outline button-small");
  button.type = "button";
  button.addEventListener("click", handler);
  return button;
}

export function contentViewLink(cid) {
  const link = element("a", "View Content", "button button-outline button-small");
  link.href = gatewayContentUrl(cid);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

export function contentPreviewButton(cid) {
  const button = element("button", "Preview content", "button button-outline button-small");
  button.hidden = document.documentElement.dataset.publicSite === "true";
  button.type = "button";
  button.dataset.contentPreview = cid;
  button.setAttribute("aria-expanded", "false");
  return button;
}

export function resetContentPreview(view) {
  view.dispatchEvent(new Event("pinhive:reset-preview", { bubbles: true }));
}

export function appendContentView(target, cid) {
  target.append(element("p", "Unknown IPFS content may be unsafe. This link opens it through an external gateway in a new tab.",
    "record-note muted-note"), contentViewLink(cid));
}

export function bindSearchToolbar(search, filter, onChange) {
  search.addEventListener("input", onChange);
  filter.addEventListener("change", onChange);
}
/* END: Shared interface utilities */

