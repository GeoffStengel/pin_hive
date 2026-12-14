import { cidIdentity } from "./cid.js";
import { CONTENT_NAMES_KEY, createContentNameStore } from "./community-store.js";
import { bindSearchToolbar, showMessage } from "./ui.js";
import { cardIcon, createContentCardGrid } from "./content-cards.js";
import { reportDiagnostic } from "./logger.js";
import { createPinCard } from "./pin-history.js";
import { PIN_EVIDENCE_MAX_AGE_MS } from "./companion-config.js";
import { browserRequestBudget, cooldownMessage } from "./resource-protection.js";

const displayPageSize = 30;
const inventoryPageSize = 20;
const reserveInventoryRefresh = browserRequestBudget("pin-inventory-refresh", { cooldown: 15_000, limit: 30 });
const pinStatuses = {
  pinned: "Pinned on this device",
  "not-pinned": "Not pinned locally",
  direct: "Only starting block pinned",
  indirect: "Kept as part of another pin"
};

function inventoryPage(response, explicit, offset) {
  const entries = explicit ? response?.pins : response?.roots?.map?.((cid) => ({ cid, type: "recursive" }));
  const { total, nextOffset, revision } = response ?? {};
  if (!Array.isArray(entries) || !Number.isInteger(total) || total < offset || total > 999_999 ||
      entries.length > inventoryPageSize || entries.length > total - offset ||
      (offset < total && !entries.length) || (nextOffset !== null && (!entries.length || nextOffset !== offset + entries.length)) ||
      (nextOffset === null ? offset + entries.length !== total : nextOffset >= total) ||
      typeof revision !== "string" || !/^[a-z0-9-]{1,80}$/i.test(revision)) throw new Error("Invalid inventory page.");
  const pins = new Map();
  for (const { cid, type, name } of entries) {
    const canonical = cidIdentity(cid);
    if (pins.has(canonical) || !["recursive", "direct"].includes(type)) throw new Error("Invalid inventory entry.");
    const safeName = typeof name === "string" && name.length <= 80 &&
      !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name) ? name.trim() : "";
    pins.set(canonical, { type, name: safeName });
  }
  return { pins, total, nextOffset, revision, explicit };
}

