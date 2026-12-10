import { APP_CONFIG, APP_VERSION } from "./config.js";
import { cidIdentity, parseCidInput } from "./cid.js";
import { initializeCommunityFeeds } from "./community.js";
import { createPinContributionStore, LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY } from "./community-store.js";
import { initializeVolunteerPinning } from "./volunteer.js";
import { initializeLocalPinning } from "./local-pinning.js";
import { initializeCidHealth } from "./health.js";
import { initializePinLibrary } from "./pin-library.js";
import { initializeNodeActivity } from "./node-activity.js";
import { initializeBandwidthDashboard } from "./bandwidth-dashboard.js";
import { formatStorageSize } from "./storage-size.js";
import { calculateStoragePlan, parsePlanMegabytes, planMegabytes, readStoragePreference } from "./storage-plan.js";
import { initializeHive } from "./hive.js";
import { initializeDiagnostics } from "./diagnostics.js";
import { initializeContentViewer } from "./content-viewer.js";
import { browserRequestBudget, cooldownMessage } from "./resource-protection.js";
import { notify } from "./notifications.js";
import { createWalletSession, discoverWalletProviders, formatMoopBalance } from "./wallet.js";
import { initializeSettings, initializeTour, initializeWorkspaces, resetDisclosures } from "./workspaces.js";
import { createRequestStore } from "./request-store.js";
import { createRequest, currentUnixTime, parseRequestTitle, requireValidSignature, signRequest } from "./requests.js";
import {
  copyText, element, formatRequestDate, initializeDashboard,
  requestJsonFile, setRequestMetadata, showMessage
} from "./dashboard.js";

initializeDiagnostics();
document.getElementById("app-version").textContent = "v" + APP_VERSION;
document.getElementById("preserve-version").textContent = "v" + APP_VERSION;
const releaseSize = document.getElementById("preserve-size");
const releaseBytes = BigInt(releaseSize.dataset.releaseBytes);
if (releaseBytes > 0n) {
  releaseSize.textContent = formatStorageSize(releaseBytes);
  releaseSize.title = formatStorageSize(releaseBytes, { exact: true });
} else releaseSize.textContent = "Build size unavailable";

/* START: Shared CID and Pin operations */
const cidInput = document.querySelector("#cid-input");
const pinEntry = document.querySelector("#pin-cid-form");
const pinEntryHeading = document.querySelector("#pin-entry-heading");
const pinEntryIntro = document.querySelector("#pin-entry-intro");
const pinEntryActions = document.querySelector("#pin-entry-actions");
const previewSection = document.getElementById("pin-viewer-section");
const previewDisclosure = document.getElementById("pin-viewer-disclosure");
const previewMount = document.getElementById("pin-preview-mount");
const previewControls = document.getElementById("pin-preview-controls");
const previewButton = document.getElementById("preview-entered-cid");
const clearCid = document.getElementById("clear-preview-cid");
const backToPin = document.querySelector("#back-to-pin");
const requestPanel = document.querySelector("#request-panel");
const helpPanel = document.querySelector("#help-panel");
const localPanel = document.querySelector("#local-pin-panel");
const healthPanel = document.querySelector("#cid-health");
const pinMessage = document.querySelector("#pin-cid-message");
const requestOperation = document.querySelector("#request-preservation");
const healthOperation = document.querySelector("#open-cid-health");
const useRoot = document.querySelector("#use-root-cid");
let candidateRoot = null;
let pinMode = "entry";
let suspendedRequestCid = "";
let settings;

function showPinMode(mode) {
  const staysInPinEntry = ["entry", "local"].includes(pinMode) && ["entry", "local"].includes(mode);
  if (mode !== pinMode && !staysInPinEntry) {
    resetDisclosures(document.getElementById("pin-workspace"));
    settings?.dismiss();
    document.getElementById("main-content").scrollTop = 0;
  }
  pinMode = mode;
  const contextual = mode === "request" || mode === "health";
  requestPanel.hidden = mode !== "request";
  healthPanel.hidden = mode !== "health";
  helpPanel.hidden = contextual;
  localPanel.hidden = mode !== "local";
  pinEntry.hidden = false;
  pinEntryHeading.hidden = contextual;
  pinEntryIntro.hidden = contextual;
  pinEntryActions.hidden = contextual;
  previewSection.hidden = contextual;
  previewControls.hidden = contextual;
  backToPin.hidden = !contextual;
  requestOperation.setAttribute("aria-expanded", String(mode === "request"));
  healthOperation.setAttribute("aria-expanded", String(mode === "health"));
  cidInput.readOnly = mode === "request" && Boolean(requestPanel.querySelector("#request-review:not([hidden]), #request-saved:not([hidden])"));
  showMessage(pinMessage, "");
  cidInput.removeAttribute("aria-invalid");
}

const workspaces = initializeWorkspaces((mode) => {
  showPinMode(mode === "manual" ? "entry" : mode);
  if (mode === "manual") queueMicrotask(() => volunteer.openManual(cidInput.value));
});
initializeTour(workspaces.previewStorage);
function openPin(mode, cid) {
  workspaces.show("pin");
  if (cid !== undefined) selectSharedCid(cid);
  showPinMode(mode);
}

function returnToPinEntry({ message = "", keepScroll = false } = {}) {
  if (pinMode === "request") suspendedRequestCid = cidInput.value;
  openPin("entry");
  showMessage(pinMessage, message);
  if (!keepScroll) document.querySelector("#main-content").scrollTop = 0;
  (keepScroll ? document.getElementById("pin-to-device") : cidInput).focus({ preventScroll: true });
}
backToPin.addEventListener("click", () => returnToPinEntry());

function selectSharedCid(cid) {
  if (cidInput.value !== cid) {
    cidInput.value = cid;
    cidInput.dispatchEvent(new Event("input"));
  }
}

