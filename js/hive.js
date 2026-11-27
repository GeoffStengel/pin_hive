import { action, element, formatRequestDate, setRequestMetadata, showMessage } from "./dashboard.js";
import { MAX_FEED_BYTES, decodeFeedBytes } from "./feeds.js";
import { formatStorageSize } from "./storage-size.js";

const get = (id) => document.getElementById(id);
const byteCount = (value) => typeof value === "string" && /^\d{1,24}$/.test(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;

/* START: Local publisher access and request receipts */
export async function localHive(path = "", { method = "GET", envelope, query, feed = false } = {}) {
  if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") {
    throw new Error("Open PinHive at its configured http://127.0.0.1 address to use the Founding Hive.");
  }
  const url = new URL(`./api/hive${path}`, location.href);
  if (query) url.search = new URLSearchParams(query).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(url, {
      method, redirect: "error", cache: "no-store", credentials: "same-origin", signal: controller.signal,
      ...(envelope ? { headers: { "content-type": "application/json" }, body: JSON.stringify(envelope) } : {})
    });
    if (response.status === 204 && feed) return null;
    const jsonResponse = response.headers.get("content-type")?.startsWith("application/json");
    if (response.status === 404 || (response.ok && !jsonResponse)) {
      throw new Error("This site does not serve the Founding Hive API. Open the local PinHive development server with Founding Hive enabled.");
    }
    if (!jsonResponse) {
      throw new Error(response.status === 403 ? "The Founding Hive refused this address. Open its exact local PinHive URL." :
        "The local site did not return a Founding Hive API response.");
    }
    const limit = feed ? MAX_FEED_BYTES : 16_384;
    const reader = response.body?.getReader();
    if (!reader || Number(response.headers.get("content-length")) > limit) throw new Error("The publisher response is unavailable or too large.");
    const bytes = new Uint8Array(limit);
    let length = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.byteLength > limit) throw new Error("The publisher response is too large.");
      bytes.set(chunk.value, length);
      length += chunk.value.byteLength;
    }
    const text = decodeFeedBytes(bytes.subarray(0, length));
    if (response.ok && feed) return text;
    const data = JSON.parse(text);
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error.slice(0, 320) : "The publisher rejected the request.");
    return data;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The publisher did not respond in time. Check request status before retrying.");
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error("The local publisher could not be reached or returned invalid data.");
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function describeReceipt(receipt) {
  switch (receipt?.status) {
    case "accepted": return `Accepted for publication · ${formatStorageSize(receipt.bytes)} measured.`;
    case "pending-size": return "Submitted · Waiting for size verification. No wallet allowance has been used.";
    case "cancelled": return "Cancelled by the publisher. This signed request cannot be submitted again.";
    case "expired": return "Expired. A new signed request can be submitted.";
    default: return "No submission recorded for this request.";
  }
}

