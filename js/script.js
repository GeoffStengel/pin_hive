import { APP_CONFIG, APP_VERSION } from "./config.js";
import { cidIdentity, parseCidInput } from "./cid.js";
import { initializeCommunityFeeds } from "./community.js";
import { createPinContributionStore, LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY } from "./community-store.js";
import { initializeVolunteerPinning } from "./volunteer.js";
import { initializeLocalPinning } from "./local-pinning.js";
import { initializeCidHealth } from "./health.js";
import { initializePinLibrary } from "./pin-library.js";
import { initializeNodeActivity, prepareReadOnlyDashboard } from "./node-activity.js";
import { initializeBandwidthDashboard } from "./bandwidth-dashboard.js";
import { formatStorageSize } from "./storage-size.js";
import { calculateStoragePlan, parsePlanMegabytes, planMegabytes, readStoragePreference } from "./storage-plan.js";
import { initializeHive } from "./hive.js";
import { initializeDiagnostics } from "./diagnostics.js";
import { initializeContentViewer } from "./content-viewer.js";
import { browserRequestBudget, cooldownMessage } from "./resource-protection.js";
import { clearWorkspaceNotifications, dismissNotification, notify } from "./notifications.js";
/* WALLET ONLY */
import { createWalletSession, discoverWalletProviders, formatMoopBalance } from "./wallet.js";
import { initializeViewer } from "./viewer.js";
import { cardIcon } from "./content-cards.js";
/* END WALLET ONLY */
import { initializeSettings, initializeTour, initializeWorkspaces, resetDisclosures } from "./workspaces.js";
import { createRequestStore } from "./request-store.js";
import { parseRequestTitle } from "./requests.js";
/* WALLET ONLY */
import { createRequest, currentUnixTime, requireValidSignature, signRequest } from "./requests.js";
/* END WALLET ONLY */
import {
  copyText, element, formatRequestDate, initializeDashboard,
  requestJsonFile, setRequestMetadata, showMessage
} from "./dashboard.js";

// Public mirrors may lack framing headers. Never initialize wallet, storage
// or application actions in an embedded page, even on a same-origin parent.
if (window.self !== window.top) {
  document.documentElement.replaceChildren();
  throw new Error("Open PinHive in a separate tab.");
}
// Keep the footer reachable above the bottom navigation on short screens.
const footer = document.querySelector(".app-footer");
const mainArea = document.getElementById("main-content");
const bottomNavigation = matchMedia("(max-width: 759px), (max-height: 540px)");
function positionFooter() {
  if (bottomNavigation.matches) mainArea.append(footer);
  else mainArea.after(footer);
}
bottomNavigation.addEventListener("change", positionFooter);
positionFooter();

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
  pinEntryActions.hidden = contextual;
  previewSection.hidden = contextual;
  previewControls.hidden = contextual;
  backToPin.hidden = !contextual;
  requestOperation.setAttribute("aria-expanded", String(mode === "request"));
  healthOperation.setAttribute("aria-expanded", String(mode === "health"));
  cidInput.readOnly = mode === "request" && Boolean(requestPanel.querySelector("#request-review:not([hidden]), #request-saved:not([hidden])"));
  updateCidActions();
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

const validationIcon = document.getElementById("cid-validation-icon");
const validationStatus = document.getElementById("cid-validation-status");
let validationTimer;
function paintValidation(state, message = "") {
  validationIcon.hidden = !state;
  validationIcon.title = cidInput.title = message;
  const announcement = state === "valid" ? message : "";
  if (validationStatus.textContent !== announcement) validationStatus.textContent = announcement;
  if (!state) {
    delete cidInput.dataset.validation;
    return;
  }
  cidInput.dataset.validation = state;
  validationIcon.querySelector("path").setAttribute("d", state === "valid" ?
    "M4 12l5 5L20 6" : "M12 3 2 21h20L12 3Zm0 7v4m0 3v.3");
}

// UI gating is advisory. Operations must parse again before using a CID.
function updateCidActions(typing = false) {
  clearPinValidation();
  const value = cidInput.value.trim();
  let parsed;
  if (value) {
    try { parsed = parseCidInput(value); }
    catch {
      const warn = () => {
        validationTimer = undefined;
        cidInput.setAttribute("aria-invalid", "true");
        const message = "Enter a valid CID or IPFS link.";
        paintValidation("invalid", message);
        showMessage(pinMessage, message, true);
      };
      if (typing && !/\s/.test(value)) {
        paintValidation();
        validationTimer = setTimeout(warn, 750);
      } else warn();
    }
    if (parsed) paintValidation("valid", "Valid " + (parsed.cid.startsWith("Qm") ? "CIDv0" : "CIDv1") +
      " address. " + (parsed.nestedPath ? "Path, content" : "Content") + ", availability and pin status are unverified.");
  } else paintValidation();
  pinEntryActions.disabled = Boolean(value && !parsed);
  previewButton.disabled = !parsed;
  return parsed;
}