function resolveCidInput(message = pinMessage) {
  try {
    const target = parseCidInput(cidInput.value);
    cidInput.removeAttribute("aria-invalid");
    if (target.nestedPath) {
      candidateRoot = target.cid;
      useRoot.hidden = false;
      showMessage(pinMessage, "This link points to a nested path. Choose Use root CID to work with the whole root.");
      useRoot.focus();
      return null;
    }
    if (target.linked) selectSharedCid(target.cid);
    return target;
  } catch (error) {
    showMessage(message, error.message, true);
    if (message === pinMessage) cidInput.setAttribute("aria-invalid", "true");
    notify(error.message, { type: "error", announce: false });
    return null;
  }
}

useRoot.addEventListener("click", () => {
  if (!candidateRoot) return;
  selectSharedCid(candidateRoot);
  showMessage(pinMessage, "Root CID selected. Choose an action to continue.");
  cidInput.focus();
});
/* END: Shared CID and Pin operations */

/* START: Storage capacity calculator */
const storageAmountSelect = document.querySelector("#storage-amount");
const customStorageField = document.querySelector("#custom-storage-field");
const customStorageAmount = document.querySelector("#custom-storage-amount");
const savePreferencesButton = document.querySelector("#save-preferences-button");
const preferencesMessage = document.querySelector("#preferences-message");
const capacityValue = document.querySelector("#capacity-value");
const pinCountValue = document.querySelector("#pin-count-value");
const remainingStorageValue = document.querySelector("#remaining-storage-value");
const storageMeasured = document.querySelector("#storage-measured");
const storageMeasuredBytes = document.querySelector("#storage-measured-bytes");
const planRing = document.querySelector("#storage-plan-ring");
const planUsage = document.querySelector("#storage-plan-usage");
const planDescription = document.querySelector("#storage-plan-description");
const storageVerification = document.querySelector("#storage-verified-content");
const storageOverage = document.querySelector("#storage-overage");
const frameCapacity = document.querySelector("#frame-capacity");
const frameContributions = document.querySelector("#frame-contributions");
const contributionSummary = document.querySelector("#pin-contribution-summary");
const contributionCount = document.querySelector("#pin-history-count");
const contributionMeasured = document.querySelector("#pin-history-size");
const contributionCountLabel = document.querySelector("#pin-history-count-label");
const contributionSizeLabel = document.querySelector("#pin-history-size-label");
const olderContributionSummary = document.querySelector("#older-contribution-summary");
const contributions = createPinContributionStore();
const scopeControls = [...document.querySelectorAll("[data-contribution-scope]")];
const historySource = document.querySelector("#pin-history-source");
const storageSource = document.querySelector("#storage-history-source");
const unassignedScope = "unassigned";
let connectedNode = null;
let selectedScope = null;
let requestTitles = new Map();
let discoveredTitles = new Map();
let verificationEntries = [];

function selectedPlanBytes() {
  if (storageAmountSelect.value !== "custom") return parsePlanMegabytes(storageAmountSelect.value);
  return customStorageAmount.validity.valid ? parsePlanMegabytes(customStorageAmount.value) : null;
}

function scopedContributions(entries) {
  const scopes = new Set(entries.map(({ nodeId }) => nodeId ?? unassignedScope));
  if (connectedNode) scopes.add(connectedNode);
  if (!scopes.has(selectedScope)) selectedScope = connectedNode ?? scopes.values().next().value ?? null;
  const abbreviate = (node) => `${node.slice(0, 8)}…${node.slice(-5)}`;
  const labels = [...scopes].map((node) => [node, node === unassignedScope ? "Older records · node unknown" :
    `${node === connectedNode ? "Connected node" : "Node history"} · ${abbreviate(node)}`]);
  for (const select of scopeControls) {
    select.closest("[data-scope-field]").hidden = scopes.size < 2;
    select.replaceChildren(...labels.map(([node, label]) => {
      const option = element("option", label);
      option.value = node;
      return option;
    }));
    select.value = selectedScope ?? "";
  }
  const source = labels.find(([node]) => node === selectedScope)?.[1] ?? "No saved contribution history.";
  storageSource.textContent = source;
  historySource.textContent = selectedScope === unassignedScope ? "Older records · node unknown" : "Viewing historical node records";
  historySource.hidden = !selectedScope || selectedScope === connectedNode;
  return entries.filter(({ nodeId }) => (nodeId ?? unassignedScope) === selectedScope);
}