export function initializeHive() {
  const overview = get("hive-overview");
  const notices = get("hive-service-status");
  const tiles = get("hive-publisher-stats");
  const refreshDetails = get("hive-founding-details");
  const storageMeter = get("hive-storage-meter");
  const storageLabel = get("hive-storage-label");
  const refreshButton = get("refresh-hive-overview");
  const requestStates = new Map();
  let loading = false;
  let accessible = false;
  let lastChecked = null;
  let acceptedFeedRead;

  function showAvailability(available) {
    accessible = available;
    for (const node of document.querySelectorAll("[data-hive-local]")) node.hidden = !available;
    for (const node of document.querySelectorAll("[data-hive-unavailable]")) node.hidden = available;
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    refreshButton.disabled = true;
    overview.dataset.refreshing = "true";
    tiles.setAttribute("aria-busy", "true");
    notices.classList.remove("sr-only");
    showMessage(notices, "Checking Founding Hive measurements…");
    try {
      const result = await localHive();
      if (!result || !["accepted", "pending", "uniqueAccepted", "checkedAt"].every((field) => count(result[field])) ||
          !["donation", "reserved", "remainingDonation", "uniqueAcceptedBytes"].every((field) => byteCount(result[field])) ||
          BigInt(result.donation) <= 0n) throw new Error("Publisher statistics are unavailable.");
      showAvailability(true);
      lastChecked = result.checkedAt;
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
      showMessage(notices, lastChecked === null ? `Founding Hive measurements unavailable. ${error.message}` :
        `Could not refresh. Showing measurements from ${formatRequestDate(lastChecked)}.`, lastChecked !== null);
    } finally {
      loading = false;
      refreshButton.disabled = false;
      delete overview.dataset.refreshing;
      tiles.removeAttribute("aria-busy");
    }
  }
  refreshButton.addEventListener("click", () => void refresh());

  function updateRequestActions(section, state) {
    for (const button of section.querySelectorAll("button")) button.disabled = Boolean(state?.pending);
    const submit = section.querySelector("[data-hive-submit]");
    if (submit) submit.hidden = ["accepted", "cancelled", "expired"].includes(state?.receipt?.status);
    section.querySelector(".request-actions").setAttribute("aria-busy", String(Boolean(state?.pending)));
    const receipt = section.querySelector("[data-hive-receipt]");
    receipt.textContent = state?.checkedAt ? describeReceipt(state.receipt) : "";
    const checkedAt = section.querySelector("time");
    checkedAt.hidden = !state?.checkedAt;
    checkedAt.dateTime = state?.checkedAt ? new Date(state.checkedAt).toISOString() : "";
    checkedAt.textContent = state?.checkedAt ? `Last checked ${new Date(state.checkedAt).toLocaleString()}` : "";
    showMessage(section.querySelector('[role="status"]'), state?.message ?? "", state?.error);
  }

  function setRequestState(id, state) {
    requestStates.set(id, state);
    for (const section of document.querySelectorAll(`[data-hive-request="${CSS.escape(id)}"]`)) {
      updateRequestActions(section, state);
    }
  }

  return {
    refresh,
    get available() { return accessible; },
    getAcceptedFeed() {
      acceptedFeedRead ??= localHive("/feed", { feed: true }).finally(() => { acceptedFeedRead = null; });
      return acceptedFeedRead;
    },
    measuredRequestSize({ requester, requestId }) {
      const state = requestStates.get(requestId);
      return state?.requester === requester && state.receipt?.status === "accepted" ? state.receipt.bytes : null;
    },
    async allowance(wallet) {
      const result = await localHive("/requests", { query: { wallet } });
      if (!result || ![result.remaining, result.maximum, result.individual].every(byteCount)) {
        throw new Error("The wallet allowance is unavailable.");
      }
      return `Founding Hive allowance · ${formatStorageSize(result.remaining)} of ${formatStorageSize(result.maximum)} remaining. Maximum per request ${formatStorageSize(result.individual)}.`;
    },
    requestActions(envelope, expired) {
      const { requester, requestId } = envelope.request;
      const section = element("section", null, "hive-request");
      section.dataset.hiveLocal = "";
      section.dataset.hiveRequest = requestId;
      section.hidden = !accessible;
      const controls = element("div", null, "request-actions");
      const status = element("p", null, "form-message");
      const receipt = element("p", null, "form-message hive-receipt");
      receipt.dataset.hiveReceipt = "";
      receipt.setAttribute("aria-live", "polite");
      const checkedAt = element("time", null, "record-note muted-note");
      status.setAttribute("role", "status");
      async function run(submit) {
        const previous = requestStates.get(requestId);
        if (previous?.pending) return;
        setRequestState(requestId, { ...previous, pending: true, error: false,
          message: submit ? "Sending signed request to the Founding Hive…" : "Checking request status…" });
        try {
          const result = submit ? await localHive("/requests", { method: "POST", envelope }) :
            (await localHive("/requests", { query: { wallet: requester, id: requestId } })).request;
          if (result !== null && (!["accepted", "pending-size", "cancelled", "expired"].includes(result?.status) ||
              (result.status === "accepted" && !byteCount(result.bytes)))) {
            throw new Error("The publisher returned an invalid request status.");
          }
          const same = previous?.checkedAt && result?.status === previous.receipt?.status && result?.bytes === previous.receipt?.bytes;
          setRequestState(requestId, { requester, receipt: result, checkedAt: Date.now(),
            message: submit ? "Founding Hive responded." :
              same ? "Status checked just now. Status unchanged." :
                previous?.checkedAt ? "Request status updated." : "Status checked just now." });
          if (submit) void refresh();
        } catch (error) {
          setRequestState(requestId, { ...previous, pending: false,
            message: submit ? error.message :
              `Unable to refresh request status. ${previous?.checkedAt ? "Previous verified status retained. " : ""}${error.message}`,
            error: true });
        }
      }
      const submitButton = action("Submit to Founding Hive", () => void run(true));
      submitButton.dataset.hiveSubmit = "";
      const checkButton = action("Refresh Request Status", () => void run(false));
      if (!expired) controls.append(submitButton);
      controls.append(checkButton);
      section.append(receipt, checkedAt, controls, status);
      updateRequestActions(section, requestStates.get(requestId));
      return section;
    }
  };
}
/* END: Local publisher access and request receipts */
