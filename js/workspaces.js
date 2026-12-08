import { copyText, downloadJson, resetContentPreview, showMessage } from "./ui.js";
import { closeContentCardGrids } from "./content-cards.js";

export function resetDisclosures(view) {
  resetContentPreview(view);
  closeContentCardGrids(view);
  const disclosures = [...view.querySelectorAll("details:not([data-workflow-view])")];
  for (const details of disclosures) details.open = false;
  for (const details of disclosures) {
    if (details.hasAttribute("data-default-open")) details.open = true;
  }
}

/* START: Hash routing and accessible workspace tabs */
export function initializeWorkspaces(onLegacyPin) {
  const main = document.getElementById("main-content");
  const mainTabs = [...document.querySelectorAll("[data-workspace]")];
  const hiveTabs = [...document.querySelectorAll("[data-hive]")];
  const routes = new Map([
    ["#pin", ["pin"]], ["#explore", ["explore"]], ["#my-hive", ["my-hive", "pins"]],
    ["#my-hive/requests", ["my-hive", "requests"]], ["#my-hive/publications", ["my-hive", "publications"]], ["#storage", ["storage"]],
    ["#pin-workspace", ["pin"]], ["#help-panel", ["pin", null, "manual"]],
    ["#cid-health", ["pin", null, "health"]], ["#community-feeds", ["explore"]],
    ["#community", ["my-hive", "requests"]], ["#volunteer", ["storage"]], ["#kubo-storage", ["storage"]]
  ]);
  let currentWorkspace;
  let currentHive = "pins";
  const workspaceListeners = new Set();

  function selectTab(tabs, current, attribute) {
    for (const button of tabs) {
      const active = button.dataset[attribute] === current;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
    }
  }

  function render(workspace, hive) {
    const previousWorkspace = currentWorkspace;
    const nextHive = hive ?? currentHive;
    const primaryChanged = workspace !== currentWorkspace;
    const hiveChanged = workspace === "my-hive" && nextHive !== currentHive;
    const focused = document.activeElement;
    if (currentWorkspace && (primaryChanged || hiveChanged)) {
      const tabs = currentWorkspace === "my-hive" ? hiveTabs : mainTabs;
      const outgoing = tabs.find((button) => button.getAttribute("aria-selected") === "true");
      resetDisclosures(document.getElementById(outgoing.getAttribute("aria-controls")));
    }
    currentWorkspace = workspace;
    currentHive = nextHive;
    selectTab(mainTabs, workspace, "workspace");
    selectTab(hiveTabs, nextHive, "hive");
    if (primaryChanged || hiveChanged) {
      main.scrollTop = 0;
      if (main.contains(focused) && focused.closest("[hidden]")) {
        const tab = primaryChanged ? mainTabs.find((button) => button.dataset.workspace === workspace) :
          hiveTabs.find((button) => button.dataset.hive === nextHive);
        tab.focus({ preventScroll: true });
      }
      for (const listener of workspaceListeners) listener(workspace, nextHive, previousWorkspace);
    }
  }

  function show(workspace, hive = workspace === "my-hive" && currentWorkspace !== workspace ? "pins" : currentHive) {
    const hash = workspace === "my-hive" && hive !== "pins" ? `#my-hive/${hive}` : `#${workspace}`;
    if (location.hash !== hash) history.pushState(null, "", hash);
    render(workspace, hive);
  }

  function restoreHash() {
    const [workspace, hive, pinMode] = routes.get(location.hash) ??
      (location.hash.startsWith("#feed-request-") ? ["explore"] : ["pin"]);
    render(workspace, hive);
    if (pinMode) onLegacyPin(pinMode);
  }

  function bindTabs(tabs, activate) {
    tabs.forEach((button, index) => {
      button.addEventListener("click", () => activate(button));
      button.addEventListener("keydown", (event) => {
        const keys = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
          ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
        if (!Object.hasOwn(keys, event.key)) return;
        event.preventDefault();
        const next = tabs[keys[event.key]];
        activate(next);
        next.focus({ preventScroll: true });
      });
    });
  }

  bindTabs(mainTabs, (button) => show(button.dataset.workspace));
  bindTabs(hiveTabs, (button) => show("my-hive", button.dataset.hive));
  document.addEventListener("click", (event) => {
    const href = event.target.closest("a")?.getAttribute("href");
    if (href === "#main-content") {
      event.preventDefault();
      main.focus();
    } else if (routes.has(href) && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const [workspace, hive, pinMode] = routes.get(href);
      show(workspace, hive);
      if (pinMode) onLegacyPin(pinMode);
    }
  });
  window.addEventListener("popstate", restoreHash);
  window.addEventListener("hashchange", restoreHash);
  restoreHash();
  return { show, onChange: (listener) => workspaceListeners.add(listener) };
}
/* END: Hash routing and accessible workspace tabs */