function renderPlanRing(plan, allUnknown) {
  storageOverage.hidden = !plan || plan.overage === 0n;
  planRing.dataset.unknown = String(!plan || allUnknown);
  planRing.dataset.emptyPlan = String(plan?.capacity === 0n);
  if (plan) {
    storageOverage.textContent = `${formatStorageSize(plan.overage)} above planned capacity.`;
  }
  const fraction = plan?.capacity && !allUnknown ? Number(plan.withinPlan) / Number(plan.capacity) : 0;
  planRing.style.setProperty("--plan-used", `${fraction * 100}%`);
  if (plan?.capacity && !allUnknown) {
    const measured = plan.withinPlan + plan.overage;
    const tenths = (measured * 1000n + plan.capacity / 2n) / plan.capacity;
    const percentage = measured && !tenths ? "<0.1" : (Number(tenths) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
    planUsage.textContent = tenths >= 10_000n ? "999%+" : percentage + "%";
    planUsage.setAttribute("aria-label", percentage + "% of plan used by measured contributions");
    planUsage.title = percentage + "% of plan used by measured contributions";
  } else {
    planUsage.textContent = "—";
    planUsage.setAttribute("aria-label", "Usage unavailable");
    planUsage.removeAttribute("title");
  }
}

function updateStorageVerification() {
  if (!connectedNode || selectedScope !== connectedNode) {
    storageVerification.textContent = "Unavailable for this scope";
    return;
  }
  const states = verificationEntries.map(({ cid }) => localPinning.observedPin(cid)?.state)
    .filter((state) => ["pinned", "not-pinned", "direct", "indirect"].includes(state));
  storageVerification.textContent = states.length ?
    `${states.filter((state) => state === "pinned").length} verified of ${states.length} checked` : "Not checked";
}

function summarizeContributions(entries) {
  return {
    measuredBytes: entries.reduce((total, { bytes }) => total + BigInt(bytes ?? "0"), 0n),
    unknown: entries.filter(({ bytes }) => bytes === null).length
  };
}

function contributionSize(count, { measuredBytes, unknown }) {
  return count && count === unknown ? "— measured" : `${formatStorageSize(measuredBytes)} measured`;
}

function describeStorageFit(bytes) {
  if (bytes == null) return "Size unknown. It may exceed your plan.";
  const amount = selectedPlanBytes();
  if (amount === null || !connectedNode) return "Remaining planned capacity is unavailable.";
  try {
    const entries = contributions.list().filter(({ nodeId }) => nodeId === connectedNode);
    const { measuredBytes, unknown } = summarizeContributions(entries);
    if (amount > 0n && unknown > 0 && unknown === entries.length) return "Remaining planned capacity is unknown because recorded sizes are unavailable.";
    const { remaining } = calculateStoragePlan(amount, measuredBytes);
    const label = `${formatStorageSize(remaining)} planned remaining${unknown ? " before unmeasured pins" : ""}.`;
    return `${label} ${BigInt(bytes) > remaining ? "Content exceeds this estimate." : "Content fits within this estimate."}`;
  } catch {
    return "Remaining planned capacity is unavailable.";
  }
}

function updateStoragePreview() {
  customStorageField.hidden = storageAmountSelect.value !== "custom";
  const capacity = selectedPlanBytes();
  const label = capacity === null ? "—" : formatStorageSize(capacity);
  const exploreContributions = document.getElementById("explore-contribution-count");
  exploreContributions.textContent = connectedNode ? "Contribution history unavailable" : "No IPFS node connected";
  capacityValue.textContent = label;
  pinCountValue.textContent = capacity === null ? "—" : String(capacity / (BigInt(APP_CONFIG.maximumCidSizeMb) * 1_000_000n));
  frameCapacity.textContent = capacity === null ? "Choose a valid contribution plan" : `${label} planned`;

  try {
    const allEntries = contributions.list();
    const entries = scopedContributions(allEntries);
    verificationEntries = entries;
    updateStorageVerification();
    const totals = summarizeContributions(entries);
    const { measuredBytes, unknown } = totals;
    const allUnknown = unknown > 0 && unknown === entries.length;
    const plan = calculateStoragePlan(capacity, measuredBytes);
    renderPlanRing(plan, allUnknown);
    remainingStorageValue.textContent = plan && (capacity === 0n || !allUnknown) ? formatStorageSize(plan.remaining) : "—";
    planDescription.textContent = !plan ? "Plan unavailable" : capacity === 0n ? "No planned pin capacity" :
      allUnknown ? "Contribution size unknown" : unknown ? `Remaining before ${unknown} unmeasured ${unknown === 1 ? "pin" : "pins"}.` : "";
    planDescription.hidden = !planDescription.textContent;
    storageMeasured.textContent = allUnknown ? "—" : formatStorageSize(measuredBytes);
    storageMeasuredBytes.textContent = allUnknown ? "—" : formatStorageSize(measuredBytes, { exact: true });
    const headerEntries = connectedNode ? allEntries.filter(({ nodeId }) => nodeId === connectedNode) : entries;
    const headerCount = headerEntries.length;
    if (connectedNode) exploreContributions.textContent = `${headerCount} confirmed ${headerCount === 1 ? "contribution" : "contributions"} recorded for this node`;
    const headerStatus = connectedNode || !headerCount ? "confirmed" : "recorded";
    frameContributions.textContent = `${headerCount} ${headerStatus} · ${contributionSize(headerCount, summarizeContributions(headerEntries))}`;
    const older = allEntries.filter(({ nodeId }) => nodeId === null);
    olderContributionSummary.hidden = !older.length || selectedScope === unassignedScope;
    olderContributionSummary.textContent = `Older records (node unknown) · ${older.length} recorded · ${contributionSize(older.length, summarizeContributions(older))}`;
    contributionCount.textContent = String(entries.length);
    contributionCountLabel.textContent = entries.length === 1 ? "recorded contribution" : "recorded contributions";
    contributionMeasured.textContent = allUnknown ? "—" : formatStorageSize(measuredBytes);
    contributionSizeLabel.hidden = allUnknown;
    showMessage(contributionSummary, unknown ? `${unknown} ${unknown === 1 ? "record has" : "records have"} no measured size.` : "");
    pinLibrary.setContributions(selectedScope, entries, allEntries);
  } catch (error) {
    remainingStorageValue.textContent = "Unavailable";
    frameContributions.textContent = "Contribution history unavailable";
    storageMeasured.textContent = "Unavailable";
    storageMeasuredBytes.textContent = "Unavailable";
    planDescription.textContent = "Contribution history unavailable";
    planDescription.hidden = false;
    renderPlanRing(null, true);
    verificationEntries = [];
    storageVerification.textContent = "Unavailable";
    olderContributionSummary.hidden = true;
    contributionCount.textContent = contributionMeasured.textContent = "—";
    contributionCountLabel.textContent = "recorded contributions";
    contributionSizeLabel.hidden = false;
    pinLibrary.setContributions(connectedNode, [], null);
    showMessage(contributionSummary, error.message, true);
  }
}

function loadStoragePreferences() {
  try {
    const { bytes, custom } = readStoragePreference(localStorage);
    const amount = planMegabytes(bytes);
    if (!custom && [...storageAmountSelect.options].some((option) => option.value === amount)) {
      storageAmountSelect.value = amount;
    } else {
      storageAmountSelect.value = "custom";
      customStorageAmount.value = amount;
    }
  } catch {
    storageAmountSelect.value = "custom";
    customStorageAmount.value = "";
    showMessage(preferencesMessage, "Saved preferences could not be read. Choose a contribution amount to continue.", true);
  }
  updateStoragePreview();
}

function saveStoragePreferences() {
  const bytes = selectedPlanBytes();
  if (bytes === null) {
    showMessage(preferencesMessage, "Enter a contribution from 0 to 10,000,000 MB with up to six decimal places.", true);
    customStorageAmount.focus();
    return;
  }
  try {
    localStorage.setItem(APP_CONFIG.preferencesStorageKey, JSON.stringify({
      version: 2, planBytes: String(bytes), custom: storageAmountSelect.value === "custom"
    }));
    showMessage(preferencesMessage, "Storage preferences saved in this browser.");
    notify("Storage preferences saved.", { type: "success", duration: 3000, key: "preferences-saved", announce: false });
  } catch {
    showMessage(preferencesMessage, "Unable to save preferences in this browser.", true);
  }
}

storageAmountSelect.addEventListener("change", updateStoragePreview);
customStorageAmount.addEventListener("input", updateStoragePreview);
savePreferencesButton.addEventListener("click", saveStoragePreferences);
for (const scope of scopeControls) {
  scope.addEventListener("change", () => {
    selectedScope = scope.value;
    updateStoragePreview();
  });
}
document.querySelector("#view-pinned-history").addEventListener("click", () => {
  if (connectedNode) {
    selectedScope = connectedNode;
    updateStoragePreview();
  }
});
window.addEventListener("storage", ({ key }) => {
  if ([PIN_CONTRIBUTIONS_KEY, LEGACY_PIN_CONTRIBUTIONS_KEY, null].includes(key)) updateStoragePreview();
});
/* END: Storage capacity calculator */

/* START: Request review and signing */
const cidForm = document.querySelector("#cid-form");
const titleInput = document.querySelector("#cid-title");
const titleMessage = document.querySelector("#cid-title-message");
titleInput.addEventListener("input", () => {
  titleInput.removeAttribute("aria-invalid");
  showMessage(titleMessage, "");
});
const formStatus = document.querySelector("#cid-form-message");
const reviewButton = document.querySelector("#prepare-pin-request-button");
const saveDraftButton = document.querySelector("#save-draft-button");
const reviewPanel = document.querySelector("#request-review");
const reviewHeading = document.querySelector("#review-heading");
const reviewDescription = document.querySelector("#review-description");
const reviewDetails = document.querySelector("#review-details");
const savedRequest = document.querySelector("#request-saved");
const savedHeading = document.querySelector("#request-saved-heading");
const savedDetails = document.querySelector("#request-saved-details");
const savedPublisher = document.querySelector("#request-saved-publisher");
const signButton = document.querySelector("#sign-request-button");
const editButton = document.querySelector("#edit-request-button");
const recoveryActions = document.querySelector("#request-recovery");

function openAdvanced(id) {
  settings.open("advanced", document.getElementById(id));
}

function openExport(file) {
  settings.openExport(file);
}

const store = createRequestStore();
const localPinning = initializeLocalPinning({
  openConnection: () => settings.open("connection"), contributions,
  onContributionsChanged() {
    updateStoragePreview();
    community.refreshLocalEvidence();
  },
  onNodeChanged, onPinCompleted: (node) => pinLibrary.inventoryChanged(node),
  onInventoryCapabilityChanged: () => pinLibrary.capabilityChanged(),
  onActivityCapabilityChanged: () => nodeActivity.capabilityChanged(),
  returnToPinEntry, describeStorageFit,
  resumePin: (cid) => openPin("local", cid),
  returnToExplore(fingerprint) {
    workspaces.show("explore");
    community.focusRequest(fingerprint);
  },
  openManual() {
    volunteer.openManual(cidInput.value);
  }
});
const pinLibrary = initializePinLibrary(localPinning, inspectHealth);
const nodeActivity = initializeNodeActivity(localPinning);
const bandwidthDashboard = initializeBandwidthDashboard(localPinning);
const contentViewer = initializeContentViewer(localPinning);
const health = initializeCidHealth(localPinning, (cid) => {
  settings.navigate(() => {
    openPin("health", cid);
    health.select(cid, true);
  });
}, resolveCidInput);
const volunteer = initializeVolunteerPinning(openPin, localPinning, inspectHealth, () => openAdvanced("manual-pinning"));
const hive = initializeHive(() => community.refreshPublicPublication());
const community = initializeCommunityFeeds(store, () => dashboard.reload(), volunteer, {
  companion: localPinning, hive, inspectPublication: contentViewer.openPublication,
  openPublications: () => workspaces.show("my-hive", "publications"),
  openRequests() {
    workspaces.show("my-hive", "requests");
    document.querySelector("#share-community-feed").focus();
  },
  onFeedMembership: (membership) => dashboard.setFeedMembership(membership),
  onDiscoveredTitles(titles) {
    discoveredTitles = titles;
    pinLibrary.setTitles(new Map([...discoveredTitles, ...requestTitles]));
  },
  openExport,
  openPublisherTools: () => openAdvanced("feed-advanced"),
  preparePublisherSignature() {
    const snapshot = wallet.snapshot();
    if (!snapshot.address) throw new Error("Connect an Ethereum wallet to sign as a feed publisher.");
    return {
      publisherAddress: snapshot.address,
      async sign(payload) {
        await wallet.confirmIdentity(snapshot);
        let signature;
        try {
          signature = await wallet.provider().request({
            method: "eth_signTypedData_v4", params: [snapshot.address, JSON.stringify(payload)]
          });
        } catch (error) {
          throw new Error(error?.code === 4001 ? "You declined the publisher signature." : "The wallet could not sign the feed snapshot.");
        }
        await wallet.confirmIdentity(snapshot);
        return signature;
      }
    };
  }
});
const dashboard = initializeDashboard(store, openDraft, (views, readable) => {
  community.setLocalRecords(views, readable);
  requestTitles = new Map(views.filter(({ verification, validCid }) => verification?.signer && validCid)
    .map(({ cid, title }) => [cidIdentity(cid), title]));
  pinLibrary.setTitles(new Map([...discoveredTitles, ...requestTitles]));
  updateStoragePreview();
}, volunteer, community.openComposer, hive, openExport);
workspaces.onChange((workspace, subsection, previousWorkspace) => {
  settings?.dismiss();
  pinLibrary.setActive(workspace === "my-hive" && subsection === "pins");
  const personal = workspace === "storage" && subsection === "personal";
  community.setAuditActive(workspace === "explore" || (workspace === "storage" && subsection === "community"));
  nodeActivity.setActive(personal);
  bandwidthDashboard.setActive(personal);
  if (workspace === "storage" && subsection === "community") void community.enterCommunityStorage();
  else community.leaveCommunityStorage();
  if (workspace === "my-hive" && subsection === "publications") community.resumePublicationReview();
  if (workspace === "explore") community.enterExplore();
  if (workspace !== "explore") community.leaveExplore();
  if (previousWorkspace === "pin" && workspace !== "pin") {
    if (pinMode === "request") suspendedRequestCid = cidInput.value;
    localPinning.leaveWorkspace();
    health.reset();
    showPinMode("entry");
    selectSharedCid("");
    clearPinValidation();
    previewDisclosure.open = true;
    if (!signing && !pendingSignature && !review && savedRequest.hidden) {
      showMessage(formStatus, "");
      showMessage(titleMessage, "");
      titleInput.removeAttribute("aria-invalid");
    }
  }
});
community.setAuditActive(!document.getElementById("community-feeds").hidden ||
  !document.getElementById("community-storage").closest("[hidden]"));
if (!document.getElementById("community-feeds").hidden) community.enterExplore();
if (!document.getElementById("volunteer").hidden) {
  const personal = !document.getElementById("personal-storage").hidden;
  nodeActivity.setActive(personal);
  bandwidthDashboard.setActive(personal);
  if (!personal) void community.enterCommunityStorage();
}
localPinning.onEvidence(() => {
  community.refreshSizeOrder();
  community.refreshLocalEvidence();
  updateStorageVerification();
  pinLibrary.updateEvidence();
});
let walletStatus = "disconnected";
let editingDraftId = null;
let review = null;
let pendingSignature = null;
let signing = false;
let savingDraft = false;

function inspectHealth(cid) {
  openPin("health", cid);
  void health.check();
}

function focusRequestStep() {
  if (review || !savedRequest.hidden) {
    (review ? reviewHeading : savedHeading).focus();
    return;
  }
  if (!cidInput.value.trim()) {
    cidInput.focus();
    return;
  }
  if (resolveCidInput()) titleInput.focus();
  else if (!candidateRoot) cidInput.focus();
}

pinEntry.addEventListener("submit", (event) => {
  event.preventDefault();
  if (pinMode === "health") {
    void health.check();
    return;
  }
  if (pinMode === "request") {
    focusRequestStep();
    return;
  }
  const target = resolveCidInput();
  if (!target) return;
  openPin("local");
  localPinning.select(target.cid);
  void localPinning.startPin();
});
requestOperation.addEventListener("click", () => {
  selectSharedCid(review?.originalCid || (savedRequest.hidden && cidInput.value) || suspendedRequestCid);
  showPinMode("request");
  focusRequestStep();
});
healthOperation.addEventListener("click", () => inspectHealth(cidInput.value));
previewButton.addEventListener("click", () => {
  const target = resolveCidInput();
  if (!target) return;
  previewDisclosure.open = true;
  void contentViewer.openCID(target.cid, previewButton, { mount: previewMount });
});
function clearPinValidation() {
  candidateRoot = null;
  useRoot.hidden = true;
  cidInput.removeAttribute("aria-invalid");
  showMessage(pinMessage, "");
}

cidInput.addEventListener("input", (event) => {
  clearPinValidation();
  if (event.isTrusted && !savedRequest.hidden) {
    closeReview();
    showMessage(formStatus, "");
  }
  const empty = !cidInput.value.trim();
  previewButton.disabled = empty;
  clearCid.hidden = !cidInput.value;
  contentViewer.inputChanged(cidInput.value);
  if (pinMode === "local") {
    let root;
    try {
      const target = parseCidInput(cidInput.value);
      if (!target.nestedPath) root = target.cid;
    } catch { /* A partial input does not identify the current pin target. */ }
    if (!localPinning.matchesSelection(root)) {
      localPinning.select(null);
      showPinMode("entry");
    }
  }
});
clearCid.addEventListener("click", () => {
  selectSharedCid("");
  clearPinValidation();
  cidInput.focus();
});

function updateRequestActions() {
  reviewButton.disabled = walletStatus !== "eligible" || savingDraft;
  saveDraftButton.disabled = savingDraft;
  signButton.disabled = signing || (!pendingSignature && walletStatus !== "eligible");
  signButton.setAttribute("aria-busy", String(signing));
  editButton.disabled = signing;
  signButton.textContent = signing ? "Working…" : pendingSignature ? "Retry local save" : "Sign and save";
  editButton.textContent = pendingSignature ? "Discard signature" : "Edit details";
  recoveryActions.hidden = !pendingSignature || signing;
}

function closeReview({ focus = false, clearForm = false } = {}) {
  review = null;
  pendingSignature = null;
  reviewPanel.hidden = true;
  savedRequest.hidden = true;
  savedPublisher.replaceChildren();
  cidForm.hidden = false;
  cidInput.readOnly = false;
  if (clearForm) {
    suspendedRequestCid = "";
    cidForm.reset();
    titleInput.removeAttribute("aria-invalid");
    showMessage(titleMessage, "");
    editingDraftId = null;
  }
  updateRequestActions();
  if (focus && !requestPanel.hidden) cidInput.focus();
}

function showSavedRequest(envelope) {
  const { title, cid } = envelope.request;
  closeReview({ clearForm: true });
  setRequestMetadata(savedDetails, [["Content title", title], ["CID", cid]]);
  savedPublisher.replaceChildren(hive.requestActions(envelope, false, { primarySubmit: true }));
  cidForm.hidden = true;
  suspendedRequestCid = cid;
  cidInput.readOnly = pinMode === "request";
  savedRequest.hidden = false;
  if (!requestPanel.closest("[hidden]")) savedHeading.focus();
}

function openDraft(draft) {
  if (signing || savingDraft || pendingSignature) {
    if (review) selectSharedCid(review.originalCid);
    openPin("request");
    (reviewPanel.hidden ? cidInput : reviewHeading).focus();
    return;
  }
  closeReview();
  editingDraftId = draft.id;
  titleInput.value = draft.title || "";
  openPin("request", draft.originalCid || draft.cid || "");
  showMessage(formStatus, "Draft opened. Edit its details or connect an eligible wallet to sign it.");
  cidInput.focus();
}

function openReview(content) {
  const walletSnapshot = wallet.snapshot();
  const request = createRequest(content, walletSnapshot.address);
  review = { request, walletSnapshot, originalCid: content.original, draftId: editingDraftId };
  const allowance = document.querySelector("#hive-review-allowance");
  allowance.hidden = !hive.available;
  if (hive.available) {
    showMessage(allowance, "Checking the Founding Hive request size allowance…");
    void hive.allowance(request.requester).then((message) => {
      if (review?.request === request) showMessage(allowance, message);
    }).catch((error) => {
      if (review?.request === request) showMessage(allowance, error.message, true);
    });
  }
  reviewHeading.textContent = "Review your pin request";
  reviewDescription.textContent = "Your wallet signs an EIP-712 message with these details. Signing is gasless and leaves your token balance unchanged.";
  setRequestMetadata(reviewDetails, [
    ["Content title", request.title],
    ["CID", request.cid],
    ["Requester wallet", request.requester],
    ["Expires", formatRequestDate(request.expiresAt)]
  ]);
  document.querySelector("#review-technical").open = false;
  setRequestMetadata(document.querySelector("#review-technical-metadata"), [
    ...(content.original === request.cid ? [] : [["Original CID", content.original]]),
    ["Network", "Ethereum mainnet (chain ID 1)"],
    ["MOOP contract", request.tokenContract],
    ["Created", formatRequestDate(request.createdAt)],
    ["Request ID", request.requestId],
    ["Protocol version", request.protocolVersion]
  ]);
  cidForm.hidden = true;
  reviewPanel.hidden = false;
  cidInput.readOnly = true;
  updateRequestActions();
  reviewHeading.focus();
}

cidForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (savingDraft || review) return;
  showMessage(formStatus, "");
  const target = resolveCidInput();
  let title;
  try {
    title = parseRequestTitle(titleInput.value);
    titleInput.removeAttribute("aria-invalid");
    showMessage(titleMessage, "");
  } catch (error) {
    titleInput.setAttribute("aria-invalid", "true");
    showMessage(titleMessage, error.message, true);
  }
  if (!target || !title) {
    if (!target && !candidateRoot) cidInput.focus();
    else if (target) titleInput.focus();
    return;
  }
  try {
    const content = { ...target, title };
    if (event.submitter !== saveDraftButton) {
      if (walletStatus !== "eligible") throw new Error("Connect an eligible wallet to review and sign a request.");
      openReview(content);
      return;
    }
    savingDraft = true;
    updateRequestActions();
    await store.saveDraft(content, wallet.snapshot().address, editingDraftId);
    closeReview({ clearForm: true, focus: true });
    dashboard.showAll();
    showMessage(formStatus, "Unsigned draft saved locally.");
  } catch (error) {
    showMessage(formStatus, error.message, true);
    notify(error.message, { type: "error", announce: false });
  } finally {
    savingDraft = false;
    updateRequestActions();
  }
});