/* START: Unified pinned content library and node-scoped inventory */
export function initializePinLibrary(localPinning, inspectHealth) {
  const get = (id) => document.getElementById(id);
  const list = get("pin-library-list");
  const search = get("pin-library-search");
  const filter = get("pin-library-filter");
  const grid = createContentCardGrid(list, search);
  const refresh = get("refresh-existing-pins");
  refresh.append(cardIcon("refresh"));
  const previous = get("previous-existing-pins");
  const next = get("more-existing-pins");
  const showMore = get("show-more-pins");
  const count = get("hive-pins-count");
  const countDescription = get("hive-pins-count-description");
  const status = get("existing-pins-message");
  const coverage = get("pin-library-coverage");
  const scopeSummary = get("pin-library-scope-summary");
  const empty = get("pin-library-empty");
  const resetSearch = get("pin-library-reset");
  const nameStatus = get("pin-name-storage-message");
  const store = createContentNameStore();
  const cards = new Map();
  let connectedNode;
  let selectedScope;
  let connectionRevision = 0;
  let activeView = false;
  let browsing = false;
  let inventory;
  let stale = false;
  let failure = "";
  let entries = [];
  let currentRecords = null;
  let legacyNames = new Set();
  let titles = new Map();
  let names = new Map();
  let visibleCount = displayPageSize;

  function readNames() {
    try {
      names = store.list();
      showMessage(nameStatus, "");
    } catch (error) {
      showMessage(nameStatus, error.message, true);
      reportDiagnostic({ component: "pin-library", operation: "content-names", stage: "response", code: "storage-failed" });
    }
  }

  async function saveName(cid, value) {
    let saved;
    try {
      saved = await store.save(cid, value, { suppressLegacy: legacyNames.has(cid) });
    } catch (error) {
      reportDiagnostic({ component: "pin-library", operation: "content-names", stage: "save-result", code: "storage-failed" });
      throw error;
    }
    if (!saved) return false;
    readNames();
    render();
    return true;
  }

  function model() {
    const result = new Map(entries.map((entry) => [entry.cid, { entry }]));
    if (inventory && connectedNode === selectedScope) {
      for (const [cid, pin] of inventory.pins) {
        const entry = currentRecords?.get(cid);
        result.set(cid, { entry, pin });
      }
    }
    return result;
  }

  function pinStatus(cid, entry, pin) {
    const current = !entry || entry.nodeId === connectedNode;
    if (!connectedNode || !current) return { status: "Current pin status unchecked." };
    const observation = localPinning.observedPin(cid);
    const state = observation?.state;
    if (state && Object.hasOwn(pinStatuses, state) && (!pin || (observation.source !== "inventory" && observation.checkedAt >= inventory.checkedAt))) {
      return { status: pinStatuses[state], checkedAt: observation.checkedAt, checkedLabel: "Local pin checked", verified: state === "pinned" };
    }
    if (!pin) return { status: state ? "Local status unavailable" : "Current pin status unchecked." };
    const lastInventoryCheck = { checkedAt: inventory.checkedAt, checkedLabel: "Inventory checked" };
    if (stale || Date.now() - inventory.checkedAt >= PIN_EVIDENCE_MAX_AGE_MS) {
      return { status: "Last seen in inventory · stale", ...lastInventoryCheck };
    }
    return { status: pinStatuses[pin.type === "recursive" ? "pinned" : "direct"], ...lastInventoryCheck, verified: true };
  }

  function render() {
    const historical = selectedScope != null && selectedScope !== connectedNode;
    const currentTotal = connectedNode && !stale ? inventory?.total : undefined;
    const kind = inventory?.explicit ? "direct and recursive pins" : "recursive pins";
    count.textContent = currentTotal == null ? "—" : String(currentTotal);
    countDescription.textContent = currentTotal == null ? "Local pin count unavailable" : currentTotal + " " + kind + " on the connected node";
    refresh.disabled = previous.disabled = next.disabled = !connectedNode || browsing || historical;
    refresh.setAttribute("aria-busy", String(browsing));
    list.setAttribute("aria-busy", String(browsing));
    previous.hidden = historical || !inventory?.offsets.at(-1);
    next.hidden = historical || inventory?.nextOffset == null;
    status.textContent = historical && connectedNode ? "Viewing contribution history. Select the connected node to see its inventory." :
      !connectedNode ? "Connect IPFS Desktop to see local inventory." :
      browsing ? (inventory ? "Refreshing local pins…" : "Loading local pins…") :
      failure ? failure + (inventory ? " Showing the last loaded page." : "") :
      stale ? "Local inventory is stale. Refresh to update it." :
      inventory ? (inventory.total ? inventory.total + " " + kind + " on this node." : "No " + kind + " found on this node.") :
      "Local inventory will load when you open My Pins.";
    status.classList.toggle("error", Boolean(failure && !historical && connectedNode && !browsing && !inventory));
    const current = inventory && !historical;
    const partial = current && inventory.pins.size < inventory.total;
    scopeSummary.textContent = partial ? "Searching this page and contributions" :
      !current ? "Searching recorded contributions" : inventory.explicit ? "" : "Recursive inventory only";
    const offset = current ? inventory.offsets.at(-1) : 0;
    const searchScope = partial ? "Search covers recorded contributions and local pins " + (offset + 1) + "–" +
      (offset + inventory.pins.size) + " of " + inventory.total + "." :
      current ? "Search covers contributions and the loaded inventory." :
        "Search covers recorded contributions until local inventory is available for this scope.";
    coverage.textContent = searchScope + (current && !inventory.explicit ?
      " This connection service does not list direct pins. Restart the current PinHive connection service and reconnect." :
      " The inventory lists explicit pin roots. Pins retained only through an ancestor have no separate entry.");
    const all = model();
    for (const [cid] of cards) if (!all.has(cid)) cards.delete(cid);
    const term = search.value.trim();
    const foldedTerm = term.toLowerCase();
    let matchingCid;
    if (term) {
      try { matchingCid = cidIdentity(term); } catch { /* A partial CID or a name is a text search. */ }
    }
    const matches = [];
    for (const [cid, { entry, pin }] of all) {
      if ((filter.value === "contributions" && !entry) || (filter.value === "other" && (entry || !currentRecords))) continue;
      const localName = names.has(cid) ? names.get(cid) : entry?.label;
      const title = titles.get(cid) || entry?.title;
      const displayName = localName || title || pin?.name || "Unnamed content";
      if (cid !== matchingCid && ![displayName, title, pin?.name, cid].some((value) => value?.toLowerCase().includes(foldedTerm))) continue;
      matches.push({ cid, entry, pin, localName, displayName });
    }
    const visible = matches.slice(0, visibleCount).map(({ cid, entry, pin, localName, displayName }) => {
      if (!cards.has(cid)) cards.set(cid, createPinCard(cid, inspectHealth, saveName));
      const card = cards.get(cid);
      card.update({ displayName, localName, bytes: entry?.bytes ?? (connectedNode && !historical ? localPinning.measuredSize(cid) : null),
        confirmedAt: entry?.confirmedAt, classification: entry ? "PinHive contribution" :
          currentRecords ? "Existing IPFS pin" : "IPFS pin · contribution history unavailable",
        ...pinStatus(cid, entry, pin) });
      return card;
    });
    grid.render(visible);
    showMore.hidden = matches.length <= visibleCount;
    empty.hidden = Boolean(matches.length || browsing);
    resetSearch.hidden = empty.hidden || (!term && filter.value === "all");
    empty.textContent = term || filter.value !== "all" ? "No matches in the available results." :
      inventory && !historical && !stale ? "No pinned content or contributions to show." : "No recorded contributions in this view.";
  }

  async function load(direction = "refresh", manual = false) {
    if (!connectedNode || browsing || selectedScope !== connectedNode) return;
    const expected = connectionRevision;
    const oldPage = inventory;
    const offsets = direction !== "refresh" && oldPage ? [...oldPage.offsets] : [0];
    if (direction === "next" && oldPage?.nextOffset != null) offsets.push(oldPage.nextOffset);
    if (direction === "previous" && offsets.length > 1) offsets.pop();
    const offset = offsets.at(-1);
    browsing = true;
    failure = "";
    render();
    let restart = false;
    try {
      if (manual) {
        const nextAt = await reserveInventoryRefresh();
        if (connectionRevision !== expected) return;
        if (nextAt) {
          failure = cooldownMessage(nextAt);
          return;
        }
      }
      const { response, explicit } = await localPinning.pinInventory(offset);
      if (connectionRevision !== expected) return;
      if (response?.nodeId !== connectedNode || response?.state) {
        failure = "Local inventory could not be verified.";
        stale = true;
        return;
      }
      let page;
      try {
        page = inventoryPage(response, explicit, offset);
      } catch (error) {
        reportDiagnostic({ component: "pin-library", operation: "list-pins", stage: "response",
          code: "unexpected-response", expected: "valid-response", observed: "malformed" });
        throw error;
      }
      if (direction !== "refresh" && oldPage?.revision !== page.revision) {
        stale = true;
        restart = true;
        return;
      }
      inventory = { ...page, offsets, checkedAt: Date.now() };
      stale = false;
      visibleCount = displayPageSize;
    } catch (error) {
      if (connectionRevision === expected) {
        stale = true;
        failure = error.status === 429 ? error.message : error.status === 409 ?
          "IPFS Desktop is busy. Try refreshing after the current operation." : "Could not load local pins.";
      }
    } finally {
      browsing = false;
      if (expected === connectionRevision) {
        localPinning.recordInventoryEvidence(connectedNode, stale ? null : inventory?.pins, inventory?.checkedAt);
      }
      render();
      if (activeView && (restart || expected !== connectionRevision)) void load();
    }
  }

  function refreshIfNeeded() {
    if (activeView && connectedNode && selectedScope === connectedNode &&
        (!inventory || stale || Date.now() - inventory.checkedAt >= PIN_EVIDENCE_MAX_AGE_MS)) void load();
  }

  bindSearchToolbar(search, filter, () => { visibleCount = displayPageSize; render(); });
  resetSearch.addEventListener("click", () => {
    search.value = "";
    filter.value = "all";
    visibleCount = displayPageSize;
    render();
    search.focus();
  });
  showMore.addEventListener("click", () => {
    const firstNew = visibleCount;
    visibleCount += displayPageSize;
    render();
    list.querySelectorAll(".content-card")[firstNew]?.querySelector("button:not([disabled])")?.focus();
  });
  refresh.addEventListener("click", () => void load("refresh", true));
  previous.addEventListener("click", () => void load("previous"));
  next.addEventListener("click", () => void load("next"));
  window.addEventListener("storage", ({ key }) => {
    if (key === CONTENT_NAMES_KEY || key === null) {
      readNames();
      render();
    }
  });
  readNames();
  render();

  return {
    setActive(active) {
      activeView = active;
      refreshIfNeeded();
    },
    setNode(node) {
      if (node === connectedNode) return;
      connectedNode = node;
      connectionRevision++;
      inventory = undefined;
      stale = false;
      failure = "";
      render();
      queueMicrotask(refreshIfNeeded);
    },
    capabilityChanged() {
      if (!inventory && !browsing) return;
      connectionRevision++;
      stale = true;
      localPinning.recordInventoryEvidence(connectedNode, null);
      render();
      queueMicrotask(refreshIfNeeded);
    },
    inventoryChanged(node) {
      if (node === connectedNode && inventory) {
        stale = true;
        localPinning.recordInventoryEvidence(node, null);
        render();
      }
    },
    setContributions(scope, selected, all) {
      const scopeChanged = selectedScope !== scope;
      if (scopeChanged) {
        grid.render([]);
        cards.clear();
        visibleCount = displayPageSize;
      }
      selectedScope = scope;
      entries = selected;
      currentRecords = all ? new Map(all.filter(({ nodeId }) => nodeId === connectedNode).map((entry) => [entry.cid, entry])) : null;
      legacyNames = new Set(all?.filter(({ label }) => label).map(({ cid }) => cid));
      render();
      if (scopeChanged) refreshIfNeeded();
    },
    setTitles(knownTitles) {
      titles = knownTitles;
      render();
    },
    updateEvidence: render
  };
}
/* END: Unified pinned content library and node-scoped inventory */
