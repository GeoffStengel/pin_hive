import { action, element, formatRequestDate, setRequestMetadata, showMessage } from "./dashboard.js";
import { MAX_FEED_BYTES, decodeFeedBytes } from "./feeds.js";
import { formatStorageSize } from "./storage-size.js";
import { reportDiagnostic, reportServiceState } from "./logger.js";
import { signedRequestFingerprint } from "./requests.js";
import { compactAction } from "./content-cards.js";
import { parseUniqueJson } from "./json-input.js";
import { cooldownMessage, reservePublicationDiscovery } from "./resource-protection.js";

const get = (id) => document.getElementById(id);
const byteCount = (value) => typeof value === "string" && /^\d{1,24}$/.test(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const disabledMessage = "Founding Hive is disabled in this local session.";
class HiveDisabledError extends Error {}

function localPublisherSite() {
  const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content;
  return location.hostname === "127.0.0.1" && location.protocol === "http:" &&
    policy?.split(";").some(directive => directive.trim() === "form-action 'self'");
}

function reportOverviewFailure(fields) {
  reportDiagnostic({ component: "founding-hive", operation: "refresh-overview", ...fields });
}

/* START: Local publisher access and request receipts */
export async function localHive(path = "", { method = "GET", envelope, query, feed = false } = {}) {
  if (!localPublisherSite()) {
    throw new Error("Publisher statistics and submission are available on the publisher’s local site.");
  }
  const url = new URL(`./api/hive${path}`, location.href);
  if (query) url.search = new URLSearchParams(query).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  const isOverview = path === "" && method === "GET";
  let response;
  try {
    response = await fetch(url, {
      method, redirect: "error", cache: "no-store", credentials: "same-origin", signal: controller.signal,
      ...(envelope ? { headers: { "content-type": "application/json" }, body: JSON.stringify(envelope) } : {})
    });
    if (response.status === 204 && feed) return null;
    const jsonResponse = response.headers.get("content-type")?.startsWith("application/json");
    if (isOverview && !jsonResponse && response.ok) {
      reportOverviewFailure({ stage: "response", code: "unexpected-response", expected: "valid-response",
        observed: "malformed", httpStatus: response.status });
    }
    if (!jsonResponse && (response.status === 404 || response.ok)) {
      throw new Error("Publisher statistics and submission are unavailable here.");
    }
    if (!jsonResponse) {
      if (isOverview) reportOverviewFailure({ stage: "response", code: "http-error", httpStatus: response.status });
      throw new Error(response.status === 403 ? "The Founding Hive refused this address. Open its exact local PinHive URL." :
        "The local site did not return a Founding Hive API response.");
    }
    const limit = feed ? MAX_FEED_BYTES : 16_384;
    const reader = response.body?.getReader();
    const invalidResponseBody = (reason) => {
      if (isOverview) reportOverviewFailure({ stage: "response", code: "unexpected-response", reason, httpStatus: response.status });
      return new Error("The publisher response is unavailable or too large.");
    };
    if (!reader) throw invalidResponseBody("missing-body");
    if (Number(response.headers.get("content-length")) > limit) throw invalidResponseBody("response-too-large");
    const bytes = new Uint8Array(limit);
    let length = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.byteLength > limit) throw invalidResponseBody("response-too-large");
      bytes.set(chunk.value, length);
      length += chunk.value.byteLength;
    }
    const text = decodeFeedBytes(bytes.subarray(0, length));
    if (response.ok && feed) return text;
    const data = parseUniqueJson(text, "Invalid local publisher response.");
    if (isOverview && data?.code === "founding-hive-disabled" &&
        (response.status === 404 || (response.ok && data.enabled === false && data.status === "disabled"))) {
      throw new HiveDisabledError(disabledMessage);
    }
    if (!response.ok) {
      if (isOverview) reportOverviewFailure({ stage: "response", code: "http-error", httpStatus: response.status });
      throw new Error(typeof data?.error === "string" ? data.error.slice(0, 320) : "The publisher rejected the request.");
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted) {
      if (isOverview) reportOverviewFailure({ stage: "transport", code: "connection-failed", reason: "timeout" });
      throw new Error("The publisher did not respond in time. Check request status before retrying.");
    }
    if (error instanceof TypeError || error instanceof SyntaxError) {
      if (isOverview) reportOverviewFailure(response ?
        { stage: "response", code: "unexpected-response", observed: "malformed", httpStatus: response.status } :
        { stage: "transport", code: "connection-failed", reason: "network-error" });
      throw new Error("The local publisher could not be reached or returned invalid data.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function describeReceipt(receipt) {
  switch (receipt?.status) {
    case "accepted": return `Accepted for publication · ${formatStorageSize(receipt.bytes)} measured.`;
    case "pending-size": return "Submitted · Waiting for size verification. Your request size allowance is unchanged.";
    case "cancelled": return "Cancelled by the publisher. This signed request cannot be submitted again.";
    case "expired": return "Expired. A new signed request can be submitted.";
    default: return "No submission recorded for this request.";
  }
}

export function initializeHive(refreshPublicPublication, access) {
  const overview = get("hive-overview");
  const notices = get("hive-service-status");
  const tiles = get("hive-publisher-stats");
  const refreshDetails = get("hive-founding-details");
  const storageMeter = get("hive-storage-meter");
  const storageLabel = get("hive-storage-label");
  const refreshButton = get("refresh-hive-overview");
  const requestStates = new Map();
  const overviewListeners = new Set();
  let loading = false;
  let accessible = false;
  let lastChecked = null;
  let accepted;
  let acceptedFeedRead;

  function showAvailability(available, disabled = false) {
    accessible = available;
    for (const node of document.querySelectorAll("[data-hive-local]")) node.hidden = !available;
    for (const node of document.querySelectorAll("[data-hive-unavailable]")) {
      node.hidden = available;
      if (!available) node.textContent = (disabled ? disabledMessage : "Founding Hive submission is unavailable here.") +
        " Your signed request is available in My Requests.";
    }
  }

  async function refresh({ manual = false } = {}) {
    if (loading) return;
    const localSite = localPublisherSite();
    if (!localSite && !manual) {
      showAvailability(false);
      showMessage(notices, "Live publisher measurements are unavailable here. Refresh Hive checks the signed public publication.");
      return;
    }
    loading = true;
    refreshButton.disabled = true;
    overview.dataset.refreshing = "true";
    tiles.setAttribute("aria-busy", "true");
    notices.classList.remove("sr-only");
    showMessage(notices, "Checking Founding Hive measurements…");
    try {
      if (!localSite) {
        showMessage(notices, "Checking the signed public publication…");
        showMessage(notices, await refreshPublicPublication());
        return;
      }
      if (manual) {
        const nextAt = await reservePublicationDiscovery();
        if (nextAt) {
          showMessage(notices, (lastChecked === null ? "" : `Showing measurements from ${formatRequestDate(lastChecked)}. `) +
            cooldownMessage(nextAt));
          return;
        }
      }
      const result = await localHive();
      if (!result || !["accepted", "pending", "uniqueAccepted", "checkedAt"].every((field) => count(result[field])) ||
          !["donation", "reserved", "remainingDonation", "uniqueAcceptedBytes"].every((field) => byteCount(result[field])) ||
          BigInt(result.donation) <= 0n) {
        reportOverviewFailure({ stage: "response", code: "unexpected-response", expected: "publisher-statistics", observed: "malformed" });
        throw new Error("Publisher statistics are unavailable.");
      }
      showAvailability(true);
      reportServiceState("founding-hive", "refresh-overview", "available", "information");
      for (const node of overview.querySelectorAll("[data-hive-measurement]")) node.hidden = false;
      lastChecked = result.checkedAt;
      accepted = result.accepted;
      get("hive-accepted-value").textContent = String(result.accepted);
      get("hive-measured-value").textContent = formatStorageSize(result.uniqueAcceptedBytes);
      setRequestMetadata(refreshDetails, [
        ["Checked", formatRequestDate(lastChecked)], ["Waiting for size verification", String(result.pending)],
        ["Unique accepted content", String(result.uniqueAccepted)]
      ]);
      storageMeter.max = Number(result.donation);
      storageMeter.value = Math.min(Number(result.reserved), storageMeter.max);
      storageLabel.textContent = `${formatStorageSize(result.reserved)} of ${formatStorageSize(result.donation)} reserved`;
      get("hive-storage-remaining").textContent = `${formatStorageSize(result.remainingDonation)} remaining`;
      notices.classList.add("sr-only");
      showMessage(notices, `Founding publisher only · checked ${formatRequestDate(lastChecked)}.`);
    } catch (error) {
      const disabled = error instanceof HiveDisabledError;
      reportServiceState("founding-hive", "refresh-overview", disabled ? "service-disabled" : "service-unavailable",
        disabled ? "information" : "warning");
      if (disabled || !accessible) showAvailability(false, disabled);
      const message = disabled ? disabledMessage :
        lastChecked === null ? `Founding Hive measurements unavailable. ${error.message}` : "Could not refresh.";
      showMessage(notices, lastChecked === null ? message :
        `${message} Showing measurements from ${formatRequestDate(lastChecked)}.`, !disabled && lastChecked !== null);
    } finally {
      loading = false;
      refreshButton.disabled = false;
      delete overview.dataset.refreshing;
      tiles.removeAttribute("aria-busy");
      for (const listener of overviewListeners) listener(accepted);
    }
  }
  refreshButton.addEventListener("click", () => void refresh({ manual: true }));

  function updateRequestActions(section, state) {
    const expired = Number(section.dataset.hiveExpiresAt) <= Date.now() / 1000;
    const receiptValue = expired && state?.receipt ? { ...state.receipt, status: "expired" } : state?.receipt;
    for (const button of section.querySelectorAll("button")) button.disabled = Boolean(state?.pending);
    const submit = section.querySelector("[data-hive-submit]");
    if (submit) submit.hidden = expired || ["accepted", "cancelled", "expired"].includes(receiptValue?.status);
    section.querySelector(".request-actions").setAttribute("aria-busy", String(Boolean(state?.pending)));
    const receipt = section.querySelector("[data-hive-receipt]");
    receipt.textContent = state?.checkedAt ? describeReceipt(receiptValue) : "";
    section.querySelector("[data-hive-admission]").hidden = receiptValue?.status !== "accepted";
    const checkedAt = section.querySelector("time");
    checkedAt.hidden = !state?.checkedAt;
    checkedAt.dateTime = state?.checkedAt ? new Date(state.checkedAt).toISOString() : "";
    checkedAt.textContent = state?.checkedAt ? `Last checked ${new Date(state.checkedAt).toLocaleString()}` : "";
    showMessage(section.querySelector('[role="status"]'), state?.message ?? "", state?.error);
  }

  function setRequestState(fingerprint, state) {
    requestStates.set(fingerprint, state);
    for (const section of document.querySelectorAll(`[data-hive-fingerprint="${CSS.escape(fingerprint)}"]`)) {
      updateRequestActions(section, state);
    }
  }

  return {
    refresh,
    onOverview(listener) { overviewListeners.add(listener); },
    get available() { return accessible; },
    getAcceptedFeed() {
      acceptedFeedRead ??= localHive("/feed", { feed: true }).finally(() => { acceptedFeedRead = null; });
      return acceptedFeedRead;
    },
    measuredRequestSize(envelope) {
      const state = requestStates.get(signedRequestFingerprint(envelope));
      return state?.receipt?.status === "accepted" ? state.receipt.bytes : null;
    },
    /* WALLET ONLY */
    async allowance(wallet) {
      const ticket = access.current();
      access.assert(ticket);
      if (ticket.address.toLowerCase() !== wallet.toLowerCase()) throw Error("Wallet changed.");
      const result = await localHive("/requests", { query: { wallet } });
      access.assert(ticket);
      if (!result || ![result.remaining, result.maximum, result.individual].every(byteCount) ||
          BigInt(result.remaining) > BigInt(result.maximum) || BigInt(result.maximum) > 100_000_000n ||
          BigInt(result.individual) > 100_000_000n) {
        throw new Error("The request size allowance is unavailable.");
      }
      return `Founding Hive request size allowance · ${formatStorageSize(result.remaining)} of ${formatStorageSize(result.maximum)} remaining. Maximum per request ${formatStorageSize(result.individual)}.`;
    },
    /* END WALLET ONLY */
    requestActions(envelope, expired, { primarySubmit = false } = {}) {
      const { requester, requestId, expiresAt } = envelope.request;
      const fingerprint = signedRequestFingerprint(envelope);
      const section = element("section", null, "hive-request");
      section.dataset.hiveLocal = "";
      section.dataset.hiveRequest = requestId;
      section.dataset.hiveFingerprint = fingerprint;
      section.dataset.hiveExpiresAt = String(expiresAt);
      section.hidden = !accessible;
      const controls = element("div", null, "request-actions compact-toolbar");
      const status = element("p", null, "form-message");
      const receipt = element("p", null, "form-message hive-receipt");
      receipt.dataset.hiveReceipt = "";
      receipt.setAttribute("aria-live", "polite");
      const checkedAt = element("time", null, "record-note muted-note");
      status.setAttribute("role", "status");
      async function run(submit) {
        const previous = requestStates.get(fingerprint);
        if (previous?.pending) return;
        setRequestState(fingerprint, { ...previous, pending: true, error: false,
          message: submit ? "Sending signed request to the Founding Hive…" : "Checking request status…" });
        try {
          if (submit) {
            const ticket = access.require();
            await access.recheck(ticket, requester);
            access.assert(ticket);
          }
        const result = submit ? await localHive("/requests", { method: "POST", envelope }) :
          (await localHive("/requests", { query: { wallet: requester, id: requestId, fingerprint } })).request;
          if (result !== null && (!["accepted", "pending-size", "cancelled", "expired"].includes(result?.status) ||
            (result.status === "accepted" && (!byteCount(result.bytes) || BigInt(result.bytes) > 100_000_000n)))) {
            throw new Error("The publisher returned an invalid request status.");
          }
          const same = previous?.checkedAt && result?.status === previous.receipt?.status && result?.bytes === previous.receipt?.bytes;
          setRequestState(fingerprint, { receipt: result, checkedAt: Date.now(),
            message: submit ? "Founding Hive responded." :
              same ? "Status checked just now. Status unchanged." :
                previous?.checkedAt ? "Request status updated." : "Status checked just now." });
          if (submit) void refresh();
        } catch (error) {
          setRequestState(fingerprint, { ...previous, pending: false,
            message: submit ? error.message :
              `Unable to refresh request status. ${previous?.checkedAt ? "Previous verified status retained. " : ""}${error.message}`,
            error: true });
        }
      }
      const submitButton = action("Submit to Founding Hive", () => void run(true));
      submitButton.dataset.hiveSubmit = "";
      if (primarySubmit) submitButton.classList.replace("button-outline", "button-primary");
      const checkButton = compactAction(action("Refresh Request Status", () => void run(false)), "refresh", "Refresh status");
      if (!expired) controls.append(submitButton);
      controls.append(checkButton);
      const admission = element("p", "Eligibility checked independently at admission. Current balance unverified.", "record-note muted-note");
      admission.dataset.hiveAdmission = "";
      section.append(receipt, admission, checkedAt, controls, status);
      updateRequestActions(section, requestStates.get(fingerprint));
      return section;
    }
  };
}
/* END: Local publisher access and request receipts */