signButton.addEventListener("click", async () => {
  if (!review || signing) return;
  const { request, walletSnapshot, originalCid, draftId } = review;
  signing = true;
  updateRequestActions();
  const stop = notify(pendingSignature ? "Saving signed request…" : "Waiting for wallet signature…",
    { pending: true, key: "sign-progress", announce: false });
  try {
    if (!pendingSignature) {
      showMessage(formStatus, "Rechecking your selected wallet and MOOP balance…");
      const preparation = await wallet.checkForSigning(walletSnapshot);
      preparation.checkedAt = currentUnixTime();
      if (request.expiresAt <= preparation.checkedAt) {
        throw new Error("This review has expired. Edit the details and review a fresh request.");
      }
      wallet.assertCurrent(walletSnapshot);
      showMessage(formStatus, "Approve the typed pin request in your wallet to continue.");
      const envelope = await signRequest(wallet.provider(), request);
      await wallet.confirmIdentity(walletSnapshot);
      wallet.assertCurrent(walletSnapshot);
      requireValidSignature(envelope);
      pendingSignature = { envelope, preparation };
      notify("Wallet signature verified.", { type: "success", duration: 4000, key: "signature-verified" });
    }
    const { envelope, preparation } = pendingSignature;
    await store.saveSigned(envelope, { preparation, originalCid, draftId });
    showSavedRequest(envelope);
    dashboard.showAll();
    showMessage(formStatus, "Signature verified and request saved locally.");
    notify("Signed request saved locally.", { type: "success", key: "request-saved", announce: false });
  } catch (error) {
    if (pendingSignature) {
      reviewHeading.textContent = "Signed request awaiting local save";
      reviewDescription.textContent = "Your signature is ready. Retry the local save or export the JSON before leaving this page.";
    } else if (wallet.snapshot().revision !== walletSnapshot.revision) {
      closeReview({ focus: true });
      showMessage(formStatus, "Your wallet account or network changed. Review the request again.", true);
      notify(formStatus.textContent, { type: "warning", key: "signature-error", announce: false });
      return;
    }
    showMessage(formStatus, error.message, true);
    notify(error.message, { type: error.code === "SIGNATURE_DECLINED" ? "warning" : "error", key: "signature-error", announce: false });
  } finally {
    stop();
    signing = false;
    updateRequestActions();
    if (!reviewPanel.hidden && !requestPanel.hidden && document.activeElement === document.body) {
      signButton.focus();
    }
  }
});

