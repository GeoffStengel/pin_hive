import { parseCid } from "./cid.js";
import { createPinTrackingStore, PIN_TRACKING_KEY, pinCommands } from "./community-store.js";
import { action, appendContentView, copyText, element, showMessage } from "./dashboard.js";
import { notify } from "./notifications.js";
import { pinRecord } from "./pin-history.js";

/* START: Manual pinning and personal status controls */
export function initializeVolunteerPinning(openPin, localPinning, inspectHealth, selectSharedCid, resolveCidInput) {
  const commandForm = document.getElementById("pin-command-form");
  const input = document.getElementById("cid-input");
  const output = document.getElementById("pin-command-output");
  const contentView = document.getElementById("pin-content-view");
  const list = document.getElementById("pin-command-list");
  const trackingForm = document.getElementById("pin-tracking-form");
  const select = document.getElementById("pin-tracking-status");
  const save = document.getElementById("save-pin-status");
  const message = document.getElementById("pin-tool-message");
  const count = document.getElementById("self-reported-pin-count");
  const personalPins = document.getElementById("personal-pins-list");
  const store = createPinTrackingStore();
  let selectedCid = null;
  let saving = false;

  function refreshTracking() {
    try {
      const reported = store.list().filter(({ status }) => status === "pinned");
      count.textContent = String(reported.length);
      personalPins.replaceChildren(...reported.map(({ cid }) =>
        pinRecord({ cid, status: "Self-reported · unverified" }, inspectHealth)));
      if (selectedCid) select.value = store.statusFor(selectedCid);
      select.disabled = false;
      save.disabled = saving;
    } catch (error) {
      count.textContent = "Unavailable";
      personalPins.replaceChildren();
      select.disabled = true;
      save.disabled = true;
      if (selectedCid) showMessage(message, error.message, true);
    }
  }

  function showCommands(value, title) {
    showMessage(message, "");
    try {
      const { cid } = parseCid(value);
      const commands = pinCommands(cid);
      selectSharedCid(cid);
      selectedCid = cid;
      localPinning.select(cid, title);
      contentView.replaceChildren();
      appendContentView(contentView, cid);
      contentView.append(action("Copy CID", () => void copyText(cid, "CID", message)));
      const labels = ["Copy pin add", "Copy pin ls", "Copy pin verify"];
      list.replaceChildren(...commands.map((command, index) => {
        const row = element("li");
        row.append(element("code", command, "cid-value"), action(labels[index], () => void copyText(command, "Command", message)));
        return row;
      }));
      output.hidden = false;
      showMessage(message, "Pin commands ready.");
      refreshTracking();
    } catch (error) {
      selectedCid = null;
      localPinning.select(null);
      output.hidden = true;
      showMessage(message, error.message, true);
      notify(error.message, { type: "error", announce: false });
    }
  }

  input.addEventListener("input", () => {
    selectedCid = null;
    localPinning.select(null);
    output.hidden = true;
    showMessage(message, "");
  });
  commandForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const target = resolveCidInput(message);
    if (target) showCommands(target.cid);
  });
  trackingForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedCid || saving) return;
    saving = true;
    save.disabled = true;
    try {
      await store.set(selectedCid, select.value);
      showMessage(message, "Personal pin status saved in this browser.");
    } catch (error) {
      showMessage(message, error.message, true);
    } finally {
      saving = false;
      refreshTracking();
    }
  });
  window.addEventListener("storage", ({ key }) => {
    if (key === PIN_TRACKING_KEY || key === null) refreshTracking();
  });
  refreshTracking();

  function openInstructions(cid, title, mode, requestContext) {
    openPin(mode ? "local" : "manual");
    selectSharedCid(cid);
    if (mode) {
      localPinning.select(cid, title, requestContext);
      localPinning.open(mode);
    } else {
      showCommands(cid, title);
      document.querySelector("#manual-pinning summary").focus();
    }
  }

  return {
    openInstructions,
    evidenceBadge: localPinning.evidenceBadge,
    sizeBadge: localPinning.sizeBadge,
    measuredSize: localPinning.measuredSize,
    observedPin: localPinning.observedPin,
    primaryAction(cid, title, requestContext) {
      const button = action("Review and Pin", () => openInstructions(cid, title, "pin", requestContext));
      button.classList.replace("button-outline", "button-primary");
      return button;
    },
    cardActions(cid, title) {
      const controls = localPinning.cardActions(cid, title, openInstructions);
      controls.append(action("Check CID health", () => inspectHealth(cid)));
      return controls;
    }
  };
}
/* END: Manual pinning and personal status controls */
