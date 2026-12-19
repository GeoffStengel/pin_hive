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
  const storageTabs = [...document.querySelectorAll("[data-storage-view]")];
  const routes = new Map([
    ["#pin", ["pin"]], ["#explore", ["explore"]], ["#my-hive", ["my-hive", "pins"]],
    ["#my-hive/requests", ["my-hive", "requests"]], ["#my-hive/publications", ["my-hive", "publications"]],
    ["#storage", ["storage", "community"]], ["#storage/personal", ["storage", "personal"]],
    ["#pin-workspace", ["pin"]], ["#help-panel", ["pin", null, "manual"]],
    ["#cid-health", ["pin", null, "health"]], ["#community-feeds", ["explore"]],
    ["#community", ["my-hive", "requests"]], ["#volunteer", ["storage", "personal"]],
    ["#kubo-storage", ["storage", "personal"]]
  ]);
  let currentWorkspace;
  let currentHive = "pins";
  let currentStorage = "community";
  let restoreStoragePreview;
  const workspaceListeners = new Set();

  function selectTab(tabs, current, attribute) {
    for (const button of tabs) {
      const active = button.dataset[attribute] === current;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
    }
  }

  function render(workspace, section) {
    restoreStoragePreview?.();
    const previousWorkspace = currentWorkspace;
    const nextHive = workspace === "my-hive" ? section ?? "pins" : currentHive;
    const nextStorage = workspace === "storage" ? section ?? "community" : currentStorage;
    const primaryChanged = workspace !== currentWorkspace;
    const hiveChanged = workspace === "my-hive" && nextHive !== currentHive;
    const storageChanged = workspace === "storage" && nextStorage !== currentStorage;
    const focused = document.activeElement;
    if (currentWorkspace && (primaryChanged || hiveChanged || storageChanged)) {
      const tabs = currentWorkspace === "storage" ? storageTabs : currentWorkspace === "my-hive" ? hiveTabs : mainTabs;
      const outgoing = tabs.find((button) => button.getAttribute("aria-selected") === "true");
      resetDisclosures(document.getElementById(outgoing.getAttribute("aria-controls")));
    }
    currentWorkspace = workspace;
    currentHive = nextHive;
    currentStorage = nextStorage;
    selectTab(mainTabs, workspace, "workspace");
    selectTab(hiveTabs, nextHive, "hive");
    selectTab(storageTabs, nextStorage, "storageView");
    if (primaryChanged || hiveChanged || storageChanged) {
      main.scrollTop = 0;
      if (main.contains(focused) && focused.closest("[hidden]")) {
        const tab = primaryChanged ? mainTabs.find((button) => button.dataset.workspace === workspace) :
          storageChanged ? storageTabs.find((button) => button.dataset.storageView === nextStorage) :
            hiveTabs.find((button) => button.dataset.hive === nextHive);
        tab.focus({ preventScroll: true });
      }
      for (const listener of workspaceListeners) {
        listener(workspace, workspace === "storage" ? nextStorage : nextHive, previousWorkspace);
      }
      // On a short screen keep the selected collection in view below its tabs.
      if (workspace === "my-hive" && nextHive !== "pins" && !document.getElementById("hive-welcome").hidden) {
        const tabs = hiveTabs[0].parentElement.getBoundingClientRect();
        const viewport = main.getBoundingClientRect();
        if (tabs.bottom + 120 > viewport.bottom) main.scrollTop = tabs.top - viewport.top;
      }
    }
  }

  function previewStorage(section) {
    const scrollTop = main.scrollTop;
    selectTab(mainTabs, "storage", "workspace");
    selectTab(storageTabs, section, "storageView");
    main.scrollTop = 0;
    // The modal previews the tabs without changing history, disclosures or polling.
    const restore = () => {
      if (restoreStoragePreview !== restore) return;
      restoreStoragePreview = undefined;
      selectTab(mainTabs, currentWorkspace, "workspace");
      selectTab(storageTabs, currentStorage, "storageView");
      main.scrollTop = scrollTop;
    };
    restoreStoragePreview = restore;
    return restore;
  }

  function show(workspace, section) {
    if (!section && workspace === currentWorkspace) section = workspace === "storage" ? currentStorage : currentHive;
    let hash = "#" + workspace;
    if (workspace === "my-hive" && section && section !== "pins") hash += "/" + section;
    if (workspace === "storage" && section === "personal") hash += "/personal";
    if (location.hash !== hash) history.pushState(null, "", hash);
    render(workspace, section);
  }

  function restoreHash() {
    const [workspace, section, pinMode] = routes.get(location.hash) ??
      (location.hash.startsWith("#feed-request-") ? ["explore"] : ["pin"]);
    render(workspace, section);
    if (pinMode) onLegacyPin(pinMode);
  }

  function bindTabs(tabs, activate) {
    tabs.forEach((button, index) => {
      button.addEventListener("click", () => activate(button));
      button.addEventListener("keydown", (event) => {
        const keys = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
          ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
        if (tabs === hiveTabs && getComputedStyle(button.parentElement).gridTemplateColumns.split(" ").length === 1) {
          keys.ArrowUp = keys.ArrowLeft;
          keys.ArrowDown = keys.ArrowRight;
        }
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
  bindTabs(storageTabs, (button) => show("storage", button.dataset.storageView));
  document.addEventListener("click", (event) => {
    const href = event.target.closest("a")?.getAttribute("href");
    if (href === "#main-content") {
      event.preventDefault();
      main.focus();
    } else if (routes.has(href) && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const [workspace, section, pinMode] = routes.get(href);
      show(workspace, section);
      if (pinMode) onLegacyPin(pinMode);
    }
  });
  window.addEventListener("popstate", restoreHash);
  window.addEventListener("hashchange", restoreHash);
  restoreHash();
  return { show, previewStorage, onChange: (listener) => workspaceListeners.add(listener) };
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

/* START: Optional interface tour */
export function initializeTour(previewStorage) {
  const trigger = document.getElementById("take-tour");
  const dialog = document.getElementById("guided-tour");
  const heading = document.getElementById("tour-heading");
  const description = document.getElementById("tour-description");
  const progress = document.getElementById("tour-progress");
  const back = document.getElementById("tour-back");
  const next = document.getElementById("tour-next");
  const show = dismissibleDialog(dialog);
  const steps = [
    ["Pin", "pin-tab", "Inspect a CID, check public availability or learn how to pin it on your own node."],
    ["Explore", "explore-tab", "Discover community content and read verified publications without connecting anything."],
    ["My Hive", "my-hive-tab", "Find your pins, saved pin requests and publications."],
    ["Community Storage", "storage-community-tab", "Storage opens to Community. See the verified Founding Hive publication and which community measurements are available.", "community"],
    ["Personal Storage", "storage-personal-tab", "Plan a contribution for free. The private dashboard requires MOOP Access and local readings need separate approval.", "personal"],
    ["IPFS Desktop", "companion-indicator", "Check which node features are available here. Voluntary preservation is wallet-free."],
    /* WALLET ONLY */
    ["Wallet", "connect-wallet-button", "Verify wallet ownership and at least 1 MOOP for protected tools. Verification gives no access to your device."]
    /* END WALLET ONLY */
  ];
  let step = 0;
  let highlight;
  let restoreStorage;

  function position() {
    if (!dialog.open) return;
    const anchor = highlight.getBoundingClientRect();
    const { width, height } = dialog.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left, innerWidth - width - 8));
    const below = anchor.bottom + 8;
    const top = below + height <= innerHeight - 8 ? below : Math.max(8, anchor.top - height - 8);
    dialog.style.setProperty("--tour-left", `${left}px`);
    dialog.style.setProperty("--tour-top", `${top}px`);
  }

  function render() {
    const [title, target, text, storage] = steps[step];
    highlight?.removeAttribute("data-tour-highlight");
    restoreStorage?.();
    restoreStorage = storage ? previewStorage(storage) : undefined;
    highlight = document.getElementById(target);
    highlight.setAttribute("data-tour-highlight", "");
    heading.textContent = title;
    description.textContent = text;
    progress.textContent = `Step ${step + 1} of ${steps.length}`;
    back.disabled = step === 0;
    next.textContent = step === steps.length - 1 ? "Finish" : "Next";
  }

  function showStep() {
    render();
    position();
    heading.focus({ preventScroll: true });
  }

  trigger.addEventListener("click", () => {
    step = 0;
    render();
    show(trigger);
    position();
    heading.focus({ preventScroll: true });
  });
  back.addEventListener("click", () => { step--; showStep(); });
  next.addEventListener("click", () => {
    if (step === steps.length - 1) dialog.close();
    else { step++; showStep(); }
  });
  document.getElementById("tour-skip").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    highlight?.removeAttribute("data-tour-highlight");
    restoreStorage?.();
    restoreStorage = undefined;
  });
  window.addEventListener("popstate", () => { if (dialog.open) dialog.close(); });
  window.addEventListener("resize", position);
}
/* END: Optional interface tour */

// The packaged tab has its own signed status client. Other tabs can only
// describe the state supplied by their existing local pinning adapter.
function bindStatusPopover(get) {
  const panel = get("status-panel");
  if (!panel) return;
  const icons = get("status-icons");
  const close = get("status-close");
  const guide = get("status-reconnect");
  const terminal = document.documentElement.dataset.localPinInterface === "terminal";
  // The terminal companion pairs via a phrase, not a native app launch.
  if (terminal) guide.querySelector("ol").hidden = true;
  const details = {
    "status-drive": "Start IPFS Desktop, then open PinHive Connect.",
    "status-identity": "Verify your public Peer ID in PinHive Connect before connecting.",
    "status-website": "Your wallet is separate. Browse without connecting either."
  };
  let opener;
  function paint() {
    const [label, state] = opener.getAttribute("aria-label").split(" · ");
    get("status-heading").textContent = label;
    get("status-state").textContent = state;
    get("status-state").dataset.confirmed = opener.dataset.confirmed ?? "false";
    get("status-detail").textContent = terminal ? get("local-companion-connection").textContent : details[opener.id];
    const status = get("status-status");
    status.hidden = terminal;
    status.textContent = opener.id === "status-drive" ? "This tab cannot check whether IPFS Desktop is running." :
      opener.id === "status-identity" ? "Check your Peer ID in IPFS Desktop → Status." :
      "No device access. No public Connect installer yet.";
    guide.hidden = false;
  }
  function reflect() {
    const visible = panel.matches(":popover-open");
    for (const button of icons.children) button.setAttribute("aria-expanded", String(visible && button === opener));
  }
  icons.addEventListener("click", event => {
    const button = event.target.closest(".connect-icon");
    if (!button || button.getAttribute("aria-disabled") === "true") return;
    opener = button;
    guide.open = false;
    paint();
    if (!panel.matches(":popover-open")) panel.showPopover();
    reflect();
    if (!event.detail) close.focus();
  });
  icons.addEventListener("pinhive:status-change", () => {
    if (panel.matches(":popover-open")) paint();
  });
  const restore = () => opener?.focus({preventScroll:true});
  panel.addEventListener("toggle", reflect);
  panel.addEventListener("keydown", event => { if (event.key === "Escape") restore(); });
  close.addEventListener("click", restore);
  panel.addEventListener("click", event => {
    if (event.target.closest("[data-open-settings], [data-connect-companion]")) {
      panel.hidePopover();
      restore();
    }
  }, true);
}

/* START: Independent wallet controls and application settings */
export function initializeSettings({ openPreferences }) {
  const get = (id) => document.getElementById(id);
  bindStatusPopover(get);
  const dialog = get("app-settings");
  const connection = get("local-connection-content");
  const connectionHelp = get("local-companion-startup");
  const technicalDetails = get("companion-connection").querySelector(".peer-details");
  /* WALLET ONLY */
  const walletTrigger = get("connect-wallet-button");
  const walletDropdown = get("wallet-dropdown");
  /* END WALLET ONLY */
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

  /* WALLET ONLY */
  function positionWallet() {
    const trigger = walletTrigger.getBoundingClientRect();
    walletDropdown.style.setProperty("--wallet-top", `${trigger.bottom + 5}px`);
    walletDropdown.style.setProperty("--wallet-right", `${window.innerWidth - trigger.right}px`);
  }
  walletDropdown.addEventListener("beforetoggle", (event) => {
    const opening = event.newState === "open";
    walletTrigger.setAttribute("aria-expanded", String(opening));
    if (opening) positionWallet();
  });
  window.addEventListener("resize", () => {
    if (walletDropdown.matches(":popover-open")) positionWallet();
  });
  /* END WALLET ONLY */

  function restoreConnection() {
    if (dialog.open) return;
    get("inline-connection-mount").prepend(connection);
    get("inline-connection-help").append(connectionHelp);
  }
  restoreConnection();

  function open(section, tool) {
    const alreadyOpen = dialog.open;
    /* WALLET ONLY */
    if (walletDropdown.matches(":popover-open")) walletDropdown.hidePopover();
    /* END WALLET ONLY */
    if (!alreadyOpen) {
      get("settings-connection-mount").append(connection);
      technicalDetails.before(connectionHelp);
    }
    for (const details of sections) details.open = details.dataset.settingsSection === section;
    if (!alreadyOpen) show();
    if ((section === "advanced" && advanced.contains(tool)) || (section === "help" && guides.contains(tool))) {
      tool.open = true;
      tool.querySelector("summary").focus();
    } else if (section === "downloads") {
      const heading = get("settings-downloads").querySelector("summary");
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "nearest" });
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

  // Both the public and embedded guides create their installation steps before Settings.
  const installHelp = get("setup-install");
  if (installHelp && get("setup-connect-download")) {
    const downloads = get("setup-connect-download").cloneNode(false);
    downloads.id = "setup-install-downloads";
    downloads.textContent = "PinHive Connect downloads in Settings";
    installHelp.append(downloads);
  }
  for (const button of document.querySelectorAll("[data-open-settings]")) {
    button.addEventListener("click", event => {
      // Keep the walkthrough route when the Downloads link opens the modal.
      if (button.matches('a[href="#settings-downloads"]')) event.preventDefault();
      open(button.dataset.openSettings, get(button.dataset.advancedSection ?? button.dataset.helpSection));
    });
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
    /* WALLET ONLY */
    if (walletDropdown.matches(":popover-open")) walletDropdown.hidePopover();
    /* END WALLET ONLY */
    if (dialog.open) dialog.close();
  }
  return { open, openExport, navigate, dismiss };
}
/* END: Independent wallet controls and application settings */