editButton.addEventListener("click", () => {
  closeReview({ focus: true });
  showMessage(formStatus, "");
});
document.querySelector("#prepare-another-request").addEventListener("click", () => {
  closeReview({ clearForm: true });
  selectSharedCid("");
  showMessage(formStatus, "");
  cidInput.focus();
});
recoveryActions.addEventListener("click", () => {
  if (!pendingSignature) return;
  const current = pendingSignature;
  const { title, requestId } = current.envelope.request;
  openExport(requestJsonFile(current.envelope, requestId, title, {
    copyLabel: "Copy signed JSON", downloadLabel: "Export signed JSON", available: () => current === pendingSignature
  }));
});
/* END: Request review and signing */

/* START: Wallet verification display */
const connectWalletButton = document.querySelector("#connect-wallet-button");
const walletButtonLabel = document.querySelector("#wallet-button-label");
const moopStatusBadge = document.querySelector("#moop-status-badge");
const moopWalletAddress = document.querySelector("#moop-wallet-address");
const moopWalletEns = document.querySelector("#moop-wallet-ens");
const moopTokenBalance = document.querySelector("#moop-token-balance");
const walletNetwork = document.querySelector("#wallet-network");
const walletExplorer = document.querySelector("#wallet-etherscan");
const copyWalletAddress = document.querySelector("#copy-wallet-address");
const walletActionMessage = document.querySelector("#wallet-action-message");
const moopVerificationMessage = document.querySelector("#moop-verification-message");
const walletConnectionStatus = document.querySelector("#wallet-connection-status");
const settingsWalletButton = document.querySelector("#settings-wallet-button");
const checkBalanceButton = document.querySelector("#check-moop-balance");
const walletProviderSelect = document.querySelector("#wallet-provider-select");
const requestWalletStatus = document.querySelector("#request-wallet-status");
const requestWalletAction = document.querySelector("#request-wallet-action");
const walletPauseKey = "pinhive-wallet-disconnected";
const walletChoiceKey = "pinhive-wallet-provider";
let walletProviders = [];
let selectedWalletKey = null;
let selectedWalletHere = false;

