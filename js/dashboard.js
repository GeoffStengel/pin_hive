import { APP_CONFIG, MOOP_CONFIG } from "./config.js";
import { gatewayContentUrl } from "./gateway.js";
import { parseCid } from "./cid.js";
import {
  MAX_JSON_BYTES, currentUnixTime, inspectSignedRequest, parseSignedRequestJson, signedRequestFingerprint
} from "./requests.js";
import { formatMoopBalance } from "./wallet.js";

/* START: Shared request presentation */
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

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

export async function copyText(value, label, status) {
  try {
    await navigator.clipboard.writeText(value);
    showMessage(status, `${label} copied.`);
  } catch {
    showMessage(status, "Clipboard access failed. Select the text manually or use the JSON export when available.", true);
  }
}

export function requestJson(record) {
  return JSON.stringify(record, null, 2);
}

export function requestJsonFile(record, id, title, labels = {}) {
  return {
    title, text: requestJson(record), clipboardLabel: "Request JSON",
    filename: `pin-request-${id.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 80)}.json`,
    copyLabel: "Copy JSON", downloadLabel: "Export JSON", ...labels
  };
}

export function downloadJson(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = element("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/* END: Shared request presentation */

/* START: Local record display */
function displayText(value, limit = 512) {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

function describeRecord(record, now) {
  const signed = record.kind === "signed";
  const request = signed ? record.envelope?.request : record;
  const verification = signed ? inspectSignedRequest(record.envelope, now) : null;
  const cid = displayText(request?.cid);
  let validCid = Boolean(verification?.signer);
  if (!signed) {
    try {
      parseCid(cid);
      validCid = cid === request.cid;
    } catch {
      // Legacy drafts can be corrected in the request form.
    }
  }
  return {
    record, signed, request, verification, cid, validCid,
    title: displayText(request?.title) || "Untitled request",
    requester: displayText(request?.requester, 128),
    originalCid: displayText(record.originalCid)
  };
}

function preparationDetails(view) {
  const preparation = view.record.preparation;
  if (!view.verification?.signer || !Number.isSafeInteger(preparation?.checkedAt) ||
      preparation.checkedAt < view.request.createdAt || preparation.checkedAt >= view.request.expiresAt ||
      typeof preparation.balance !== "string" || !/^\d{1,78}$/.test(preparation.balance)) return null;
  const balance = BigInt(preparation.balance);
  if (balance < MOOP_CONFIG.minimumTokens * 10n ** BigInt(MOOP_CONFIG.decimals)) return null;
  return { ...preparation, balance };
}

export function action(label, handler) {
  const button = element("button", label, "button button-outline button-small");
  button.type = "button";
  button.addEventListener("click", handler);
  return button;
}

export function appendContentView(target, cid) {
  const link = element("a", "View Content", "button button-outline button-small");
  link.href = gatewayContentUrl(cid);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  target.append(element("p", "Unknown IPFS content may be unsafe. This link opens it through an external gateway in a new tab.",
    "record-note muted-note"), link);
}

function createRequestCard(view, identity, status, editDraft, deleteRequest, expanded, volunteer, share, inFeed, hive, openExport) {
  const { record, signed, verification, title, cid, validCid, requester, originalCid } = view;
  const card = element("article", null, "cid-card");
  card.dataset.requestId = record.id;
  const heading = element("h3", title);
  heading.dir = "auto";
  const statuses = element("div", null, "request-statuses");
  const recordStatus = !signed ? "Draft saved locally" :
    verification.signer ? "Signed and saved locally" : "Saved locally · signature invalid";
  const statusTone = !signed ? "" : verification.signer ? " status-verified" : " status-expired";
  statuses.append(element("span", recordStatus, `cid-status${statusTone}`));
  if (verification?.expired) statuses.append(element("span", "Expired", "cid-status status-expired"));
  if (inFeed) statuses.append(element("span", inFeed, "cid-status"));

  const metadata = element("details", null, "request-card-details");
  metadata.open = expanded;
  const metadataList = element("dl", null, "request-metadata");
  const matchingWallet = requester && requester.toLowerCase() === identity.address?.toLowerCase();
  const preparation = preparationDetails(view);
  const ens = matchingWallet && identity.ens ? identity.ens : displayText(preparation?.ens, 255);
  const fields = [
    ["Requester wallet", requester || "Unspecified"],
    ["Created", formatRequestDate(view.request?.createdAt)],
    ["Expires", signed ? formatRequestDate(view.request?.expiresAt) : "Set when signed"],
    ["Request ID", record.id]
  ];
  if (ens) fields.splice(1, 0, [matchingWallet && identity.ens ? "Verified ENS" : "ENS at preparation", ens]);
  if (originalCid && originalCid !== cid) fields.push(["Original CID", originalCid]);
  if (signed) {
    fields.push(["Request signature", verification.signer ? "Signature verified" : "Signature invalid"]);
    fields.push(["MOOP balance at preparation", preparation
      ? `Verified in this browser · ${formatMoopBalance(preparation.balance)} MOOP · ${formatRequestDate(preparation.checkedAt)}`
      : "No local check recorded"]);
    if (verification.error) fields.push(["Verification details", verification.error]);
    if (typeof record.sourceFeedId === "string" && /^sha256:[a-f0-9]{64}$/.test(record.sourceFeedId)) {
      fields.push(["Source feed ID", record.sourceFeedId]);
    }
  }
  if (validCid) fields.push(["Independent preservation", "Unverified"]);
  setRequestMetadata(metadataList, fields);
  metadata.append(element("summary", "Request details"), element("code", cid || "CID unavailable", "cid-value"), metadataList);
  if (verification?.signer) {
    metadata.append(element("p", "Submitting shares the signed request with the Founding Hive.", "record-note muted-note"));
  }

  const actions = element("div", null, "cid-actions");
  if (validCid) {
    const viewContent = element("div", null, "pin-content-view");
    appendContentView(viewContent, cid);
    metadata.append(viewContent, volunteer.cardActions(cid, title));
    actions.append(action("Copy CID", () => void copyText(cid, "CID", status)),
      action("How to pin", () => volunteer.openInstructions(cid, title)));
  }
  if (verification?.signer) actions.append(action("Publish in a Pin Request Feed", () => share(record.id)));
  if (!signed) actions.append(action("Open draft", () => editDraft(record)));
  metadata.append(action("Delete locally", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await deleteRequest(record.id);
    } finally {
      button.disabled = false;
    }
  }));

  card.append(heading, statuses);
  if (verification?.signer) card.append(hive.requestActions(record.envelope, verification.expired));
  if (validCid) card.append(volunteer.evidenceBadge(cid, "Local preservation not checked"), volunteer.sizeBadge(cid));
  if (!validCid && !signed) card.append(element("p", "Open this draft to correct its CID.", "record-note"));
  if (!signed || verification.signer) {
    const exportable = signed ? record.envelope : record;
    actions.append(action("Request JSON tools", () => openExport(requestJsonFile(exportable, record.id, title))));
  }
  if (actions.childElementCount) card.append(actions);
  card.append(metadata);
  return card;
}
/* END: Local record display */

/* START: Dashboard filters and signed JSON import */
export function initializeDashboard(store, editDraft, onLocalRecords, volunteer, share, hive, openExport) {
  const search = document.querySelector("#cid-search");
  const filter = document.querySelector("#request-filter");
  const list = document.querySelector("#cid-list");
  const empty = document.querySelector("#catalog-empty-message");
  const resultCount = document.querySelector("#catalog-result-count");
  const totalCount = document.querySelector("#community-cid-count");
  const validCount = document.querySelector("#valid-local-request-count");
  const status = document.querySelector("#catalog-message");
  const storageStatus = document.querySelector("#catalog-storage-message");
  const importForm = document.querySelector("#request-import-form");
  const importText = document.querySelector("#request-import-json");
  const importFile = document.querySelector("#request-import-file");
  const importButton = document.querySelector("#import-request-button");
  const importStatus = document.querySelector("#request-import-message");
  let views = [];
  let identity = { address: null, ens: null };
  let expirationTimer;
  let importing = false;
  let feedMembership = new Map();

  function render() {
    const expanded = new Set([...list.querySelectorAll(".request-card-details[open]")].map((details) => details.parentElement.dataset.requestId));
    const focused = document.activeElement;
    const focusedCard = list.contains(focused) ? focused.closest(".cid-card") : null;
    const focusedLabel = focusedCard ? focused.textContent : null;
    const term = search.value.trim().toLowerCase();
    const matches = views.filter((view) => {
      const matchesFilter = filter.value === "all" ||
        (filter.value === "signed" && view.signed) ||
        (filter.value === "draft" && !view.signed) ||
        (filter.value === "expired" && view.verification?.expired);
      return matchesFilter && [view.title, view.cid, view.originalCid, view.requester]
        .some((value) => value.toLowerCase().includes(term));
    });
    const cards = matches.map((view) => createRequestCard(
      view, identity, status, editDraft, deleteRequest, expanded.has(view.record.id), volunteer, share,
      view.verification?.signer && feedMembership.get(signedRequestFingerprint(view.record.envelope)), hive, openExport
    ));
    list.replaceChildren(...cards);
    if (focusedCard) {
      const replacement = cards.find((card) => card.dataset.requestId === focusedCard.dataset.requestId);
      const replacementControl = [...(replacement?.querySelectorAll("summary, button") ?? [])]
        .find((control) => control.textContent === focusedLabel);
      (replacementControl ?? search).focus({ preventScroll: true });
    }
    resultCount.textContent = `${matches.length} ${matches.length === 1 ? "request" : "requests"}`;
    empty.hidden = matches.length > 0;
  }

  function reload() {
    clearTimeout(expirationTimer);
    let readable = true;
    try {
      const now = currentUnixTime();
      views = store.list().filter((record) => typeof record?.id === "string" &&
        ["signed", "draft"].includes(record.kind)).map((record) => describeRecord(record, now));
      const nextExpiry = views.reduce((earliest, view) => (
        view.verification?.signer && !view.verification.expired
          ? Math.min(earliest, view.request.expiresAt) : earliest
      ), Infinity);
      if (Number.isFinite(nextExpiry)) {
        expirationTimer = setTimeout(reload, Math.min(2_147_483_647, Math.max(0, nextExpiry * 1000 - Date.now())));
      }
      storageStatus.textContent = "";
    } catch (error) {
      views = [];
      readable = false;
      storageStatus.textContent = error.message;
    }
    totalCount.textContent = readable ? String(views.length) : "Unavailable";
    validCount.textContent = readable ? String(views.filter(({ verification }) => (verification?.signer && !verification.expired)).length) : "Unavailable";
    onLocalRecords(views, readable);
    render();
  }

  async function deleteRequest(id) {
    try {
      await store.remove(id);
      reload();
      showMessage(status, "Request deleted from this browser.");
    } catch (error) {
      showMessage(status, error.message, true);
    }
  }

  search.addEventListener("input", render);
  filter.addEventListener("change", render);
  window.addEventListener("storage", (event) => {
    if ([null, APP_CONFIG.requestStorageKey, APP_CONFIG.catalogStorageKey].includes(event.key)) reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reload();
  });
  importButton.disabled = false;
  importForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (importing) return;
    importing = true;
    importButton.disabled = true;
    try {
      const file = importFile.files[0];
      const text = importText.value;
      if (file && text.trim()) throw new Error("Choose a file or paste JSON before importing.");
      if (!file && !text.trim()) throw new Error("Paste signed request JSON or choose a file.");
      if (file?.size > MAX_JSON_BYTES) throw new Error("Signed request JSON must be 8 KB or smaller.");
      const envelope = parseSignedRequestJson(file ? await file.text() : text);
      await store.saveSigned(envelope);
      importForm.reset();
      reload();
      showMessage(importStatus, "Signature verified. Request saved locally.");
    } catch (error) {
      showMessage(importStatus, error.message, true);
    } finally {
      importing = false;
      importButton.disabled = false;
    }
  });

  return {
    reload,
    setFeedMembership(membership) {
      feedMembership = membership;
      render();
    },
    showAll() {
      search.value = "";
      filter.value = "all";
      reload();
    },
    setIdentity(address, ens) {
      if (address === identity.address && ens === identity.ens) return;
      identity = { address, ens };
      render();
    }
  };
}
/* END: Dashboard filters and signed JSON import */