function resolveCidInput() {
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
    updateCidActions();
    if (!cidInput.value.trim()) {
      cidInput.setAttribute("aria-invalid", "true");
      showMessage(pinMessage, error.message, true);
    }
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

/* START: Local advisory only. Never use a browser preference to authorize a write. */
const warningKey = "pinhive-pin-warning-mb-v1";
const warningField = document.getElementById("pin-warning-mb");
const warningStatus = document.getElementById("pin-warning-status");
function readPinWarning() {
  const saved = localStorage.getItem(warningKey);
  if (saved === null) return null;
  const bytes = saved.length <= 15 && parsePlanMegabytes(saved);
  if (!bytes) throw Error("Invalid pin warning");
  return bytes;
}
try {
  const saved = readPinWarning();
  if (saved !== null) warningField.value = planMegabytes(saved);
} catch {
  showMessage(warningStatus, "Saved warning unavailable. Save a new value or leave blank to clear it.", true);
}
document.getElementById("pin-size-preference").addEventListener("submit", event => {
  event.preventDefault();
  const value = warningField.value.trim();
  const bytes = parsePlanMegabytes(value);
  if (value && !bytes) {
    showMessage(warningStatus, "Enter a positive amount up to 10,000,000 MB with up to six decimal places.", true);
    warningField.focus();
    return;
  }
  try {
    if (bytes) localStorage.setItem(warningKey, planMegabytes(bytes));
    else localStorage.removeItem(warningKey);
    showMessage(warningStatus, bytes ? "Pin size warning saved in this browser." : "Pin size warning off.");
  } catch {
    showMessage(warningStatus, "Unable to save this warning in this browser.", true);
  }
});

function describeStorageFit(bytes, communityRequest) {
  const plan = communityRequest ? describeContributionFit(bytes) : "Your storage allowance is an estimate.";
  try {
    const warning = readPinWarning();
    if (warning === null) return plan;
    if (bytes == null) return "Size unknown. This pin may exceed your warning amount. " + plan;
    if (BigInt(bytes) > warning) return "Above your pin size warning of " + formatStorageSize(warning) + ". " + plan;
    return plan;
  } catch {
    return "Pin size warning unavailable. " + plan;
  }
}
/* END: Local advisory */

function describeContributionFit(bytes) {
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
  document.getElementById("planned-contribution").textContent = label;

  try {
    const allEntries = contributions.list();
    const entries = scopedContributions(allEntries);
    document.getElementById("my-pins").dataset.recordedContributions = String(entries.length > 0);
    verificationEntries = entries;
    updateStorageVerification();
    const totals = summarizeContributions(entries);
    const { measuredBytes, unknown } = totals;
    const allUnknown = unknown > 0 && unknown === entries.length;
    const noLocalMeasurement = document.documentElement.dataset.localPinInterface !== "terminal" && !connectedNode && !entries.length;
    const plan = calculateStoragePlan(capacity, measuredBytes);
    renderPlanRing(plan, allUnknown || noLocalMeasurement);
    remainingStorageValue.textContent = plan && !noLocalMeasurement && (capacity === 0n || !allUnknown) ? formatStorageSize(plan.remaining) : "—";
    planDescription.textContent = !plan ? "Plan unavailable" : capacity === 0n ? "No planned pin capacity" :
      noLocalMeasurement ? "Used and remaining require measured contributions. Repository usage is separate." :
        allUnknown ? "Contribution size unknown" : unknown ? `Remaining before ${unknown} unmeasured ${unknown === 1 ? "pin" : "pins"}.` : "";
    planDescription.hidden = !planDescription.textContent;
    storageMeasured.textContent = allUnknown || noLocalMeasurement ? "—" : formatStorageSize(measuredBytes);
    storageMeasuredBytes.textContent = allUnknown || noLocalMeasurement ? "—" : formatStorageSize(measuredBytes, { exact: true });
    const headerEntries = connectedNode ? allEntries.filter(({ nodeId }) => nodeId === connectedNode) : entries;
    const headerCount = headerEntries.length;
    if (connectedNode) exploreContributions.textContent = `${headerCount} confirmed ${headerCount === 1 ? "contribution" : "contributions"} recorded for this node`;
    const headerStatus = connectedNode || !headerCount ? "confirmed" : "recorded";
    frameContributions.textContent = noLocalMeasurement ? "Pins unverified · Storage unmeasured" :
      `${headerCount} ${headerStatus} · ${contributionSize(headerCount, summarizeContributions(headerEntries))}`;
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

function editStoragePlan() {
  // Only user edits invalidate the last save result. Metrics also refresh the preview.
  dismissNotification("preferences-saved");
  showMessage(preferencesMessage, "");
  updateStoragePreview();
}
storageAmountSelect.addEventListener("change", editStoragePlan);
customStorageAmount.addEventListener("input", editStoragePlan);
savePreferencesButton.addEventListener("click", saveStoragePreferences);
for (const scope of scopeControls) {
  scope.addEventListener("change", () => {
    selectedScope = scope.value;
    updateStoragePreview();
  });
}
document.querySelector("#view-pinned-history")?.addEventListener("click", () => {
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
/* WALLET ONLY */
const reviewButton = document.querySelector("#prepare-pin-request-button");
/* END WALLET ONLY */
const saveDraftButton = document.querySelector("#save-draft-button");
const reviewPanel = document.querySelector("#request-review");
const reviewHeading = document.querySelector("#review-heading");
const reviewDescription = document.querySelector("#review-description");
const reviewDetails = document.querySelector("#review-details");
const savedRequest = document.querySelector("#request-saved");
const savedHeading = document.querySelector("#request-saved-heading");
const savedDetails = document.querySelector("#request-saved-details");
const savedPublisher = document.querySelector("#request-saved-publisher");
/* WALLET ONLY */
const signButton = document.querySelector("#sign-request-button");
const editButton = document.querySelector("#edit-request-button");
const recoveryActions = document.querySelector("#request-recovery");
/* END WALLET ONLY */

function openAdvanced(id) {
  settings.open("advanced", document.getElementById(id));
}

function openExport(file) {
  settings.openExport(file);
}

/* START: MOOP Access and independent contributor safety */
const contributorTools = document.getElementById("contributor-tools");
const privateDashboard = document.getElementById("storage-dashboard");
const accessDialog = document.getElementById("moop-dialog");
// Keep the original form elements and their handlers outside the private panel.
contributorTools.append(...["storage-preferences-heading", "storage-preferences", "resource-protection"]
  .map(id => document.getElementById(id)));
const access = {
  current: () => null,
  require() {
    const ticket = this.current();
    if (!ticket && !accessDialog.open) accessDialog.showModal();
    return ticket;
  },
  assert(ticket) {
    if (!ticket || ticket !== this.current()) throw Error("Verify MOOP Access again.");
  },
  async recheck() { throw Error("Wallet verification is unavailable here."); }
};
privateDashboard.addEventListener("toggle", () => {
  if (privateDashboard.open && !access.current()) privateDashboard.open = false;
});
privateDashboard.querySelector("summary").addEventListener("click", event => {
  if (!access.require()) event.preventDefault();
});
/* END: MOOP Access and independent contributor safety */

const store = createRequestStore();
const localPinning = initializeLocalPinning({
  access,
  openConnection: () => settings.open("connection"), contributions,
  onContributionsChanged() {
    updateStoragePreview();
    community.refreshLocalEvidence();
  },
  onNodeChanged, onPinCompleted: (node) => pinLibrary.inventoryChanged(node),
  onInventoryCapabilityChanged: () => pinLibrary.capabilityChanged(),
  onActivityCapabilityChanged: () => nodeActivity?.capabilityChanged(),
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
const welcome = document.getElementById("hive-welcome");
const hiveLogo = document.querySelector(".brand img").cloneNode(false);
hiveLogo.width = hiveLogo.height = 64;
welcome.prepend(hiveLogo);
function showHiveWelcome(show) {
  welcome.hidden = !show;
  for (const tab of document.querySelectorAll("[data-hive]")) {
    // Connect owns the description while an explicitly shared reading is present.
    if (tab.querySelector("[data-node-reading]:not([hidden])")) continue;
    tab.setAttribute("aria-describedby", show ? tab.dataset.hive + "-caption" : "hive-" + tab.dataset.hive + "-count-description");
  }
}
showHiveWelcome(true);
if (document.documentElement.dataset.publicSite) {
  document.getElementById("local-companion-summary").textContent = "IPFS Desktop disconnected";
  document.getElementById("companion-indicator").title = "This tab is disconnected. IPFS Desktop may still be running.";
  document.getElementById("setup-state").textContent = "IPFS Desktop disconnected";
}
const inspectOnly = document.documentElement.dataset.localPinInterface !== "terminal";
let guideInspection;
// Only the paired terminal companion can supply rolling samples and accounting.
const terminalDashboard = document.documentElement.dataset.localPinInterface === "terminal";
const nodeActivity = terminalDashboard ? initializeNodeActivity(localPinning) : null;
const bandwidthDashboard = terminalDashboard ? initializeBandwidthDashboard(localPinning, access) : null;
if (!terminalDashboard) prepareReadOnlyDashboard(access);
const contentViewer = initializeContentViewer(localPinning, access);
const health = initializeCidHealth(localPinning, (cid) => {
  settings.navigate(() => {
    openPin("health", cid);
    health.select(cid, true);
  });
}, resolveCidInput, access);
const volunteer = initializeVolunteerPinning(openPin, localPinning, inspectHealth, () => openAdvanced("manual-pinning"));
const hive = initializeHive(() => community.refreshPublicPublication(), access);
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
  /* WALLET ONLY */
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
  /* END WALLET ONLY */
});
const dashboard = initializeDashboard(store, openDraft, (views, readable) => {
  community.setLocalRecords(views, readable);
  requestTitles = new Map(views.filter(({ verification, validCid }) => verification?.signer && validCid)
    .map(({ cid, title }) => [cidIdentity(cid), title]));
  pinLibrary.setTitles(new Map([...discoveredTitles, ...requestTitles]));
  updateStoragePreview();
}, volunteer, community.openComposer, hive, openExport);
workspaces.onChange((workspace, subsection, previousWorkspace) => {
  if (previousWorkspace && workspace !== previousWorkspace) clearWorkspaceNotifications();
  settings?.dismiss();
  pinLibrary.setActive(workspace === "my-hive" && subsection === "pins");
  const personal = workspace === "storage" && subsection === "personal";
  community.setAuditActive(workspace === "explore" || (workspace === "storage" && subsection === "community"));
  nodeActivity?.setActive(personal && Boolean(access.current()));
  bandwidthDashboard?.setActive(personal);
  if (workspace === "storage" && subsection === "community") void community.enterCommunityStorage();
  else community.leaveCommunityStorage();
  if (workspace === "my-hive" && subsection === "publications") community.resumePublicationReview();
  if (workspace === "explore") community.enterExplore();
  if (workspace !== "explore") community.leaveExplore();
  if (previousWorkspace === "pin" && workspace !== "pin") {
    if (pinMode === "request") suspendedRequestCid = cidInput.value;
    const keepViewerCid = pinMode === "entry";
    localPinning.leaveWorkspace();
    health.reset();
    showPinMode("entry");
    if (!keepViewerCid) {
      selectSharedCid("");
      clearPinValidation();
    }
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
  nodeActivity?.setActive(personal && Boolean(access.current()));
  bandwidthDashboard?.setActive(personal);
  if (!personal) void community.enterCommunityStorage();
}
localPinning.onEvidence(() => {
  community.refreshSizeOrder();
  community.refreshLocalEvidence();
  updateStorageVerification();
  pinLibrary.updateEvidence();
});
/* WALLET ONLY */
let walletStatus = "disconnected";
/* END WALLET ONLY */
let editingDraftId = null;
let review = null;
let pendingSignature = null;
let signing = false;
let savingDraft = false;

function inspectHealth(cid) {
  if (!access.require()) return;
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

// Only the Inspect CID profiles guide the next step. Never submit a pin by default.
cidInput.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing || pinMode !== "entry") return;
  event.preventDefault();
  pinEntry.requestSubmit(inspectOnly && !previewButton.disabled ? previewButton : undefined);
});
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
  if (inspectOnly && event.submitter === previewButton) {
    // The viewer can resolve a path. Never replace it with a broader pin target.
    const target = updateCidActions();
    if (!target) return;
    if (target.linked && !target.nestedPath) selectSharedCid(target.cid);
    previewDisclosure.open = true;
    const next = guideInspection?.() ?? "Use IPFS Desktop to view the content.";
    if (next) showMessage(pinMessage, next);
    return;
  }
  const target = resolveCidInput();
  if (!target) return;
  if (inspectOnly || !event.submitter) {
    showMessage(pinMessage, "No content was fetched. CID health checks require MOOP Access.");
    return;
  }
  if (!access.require()) return;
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
// The terminal profile's separate preview action can read content. Keep it opt-in.
if (inspectOnly) previewButton.type = "submit";
else previewButton.addEventListener("click", () => {
  const target = resolveCidInput();
  if (!target) return;
  previewDisclosure.open = true;
  void contentViewer.openCID(target.cid, previewButton, { mount: previewMount });
});
function clearPinValidation() {
  clearTimeout(validationTimer);
  validationTimer = undefined;
  candidateRoot = null;
  useRoot.hidden = true;
  cidInput.removeAttribute("aria-invalid");
  showMessage(pinMessage, "");
}

cidInput.addEventListener("blur", event => {
  // Avoid moving a pointer target between pointerdown and click.
  if (validationTimer && !event.relatedTarget?.closest("button")) updateCidActions();
});
cidInput.addEventListener("input", (event) => {
  if (event.isTrusted && !savedRequest.hidden) {
    closeReview();
    showMessage(formStatus, "");
  }
  const target = updateCidActions(event.isComposing || (event.inputType === "insertText" && event.data?.length === 1) ||
    event.inputType?.startsWith("delete"));
  clearCid.hidden = !cidInput.value;
  contentViewer.inputChanged(cidInput.value);
  if (pinMode === "local") {
    const root = target?.nestedPath ? undefined : target?.cid;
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
  saveDraftButton.disabled = savingDraft;
  /* WALLET ONLY */
  reviewButton.disabled = walletStatus !== "eligible" || savingDraft;
  signButton.disabled = signing || (!pendingSignature && walletStatus !== "eligible");
  signButton.setAttribute("aria-busy", String(signing));
  editButton.disabled = signing;
  signButton.textContent = signing ? "Working…" : pendingSignature ? "Retry local save" : "Sign and save";
  editButton.textContent = pendingSignature ? "Discard signature" : "Edit details";
  recoveryActions.hidden = !pendingSignature || signing;
  /* END WALLET ONLY */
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

/* WALLET ONLY */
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
/* END WALLET ONLY */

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
  showMessage(formStatus, "Draft opened. You can edit its details and save your changes.");
  cidInput.focus();
}

/* WALLET ONLY */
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
/* END WALLET ONLY */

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
    let requester;
    if (event.submitter !== saveDraftButton) {
      /* WALLET ONLY */
      if (!wallet.hasAccess()) throw new Error("Verify MOOP Access to review and sign a request.");
      openReview(content);
      /* END WALLET ONLY */
      if (!review) throw new Error("Only draft saving is available here.");
      return;
    }
    /* WALLET ONLY */
    requester = wallet.snapshot().address;
    /* END WALLET ONLY */
    savingDraft = true;
    updateRequestActions();
    await store.saveDraft(content, requester, editingDraftId);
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

/* WALLET ONLY */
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
      wallet.assertAccess(walletSnapshot);
      showMessage(formStatus, "Approve the typed pin request in your wallet to continue.");
      const envelope = await signRequest(wallet.provider(), request);
      // A slow wallet prompt can outlive either eligibility or the request itself.
      await wallet.checkForSigning(walletSnapshot);
      wallet.assertAccess(walletSnapshot);
      if (request.expiresAt <= currentUnixTime()) throw Error("This review has expired. Review a fresh request.");
      requireValidSignature(envelope);
      pendingSignature = { envelope, preparation };
      dismissNotification("signature-error");
      notify("Wallet signature verified.", { type: "success", key: "signature-verified" });
    }
    const { envelope, preparation } = pendingSignature;
    await store.saveSigned(envelope, { preparation, originalCid, draftId });
    dismissNotification("signature-error");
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
      notify(formStatus.textContent, { type: "warning", key: "signature-error", important: true, announce: false });
      return;
    } else if (!wallet.hasAccess() || wallet.snapshot().grant !== walletSnapshot.grant) {
      closeReview({ focus: true });
    }
    showMessage(formStatus, error.message, true);
    notify(error.message, { type: error.code === "SIGNATURE_DECLINED" ? "warning" : "error",
      important: error.code !== "SIGNATURE_DECLINED", key: "signature-error", announce: false });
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
/* END WALLET ONLY */
/* END: Request review and signing */

/* WALLET ONLY */
/* START: Wallet verification display */
const connectWalletButton = document.querySelector("#connect-wallet-button");
const walletMenu = document.getElementById("wallet-dropdown");
const ownershipButton = document.getElementById("verify-access");
// The recovery build omits this entire wallet section.
const hiveAction = document.createElement("button");
hiveAction.type = "button";
hiveAction.className = "button button-primary";
hiveAction.dataset.verifyAccess = "";
const hiveNote = document.createElement("p");
hiveNote.id = "hive-access-note";
hiveNote.setAttribute("role", "status");
hiveAction.setAttribute("aria-describedby", hiveNote.id);
welcome.append(hiveAction, hiveNote);
const walletButtonLabel = document.querySelector("#wallet-button-label");
const moopStatusBadge = document.querySelector("#moop-status-badge");
const moopWalletAddress = document.querySelector("#moop-wallet-address");
const moopWalletEns = document.querySelector("#moop-wallet-ens");
const moopTokenBalance = document.querySelector("#moop-token-balance");
const walletNetwork = document.querySelector("#wallet-network");
const walletExplorer = document.querySelector("#wallet-etherscan");
const copyWalletAddress = document.querySelector("#copy-wallet-address");
copyWalletAddress.append(cardIcon("copy"));
const walletActionMessage = document.querySelector("#wallet-action-message");
const moopVerificationMessage = document.querySelector("#moop-verification-message");
const walletConnectionStatus = document.querySelector("#wallet-connection-status");
const settingsWalletButton = document.querySelector("#settings-wallet-button");
const walletProviderSelect = document.querySelector("#wallet-provider-select");
const walletProviderField = document.getElementById("wallet-provider-field");
const disconnectOption = new Option("Disconnect wallet", "disconnect");
const requestWalletStatus = document.querySelector("#request-wallet-status");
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

const verificationSteps = "We check your MOOP balance. Sign a message if eligible.";
const walletMessages = {
  disconnected: ["Not connected", "Connect an Ethereum wallet if needed. " + verificationSteps],
  unavailable: ["No wallet", "Install or enable an Ethereum browser wallet, then try again."],
  connecting: ["Connecting", "Approve the account connection in your wallet."],
  checking: ["Checking", "Checking your MOOP balance on Ethereum mainnet…"],
  wrongNetwork: ["Wrong network", "Switch your wallet to Ethereum mainnet."],
  ready: ["Ready to verify", verificationSteps],
  eligible: ["MOOP Verified", "MOOP Verified"],
  expired: ["Verification expired", "Verification expired. " + verificationSteps],
  declined: ["Verification declined", "Signature declined. Choose Connect to retry. " + verificationSteps],
  signatureFailed: ["Signature failed", "No MOOP access granted. Check your wallet, then choose Connect to retry signing."],
  ineligible: ["Insufficient balance", "Insufficient balance. Hold at least 1 MOOP on Ethereum mainnet, then retry. " + verificationSteps],
  checkFailed: ["Check failed", "MOOP balance could not be verified. Check your wallet and retry. " + verificationSteps],
  connectionFailed: ["Connection failed", "Unlock your wallet and reconnect. " + verificationSteps],
  connectionDeclined: ["Connection declined", "Connection declined. Reconnect when ready. " + verificationSteps],
  connectionPending: ["Approval pending", "Open your wallet and finish its existing connection request."]
};

const walletConnectionLabels = {
  disconnected: "Not connected", unavailable: "No wallet found", checking: "Checking wallet…",
  connecting: "Connecting wallet…", connected: "Account detected", connectionFailed: "Connection failed",
  connectionDeclined: "Connection declined", connectionPending: "Approval pending"
};

function accessPresentation() {
  const { status, connection, refreshing } = wallet.current();
  const unavailable = !wallet.provider();
  const chooseWallet = walletProviders.length > 0 && unavailable;
  const disabled = verifyingAccess || refreshing || connection === "connecting" ||
    status === "checking" || status === "connectionPending";
  const label = verifyingAccess ? "Verifying…" : chooseWallet ? "Choose wallet" :
    unavailable ? "Wallet settings" : "Connect";
  const message = chooseWallet ? "Choose a browser wallet in the wallet menu." :
    unavailable ? walletMessages.unavailable[1] :
    verifyingAccess && refreshing ? walletMessages.checking[1] :
    verifyingAccess && status === "ready" ? "Approve the ownership message in your wallet." :
    walletMessages[status][1];
  return { status, connection, chooseWallet, disabled, label, message };
}

function updateWalletDisplay({ status, connection, address, ens, balance, network }) {
  // hasAccess publishes the expired state immediately. Do not repaint a stale grant.
  if (status === "eligible" && !wallet.hasAccess()) return;
  walletStatus = status;
  if (["eligible", "ineligible", "disconnected"].includes(status)) dismissNotification("wallet-connection");
  const [label] = walletMessages[status];
  const presentation = accessPresentation();
  const { chooseWallet, message } = presentation;
  const connected = connection === "connected";
  const verified = status === "eligible";
  // Never display Connect and Disconnect together. During a pending proof
  // the user can still disconnect to cancel it.
  const showDisconnect = connected && (verified || verifyingAccess);
  const shortAddress = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
  moopStatusBadge.textContent = label;
  moopStatusBadge.classList.toggle("eligible", status === "eligible");
  moopStatusBadge.classList.toggle("ineligible", status === "ineligible");
  moopVerificationMessage.hidden = verified;
  moopVerificationMessage.textContent = verified ? "" : message;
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

  if (requestWalletStatus.textContent !== message) requestWalletStatus.textContent = message;
  requestWalletStatus.dataset.eligible = String(verified);
  updateAccess(presentation, verified, showDisconnect);
  if (connected) dismissNotification("wallet-disconnected");
  const connecting = connection === "connecting";
  walletConnectionStatus.textContent = chooseWallet ? "Choose a wallet" : verified ? "Connected" :
    connected && verifyingAccess ? "Verifying…" : walletConnectionLabels[connection];
  walletConnectionStatus.dataset.tone = verified ? "success" :
    ["connectionFailed", "connectionDeclined"].includes(connection) ? "error" : "neutral";
  walletButtonLabel.textContent = ens || shortAddress || "Wallet";
  const walletTip = document.getElementById("wallet-tip");
  walletTip.hidden = Boolean(address);
  if (address) {
    connectWalletButton.title = ens ? `${ens} (${address})` : address;
    connectWalletButton.removeAttribute("aria-describedby");
  } else {
    connectWalletButton.removeAttribute("title");
    connectWalletButton.setAttribute("aria-describedby", walletTip.id);
  }
  connectWalletButton.setAttribute("aria-label", address ? `Wallet settings for ${ens ? `${ens}, ` : ""}${address}` : "Wallet menu");
  settingsWalletButton.parentElement.hidden = settingsWalletButton.hidden = !showDisconnect;
  settingsWalletButton.textContent = verifyingAccess && !verified ? "Cancel and disconnect" : "Disconnect wallet";
  // Keep account management available without requiring an ownership signature.
  const manageAccount = connected && !showDisconnect;
  if (manageAccount && !disconnectOption.isConnected) walletProviderSelect.add(disconnectOption);
  if (!manageAccount) disconnectOption.remove();
  walletProviderField.querySelector("label").textContent = manageAccount && walletProviders.length === 1 ?
    "Manage wallet" : "Browser wallet";
  walletProviderField.hidden = !manageAccount && !chooseWallet && walletProviders.length < 2;
  walletProviderSelect.disabled = connecting || verifyingAccess;
  dashboard.setIdentity(address, ens);
  community.setIdentity(address, ens);

  if (review && !signing && !pendingSignature && (status !== "eligible" || review.walletSnapshot.revision !== wallet.snapshot().revision)) {
    closeReview({ focus: reviewPanel.contains(document.activeElement) });
    showMessage(formStatus, "Wallet verification changed. Review the request again.", true);
  }
  updateRequestActions();
}

const wallet = createWalletSession(null, updateWalletDisplay);
access.current = () => wallet.hasAccess() ? wallet.snapshot().grant : null;
access.recheck = async (ticket, requester) => {
  access.assert(ticket);
  if (requester && ticket.address.toLowerCase() !== requester.toLowerCase())
    throw Error("Connect the wallet that signed this request.");
  await wallet.checkForSigning(wallet.snapshot());
  access.assert(ticket);
};
let verifyingAccess = false;
guideInspection = initializeViewer({ access, input: cidInput, mount: previewMount, disclosure: previewDisclosure, legacy: previewButton,
  walletState: () => {
    const view = accessPresentation();
    if (view.status === "disconnected" && wallet.provider()) view.message = verificationSteps;
    return view;
  }, requestAccess, openConnection: () => settings.open("connection"),
  preparePreservation(cid) {
    // Explicit selection only. The user must still choose and approve an operation.
    selectSharedCid(cid);
    const personal = document.querySelector('[data-connect-action="personal"]:not([hidden]):enabled');
    showMessage(pinMessage, "Selected this CID for review. No pin or request has been made.");
    (personal ?? document.getElementById("pin-to-device")).focus();
  }
});

function updateAccess({ message, disabled, label }, verified, showDisconnect) {
  const moveFocus = verified && welcome.contains(document.activeElement);
  showHiveWelcome(!verified);
  hiveNote.textContent = message;
  if (moveFocus) document.querySelector('[data-hive][aria-selected="true"]')?.focus();
  for (const copy of document.querySelectorAll("[data-access-copy]")) copy.hidden = verified;
  for (const text of document.querySelectorAll("[data-access-message]")) {
    text.textContent = message;
    text.dataset.eligible = String(verified);
  }
  for (const button of document.querySelectorAll("[data-verify-access]")) {
    button.hidden = verified || (button === ownershipButton && (showDisconnect || !wallet.provider()));
    button.disabled = disabled;
    button.textContent = label;
  }
  guideInspection?.refresh?.();
  if (verified && accessDialog.open) accessDialog.close();
  if (privateDashboard.inert === !verified) return;
  const hadFocus = privateDashboard.contains(document.activeElement);
  privateDashboard.inert = privateDashboard.hidden = !verified;
  privateDashboard.toggleAttribute("data-default-open", verified);
  privateDashboard.open = verified;
  const personal = !document.getElementById("personal-storage").closest("[hidden]");
  nodeActivity?.setActive(personal && verified);
  if (!verified) {
    contentViewer.nodeChanged();
    health.revokeAccess();
    localPinning.revokeAccess?.();
    if (hadFocus) document.querySelector("#personal-access button").focus();
  }
  document.dispatchEvent(new Event("pinhive:access-change"));
}

for (const button of document.querySelectorAll("[data-verify-access]")) {
  button.addEventListener("click", requestAccess);
}
async function requestAccess(event) {
  if (!event.isTrusted || verifyingAccess || wallet.hasAccess()) return;
  const { disabled, chooseWallet, status } = accessPresentation();
  if (disabled) return;
  if (!wallet.provider()) {
    if (accessDialog.open) accessDialog.close();
    if (!walletMenu.matches(":popover-open")) connectWalletButton.click();
    if (chooseWallet) walletProviderSelect.focus();
    return;
  }
  const opener = event.currentTarget;
  verifyingAccess = true;
  updateWalletDisplay(wallet.current());
  try {
    if (status === "ineligible" || status === "checkFailed") {
      const revision = wallet.snapshot().revision;
      if (!await allowBalanceCheck() || revision !== wallet.snapshot().revision) return;
    }
    selectedWalletHere = true;
    rememberWallet(walletProviders.find(({ provider }) => provider === wallet.provider())?.key);
    saveWalletPause(false);
    await wallet.verifyAccess();
  } catch {
    const outcome = wallet.current();
    if (outcome.connection === "disconnected" && ["declined", "signatureFailed"].includes(outcome.status))
      saveWalletPause(true);
    // The shared status gives the specific recovery step. Keep release failures separate.
    if (outcome.status === "ready")
      notify("MOOP Access could not be verified.", { type: "warning", key: "moop-access" });
  } finally {
    verifyingAccess = false;
    updateWalletDisplay(wallet.current());
    if (document.activeElement === document.body) {
      if (opener.getClientRects().length) opener.focus({ preventScroll: true });
      else if (opener === ownershipButton && walletMenu.matches(":popover-open"))
        walletMenu.querySelector("[autofocus]").focus({ preventScroll: true });
    }
  }
}
copyWalletAddress.addEventListener("click", () => {
  const { address } = wallet.snapshot();
  if (address) void copyText(address, "Wallet address", copyWalletAddress);
});
function disconnectWallet(event) {
  if (!event.isTrusted || wallet.current().connection !== "connected") return;
  saveWalletPause(true);
  wallet.disconnectLocally();
  ownershipButton.focus();
  notify("Wallet disconnected in this tab.", { key: "wallet-disconnected" });
}
settingsWalletButton.addEventListener("click", disconnectWallet);
const reserveWalletBalance = browserRequestBudget("wallet-balance", { cooldown: 15_000, limit: 20 });
async function allowBalanceCheck() {
  const nextAt = await reserveWalletBalance();
  if (!nextAt) return true;
  notify(cooldownMessage(nextAt), { type: "info", key: "wallet-refresh-cooldown" });
  return false;
}
walletProviderSelect.addEventListener("change", event => {
  const selected = walletProviderSelect.value;
  if (selected === disconnectOption.value) {
    walletProviderSelect.value = String(walletProviders.findIndex(entry => entry.provider === wallet.provider()));
    disconnectWallet(event);
    return;
  }
  const chosen = selected === "" ? null : walletProviders[Number(selected)];
  selectedWalletHere = true;
  rememberWallet(chosen?.key);
  if (chosen) saveWalletPause(false);
  wallet.setProvider(chosen?.provider ?? null, { activate: Boolean(chosen) });
  updateWalletDisplay(wallet.current());
});
/* END: Wallet verification display */
/* END WALLET ONLY */

/* START: Node-scoped library and settings */
function onNodeChanged(node) {
  contentViewer.nodeChanged();
  connectedNode = node;
  if (node) selectedScope = node;
  health.clearLocalMetrics();
  pinLibrary.setNode(node);
  nodeActivity?.setNode(node);
  updateStoragePreview();
}

settings = initializeSettings({
  openPreferences() {
    workspaces.show("storage", "personal");
    contributorTools.open = true;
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
updateRequestActions();
/* WALLET ONLY */
try {
  selectedWalletKey = sessionStorage.getItem(walletChoiceKey);
  // A former local simulation cannot select an installed provider.
  if (selectedWalletKey === "preview") selectedWalletKey = null;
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
  const placeholder = new Option("Choose a wallet", "");
  placeholder.hidden = selected >= 0 && providers.length === 1;
  walletProviderSelect.replaceChildren(placeholder, ...providers.map(({ name }, index) =>
    new Option(name, String(index))));
  walletProviderSelect.value = selected < 0 ? "" : String(selected);
  updateWalletDisplay(wallet.current());
});
let walletReturnFrame = 0;
function checkWalletOnReturn() {
  if (document.visibilityState !== "visible" || walletReturnFrame) return;
  walletReturnFrame = requestAnimationFrame(() => {
    walletReturnFrame = 0;
    if (document.visibilityState !== "visible") return;
    scanWallets();
    void wallet.refreshOnReturn();
  });
}
document.addEventListener("visibilitychange", checkWalletOnReturn);
window.addEventListener("focus", checkWalletOnReturn);
window.addEventListener("pageshow", checkWalletOnReturn);
window.addEventListener("pagehide", () => wallet.endAccess());
/* END WALLET ONLY */
pinLibrary.setActive(!document.getElementById("my-hive-workspace").hidden && !document.getElementById("my-pins").hidden);
localPinning.startConnectionWatch();
void hive.refresh();
window.addEventListener("beforeunload", (event) => {
  if (!pendingSignature && !community.needsRecovery()) return;
  event.preventDefault();
  event.returnValue = true;
});
/* END: Application initialization */
