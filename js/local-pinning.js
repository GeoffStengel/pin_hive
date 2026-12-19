import { cidIdentity, isKuboPeerId } from "./cid.js";
import { parseUniqueJson } from "./json-input.js";
import { LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY } from "./community-store.js";
import {
  BANDWIDTH_ACCOUNTING_CAPABILITY, COMPANION_API_VERSION, COMPANION_HOST, COMPANION_PORT, COMPANION_SERVICE,
  KUBO_FEED_TIMEOUT_MS, KUBO_PIN_TIMEOUT_MS, KUBO_READ_TIMEOUT_MS, LOCAL_PREVIEW_MAX_BYTES,
  NODE_ACTIVITY_CAPABILITY, NODE_ACTIVITY_DEADLINE_MS, PIN_EVIDENCE_MAX_AGE_MS, PIN_ELIGIBLE_STATES
} from "./companion-config.js";
import { MAX_FEED_BYTES } from "./feeds.js";
import { requireValidSignature, signedRequestFingerprint } from "./requests.js";
import { action, element, setRequestMetadata, showMessage } from "./dashboard.js";
import { dismissNotification, notify } from "./notifications.js";
import { formatStorageSize } from "./storage-size.js";
import { resetDisclosures } from "./workspaces.js";
import { browserRequestBudget, cooldownMessage } from "./resource-protection.js";
import { reportDiagnostic, reportServiceState, sanitizeDiagnostic, setDiagnosticVersions } from "./logger.js";

const endpoint = `http://${COMPANION_HOST}:${COMPANION_PORT}`;
const reservePreview = browserRequestBudget("local-preview", { cooldown: 5_000, limit: 30 });
const reserveConnection = browserRequestBudget("manual-connection", { cooldown: 0, limit: 12 });
const healthDeadline = 4_000;
const shortDeadline = 3 * KUBO_READ_TIMEOUT_MS + 3_000;
const pinDeadline = KUBO_PIN_TIMEOUT_MS + 7 * KUBO_READ_TIMEOUT_MS + 5_000;
const publicationDeadline = KUBO_FEED_TIMEOUT_MS + 8 * KUBO_READ_TIMEOUT_MS + 5_000;
const connectionInterval = 30_000;
const maxPassiveFailures = 3;
const maxCompanionResponseBytes = 256 * 1024;
const pairingKey = "pinhive-companion-session-v5";
const secretPattern = /^[a-f0-9]{64}$/;

/* START: Browser transport for the paired localhost companion */
const operations = new Map([
  ["/health", "connect"], ["/node", "connect"], ["/pair", "connect"], ["/pin", "pin"], ["/pin-intent", "pin"],
  ["/pin-status", "check-pin"], ["/cid-size", "measure-size"], ["/metrics", "storage-metrics"],
  ["/recursive-pins", "list-pins"], ["/feed-publication-intent", "prepare-feed"], ["/feed-publication", "publish-feed"]
]);
const operationFailures = new Set([
  "kubo-unavailable", "node-changed", "verification-unavailable", "pin-failed", "pin-timeout",
  "publication-failed", "publication-timeout", "publication-unverified"
]);

function reportConnectionFailure(path, fields) {
  const operation = operations.get(path.split("?")[0]);
  const component = operation === "prepare-feed" || operation === "publish-feed" ? "feed-publication" : "ipfs-desktop";
  reportDiagnostic({ ...fields, operation, component });
}

class CompanionResponseError extends Error {
  constructor(reason) {
    super("The connection service returned an invalid response.");
    this.reason = reason;
  }
}

class CompanionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function connectionErrorMessage(status, error, isPairing) {
  if (status === 401) return isPairing ? "The connection phrase did not match." :
    "Your IPFS Desktop connection expired or changed. Enter the connection phrase to connect again.";
  if (status === 403) return "PinHive could not reach IPFS Desktop from this address. Open your local PinHive site and try again.";
  if (status === 413) return "This request is too large. Use a smaller feed or check the information you entered.";
  if (status === 429 && isPairing) return "Too many attempts. Wait one minute and try connecting again.";
  if (["Kubo's bounded recursive pin listing is unavailable.", "Kubo's bounded pin inventory is unavailable."].includes(error)) return "The complete list of local pins is unavailable.";
  if (typeof error === "string" && error.startsWith("The previous pin result is unknown for ")) {
    return error.replace("before restarting the companion", "before reconnecting");
  }
  if (typeof error === "string" && !/\b(?:companion|kubo|rpc|preflight)\b/i.test(error)) return error.slice(0, 900);
  return "PinHive could not complete this request. Check the IPFS Desktop connection or open Technical details.";
}