function saveWalletPause(paused) {
  try {
    if (paused) sessionStorage.setItem(walletPauseKey, "true");
    else sessionStorage.removeItem(walletPauseKey);
  } catch {
    // The wallet session still stays disconnected in memory.
  }
}

function rememberWallet(key) {
  selectedWalletKey = key;
  try {
    if (key) sessionStorage.setItem(walletChoiceKey, key);
    else sessionStorage.removeItem(walletChoiceKey);
  } catch {
    // The selected provider remains available in this document.
  }
}

const walletMessages = {
  disconnected: ["Not connected", "Connect an Ethereum wallet to check your MOOP balance."],
  unavailable: ["No wallet", "Install or enable an Ethereum browser wallet to check your MOOP balance."],
  connecting: ["Connecting", "Approve the account connection in your wallet."],
  checking: ["Checking", "Checking the selected wallet and its MOOP balance on Ethereum mainnet."],
  wrongNetwork: ["Wrong network", "Switch your wallet to Ethereum mainnet to check eligibility."],
  eligible: ["Eligible", "Your wallet holds at least 1 MOOP. You can review and sign a pin request."],
  ineligible: ["Not eligible", "Signing requires at least 1 MOOP. You can still save drafts or volunteer storage."],
  checkFailed: ["Check failed", "The network or MOOP balance could not be verified. Use Check MOOP balance to try again."],
  connectionFailed: ["Connection failed", "The wallet did not respond. Unlock or open it and try again."],
  connectionDeclined: ["Connection declined", "You declined the connection request. Connect again whenever you are ready."],
  connectionPending: ["Approval pending", "Open your wallet and finish its existing connection request."]
};

