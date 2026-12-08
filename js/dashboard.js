import { APP_CONFIG, MOOP_CONFIG } from "./config.js";
import { parseCid } from "./cid.js";
import {
  MAX_JSON_BYTES, currentUnixTime, inspectSignedRequest, parseSignedRequestJson, signedRequestFingerprint
} from "./requests.js";
import { formatMoopBalance } from "./wallet.js";
import { action, bindSearchToolbar, element, formatRequestDate, setRequestMetadata, showMessage } from "./ui.js";
import { compactAction, createContentCard, createContentCardGrid, contentActions, contentCid } from "./content-cards.js";

export { action, appendContentView, copyText, downloadJson, element, formatRequestDate, setRequestMetadata, showMessage } from "./ui.js";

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

function createRequestCard(view, identity, editDraft, deleteRequest, volunteer, share, publication, hive, openExport) {
  const { record, signed, verification, title, cid, validCid, requester, originalCid } = view;
  const card = createContentCard({ key: record.id, title, cid, copyable: validCid, icon: "request", detailsLabel: "Request details" });
  card.header.dataset.requestId = record.id;
  const recordStatus = !signed ? "Draft saved locally" :
    verification.signer ? "Signed and saved locally" : "Saved locally · signature invalid";
  card.summary.append(element("span", verification?.expired ? recordStatus + " · Expired" : recordStatus));
  card.summary.classList.add("request-card-summary");
  if (validCid) card.summary.append(volunteer.sizeBadge(cid, "", { optional: true }));

  const matchingWallet = requester && requester.toLowerCase() === identity.address?.toLowerCase();
  const preparation = preparationDetails(view);
  const ens = matchingWallet && identity.ens ? identity.ens : displayText(preparation?.ens, 255);
  const facts = element("dl", null, "content-card-metadata");
  const fields = [
    ["Created", formatRequestDate(view.request?.createdAt)],
    ["Expires", signed ? formatRequestDate(view.request?.expiresAt) + (verification.expired ? " · Expired" : "") : "Set when signed"]
  ];
  if (signed) {
    fields.push(["Request signature", verification.signer ? "Signature verified" : "Signature invalid"]);
    fields.push(["Current MOOP eligibility", "Unverified for this request"]);
  }
  if (publication) fields.push(["Publication status", publication]);
  if (validCid) fields.push(["Independent preservation", "Unverified"]);
  setRequestMetadata(facts, fields);
  card.panel.append(contentCid(cid), facts);
  if (validCid) card.panel.append(volunteer.evidenceBadge(cid, "Local preservation not checked"));
  if (verification?.signer) card.panel.append(hive.requestActions(record.envelope, verification.expired));
  if (!validCid && !signed) card.panel.append(element("p", "Open this draft to correct its CID.", "record-note"));

  const primary = [];
  if (validCid) primary.push(compactAction(action("How to pin", () => volunteer.openInstructions(cid, title)), "pin"));
  if (verification?.signer) primary.push(compactAction(action("Add to publication", () => share(record.id)), "add"));
  if (!signed) primary.push(action("Open draft", () => editDraft(record)));
  if (validCid) for (const button of volunteer.cardActions(cid, title).children) {
    const health = button.textContent === "Check CID health";
    primary.push(compactAction(button, health ? "health" : "pin", health ? "CID health" : "Pin status"));
  }
  card.panel.append(...contentActions(card.panel, validCid ? cid : "", primary, { compact: true }));

  const technical = element("details", null, "request-import content-card-technical");
  const technicalList = element("dl", null, "content-card-metadata");
  const technicalFields = [["Requester wallet", requester || "Unspecified"], ["Request ID", record.id]];
  if (signed) technicalFields.push(["MOOP balance at preparation", preparation
    ? `Browser observation · ${formatMoopBalance(preparation.balance)} MOOP · ${formatRequestDate(preparation.checkedAt)}`
    : "No local check recorded"]);
  if (ens) technicalFields.push([matchingWallet && identity.ens ? "Verified ENS" : "ENS at preparation", ens]);
  if (originalCid && originalCid !== cid) technicalFields.push(["Original CID", originalCid]);
  if (verification?.error) technicalFields.push(["Verification details", verification.error]);
  if (signed && typeof record.sourceFeedId === "string" && /^sha256:[a-f0-9]{64}$/.test(record.sourceFeedId)) {
    technicalFields.push(["Source feed ID", record.sourceFeedId]);
  }
  setRequestMetadata(technicalList, technicalFields);
  technical.append(element("summary", "Technical details"), technicalList);
  if (!signed || verification.signer) {
    const exportable = signed ? record.envelope : record;
    technical.append(action("Request JSON tools", () => openExport(requestJsonFile(exportable, record.id, title))));
  }
  card.panel.append(technical, action("Delete locally", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await deleteRequest(record.id);
    } finally {
      button.disabled = false;
    }
  }));
  return card;
}
/* END: Local record display */

/* START: Dashboard filters and signed JSON import */
export function initializeDashboard(store, editDraft, onLocalRecords, volunteer, share, hive, openExport) {
  const search = document.querySelector("#cid-search");
  const filter = document.querySelector("#request-filter");
  const list = document.querySelector("#cid-list");
  const grid = createContentCardGrid(list, search);
  const empty = document.querySelector("#catalog-empty-message");
  const emptyTitle = empty.querySelector("h3");
  const emptyHint = empty.querySelector("p");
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
    const term = search.value.trim().toLowerCase();
    const matches = views.filter((view) => {
      const matchesFilter = filter.value === "all" ||
        (filter.value === "signed" && view.signed) ||
        (filter.value === "draft" && !view.signed) ||
        (filter.value === "expired" && view.verification?.expired);
      return matchesFilter && [view.title, view.cid, view.originalCid, view.requester]
        .some((value) => value.toLowerCase().includes(term));
    });
    grid.render(matches.map((view) => createRequestCard(
      view, identity, editDraft, deleteRequest, volunteer, share,
      view.verification?.signer && feedMembership.get(signedRequestFingerprint(view.record.envelope)), hive, openExport
    )));
    resultCount.textContent = `${matches.length} ${matches.length === 1 ? "request" : "requests"}`;
    empty.hidden = matches.length > 0 || Boolean(storageStatus.textContent);
    const filtering = Boolean(term) || filter.value !== "all";
    emptyTitle.textContent = filtering ? "No matching requests" : "No saved requests yet";
    emptyHint.textContent = filtering
      ? "Try a different search or filter." : "Create a Pin Request or import a signed request from Settings.";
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
    document.getElementById("hive-requests-count").textContent = readable ? String(views.length) : "—";
    document.getElementById("hive-requests-count-description").textContent = readable ?
      String(views.length) + " saved requests and drafts" : "Saved request count unavailable";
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

  bindSearchToolbar(search, filter, render);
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
      let text = importText.value;
      if (file && text.trim()) throw new Error("Choose a file or paste JSON before importing.");
      if (!file && !text.trim()) throw new Error("Paste signed request JSON or choose a file.");
      if (file?.size > MAX_JSON_BYTES) throw new Error("Signed request JSON must be 8 KB or smaller.");
      if (file) {
        const bytes = await file.arrayBuffer();
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
        catch { throw new Error("Signed request files must use valid UTF-8 text."); }
      }
      const envelope = parseSignedRequestJson(text);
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