async function readCompanionResponse(response, rawLimit) {
  const reader = response.body?.getReader();
  if (!reader) throw new CompanionResponseError("missing-body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  const buffer = rawLimit ? new Uint8Array(rawLimit) : undefined;
  const limit = rawLimit ?? maxCompanionResponseBytes;
  try {
    if (Number(response.headers.get("content-length")) > limit) throw new CompanionResponseError("response-too-large");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return buffer ? buffer.subarray(0, bytes) : parseUniqueJson(text + decoder.decode());
      if (bytes + value.byteLength > limit) throw new CompanionResponseError("response-too-large");
      if (buffer) buffer.set(value, bytes);
      else text += decoder.decode(value, { stream: true });
      bytes += value.byteLength;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function companionCall(path, { data, snapshot, token, deadline = shortDeadline, cancellation, quiet = false, rawLimit } = {}) {
  const headers = new Headers();
  const bodyToSend = snapshot ?? (data ? JSON.stringify(data) : undefined);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (bodyToSend !== undefined) headers.set("Content-Type", "application/json");
  let response;
  let body;
  const timeout = AbortSignal.timeout(deadline);
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  function transportFailure() {
    if (!quiet && !cancellation?.aborted) {
      reportConnectionFailure(path, { stage: "transport",
        code: path === "/feed-publication" ? "publication-unknown" : "connection-failed",
        reason: timeout.aborted ? "timeout" : "network-error" });
    }
  }
  try {
    response = await fetch(`${endpoint}${path}`, {
      method: bodyToSend === undefined ? "GET" : "POST", headers, body: bodyToSend,
      redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
      signal
    });
  } catch {
    transportFailure();
    if (signal.aborted) throw new CompanionError(0, "The IPFS Desktop connection timed out. Try connecting again.");
    throw new CompanionError(0, "PinHive could not reach its local connection service.\nStart it or check the site address in Connection help.");
  }
  try {
    if (response.ok && rawLimit && response.headers.get("content-type") !== "application/octet-stream") {
      void response.body?.cancel().catch(() => {});
      throw new CompanionResponseError("bad-response");
    }
    body = await readCompanionResponse(response, response.ok ? rawLimit : undefined);
  } catch (error) {
    if (signal.aborted) {
      transportFailure();
      throw new CompanionError(0, "The IPFS Desktop connection timed out. Try connecting again.");
    }
    if (response.ok) {
      if (!quiet && !cancellation?.aborted) reportConnectionFailure(path, {
        stage: "response", code: "unexpected-response", expected: "valid-response", observed: "malformed",
        reason: error instanceof CompanionResponseError ? error.reason : error instanceof SyntaxError ? "invalid-json" : "bad-response",
        httpStatus: response.status
      });
      throw new CompanionError(502, "IPFS Desktop connection requires an update. Open Connection help for restart steps.");
    }
  }
  if (!quiet && !cancellation?.aborted) {
    const issue = sanitizeDiagnostic(body?.diagnostic);
    if (issue.code && issue.stage && (!response.ok || operationFailures.has(body?.state))) {
      reportConnectionFailure(path, { ...issue, httpStatus: response.status });
    } else if (operationFailures.has(body?.state)) {
      reportConnectionFailure(path, { stage: "response", code: body.state, observed: body.state, httpStatus: response.status });
    } else if (response.status >= 500 || response.status === 403) {
      reportConnectionFailure(path, { stage: "response", code: "http-error", httpStatus: response.status });
    }
  }
  if (!response.ok) {
    const error = new CompanionError(response.status, connectionErrorMessage(response.status, body?.error, path === "/pair"));
    if (path.startsWith("/content-preview?")) error.code = sanitizeDiagnostic(body?.diagnostic).code;
    throw error;
  }
  return body;
}
/* END: Browser transport for the paired localhost companion */

/* START: Manual confirmation and verified status controls */
const outcomes = {
  "not-checked": "Not checked. Check local pin status before pinning.",
  checking: "Checking the content and connection…",
  pinning: "Retrieving and pinning content…",
  verifying: "Checking that IPFS Desktop is preserving this content…",
  pinned: "Pinned on this device.",
  "not-pinned": "Not pinned locally.",
  direct: "Only the starting block is pinned on this device.",
  indirect: "This content is kept on this device as part of another pin.",
  "kubo-unavailable": "IPFS Desktop unavailable. Make sure it is running, then try connecting again.",
  "node-changed": "The IPFS node changed. Check the CID again before pinning.",
  "pin-failed": "Pin failed. The IPFS node could not pin this content. Check the CID and try again.",
  "pin-timeout": "Pin timed out. IPFS Desktop may still be working. Check local pin status before trying again.",
  "verification-unavailable": "Verification unavailable. Check local pin status again when IPFS Desktop is connected."
};
const permissionError = "IPFS Desktop could not be verified. Check local connection permissions.";
const nodeConnectionErrors = new Map([
  ["not-listening", "PinHive’s connection service is running, but IPFS Desktop is not responding. Open IPFS Desktop and try again."],
  ["access-denied", permissionError],
  ["Check local Kubo RPC authorization.", permissionError]
]);

const connectionLabels = {
  ready: "Connect IPFS Desktop",
  connecting: "Connecting IPFS Desktop…",
  connected: "IPFS Desktop connected",
  disconnected: "IPFS Desktop disconnected",
  expired: "IPFS Desktop pairing expired",
  unavailable: "IPFS Desktop unavailable",
  update: "IPFS Desktop connection requires an update"
};
const activePhases = Object.freeze(["checking", "pinning", "verifying"]);
const resultHeadings = {
  status: "Pin status",
  success: "Successfully pinned",
  already: "Already pinned",
  failure: "Pin not confirmed"
};

export function describeLocalPin(state) {
  return Object.hasOwn(outcomes, state) ? outcomes[state] : outcomes["verification-unavailable"];
}

// This walkthrough has no bridge, wallet, storage or node capability.
function initializeNodeGuide() {
  const get = name => document.getElementById("setup-" + name);
  const guide = document.getElementById("node-walkthrough");
  const dashboard = document.getElementById("storage-dashboard");
  dashboard.removeAttribute("data-default-open");
  dashboard.open = false;
  document.getElementById("storage-preview").hidden = false;
  const steps = [
    {
      label: "Get started", state: "Not connected", title: "Connect my node",
      items: ["Check Settings → Downloads for app availability.", "Verify your node, then compare codes before sharing."],
      next: "Start setup"
    },
    {
      label: "IPFS Desktop", state: "Open the app", title: "Open IPFS Desktop",
      explain: "Already installed? Use Start or the tray to open your node.",
      items: ["Find your public Peer ID under Status.", "Leave IPFS Desktop running."],
      install: "Follow Get IPFS Desktop below. Choose the official installer for your system, run it and wait for the node to start."
    },
    {
      label: "Connect", state: "Open the app", title: "Open PinHive Connect",
      explain: "Open PinHive Connect on this PC or restore it from the tray.",
      items: ["Select Check IPFS Desktop if needed.", "Choose Set up my node. Already verified? Skip ahead to authorization."],
      install: "Check Settings → Downloads for the portable ZIP, Windows requirements and availability."
    },
    {
      label: "Verify node", state: "Check identity", title: "Verify your node",
      explain: "In IPFS Desktop, open Status and copy the public Peer ID.",
      items: ["Paste it in Connect. Check the ID and confirm its source. Never paste a private key.", "Select Verify my node. If the ID doesn’t match, stop and review Settings."],
      next: "Continue to access"
    },
    {
      label: "Authorize", state: "Awaiting authorization", title: "Compare the codes",
      explain: "Choose Connect to PinHive or Verify and connect in the app. Use the tab it opens.",
      items: ["Compare the address and code. Reject any mismatch or unexpected request.", "Approve in Connect. Only the approved tab can show your readings."]
    }
  ];
  let index = 0;
  const install = get("install");
  const links = guide.querySelector(".setup-links");
  const back = get("back");
  const next = get("next");
  const access = get("access");
  if (document.getElementById("connect-trial-website")) {
    // The packaged site's status client owns the tab-local access popover.
    access.setAttribute("aria-haspopup", "dialog");
  } else {
    access.addEventListener("click", () => {
      get("feedback").textContent = "This website is open as a guest. Check the local tab opened by PinHive Connect for approved readings.";
    });
  }
  function render(focus, backTop) {
    const step = steps[index];
    const awaiting = index === steps.length - 1;
    get("state").textContent = step.state;
    get("position").textContent = `Step ${index + 1} of 5 · ${step.label}`;
    guide.querySelectorAll(".setup-progress span").forEach((bar, i) => {
      bar.className = i < index ? "done" : i === index ? "current" : "";
    });
    const title = get("title");
    title.textContent = step.title;
    get("intro").hidden = index !== 0;
    get("explain").hidden = index === 0;
    get("explain").textContent = step.explain ?? "";
    get("instructions").replaceChildren(...step.items.map(text => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }));
    install.open = false;
    links.style.removeProperty("margin-bottom");
    install.hidden = !step.install;
    get("install-help").textContent = step.install ?? "";
    get("desktop-link").hidden = index !== 1;
    get("peer-help").hidden = index !== 3;
    get("skip").hidden = awaiting;
    get("summary").hidden = access.hidden = !awaiting;
    next.hidden = awaiting;
    get("feedback").textContent = "";
    back.hidden = !index;
    next.textContent = step.next ?? "Continue";
    if (focus) {
      title.focus({ preventScroll: true });
      const viewport = guide.closest(".site-scroll-area");
      // Keep a repeated pointer click on Back when text wraps. Keyboard users
      // and the first step always return to the heading.
      if (viewport && backTop !== undefined && !back.hidden) {
        viewport.scrollTop += back.getBoundingClientRect().top - backTop;
        // At scrollTop zero, reserve the space lost to a shorter wrapped line.
        const gap = backTop - back.getBoundingClientRect().top;
        if (gap > 1 && gap <= 48) links.style.marginBottom = gap + "px";
      } else if (viewport && (guide.getBoundingClientRect().top < viewport.getBoundingClientRect().top ||
          guide.querySelector(".setup-actions").getBoundingClientRect().bottom > viewport.getBoundingClientRect().bottom)) {
        viewport.scrollTop += guide.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 12;
      }
    }
  }
  get("skip").addEventListener("click", () => {
    index = steps.length - 1;
    render(true);
  });
  get("restart").addEventListener("click", () => {
    get("reconnect").hidden = true;
    guide.hidden = false;
    index = 0;
    render(true);
  });
  install.addEventListener("toggle", () => {
    install.querySelector("summary").textContent = install.open ? "Hide installation steps" : "Show installation steps";
  });
  back.addEventListener("click", event => {
    const backTop = event.detail > 0 && !install.open ? back.getBoundingClientRect().top : undefined;
    index = Math.max(0, index - 1);
    render(true, backTop);
  });
  next.addEventListener("click", () => {
    if (index === steps.length - 1) return;
    index++;
    render(true);
  });
  render(false);
  guide.hidden = false;
}

/* START: One reviewed legacy publication per pairing and node generation.
   The dialog gets a display record only. This grants no Connect access. */
export function publicationSession(revision) {
  let pending;
  function discard(review) {
    if (pending?.review === review) pending = undefined;
  }
  function prepare({ cid, nodeId, confirmation }) {
    if (typeof confirmation !== "string" || !secretPattern.test(confirmation) ||
        !isKuboPeerId(nodeId) || typeof cid !== "string" || !cid) {
      throw new Error("Invalid publication review.");
    }
    const review = Object.freeze({ cid, nodeId });
    pending = { review, confirmation, generation: revision() };
    return review;
  }
  async function publish(review, send) {
    const request = pending;
    if (!request || review !== request.review) throw new Error("Review this publication again.");
    discard(review);
    if (revision() !== request.generation) throw new Error("Connection changed. Review this publication again.");
    const result = await send({ cid: review.cid, confirmation: request.confirmation });
    if (revision() !== request.generation) {
      throw new Error("Connection changed during publication. The result is unknown. Verify the original snapshot.");
    }
    return result;
  }
  return Object.freeze({ prepare, discard, publish });
}
/* END: One reviewed legacy publication */

// Bind voluntary pinning to the signed request instead of trusting a mode flag.
export function assertPinScope({ cid, requestContext }, ticket, access) {
  if (!requestContext) return access.assert(ticket);
  const { envelope, requester, fingerprint } = requestContext;
  const author = requireValidSignature(envelope);
  if (author.toLowerCase() !== requester.toLowerCase() || signedRequestFingerprint(envelope) !== fingerprint ||
      cidIdentity(envelope.request.cid) !== cidIdentity(cid)) throw Error("Review the original community request again.");
}

export function initializeLocalPinning({
  openConnection, contributions, onContributionsChanged, onNodeChanged, onPinCompleted, onInventoryCapabilityChanged,
  onActivityCapabilityChanged, returnToPinEntry, resumePin, openManual,
  returnToExplore, describeStorageFit, access
}) {
  const get = (id) => document.getElementById(id);
  const panel = get("local-pin-panel");
  const screens = [...panel.querySelectorAll("[data-pin-screen]")];
  const heading = get("local-pin-heading");
  const progressHeading = get("local-pin-progress-heading");
  const connectionIndicator = get("companion-indicator");
  const pinStartButton = get("pin-to-device");
  const pinAnnouncement = get("pin-action-announcement");
  const resumeButton = get("resume-local-pin");
  const availableForms = get("local-companion-controls");
  const connectionText = get("local-companion-connection");
  const connectionSummary = get("local-companion-summary");
  const companionServiceState = get("companion-service-state");
  const kuboServiceState = get("kubo-service-state");
  const companionApi = get("companion-api-detail");
  const inventoryCapability = get("pin-inventory-capability");
  const kuboVersion = get("kubo-version-detail");
  const desktopActions = get("ipfs-desktop-actions");
  const advancedActions = get("ipfs-desktop-advanced-actions");
  const inlineHelp = get("inline-connection-help");
  const checkConnection = get("check-companion-connection");
  const pairingForm = get("local-companion-pair-form");
  const pairingPhrase = get("local-companion-phrase");
  const pairingMessage = get("local-companion-pair-message");
  const pairButton = get("pair-local-companion");
  const forgetButton = get("forget-local-pairing");
  const pinControls = get("local-pin-actions");
  const reviewButton = get("review-local-pin");
  const checkButton = get("check-local-pin");
  const confirmationHeading = get("local-pin-confirmation-heading");
  const confirmationDetails = get("local-pin-confirmation-details");
  const confirmationTechnical = get("local-pin-confirmation-technical");
  const confirmationRequester = get("local-pin-confirmation-requester");
  const confirmationExact = get("local-pin-confirmation-exact");
  const storagePlan = get("local-pin-storage-plan");
  const confirmButton = get("submit-local-pin");
  const cancelButton = get("cancel-local-pin");
  const status = get("local-pin-status");
  const feedback = get("local-pin-feedback");
  const peerDisplay = get("local-node-peer-id");
  const resultActions = get("local-pin-result-actions");
  const resultSize = get("local-pin-measured-size");
  const resultHeading = get("local-pin-result-heading");
  const resultSummary = get("local-pin-summary");
  const resultTechnical = get("local-pin-result-technical");
  const resultDetails = get("local-pin-result-details");
  const changeCid = get("change-pin-cid");
  const exploreButton = get("return-to-explore");
  const statusOnly = location.origin === "http://127.0.0.1:49770" &&
    document.documentElement.dataset.connectStatus === "local-read-v1";
  const supported = !statusOnly && location.protocol === "http:" && location.hostname === COMPANION_HOST && Boolean(location.port);
  document.documentElement.dataset.localPinInterface = supported ? "terminal" : statusOnly ? "native" : "guest";
  if (supported) {
    // The local check is the primary action here. Keep the guide with the startup steps.
    const troubleshooting = get("desktop-troubleshooting");
    troubleshooting.className = "guide-link";
    get("local-companion-startup").append(troubleshooting);
    // Keep the terminal header steady when a measurement wraps before
    // confirmation and becomes a shorter unknown-size result afterwards.
    const compact = matchMedia("(max-width: 375px)");
    const indicator = get("frame-contributions").parentElement;
    const reserveLines = () => {
      if (compact.matches) indicator.style.minHeight = "max(44px, round(up, 3lh + 8px, 1px))";
      else indicator.style.removeProperty("min-height");
    };
    compact.addEventListener("change", reserveLines);
    reserveLines();
  }
  if (!supported) {
    const steps = get("node-setup-template").content;
    get("my-pins-guest").after(steps.cloneNode(true));
    initializeNodeGuide();
  }
  if (!supported && !statusOnly) {
    get("pin-preview-empty").querySelector("strong").textContent = "Browse without a wallet";
    get("pin-preview-empty").querySelector(".muted-note").textContent =
      "Use Check CID health to test public availability. Local previews are unavailable on the public site.";
    const inspect = get("preview-entered-cid");
    inspect.textContent = "Inspect CID";
    inspect.removeAttribute("aria-expanded");
    inspect.setAttribute("aria-controls", "pin-cid-message");
    pinStartButton.disabled = true;
    get("pin-device-description").textContent = "Use IPFS Desktop to pin locally. This site cannot change your pins.";
    get("my-pins-guest").hidden = false;
    get("personal-guest").hidden = false;
  }
  let token = null;
  let connectionCheck;
  let lastConnectionCheck = -Infinity;
  let passiveFailures = 0;
  let watchingConnection = false;
  let pairingRevision = 0;
  let companionAvailable = false;
  let nodeId = null;
  let startupNeeded = false;
  let connectionState = "ready";
  let selected = null;
  let pendingPurpose = null;
  let queuedCheck = null;
  let intent = null;
  let pausedReview = false;
  let feedbackTimer;
  let pinState = "not-checked";
  let busy = false;
  let screen = "checking";
  let resultKind = "status";
  const evidence = new Map();
  let inventoryEvidence = new Map();
  let evidenceTimer;
  const sizeObservations = new Map();
  let recordedSizes = new Map();
  const listeners = new Set();

  if (supported) {
    try {
      const saved = sessionStorage.getItem(pairingKey);
      if (secretPattern.test(saved ?? "")) token = saved;
    } catch {
      // Pairing remains in memory when session storage is unavailable.
    }
  }

  function setToken(value) {
    if (token !== value) pairingRevision += 1;
    token = value;
    try {
      if (value) sessionStorage.setItem(pairingKey, value);
      else sessionStorage.removeItem(pairingKey);
    } catch {
      // Pairing remains in memory when session storage is unavailable.
    }
  }

  function freshObservation(checkedAt, now) {
    const age = now - checkedAt;
    return age >= 0 && age < PIN_EVIDENCE_MAX_AGE_MS;
  }

  function observedPin(cid, now = Date.now()) {
    if (!nodeId) return;
    const key = cidIdentity(cid);
    const targeted = evidence.get(key);
    const inventoried = inventoryEvidence.get(key);
    const latest = (targeted?.checkedAt ?? 0) >= (inventoried?.checkedAt ?? 0) ? targeted : inventoried;
    if (latest?.nodeId === nodeId && freshObservation(latest.checkedAt, now)) return latest;
  }

  function localPreservationSummary() {
    if (!nodeId) return;
    const now = Date.now();
    let checked = 0;
    let pinned = 0;
    let sized = 0;
    let bytes = 0n;
    let lastCheck = 0;
    for (const cid of new Set([...evidence.keys(), ...inventoryEvidence.keys()])) {
      const pin = observedPin(cid, now);
      if (!pin || !["pinned", "direct", "indirect", "not-pinned"].includes(pin.state)) continue;
      checked++;
      lastCheck = Math.max(lastCheck, pin.checkedAt);
      if (pin.state !== "pinned") continue;
      pinned++;
      const size = sizeObservations.get(cid);
      if (size && freshObservation(size.checkedAt, now)) {
        bytes += BigInt(size.bytes);
        sized++;
      }
    }
    let recorded;
    try { recorded = contributions.list().filter(({ nodeId: owner }) => owner === nodeId).length; }
    catch { /* An unreadable history stays unavailable. */ }
    return { checked, pinned, sized, bytes, lastCheck, recorded };
  }

  function evidenceText(cid) {
    const entry = observedPin(cid);
    return entry ? `${describeLocalPin(entry.state)} Checked ${new Date(entry.checkedAt).toLocaleString()}.` : "";
  }

  function measuredSize(cid) {
    const key = cidIdentity(cid);
    return sizeObservations.get(key)?.bytes ?? recordedSizes.get(key);
  }

  function sizeText(cid) {
    const bytes = measuredSize(cid);
    return bytes == null ? "Size unknown" : `${formatStorageSize(bytes)} measured`;
  }

  function refreshRecordedSizes() {
    try {
      const sizes = new Map();
      for (const { cid, bytes, nodeId: owner } of contributions.list()) {
        if (bytes !== null && (!sizes.has(cid) || owner === nodeId)) sizes.set(cid, bytes);
      }
      recordedSizes = sizes;
    } catch {
      recordedSizes.clear();
    }
  }

  function publishEvidence() {
    clearTimeout(evidenceTimer);
    const now = Date.now();
    const next = Math.min(...[...evidence.values(), ...inventoryEvidence.values(), ...sizeObservations.values()]
      .map(({ checkedAt }) => checkedAt + PIN_EVIDENCE_MAX_AGE_MS).filter((expiry) => expiry > now));
    if (Number.isFinite(next)) evidenceTimer = setTimeout(publishEvidence, next - now);
    for (const badge of document.querySelectorAll("[data-local-pin-evidence]")) {
      badge.textContent = evidenceText(badge.dataset.localPinEvidence) || badge.dataset.localPinFallback || "";
      badge.hidden = !badge.textContent;
    }
    for (const badge of document.querySelectorAll("[data-local-size-evidence]")) {
      badge.textContent = sizeText(badge.dataset.localSizeEvidence) || badge.dataset.localSizeFallback || "";
      if (badge.hasAttribute("data-local-size-optional")) badge.hidden = measuredSize(badge.dataset.localSizeEvidence) == null;
    }
    for (const listener of listeners) listener();
  }

  function rememberEvidence(cid, result) {
    const key = cidIdentity(cid);
    evidence.delete(key);
    evidence.set(key, { state: result.state, nodeId, checkedAt: Date.now() });
    if (evidence.size > 50) evidence.delete(evidence.keys().next().value);
    publishEvidence();
  }

  function canReview() {
    return Boolean(selected && nodeId && PIN_ELIGIBLE_STATES.includes(pinState));
  }

  function updateControls() {
    availableForms.hidden = !supported;
    pairingForm.hidden = !companionAvailable || Boolean(token);
    forgetButton.hidden = !token;
    panel.dataset.pinStage = screen;
    for (const pane of screens) pane.hidden = !pane.dataset.pinScreen.split(" ").includes(screen);
    const statusRegion = screen === "result" ? resultSummary : feedback;
    if (status.parentElement !== statusRegion) statusRegion.prepend(status);
    status.hidden = screen === "connection";
    status.classList.toggle("sr-only", screen === "confirm");
    resultHeading.textContent = resultHeadings[resultKind];
    pinControls.hidden = !supported || !selected || pinState === "pinned";
    reviewButton.hidden = !canReview();
    resultActions.hidden = !selected || pinState !== "pinned";
    resultSize.hidden = resultActions.hidden;
    const preserved = screen === "result" && !resultActions.hidden;
    panel.dataset.preserved = String(preserved);
    resultHeading.classList.toggle("sr-only", preserved);
    resumeButton.hidden = !pausedReview || !intent;
    exploreButton.hidden = screen !== "result" || !selected?.requestContext?.fromExplore;
    changeCid.hidden = screen !== "connection" && (screen !== "result" || !resultActions.hidden);
    if (!resultActions.hidden) {
      const measured = sizeObservations.get(cidIdentity(selected.cid));
      resultSize.textContent = measured ? `${formatStorageSize(measured.bytes)} measured` : "Size unavailable";
      setRequestMetadata(resultDetails, [
        ["CID", selected.cid], ["Pin type", "Recursive"],
        ["Local measurement", measured ? exactMeasurement(measured) : "Unavailable"]
      ]);
    }
    inlineHelp.hidden = !startupNeeded;
    const primaryCheck = !nodeId && pairingForm.hidden;
    const checkActions = primaryCheck ? desktopActions : advancedActions;
    if (checkConnection.parentElement !== checkActions) checkActions.prepend(checkConnection);
    const connecting = connectionState === "connecting";
    checkConnection.textContent = primaryCheck ? connectionLabels[connecting ? "connecting" : "ready"] : "Run connection check";
    pairButton.textContent = connectionLabels[connecting ? "connecting" : "ready"];
    for (const button of [pinStartButton, checkConnection, pairingPhrase, pairButton, forgetButton, reviewButton, checkButton, confirmButton, cancelButton]) {
      button.disabled = busy;
    }
    if (!supported) pinStartButton.disabled = true;
    for (const button of document.querySelectorAll("[data-connect-companion]")) {
      button.textContent = nodeId ? "IPFS Desktop settings" : connectionLabels[connecting ? "connecting" : "ready"];
    }
  }

  function exactMeasurement({ bytes, blocks }) {
    const count = new Intl.NumberFormat().format(BigInt(blocks));
    return `${formatStorageSize(bytes, { exact: true })} across ${count} ${blocks === "1" ? "block" : "blocks"}`;
  }

  function showScreen(next) {
    if (screen !== next) {
      for (const pane of screens) {
        if (pane.dataset.pinScreen.split(" ").includes(screen)) resetDisclosures(pane);
      }
    }
    screen = next;
    if (next === "confirm" || next === "result") pendingPurpose = null;
    updateControls();
    if (panel.closest("[hidden]") || get("app-settings").open) return;
    if (screen === "checking" || screen === "progress" || screen === "result") return;
    const target = screen === "connection" ? (pairingForm.hidden ? heading : pairingPhrase) : confirmationHeading;
    (target.disabled ? heading : target).focus({ preventScroll: true });
    // Keep the fixed header in place by scrolling only the workspace.
    const workspace = get("main-content");
    const viewport = workspace.getBoundingClientRect();
    const bounds = target.getBoundingClientRect();
    const padding = Number.parseFloat(getComputedStyle(workspace).scrollPaddingTop) || 0;
    if (screen === "confirm" || bounds.top < viewport.top + padding) {
      workspace.scrollTop += bounds.top - viewport.top - padding;
    } else if (bounds.bottom > viewport.bottom - padding) {
      workspace.scrollTop += bounds.bottom - viewport.bottom + padding;
    }
  }

  function showResult(kind, message, error = false) {
    resultKind = kind;
    showMessage(status, message, error);
    showScreen("result");
  }

  function clearPinFeedback() {
    clearTimeout(feedbackTimer);
    delete pinStartButton.dataset.pinFeedback;
    showMessage(pinAnnouncement, "");
  }

  function confirmPinFeedback(kind) {
    clearPinFeedback();
    pinStartButton.dataset.pinFeedback = kind;
    showMessage(pinAnnouncement, kind === "already" ? "Already pinned on this device." : "Pinned to this device.");
    feedbackTimer = setTimeout(() => { delete pinStartButton.dataset.pinFeedback; }, 2000);
  }

  function setConnection(state, message, { error = false, startup = false, toast = false } = {}) {
    connectionState = state;
    if (state === "connected") {
      passiveFailures = 0;
      reportServiceState("ipfs-desktop", "connect", "available", "information");
    }
    if (state === "unavailable" || (state === "disconnected" && startup)) {
      reportServiceState("ipfs-desktop", "connect", companionAvailable ? "kubo-unavailable" : "companion-unavailable", "warning");
    }
    const label = connectionLabels[nodeId ? "connected" : "disconnected"];
    if (connectionSummary.textContent !== label) connectionSummary.textContent = label;
    get("personal-connect-guide").hidden = Boolean(nodeId);
    connectionIndicator.dataset.connected = String(Boolean(nodeId));
    connectionIndicator.dataset.state = state;
    if (supported) {
      const desktopState = get("desktop-state");
      desktopState.dataset.state = state;
      const statusText = state === "connecting" ? "Connecting…" : nodeId ? "Connected" : "Not connected";
      if (desktopState.textContent !== statusText) desktopState.textContent = statusText;
      for (const [key, confirmed, label] of [
        ["drive", !!nodeId, "IPFS Desktop · " + (nodeId ? "Detected at last check" : "Not checked")],
        ["identity", !!nodeId, "Node identity · " + (nodeId ? "Verified at last check" : "Unverified")],
        ["website", !!token && companionAvailable, "Website access · " +
          (token && companionAvailable ? "Authorized" : state === "connecting" ? "Connecting" : "Disconnected")]
      ]) {
        const button = get("status-" + key);
        button.dataset.confirmed = String(confirmed);
        button.setAttribute("aria-label", label);
        button.querySelector(".connect-tip").textContent = label;
      }
    }
    companionServiceState.textContent = companionAvailable ? (token ? "Paired" : "Pairing required") :
      state === "update" ? "Incompatible API" : startup ? "Unreachable" : "Not checked";
    kuboServiceState.textContent = nodeId ? "Connected" : token && companionAvailable && state === "unavailable" ? "Unavailable" : "Not verified";
    startupNeeded = startup;
    if (connectionText.textContent !== message || connectionText.classList.contains("error") !== error) {
      showMessage(connectionText, message, error);
    }
    if (supported) {
      get("status-local").hidden = !companionAvailable || ["unavailable", "connecting", "update"].includes(state);
      get("status-icons").dispatchEvent(new Event("pinhive:status-change"));
    }
    dismissNotification("kubo-connection");
    if (toast) notify(message, { type: error ? "error" : "success", duration: error ? undefined : 3000,
      key: "kubo-connection", announce: false });
    updateControls();
    for (const listener of bandwidthListeners) listener();
  }

  function resetObservation() {
    clearPinFeedback();
    pausedReview = false;
    pinState = "not-checked";
    intent = null;
    resultKind = "status";
    if (screen === "confirm") screen = "result";
    showMessage(status, selected ? outcomes[pinState] : "");
    updateControls();
  }

  let nodeRevision = 0;
  const publicationRevision = () => pairingRevision + "/" + nodeRevision;
  const publication = publicationSession(publicationRevision);
  let explicitInventory = false;
  let offlineReads = false;
  let activityReads = false;
  let bandwidthAccounting = false;
  const bandwidthListeners = new Set();

  function setNode(nextNode) {
    if (nodeId === nextNode) return;
    nodeId = nextNode;
    nodeRevision++;
    peerDisplay.textContent = nodeId ?? "Unavailable";
    get("desktop-peer-id").textContent = nodeId ?? "";
    get("desktop-peer").hidden = !nodeId;
    if (!nodeId) kuboVersion.textContent = "Unavailable";
    evidence.clear();
    inventoryEvidence.clear();
    sizeObservations.clear();
    refreshRecordedSizes();
    resetObservation();
    publishEvidence();
    onNodeChanged(nodeId);
  }

  function observeNode(result) {
    if (isKuboPeerId(result?.nodeId)) {
      if (nodeId !== result.nodeId) {
        setNode(result.nodeId);
        setConnection("connected", "IPFS Desktop connected. Node ID verified.");
      }
    } else if (result?.state === "kubo-unavailable" || result?.performed === true) {
      setNode(null);
      setConnection("unavailable", outcomes["kubo-unavailable"], { error: true, toast: true });
    }
  }

  function invalidateConnection(error, usedToken = token) {
    if (usedToken === token && [0, 401, 502].includes(error.status)) {
      if (error.status !== 401) companionAvailable = false;
      if (error.status === 401 || error.status === 502) setToken(null);
      setNode(null);
      resetObservation();
      if (error.status === 401) {
        reportServiceState("ipfs-desktop", "connect", "pairing-expired", "warning");
        setConnection("expired", error.message);
      } else {
        setConnection(error.status === 502 ? "update" : "disconnected", error.message, { error: true, startup: true, toast: true });
      }
    }
  }

  async function refreshConnection({ checkService = true, quiet = false } = {}) {
    const hadConnection = companionAvailable;
    const priorInventory = explicitInventory;
    const priorActivity = activityReads;
    const priorNode = nodeId;
    const revision = pairingRevision;
    if (!quiet) {
      showMessage(pairingMessage, "");
      setConnection("connecting", connectionLabels.connecting);
    }
    try {
      if (checkService) {
        const info = await companionCall("/health", { deadline: healthDeadline, quiet });
        if (revision !== pairingRevision) return;
        setDiagnosticVersions({ companion: info?.apiVersion });
        if (info?.service !== COMPANION_SERVICE || info.apiVersion !== COMPANION_API_VERSION) {
          reportConnectionFailure("/health", {
            stage: "compatibility", code: "incompatible-api", expected: "supported-api", observed: "unverified"
          });
          companionApi.textContent = Number.isSafeInteger(info?.apiVersion) ? String(info.apiVersion) : "Unavailable";
          throw new CompanionError(502, "IPFS Desktop connection requires an update. Open Connection help for restart steps.");
        }
        companionApi.textContent = String(info.apiVersion);
        explicitInventory = info.pinInventory === "explicit";
        offlineReads = info.localRead === "offline-v1";
        activityReads = info.nodeActivity === NODE_ACTIVITY_CAPABILITY;
        bandwidthAccounting = info.bandwidthAccounting === BANDWIDTH_ACCOUNTING_CAPABILITY;
        inventoryCapability.textContent = explicitInventory ? "Direct and recursive pins advertised" :
          "Recursive only · restart the current PinHive connection service to include direct pins";
      }
    } catch (error) {
      if (revision !== pairingRevision) return;
      companionAvailable = false;
      offlineReads = false;
      activityReads = false;
      bandwidthAccounting = false;
      inventoryCapability.textContent = "Unavailable";
      if (error.status === 502) setToken(null);
      if (error.status === 0) companionApi.textContent = "Unavailable";
      setNode(null);
      setConnection(error.status === 502 ? "update" : hadConnection || token ? "disconnected" : "unavailable", error.message,
        { error: true, startup: true, toast: !quiet });
      return;
    }
    companionAvailable = true;
    if (!token) {
      setConnection(["disconnected", "expired"].includes(connectionState) ? connectionState : "ready",
        "This browser is not paired. Enter the connection phrase you set when starting PinHive.");
      return;
    }
    try {
      const result = await companionCall("/node", { token, deadline: KUBO_READ_TIMEOUT_MS + 1_000, quiet });
      if (revision !== pairingRevision) return;
      setNode(result?.state === "kubo-connected" && isKuboPeerId(result.nodeId) ? result.nodeId : null);
      kuboVersion.textContent = nodeId && /^[0-9a-zA-Z.+-]{1,64}$/.test(result?.version ?? "") ? result.version : "Unavailable";
      if (nodeId) {
        if (nodeId === priorNode && priorInventory !== explicitInventory) onInventoryCapabilityChanged?.();
        if (nodeId === priorNode && priorActivity !== activityReads) onActivityCapabilityChanged?.();
        setDiagnosticVersions({ kubo: result.version });
        setConnection("connected", "IPFS Desktop connected.", { toast: !quiet && !hadConnection });
      } else {
        if (!quiet && result?.state !== "kubo-unavailable") reportConnectionFailure("/node", {
          stage: "response", code: "unexpected-response", expected: "valid-node-id", observed: "malformed"
        });
        const nodeMessage = result?.reason === "unsupported-version" && typeof result.version === "string" &&
          /^\d{1,3}(?:\.\d{1,3}){2}[a-zA-Z0-9.+-]{0,48}$/.test(result.version)
          ? `Kubo ${result.version} is not approved for this connection. Check IPFS Desktop or use the read-only PinHive Connect app.`
          : nodeConnectionErrors.get(result?.reason) ?? outcomes["kubo-unavailable"];
        setConnection("unavailable", nodeMessage, { error: true, toast: !quiet });
      }
    } catch (error) {
      if (revision !== pairingRevision) return;
      if ([0, 401, 502].includes(error.status)) invalidateConnection(error);
      else {
        setNode(null);
        setConnection("unavailable", error.message, { error: true, toast: true });
      }
    }
  }

  function checkConnectionOnce(options) {
    if (!connectionCheck) {
      if (!options?.quiet) passiveFailures = 0;
      lastConnectionCheck = performance.now();
      connectionCheck = refreshConnection(options).finally(() => {
        passiveFailures = nodeId ? 0 : passiveFailures + 1;
        connectionCheck = null;
      });
    }
    return connectionCheck;
  }

  function startConnectionWatch() {
    if (statusOnly) {
      setConnection("disconnected", "PinHive Connect shares read-only measurements. Approve in the desktop app to see your pins. Use IPFS Desktop to pin new content.");
      return;
    }
    if (!supported) {
      setConnection("unavailable", "Open PinHive from its exact local 127.0.0.1 address to connect to IPFS Desktop.", { startup: true });
      return;
    }
    if (watchingConnection) return;
    watchingConnection = true;
    const check = () => {
      if (token && passiveFailures < maxPassiveFailures && !busy && document.visibilityState === "visible" &&
          performance.now() - lastConnectionCheck >= connectionInterval - 100) {
        void checkConnectionOnce({ quiet: true });
      }
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    setInterval(check, connectionInterval);
    void checkConnectionOnce({ quiet: true });
  }

  async function perform(operation, loadingMessage) {
    if (!supported || busy) return;
    busy = true;
    const originalSelection = selected;
    updateControls();
    const stop = loadingMessage ? notify(loadingMessage, { pending: true, key: "companion-progress" }) : null;
    try {
      if (operation !== checkConnectionOnce) await connectionCheck;
      await operation();
    } catch (error) {
      if (selected !== originalSelection) return;
      invalidateConnection(error);
      resetObservation();
      if (screen === "checking") {
        if ([0, 401, 502].includes(error.status)) showScreen("connection");
        else showResult("failure", error.message, true);
      } else showMessage(status, error.message, true);
      if (![0, 401, 502].includes(error.status)) notify(error.message, { type: "error", announce: false });
    } finally {
      stop?.();
      busy = false;
      updateControls();
      const queued = queuedCheck;
      queuedCheck = null;
      if (queued?.selection === selected) {
        if (queued.purpose === "pin") void startPin();
        else void beginStatusCheck();
      }
    }
  }

  function showPinOutcome(result, selection) {
    if (selection !== selected) return;
    observeNode(result);
    const recognized = Object.hasOwn(outcomes, result?.state);
    const hasNode = Boolean(nodeId && nodeId === result?.nodeId);
    const state = recognized && (result.state !== "pinned" || hasNode) ? result.state : "verification-unavailable";
    if (hasNode) rememberEvidence(selection.cid, { state });
    const uncertain = result?.uncertain === true;
    const known = state === "pinned" || PIN_ELIGIBLE_STATES.includes(state);
    pinState = uncertain ? "verification-unavailable" : state;
    const extra = uncertain ? " A previous pin attempt is still unresolved." : "";
    showMessage(status, `${outcomes[state]}${extra}`, uncertain || (!known && !activePhases.includes(state)));
    updateControls();
  }

  const statusPath = (cid) => `/pin-status?${new URLSearchParams({ cid })}`;

  async function showAlreadyPinned(selection, observedNode) {
    if (selection === selected) {
      resultTechnical.open = false;
      showResult("already", "Preserved on your device");
      confirmPinFeedback("already");
    }
    await measureContent(selection.cid, { cancellation: selection.cancellation.signal }).catch(() => {});
    if (selection === selected && nodeId !== observedNode) {
      showResult("failure", describeLocalPin(nodeId ? "node-changed" : "kubo-unavailable"), true);
    }
  }

  async function needsConnection(purpose) {
    pendingPurpose = purpose;
    if (token && companionAvailable) return false;
    const selection = selected;
    if (connectionCheck) {
      progressHeading.textContent = "Checking connection";
      showScreen("checking");
      await connectionCheck;
    }
    if (selection !== selected) return true;
    if (token && companionAvailable) return false;
    showScreen("connection");
    return true;
  }

  function waitForActiveOperation(purpose) {
    if (!busy) return false;
    queuedCheck = { selection: selected, purpose };
    progressHeading.textContent = "Waiting for the previous operation";
    showMessage(status, "This content will be checked next.");
    showScreen("checking");
    return true;
  }

  async function beginStatusCheck() {
    if (!selected || waitForActiveOperation("check") || await needsConnection("check")) return;
    const selection = selected;
    return perform(async () => {
      if (!selection || selection !== selected) return;
      resetObservation();
      progressHeading.textContent = "Checking content";
      showMessage(status, "Checking whether this content is pinned…");
      showScreen("checking");
      const result = await readDiagnostic(statusPath(selection.cid), false, { cancellation: selection.cancellation.signal });
      showPinOutcome(result, selection);
      if (selection !== selected) return;
      if (pinState === "pinned" && result.nodeId === nodeId) await showAlreadyPinned(selection, nodeId);
      else if (result?.state === "kubo-unavailable") showScreen("connection");
      else {
        resultKind = PIN_ELIGIBLE_STATES.includes(pinState) ? "status" : "failure";
        showScreen("result");
      }
    });
  }

  async function startPin() {
    const selection = selected;
    if (!selection) return;
    const ticket = selection.requestContext ? null : access.require();
    if (!ticket && !selection.requestContext) return;
    if (waitForActiveOperation("pin") || await needsConnection("pin") || selected !== selection) return;
    await beginConfirmation(ticket);
  }

  async function beginConfirmation(ticket) {
    const selection = selected;
    await perform(async () => {
      if (!token || !selection || selection !== selected) return;
      intent = null;
      progressHeading.textContent = "Checking content";
      showMessage(status, "Checking whether this content is pinned…");
      showScreen("checking");
      const usedToken = token;
      const previousNode = nodeId;
      const cancellation = selection.cancellation.signal;
      if (!selection.requestContext) await access.recheck(ticket);
      cancellation.throwIfAborted();
      if (selection !== selected || usedToken !== token || previousNode !== nodeId) return;
      assertPinScope(selection, ticket, access);
      const result = await companionCall("/pin-intent", { data: { cid: selection.cid }, token: usedToken, cancellation });
      if (usedToken !== token) return;
      if (selection !== selected) return;
      assertPinScope(selection, ticket, access);
      if (previousNode !== nodeId && result?.nodeId !== nodeId) {
        showResult("failure", describeLocalPin("node-changed"), true);
        return;
      }
      showPinOutcome(result, selection);
      if (pinState === "pinned" && result.nodeId === nodeId) {
        await showAlreadyPinned(selection, nodeId);
        return;
      }
      if (!canReview()) {
        if (result?.state === "kubo-unavailable") showScreen("connection");
        else {
          resultKind = "failure";
          showScreen("result");
        }
        return;
      }
      if (result?.cid !== selection.cid || !secretPattern.test(result?.confirmation ?? "") || result.nodeId !== nodeId) {
        throw new Error("PinHive could not verify this pin confirmation. Review the content and try again.");
      }
      // The optional estimate walks only blocks already available to local Kubo.
      showMessage(status, "Measuring locally available content…");
      await measureContent(selection.cid, { cancellation }).catch(() => {});
      if (selection !== selected) return;
      if (!canReview() || token !== usedToken || nodeId !== result.nodeId) {
        if (!token || !nodeId) showScreen("connection");
        else showResult("failure", describeLocalPin("node-changed"), true);
        return;
      }
      assertPinScope(selection, ticket, access);
      intent = { selection, confirmation: result.confirmation, nodeId, ticket };
      const size = sizeObservations.get(cidIdentity(selection.cid));
      const { requestContext } = selection;
      const knownBytes = size?.bytes ?? (requestContext ? measuredSize(selection.cid) : null);
      setRequestMetadata(confirmationDetails, [
        ...(selection.title ? [["Content title", selection.title]] : []),
        ["CID", selection.cid],
        ["Content size", knownBytes == null ? "Unknown" : `${formatStorageSize(knownBytes)}${size ? "" : " previously measured"}`]
      ]);
      storagePlan.textContent = describeStorageFit(knownBytes, Boolean(requestContext));
      confirmationRequester.hidden = !requestContext;
      setRequestMetadata(confirmationRequester, requestContext ? [["Requester wallet", requestContext.requester]] : []);
      confirmationTechnical.open = false;
      confirmationTechnical.hidden = !size && !requestContext;
      confirmationExact.hidden = !size;
      confirmationExact.textContent = size ? exactMeasurement(size) : "";
      showMessage(status, "Awaiting confirmation.");
      showScreen("confirm");
    });
  }

  function resumeInline() {
    if (!pendingPurpose || !nodeId || screen !== "connection" || panel.closest("[hidden]") || heading.closest("dialog")) return false;
    if (pendingPurpose === "pin") void startPin();
    else void beginStatusCheck();
    return true;
  }

  async function connect() {
    const focusedCheck = document.activeElement === checkConnection;
    await perform(async () => {
      if (supported) {
        const nextAt = await reserveConnection();
        if (nextAt) {
          showMessage(status, cooldownMessage(nextAt));
          return;
        }
      }
      await checkConnectionOnce();
    }, connectionLabels.connecting);
    if (resumeInline()) return;
    if (!pairingForm.hidden && !pairingPhrase.disabled && !pairingForm.closest("[hidden]")) pairingPhrase.focus();
    else if (focusedCheck && nodeId && !forgetButton.closest("[hidden]")) forgetButton.focus();
  }

  for (const control of document.querySelectorAll("[data-connect-companion]")) {
    control.addEventListener("click", () => {
      openConnection();
      heading.focus();
      if (supported && !nodeId) void connect();
    });
  }
  checkConnection.addEventListener("click", () => void connect());
  pairingForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    const phrase = pairingPhrase.value;
    const previousState = connectionState;
    pairingForm.reset();
    dismissNotification("companion-pair");
    let retry = false;
    void perform(async () => {
      setConnection("connecting", connectionLabels.connecting);
      showMessage(pairingMessage, connectionLabels.connecting);
      try {
        const result = await companionCall("/pair", { data: { phrase } });
        if (!secretPattern.test(result?.token ?? "")) throw new Error("PinHive could not verify the connection. Try connecting again.");
        setToken(result.token);
        showMessage(status, "");
        await checkConnectionOnce({ checkService: false });
        if (token && nodeId) notify("IPFS Desktop connected.", { type: "success", key: "companion-pair", duration: 3000 });
      } catch (error) {
        if (error.status !== 401) invalidateConnection(error);
        if (connectionState === "connecting") {
          setConnection(previousState, "Enter the connection phrase you set when starting PinHive.");
        }
        showMessage(pairingMessage, error.message, true);
        notify(error.message, { type: "error", key: "companion-pair", announce: false });
        retry = !pairingForm.hidden;
      }
    }, connectionLabels.connecting).then(() => {
      if (retry) pairingPhrase.focus();
      else if (!resumeInline() && token) (nodeId ? forgetButton : checkConnection).focus();
    });
  });
  forgetButton.addEventListener("click", () => {
    setToken(null);
    pendingPurpose = null;
    setNode(null);
    resetObservation();
    setConnection("disconnected", "IPFS Desktop disconnected from this tab.");
    (pairingForm.hidden ? checkConnection : pairingPhrase).focus();
  });
  reviewButton.addEventListener("click", () => void startPin());
  checkButton.addEventListener("click", () => void beginStatusCheck());
  get("recheck-pinned-cid").addEventListener("click", () => void beginStatusCheck());
  function leaveLocal() {
    pendingPurpose = null;
    queuedCheck = null;
    selected?.cancellation.abort();
    selected = null;
    resetObservation();
  }
  function cancelReview() {
    leaveLocal();
    returnToPinEntry({ message: "Pin cancelled. You can change the CID or try again." });
  }
  cancelButton.addEventListener("click", cancelReview);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || busy || screen !== "confirm" || panel.closest("[hidden]") ||
        document.querySelector("dialog[open]")) return;
    event.preventDefault();
    cancelReview();
  });
  changeCid.addEventListener("click", () => {
    leaveLocal();
    returnToPinEntry();
  });
  get("dismiss-pin-result").addEventListener("click", () => {
    leaveLocal();
    returnToPinEntry({ keepScroll: true });
  });
  resumeButton.addEventListener("click", () => {
    if (!pausedReview || !intent || busy) return;
    pausedReview = false;
    resumePin(intent.selection.cid);
    showScreen("confirm");
  });
  exploreButton.addEventListener("click", () => {
    if (selected?.requestContext) returnToExplore(selected.requestContext.fingerprint);
  });
  get("local-pin-manual").addEventListener("click", () => {
    leaveLocal();
    openManual();
  });

  function watchPinProgress(selection, expectedNode, usedToken) {
    const controller = new AbortController();
    let timer;
    let phase;
    let hideToast;
    function showPhase(next) {
      if (controller.signal.aborted || next === phase) return;
      phase = next;
      hideToast?.();
      const message = describeLocalPin(next);
      if (selection === selected) {
        progressHeading.textContent = next === "verifying" ? "Verifying pin" :
          next === "pinning" ? "Pinning to your device" : "Checking content";
        showMessage(status, message);
      }
      hideToast = notify(message, { pending: true, key: "pin-progress", announce: selection !== selected });
    }
    async function poll() {
      try {
        const result = await companionCall(statusPath(selection.cid),
          { token: usedToken, deadline: healthDeadline, cancellation: controller.signal, quiet: true });
        if (result?.nodeId === expectedNode && activePhases.includes(result.state)) showPhase(result.state);
      } catch {
        // The final write response remains authoritative if a progress read fails.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 800);
      }
    }
    showPhase("checking");
    timer = setTimeout(poll, 350);
    return () => {
      controller.abort();
      clearTimeout(timer);
      hideToast?.();
    };
  }

  confirmButton.addEventListener("click", () => {
    if (!intent || !token || busy) return;
    const { selection, confirmation: authorization, nodeId: expectedNode, ticket } = intent;
    const { cid } = selection;
    const usedToken = token;
    intent = null;
    void perform(async () => {
      if (!selection.requestContext) await access.recheck(ticket);
      assertPinScope(selection, ticket, access);
      if (usedToken !== token || nodeId !== expectedNode || selected !== selection) {
        const message = "The IPFS Desktop connection changed. Review the pin again.";
        if (selection === selected) showResult("failure", message, true);
        else notify(message, { type: "warning", key: "pin-outcome", important: true });
        return;
      }
      const endProgress = watchPinProgress(selection, expectedNode, usedToken);
      if (selection === selected) {
        pinState = "checking";
        showScreen("progress");
      }
      try {
        const result = await companionCall("/pin", { data: { cid, confirmation: authorization }, token: usedToken, deadline: pinDeadline });
        endProgress();
        if (usedToken !== token) {
          if (selection === selected) showResult("failure", "Connection changed. Check local pin status before retrying.", true);
          return;
        }
        if (nodeId !== expectedNode && result?.nodeId === expectedNode) {
          if (result.state === "pinned" && result.performed === true) await trackContribution(selection, expectedNode);
          if (selection === selected) showResult("failure", describeLocalPin("node-changed"), true);
          return;
        }
        showPinOutcome(result, selection);
        if (result?.state === "pinned" && result.nodeId === expectedNode) {
          if (selection !== selected && nodeId === expectedNode) rememberEvidence(cid, { state: "pinned" });
          if (result.performed === true) {
            if (selection === selected) {
              resultTechnical.open = false;
              showResult("success", "Preserved on your device");
              confirmPinFeedback("success");
            }
            await trackContribution(selection, expectedNode);
            const size = nodeId === expectedNode ? measuredSize(cid) : null;
            const message = size == null ? "Successfully pinned on this device." :
              `Successfully pinned on this device. Content size is ${formatStorageSize(size)}.`;
            if (selection !== selected) notify(message, { type: "success", key: "pin-outcome" });
          } else {
            await showAlreadyPinned(selection, expectedNode);
          }
        } else {
          const message = result?.performed === true
            ? "IPFS Desktop accepted the pin request. Check the local pin status before retrying because PinHive could not verify the pin."
            : describeLocalPin(result?.state === "pinned" ? "verification-unavailable" : result?.state);
          if (selection === selected && (result?.performed === true || result?.state === "pinned")) pinState = "verification-unavailable";
          if (selection === selected) showResult("failure", message, true);
          notify(message, { type: "error", key: "pin-outcome", announce: selection !== selected });
        }
      } catch (error) {
        endProgress();
        invalidateConnection(error, usedToken);
        if (nodeId && nodeId === expectedNode) rememberEvidence(cid, { state: "verification-unavailable" });
        if (selection === selected) pinState = "verification-unavailable";
        const uncertain = [0, 502].includes(error.status);
        const message = uncertain ? `Verification unavailable. Reconnect and check ${cid} before trying another pin.` : error.message;
        if (selection === selected) showResult("failure", message, true);
        if (error.status !== 401) notify(message, { type: "error", key: "pin-outcome", announce: selection !== selected });
      } finally {
        endProgress();
      }
    });
  });

  setConnection("ready", supported ? "Connect IPFS Desktop to manage pins on this device." :
    "Open the locally served PinHive site to connect. Manual commands are under Settings → Advanced Tools.");
  refreshRecordedSizes();
  window.addEventListener("storage", ({ key }) => {
    if (key === PIN_CONTRIBUTIONS_KEY || key === LEGACY_PIN_CONTRIBUTIONS_KEY || key === null) {
      refreshRecordedSizes();
      publishEvidence();
    }
  });

  async function readDiagnostic(path, stableNode = false, options = {}) {
    const usedToken = token;
    const revision = nodeRevision;
    const previousNode = nodeId;
    if (!usedToken) throw new Error("Connect IPFS Desktop from Settings first.");
    try {
      const result = await companionCall(path, { ...options, token: usedToken });
      options.cancellation?.throwIfAborted();
      if (usedToken !== token || (stableNode && revision !== nodeRevision)) {
        throw new Error("The IPFS Desktop connection changed. Check again.");
      }
      if (previousNode !== nodeId && result?.nodeId !== nodeId) throw new Error(describeLocalPin("node-changed"));
      observeNode(result);
      return result;
    } catch (error) {
      if (!options.cancellation?.aborted && (!stableNode || revision === nodeRevision)) invalidateConnection(error, usedToken);
      throw error;
    }
  }

  function contributionError(error) {
    reportDiagnostic({ severity: "warning", component: "ipfs-desktop", operation: "save-contribution",
      stage: "save-result", code: "storage-failed" });
    notify(error.message, { type: "warning", key: "pin-contribution" });
    onContributionsChanged();
  }

  async function trackContribution({ cid, title }, confirmedNode) {
    onPinCompleted?.(confirmedNode);
    const bytes = nodeId === confirmedNode ? sizeObservations.get(cidIdentity(cid))?.bytes : null;
    try {
      await contributions.record(cid, { nodeId: confirmedNode, title, bytes });
      refreshRecordedSizes();
      onContributionsChanged();
    } catch (error) {
      contributionError(error);
      return;
    }
    if (bytes == null && nodeId === confirmedNode) await measureContent(cid, { record: true }).catch(() => {});
  }

  // Bind delayed results to the same local connection through the final
  // eligibility check. Free voluntary accounting has no personal ticket.
  async function confirmPrivateRead(ticket, signal) {
    const revision = publicationRevision();
    signal?.throwIfAborted();
    await access.recheck(ticket);
    signal?.throwIfAborted();
    access.assert(ticket);
    if (revision !== publicationRevision()) throw Error("The IPFS Desktop connection changed. Check again.");
  }

  async function measureContent(cid, { record = false, stableNode = false, cancellation, ticket } = {}) {
    const result = await readDiagnostic(`/cid-size?${new URLSearchParams({ cid })}`, stableNode, { cancellation });
    if (ticket) await confirmPrivateRead(ticket, cancellation);
    const size = result?.size;
    if (nodeId && result.nodeId === nodeId && typeof size?.bytes === "string" && /^\d{1,20}$/.test(size.bytes) &&
        typeof size.blocks === "string" && /^\d{1,20}$/.test(size.blocks)) {
      const key = cidIdentity(cid);
      sizeObservations.delete(key);
      sizeObservations.set(key, { ...size, checkedAt: Date.now() });
      if (sizeObservations.size > 50) sizeObservations.delete(sizeObservations.keys().next().value);
      publishEvidence();
      updateControls();
      try {
        if (record) {
          await contributions.measure(cid, nodeId, size.bytes);
          refreshRecordedSizes();
          onContributionsChanged();
        }
      } catch (error) {
        contributionError(error);
      }
    }
    return result;
  }

  async function readOffline(route, cid, cancellation, rawLimit) {
    const usedToken = token;
    const revision = publicationRevision();
    try {
      const result = await companionCall(route + "?" + new URLSearchParams({ cid }), {
        token: usedToken, quiet: true, deadline: KUBO_READ_TIMEOUT_MS + 500, rawLimit, cancellation
      });
      if (usedToken !== token || publicationRevision() !== revision) throw new Error("The IPFS Desktop connection changed.");
      return result;
    } catch (error) {
      if (usedToken !== token || publicationRevision() !== revision) throw new Error("The IPFS Desktop connection changed.");
      if (error.status === 401 && !cancellation?.aborted) invalidateConnection(error, usedToken);
      throw error;
    }
  }

  async function bandwidthCall(path, options) {
    const usedToken = token;
    if (!usedToken || !companionAvailable || !bandwidthAccounting) throw new Error("Connect IPFS Desktop to read bandwidth accounting.");
    try {
      const result = await companionCall(path, { ...options, token: usedToken, quiet: true, deadline: 8_000 });
      options.cancellation?.throwIfAborted();
      if (usedToken !== token) throw new Error("The IPFS Desktop connection changed.");
      return result;
    } catch (error) {
      if (error.status === 401 && !options.cancellation?.aborted) invalidateConnection(error, usedToken);
      throw error;
    }
  }

  return {
    startConnectionWatch,
    revokeAccess() {
      if (selected && !selected.requestContext && screen === "confirm") {
        resetObservation();
        showResult("failure", "Verify MOOP Access and review this pin again.", true);
      }
    },
    get canReadOffline() { return Boolean(token && nodeId && companionAvailable && offlineReads); },
    readPublication(cid, signal) {
      if (!token || !nodeId || !companionAvailable || !offlineReads) return;
      return readOffline("/publication-bytes", cid, signal, MAX_FEED_BYTES);
    },
    async previewContent(cid, signal) {
      const ticket = access.current();
      access.assert(ticket);
      if (!token || !nodeId || !companionAvailable) {
        throw Object.assign(new Error("Connect IPFS Desktop to preview files available on this device."),
          { code: "preview-connection-unavailable" });
      }
      if (!offlineReads) {
        throw Object.assign(new Error("Restart PinHive’s local connection service from the current checkout to enable previews."),
          { code: "preview-capability-unavailable" });
      }
      const previewNode = nodeRevision;
      const nextAt = await reservePreview({ scope: cidIdentity(cid) }, signal);
      if (nextAt) throw Object.assign(new Error(cooldownMessage(nextAt)), { code: "preview-cooldown" });
      await access.recheck(ticket);
      signal.throwIfAborted();
      if (previewNode !== nodeRevision) throw Error("The IPFS Desktop connection changed. Check again.");
      access.assert(ticket);
      const bytes = await readOffline("/content-preview", cid, signal, LOCAL_PREVIEW_MAX_BYTES);
      await confirmPrivateRead(ticket, signal);
      return bytes;
    },
    discardFeed: publication.discard,
    async prepareFeed(text) {
      await connectionCheck;
      if (!token || !nodeId) {
        openConnection();
        throw new Error("Connect IPFS Desktop, then return to publish the feed.");
      }
      if (busy) throw new Error("Wait for the current local operation to finish.");
      const usedToken = token;
      const revision = publicationRevision();
      try {
        const result = await companionCall("/feed-publication-intent", { snapshot: text, token: usedToken });
        if (usedToken !== token || revision !== publicationRevision() ||
            result?.nodeId !== nodeId || !secretPattern.test(result?.confirmation ?? "")) {
          const changedNode = isKuboPeerId(result?.nodeId) && result.nodeId !== nodeId;
          reportConnectionFailure("/feed-publication-intent", changedNode ?
            { stage: "prepared-feed", code: "node-changed", reason: "node-mismatch", expected: "same-node", observed: "node-changed" } :
            { stage: "prepared-feed", code: "unexpected-response", expected: "valid-response", observed: "unverified" });
          throw new Error("The connected IPFS node or local connection could not be verified. Review publication again.");
        }
        return publication.prepare(result);
      } catch (error) {
        if (revision === publicationRevision()) invalidateConnection(error, usedToken);
        throw error;
      }
    },
    async publishFeed(prepared) {
      await connectionCheck;
      if (busy || !token || nodeId !== prepared.nodeId) throw new Error("Check the local connection and review publication again.");
      const usedToken = token;
      const revision = publicationRevision();
      busy = true;
      updateControls();
      try {
        return await publication.publish(prepared, data =>
          companionCall("/feed-publication", { data, token: usedToken, deadline: publicationDeadline }));
      } catch (error) {
        if (revision === publicationRevision()) invalidateConnection(error, usedToken);
        if (error.status === 0 || error.status >= 500) {
          throw new Error("Publication result is unknown. Reconnect and retry the same snapshot to verify it.");
        }
        throw error;
      } finally {
        busy = false;
        updateControls();
        const queued = queuedCheck;
        queuedCheck = null;
        if (queued?.selection === selected) {
          if (queued.purpose === "pin") void startPin();
          else void beginStatusCheck();
        }
      }
    },
    pinEvidence: (cid) => evidenceText(cid),
    observedPin,
    recordInventoryEvidence(node, pins, checkedAt) {
      if (!nodeId || node !== nodeId) return;
      if (!pins && !inventoryEvidence.size) return;
      inventoryEvidence = new Map([...(pins ?? [])].map(([cid, pin]) => [cidIdentity(cid), {
        state: pin.type === "recursive" ? "pinned" : "direct", nodeId, checkedAt, source: "inventory"
      }]));
      publishEvidence();
    },
    evidenceBadge(cid, fallback = "") {
      const observation = element("p", evidenceText(cid) || fallback, "record-note muted-note local-pin-evidence");
      observation.dataset.localPinEvidence = cid;
      if (fallback) observation.dataset.localPinFallback = fallback;
      observation.hidden = !observation.textContent;
      return observation;
    },
    sizeBadge(cid, fallback = "", { optional = false } = {}) {
      const measured = element(optional ? "span" : "p", sizeText(cid) || fallback, "record-note muted-note");
      if (optional) {
        measured.dataset.localSizeOptional = "";
        measured.hidden = measuredSize(cid) == null;
      }
      measured.dataset.localSizeEvidence = cid;
      if (fallback) measured.dataset.localSizeFallback = fallback;
      return measured;
    },
    measuredSize,
    localPreservationSummary,
    async checkLocalPreservation(cid, cancellation) {
      if (!nodeId) throw new Error("Connect IPFS Desktop to check a local pin.");
      const revision = nodeRevision;
      const result = await readDiagnostic(statusPath(cid), true, { cancellation });
      if (nodeRevision !== revision || result?.nodeId !== nodeId) throw new Error("The IPFS Desktop connection changed. Check again.");
      rememberEvidence(cid, result);
      if (result.state === "pinned") {
        const measurement = await measureContent(cid, { stableNode: true, cancellation });
        if (nodeRevision !== revision || measurement?.nodeId !== nodeId) throw new Error("The IPFS Desktop connection changed. Check again.");
      }
      return result.state;
    },
    onEvidence: (listener) => listeners.add(listener),
    async checkHealthPin(cid, cancellation) {
      const ticket = access.current();
      access.assert(ticket);
      const result = await readDiagnostic(statusPath(cid), true, { cancellation });
      await confirmPrivateRead(ticket, cancellation);
      if (nodeId && result.nodeId === nodeId) rememberEvidence(cid, result);
      return result;
    },
    async metrics() {
      const ticket = access.current();
      access.assert(ticket);
      const result = await readDiagnostic("/metrics", true);
      await confirmPrivateRead(ticket);
      return result;
    },
    get supportsNodeActivity() { return activityReads; },
    get supportsBandwidthAccounting() { return bandwidthAccounting; },
    get accountingSession() { return pairingRevision; },
    get canReadBandwidthAccounting() { return Boolean(bandwidthAccounting && companionAvailable && token); },
    get activityNode() { return nodeId; },
    onBandwidthConnection(listener) { bandwidthListeners.add(listener); },
    bandwidthAccounting(range, cancellation) {
      return bandwidthCall("/bandwidth-accounting?" + new URLSearchParams({ range }), { cancellation });
    },
    saveBandwidthSettings(data) {
      return bandwidthCall("/bandwidth-settings", { data });
    },
    nodeActivity(repository, cancellation) {
      access.assert(access.current());
      const query = repository ? "?" + new URLSearchParams({ repository }) : "";
      return readDiagnostic("/node-activity" + query, true, { cancellation, deadline: NODE_ACTIVITY_DEADLINE_MS + 1_000, quiet: true });
    },
    async pinInventory(offset) {
      const explicit = explicitInventory;
      const params = new URLSearchParams({ offset, ...(explicit ? { types: "explicit" } : {}) });
      const response = await readDiagnostic(`/recursive-pins?${params}`, true);
      return { response, explicit };
    },
    measure(cid, cancellation) {
      const ticket = access.current();
      access.assert(ticket);
      return measureContent(cid, { record: true, cancellation, ticket, stableNode: true });
    },
    startPin,
    leaveWorkspace() {
      if (screen === "confirm" && intent && !busy) {
        pausedReview = true;
        clearPinFeedback();
        updateControls();
      } else leaveLocal();
    },
    matchesSelection(cid) { return Boolean(cid && selected?.cid === cidIdentity(cid)); },
    select(cid, title, requestContext = null) {
      const canonical = cid ? cidIdentity(cid) : null;
      const displayTitle = typeof title === "string" ? title.slice(0, 80) : "";
      if (selected?.cid === canonical && requestContext === selected.requestContext) {
        pausedReview = false;
        if (typeof title === "string") selected.title = displayTitle;
        selected.requestContext = requestContext;
        return;
      }
      pendingPurpose = null;
      queuedCheck = null;
      selected?.cancellation.abort();
      selected = canonical ? { cid: canonical, title: displayTitle, requestContext, cancellation: new AbortController() } : null;
      resetObservation();
    },
    open(mode) {
      if (mode === "pin") void startPin();
      if (mode === "check") void beginStatusCheck();
    },
    cardActions(cid, title, openInstructions) {
      const controls = element("div", null, "request-actions local-card-pin-actions");
      if (!supported) return controls;
      controls.append(action("Check local pin status", () => openInstructions(cid, title, "check")));
      return controls;
    }
  };
}
/* END: Manual confirmation and verified status controls */