const walletConnectionLabels = {
  disconnected: "Not connected", unavailable: "No wallet found", checking: "Checking wallet…",
  connecting: "Connecting wallet…", connected: "Connected", connectionFailed: "Connection failed",
  connectionDeclined: "Connection declined", connectionPending: "Approval pending"
};

const requestWalletMessages = {
  eligible: "Eligible to submit a Pin Request.",
  ineligible: "At least 1 MOOP is required to sign.",
  wrongNetwork: "Switch your wallet to Ethereum mainnet.",
  disconnected: "Connect a wallet to sign.",
  unavailable: "An Ethereum browser wallet is required to sign.",
  checking: "Checking MOOP eligibility…",
  checkFailed: "MOOP eligibility could not be verified.",
  connecting: "Approve the connection in your wallet.",
  connectionPending: "Finish connecting in your wallet.",
  connectionFailed: "Wallet connection failed.",
  connectionDeclined: "Wallet connection declined."
};

function updateWalletDisplay({ status, connection, address, ens, balance, network, refreshing }) {
  walletStatus = status;
  const [label, message] = walletMessages[status];
  const shortAddress = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
  moopStatusBadge.textContent = label;
  moopStatusBadge.classList.toggle("eligible", status === "eligible");
  moopStatusBadge.classList.toggle("ineligible", status === "ineligible");
  moopVerificationMessage.textContent = message;
  moopWalletAddress.textContent = ens || shortAddress || "Not connected";
  moopWalletAddress.title = address ?? "";
  moopWalletEns.textContent = ens ? shortAddress : "";
  moopWalletEns.title = ens ? address : "";
  moopWalletEns.hidden = !ens;
  moopTokenBalance.textContent = balance != null ? `${formatMoopBalance(balance)} MOOP` : "—";
  walletNetwork.textContent = network === "0x1" ? "Ethereum mainnet" : network ? `Chain ${network}` : "Unavailable";
  copyWalletAddress.hidden = walletExplorer.hidden = !address;
  if (address) walletExplorer.href = `https://etherscan.io/address/${address}`;
  else walletExplorer.removeAttribute("href");

  const chooseWallet = walletProviders.length > 1 && !wallet.provider();
  const context = chooseWallet ? "Choose a wallet to sign." : requestWalletMessages[status];
  if (requestWalletStatus.textContent !== context) requestWalletStatus.textContent = context;
  requestWalletStatus.dataset.eligible = String(status === "eligible");
  requestWalletAction.hidden = status === "eligible";
  const connected = connection === "connected";
  const connecting = connection === "connecting";
  walletConnectionStatus.textContent = chooseWallet ? "Choose a wallet" : walletConnectionLabels[connection];
  walletConnectionStatus.dataset.tone = connected ? "success" :
    ["connectionFailed", "connectionDeclined"].includes(connection) ? "error" : "neutral";
  walletButtonLabel.textContent = ens || shortAddress || "Connect";
  const walletTip = document.getElementById("wallet-tip");
  walletTip.hidden = Boolean(address);
  if (address) {
    connectWalletButton.title = ens ? `${ens} (${address})` : address;
    connectWalletButton.removeAttribute("aria-describedby");
  } else {
    connectWalletButton.removeAttribute("title");
    connectWalletButton.setAttribute("aria-describedby", walletTip.id);
  }
  connectWalletButton.setAttribute("aria-label", address ? `Wallet settings for ${ens ? `${ens}, ` : ""}${address}` : "Connect Web3 wallet");
  settingsWalletButton.disabled = connecting || connection === "checking" || !wallet.provider();
  settingsWalletButton.textContent = connecting ? "Connecting wallet…" : connected ? "Disconnect wallet" : "Connect wallet";
  checkBalanceButton.disabled = !connected || refreshing;
  checkBalanceButton.setAttribute("aria-busy", String(connected && refreshing));
  walletProviderSelect.disabled = connecting;
  dashboard.setIdentity(address, ens);
  community.setIdentity(address, ens);

  if (review && !signing && !pendingSignature && review.walletSnapshot.revision !== wallet.snapshot().revision) {
    closeReview({ focus: reviewPanel.contains(document.activeElement) });
    showMessage(formStatus, "Wallet verification changed. Review the request again.", true);
  }
  updateRequestActions();
}