/* START: Modal dismissal and focus */
export function dismissibleDialog(dialog) {
  let returnFocus;
  let backdropPress = false;
  function isOutside(event) {
    const bounds = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom);
  }
  dialog.addEventListener("pointerdown", (event) => { backdropPress = isOutside(event); });
  dialog.addEventListener("click", (event) => {
    if (backdropPress && isOutside(event)) dialog.close();
    backdropPress = false;
  });
  dialog.addEventListener("close", () => {
    const focused = document.activeElement;
    if ((focused === document.body || dialog.contains(focused) || focused === returnFocus) &&
        returnFocus?.isConnected && !returnFocus.closest("[hidden]")) returnFocus.focus({ preventScroll: true });
  });
  return (trigger = document.activeElement) => {
    if (dialog.open) return;
    returnFocus = trigger;
    backdropPress = false;
    dialog.showModal();
  };
}
/* END: Modal dismissal and focus */

/* START: Independent wallet controls and application settings */
export function initializeSettings({ openPreferences }) {
  const get = (id) => document.getElementById(id);
  const dialog = get("app-settings");
  const connection = get("companion-connection");
  const walletTrigger = get("connect-wallet-button");
  const requestWalletTrigger = get("request-wallet-action");
  const walletDropdown = get("wallet-dropdown");
  const sections = [...dialog.querySelectorAll("[data-settings-section]")];
  const advanced = get("settings-advanced");
  const guides = get("help-guides");
  const exportTools = get("json-export-tools");
  const exportStatus = get("advanced-export-message");
  const copyJson = get("advanced-copy-json");
  const download = get("advanced-download-json");
  const show = dismissibleDialog(dialog);
  let pendingNavigation;
  let selection;

  function positionWallet() {
    const trigger = walletTrigger.getBoundingClientRect();
    walletDropdown.style.setProperty("--wallet-top", `${trigger.bottom + 5}px`);
    walletDropdown.style.setProperty("--wallet-right", `${window.innerWidth - trigger.right}px`);
  }
  walletDropdown.addEventListener("beforetoggle", (event) => {
    const opening = event.newState === "open";
    for (const trigger of [walletTrigger, requestWalletTrigger]) trigger.setAttribute("aria-expanded", String(opening));
    if (opening) positionWallet();
  });
  window.addEventListener("resize", () => {
    if (walletDropdown.matches(":popover-open")) positionWallet();
  });

  function restoreConnection() {
    if (dialog.open) return;
    get("inline-connection-mount").append(connection);
  }

  function open(section, tool) {
    const alreadyOpen = dialog.open;
    if (walletDropdown.matches(":popover-open")) walletDropdown.hidePopover();
    get("settings-connection-mount").append(connection);
    for (const details of sections) details.open = details.dataset.settingsSection === section;
    if (!alreadyOpen) show();
    if ((section === "advanced" && advanced.contains(tool)) || (section === "help" && guides.contains(tool))) {
      tool.open = true;
      tool.querySelector("summary").focus();
    } else if (alreadyOpen) {
      sections.find((details) => details.open)?.querySelector("summary").focus();
    }
  }

  function openExport(file) {
    selection = file;
    get("advanced-export-selection").textContent = file.title;
    get("advanced-export-actions").hidden = false;
    get("advanced-feed-export-help").hidden = !file.feed;
    copyJson.textContent = file.copyLabel;
    download.textContent = file.downloadLabel;
    showMessage(exportStatus, "");
    open("advanced", exportTools);
  }

  function exportCurrent(callback) {
    if (!selection || selection.available?.() === false) {
      showMessage(exportStatus, "This selection is no longer available. Choose a request or feed again.", true);
      return;
    }
    callback(selection);
  }
  copyJson.addEventListener("click", () => exportCurrent(({ text, clipboardLabel }) => void copyText(text, clipboardLabel, copyJson)));
  download.addEventListener("click", () => exportCurrent(({ text, filename }) => downloadJson(text, filename)));

  for (const button of document.querySelectorAll("[data-open-settings]")) {
    button.addEventListener("click", () => open(button.dataset.openSettings,
      get(button.dataset.advancedSection ?? button.dataset.helpSection)));
  }
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    resetDisclosures(dialog);
    dialog.scrollTop = 0;
    restoreConnection();
    const navigate = pendingNavigation;
    pendingNavigation = undefined;
    navigate?.();
  });
  function navigate(activate) {
    if (!dialog.open) {
      activate();
      return;
    }
    pendingNavigation = activate;
    dialog.close();
  }
  get("open-storage-preferences").addEventListener("click", () => navigate(openPreferences));
  function dismiss() {
    if (walletDropdown.matches(":popover-open")) walletDropdown.hidePopover();
    if (dialog.open) dialog.close();
  }
  return { open, openExport, navigate, dismiss };
}
/* END: Independent wallet controls and application settings */
