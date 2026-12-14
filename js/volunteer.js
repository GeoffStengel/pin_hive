import { parseCid, parseCidInput } from "./cid.js";
import { createPinTrackingStore, PIN_TRACKING_KEY, pinCommands } from "./community-store.js";
import { action, appendContentView, copyText, element, showMessage } from "./dashboard.js";
import { notify } from "./notifications.js";
import { createPinCard } from "./pin-history.js";
import { createContentCardGrid } from "./content-cards.js";

/* START: Manual pinning and personal status controls */
export function initializeVolunteerPinning(openPin, localPinning, inspectHealth, openManualTools) {
  const commandForm = document.getElementById("pin-command-form");
  const input = document.getElementById("manual-pin-cid");
  const rootButton = document.getElementById("use-manual-root");
  const output = document.getElementById("pin-command-output");
  const contentView = document.getElementById("pin-content-view");
  const list = document.getElementById("pin-command-list");
  const trackingForm = document.getElementById("pin-tracking-form");
  const select = document.getElementById("pin-tracking-status");
  const save = document.getElementById("save-pin-status");
  const message = document.getElementById("pin-tool-message");
  const count = document.getElementById("self-reported-pin-count");
  const personalPins = document.getElementById("personal-pins-list");
  const personalGrid = createContentCardGrid(personalPins, personalPins.closest("details").querySelector("summary"));
  const store = createPinTrackingStore();
  let selectedCid = null;
  let pendingRoot = null;
  let saving = false;

  function refreshTracking() {
    try {
      const reported = store.list().filter(({ status }) => status === "pinned");
      count.textContent = String(reported.length);
      personalGrid.render(reported.map(({ cid }) => {
        const card = createPinCard(cid, inspectHealth);
        card.update({ status: "Self-reported · unverified", classification: "Self-reported · unverified" });
        return card;
      }));
      if (selectedCid) select.value = store.statusFor(selectedCid);
      select.disabled = false;
      save.disabled = saving;
    } catch (error) {
      count.textContent = "Unavailable";
      personalGrid.render([]);
      select.disabled = true;
      save.disabled = true;
      if (selectedCid) showMessage(message, error.message, true);
    }
  }

  function showCommands(value) {
    showMessage(message, "");
    try {
      const { cid } = parseCid(value);
      const commands = pinCommands(cid);
      selectedCid = cid;
      contentView.replaceChildren();
      appendContentView(contentView, cid);
      contentView.append(action("Copy CID", (event) => void copyText(cid, "CID", event.currentTarget)));
      const labels = ["Copy pin add", "Copy pin ls", "Copy pin verify"];
      list.replaceChildren(...commands.map((command, index) => {
        const row = element("li");
        row.append(element("code", command, "cid-value"), action(labels[index], (event) => void copyText(command, "Command", event.currentTarget)));
        return row;
      }));
      output.hidden = false;
      showMessage(message, "Pin commands ready.");
      refreshTracking();
    } catch (error) {
      selectedCid = null;
      output.hidden = true;
      showMessage(message, error.message, true);
      notify(error.message, { type: "error", announce: false });
    }
  }

  function resetCommands() {
    selectedCid = null;
    pendingRoot = null;
    rootButton.hidden = true;
    output.hidden = true;
    input.removeAttribute("aria-invalid");
    showMessage(message, "");
  }

  input.addEventListener("input", resetCommands);
  commandForm.addEventListener("submit", (event) => {
    event.preventDefault();
    resetCommands();
    try {
      const target = parseCidInput(input.value);
      if (target.nestedPath) {
        pendingRoot = target.cid;
        rootButton.hidden = false;
        showMessage(message, "This link points to a nested path. Choose Use root CID to work with the whole root.");
        rootButton.focus();
        return;
      }
      input.value = target.cid;
      showCommands(target.cid);
    } catch (error) {
      input.setAttribute("aria-invalid", "true");
      showMessage(message, error.message, true);
      input.focus();
    }
  });
  rootButton.addEventListener("click", () => {
    if (!pendingRoot) return;
    input.value = pendingRoot;
    resetCommands();
    showCommands(input.value);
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

  function openManual(cid, prepare = false) {
    if (cid && input.value !== cid) {
      input.value = cid;
      resetCommands();
    }
    if (prepare) showCommands(cid);
    openManualTools();
  }

  function openInstructions(cid, title, mode, requestContext) {
    if (mode && !localPinning.publicOnly) {
      openPin("local", cid);
      localPinning.select(cid, title, requestContext);
      localPinning.open(mode);
    } else {
      openManual(cid, true);
    }
  }

  return {
    openInstructions, openManual,
    evidenceBadge: localPinning.evidenceBadge,
    sizeBadge: localPinning.sizeBadge,
    measuredSize: localPinning.measuredSize,
    observedPin: localPinning.observedPin,
    primaryAction(cid, title, requestContext) {
      const button = action(localPinning.publicOnly ? "Manual pinning" : "Review and Pin",
        () => openInstructions(cid, title, "pin", requestContext));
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