const wallet = createWalletSession(null, updateWalletDisplay);
function showWalletFailure() {
  if (["connectionDeclined", "connectionPending", "connectionFailed", "checkFailed", "wrongNetwork"].includes(walletStatus)) {
    notify(walletMessages[walletStatus][1], { type: "warning", key: "wallet-connection" });
  }
}
copyWalletAddress.addEventListener("click", () => {
  const { address } = wallet.snapshot();
  if (address) void copyText(address, "Wallet address", copyWalletAddress);
});
settingsWalletButton.addEventListener("click", async () => {
  if (settingsWalletButton.disabled) return;
  if (wallet.current().connection === "connected") {
    saveWalletPause(true);
    wallet.disconnectLocally();
    settingsWalletButton.focus();
    notify("Wallet disconnected in this tab.", { key: "wallet-disconnected" });
    return;
  }
  selectedWalletHere = true;
  rememberWallet(walletProviders.find(({ provider }) => provider === wallet.provider())?.key);
  saveWalletPause(false);
  await wallet.connect();
  showWalletFailure();
});
const reserveWalletBalance = browserRequestBudget("wallet-balance", { cooldown: 15_000, limit: 20 });
let manualBalanceCheck = false;
checkBalanceButton.addEventListener("click", async () => {
  if (checkBalanceButton.disabled || manualBalanceCheck) return;
  manualBalanceCheck = true;
  try {
    const nextAt = await reserveWalletBalance();
    if (nextAt) {
      notify(cooldownMessage(nextAt), { type: "info", key: "wallet-refresh-cooldown" });
      return;
    }
    await wallet.refresh();
    showWalletFailure();
  } finally {
    manualBalanceCheck = false;
  }
});
walletProviderSelect.addEventListener("change", () => {
  const selected = walletProviderSelect.value;
  const chosen = selected === "" ? null : walletProviders[Number(selected)];
  selectedWalletHere = true;
  rememberWallet(chosen?.key);
  if (chosen) saveWalletPause(false);
  wallet.setProvider(chosen?.provider ?? null, { activate: Boolean(chosen) });
  updateWalletDisplay(wallet.current());
});
/* END: Wallet verification display */

/* START: Node-scoped library and settings */
function onNodeChanged(node) {
  contentViewer.nodeChanged();
  connectedNode = node;
  if (node) selectedScope = node;
  health.clearLocalMetrics();
  pinLibrary.setNode(node);
  nodeActivity.setNode(node);
  updateStoragePreview();
}

settings = initializeSettings({
  openPreferences() {
    workspaces.show("storage", "personal");
    document.querySelector("#storage-preferences-heading").focus();
  }
});
/* END: Node-scoped library and settings */

/* START: Application initialization */
loadStoragePreferences();
dashboard.reload();
void store.initialize().then(dashboard.reload).catch((error) => {
  document.querySelector("#catalog-storage-message").textContent = error.message;
});
try {
  selectedWalletKey = sessionStorage.getItem(walletChoiceKey);
  if (sessionStorage.getItem(walletPauseKey) === "true") wallet.disconnectLocally();
} catch {
  // Provider authorization can still be checked without session storage.
}
void wallet.start();
const scanWallets = discoverWalletProviders(window, (providers) => {
  walletProviders = providers;
  if (!selectedWalletHere && selectedWalletKey) {
    const matches = providers.filter(({ key, legacy }) => key === selectedWalletKey || legacy === selectedWalletKey);
    wallet.setProvider(matches.length === 1 ? matches[0].provider : null, { activate: false });
  } else if (!selectedWalletHere && !wallet.provider() && providers.length === 1) {
    wallet.setProvider(providers[0].provider, { activate: false });
  }
  const selected = providers.findIndex(({ provider }) => provider === wallet.provider());
  walletProviderSelect.replaceChildren(new Option("Choose a wallet", ""), ...providers.map(({ name }, index) =>
    new Option(name, String(index))));
  walletProviderSelect.value = selected < 0 ? "" : String(selected);
  document.querySelector("#wallet-provider-field").hidden = providers.length < 2 && (!providers.length || selected >= 0);
  updateWalletDisplay(wallet.current());
});
let walletReturnFrame = 0;
function checkWalletOnReturn() {
  if (document.visibilityState !== "visible" || walletReturnFrame) return;
  walletReturnFrame = requestAnimationFrame(() => {
    walletReturnFrame = 0;
    if (document.visibilityState !== "visible") return;
    scanWallets();
    void wallet.refresh();
  });
}
document.addEventListener("visibilitychange", checkWalletOnReturn);
window.addEventListener("focus", checkWalletOnReturn);
window.addEventListener("pageshow", checkWalletOnReturn);
pinLibrary.setActive(!document.getElementById("my-hive-workspace").hidden && !document.getElementById("my-pins").hidden);
localPinning.startConnectionWatch();
void hive.refresh();
window.addEventListener("beforeunload", (event) => {
  if (!pendingSignature && !community.needsRecovery()) return;
  event.preventDefault();
  event.returnValue = true;
});
/* END: Application initialization */
