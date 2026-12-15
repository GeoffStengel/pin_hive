// The static release uses this module instead of the Desktop transport, even
// when someone serves the public files from a local HTTP address.
import { element, setRequestMetadata } from "./ui.js";

const unavailable = "Local node readings are unavailable on the public site.";
const noReading = () => undefined;
const refuse = async () => { throw new Error(unavailable); };
export const describeLocalPin = () => unavailable;

/* START: Public Personal Storage guide. Only the guide and dashboard change. */
function initializeGuestGuide(dashboard) {
  const steps = [
    {
      label: "Get started", title: "Connect my node",
      explain: "IPFS Desktop runs your node. PinHive Connect is in development. You can follow this guide without either app.",
      items: ["Today · Plan a contribution here or pin manually in IPFS Desktop.",
        "In this guide · Learn to verify your node and choose what to share."],
      next: "Start walkthrough"
    },
    {
      label: "IPFS Desktop", title: "Open IPFS Desktop",
      explain: "If you use IPFS Desktop, open it from Start or the system tray.",
      items: ["Find your public Peer ID under Status.", "You can continue this guide without opening the app."],
      help: "Use the official IPFS Desktop release for your operating system. Follow the installer, then check Status in the app."
    },
    {
      label: "Connect", title: "Open PinHive Connect",
      explain: "PinHive Connect is in development. There’s no public installer yet.",
      items: ["Once available, open Connect on the computer running IPFS Desktop.",
        "Choose Set up my node in Connect."],
      help: "See PinHive Connect for Windows below for requirements and release status. This guide cannot install or start the app."
    },
    {
      label: "Verify node", title: "Verify your node",
      explain: "In Connect, you’ll compare your node with the public Peer ID in IPFS Desktop.",
      items: ["Paste the public Peer ID into Connect. Check it against IPFS Desktop before confirming and choosing Verify my node.",
        "If the IDs differ, stop. Never enter a private key or recovery phrase."]
    },
    {
      label: "Codes", title: "Compare the codes",
      explain: "Choose Connect to PinHive in the app. Compare the address and code in the new local tab with those in Connect.",
      items: ["Reject any unexpected request or mismatch.", "Choose what to share and approve in Connect. This public tab has no node access."],
      next: "View summary"
    }
  ];
  const guide = element("section");
  guide.id = "node-walkthrough";
  guide.setAttribute("aria-labelledby", "setup-title");
  const card = element("div", null, "setup-card");
  function field(tag, id, text, style) {
    const node = element(tag, text, style);
    node.id = "setup-" + id;
    return node;
  }
  const kicker = element("div", null, "setup-kicker");
  kicker.append(element("span", "MY NODE"), field("span", "state", "No node access"));
  const progress = element("div", null, "setup-progress");
  progress.setAttribute("aria-hidden", "true");
  const bars = steps.map(step => {
    const bar = element("span");
    bar.dataset.label = step.label;
    return bar;
  });
  progress.append(...bars);
  const position = field("p", "position");
  const title = field("h1", "title");
  title.tabIndex = -1;
  title.setAttribute("aria-describedby", position.id);
  const explain = field("p", "explain");
  const list = field("ul", "instructions");
  const install = field("details", "install");
  const toggle = element("summary", null, "button button-outline");
  const help = field("p", "install-help");
  install.append(toggle, help);
  const summary = field("dl", "summary");
  setRequestMetadata(summary, [["Node identity", "Unconfirmed"], ["Node access", "Not granted"],
    ["Storage plan", "This browser only"]]);
  const actions = element("div", null, "setup-actions");
  const back = field("button", "back", "Back", "button button-outline");
  const next = field("button", "next", null, "button button-primary");
  back.type = next.type = "button";
  actions.append(back, next);
  card.append(kicker, progress, position, title, explain, list, install, summary, actions,
    element("p", "This guide can’t detect apps, connect to your node or grant access.", "setup-note"));
  guide.append(card, element("p", "Volunteering and safety controls are free. Your personal dashboard requires MOOP Access.", "setup-foot"));
  document.getElementById("connect-availability").before(guide);

  let index = 0;
  const labelHelp = () => {
    toggle.textContent = index === 2 ? (install.open ? "Hide availability" : "Show availability") :
      (install.open ? "Hide installation steps" : "Show installation steps");
  };
  function render(focus) {
    const step = steps[index];
    bars.forEach((bar, i) => { bar.className = i < index ? "done" : i === index ? "current" : ""; });
    position.textContent = step ? `Step ${index + 1} of ${steps.length} · ${step.label}` : "Walkthrough complete · 5 of 5";
    title.textContent = step?.title ?? "Setup summary";
    explain.textContent = step?.explain ?? "This tab has no access to your IPFS node, even with MOOP Verified. Anyone can make a storage plan here.";
    list.hidden = !step;
    list.replaceChildren(...(step?.items ?? []).map(text => element("li", text)));
    install.open = false;
    install.hidden = !step?.help;
    labelHelp();
    help.textContent = step?.help ?? "";
    summary.hidden = Boolean(step);
    back.hidden = index === 0;
    next.textContent = step ? step.next ?? "Continue" : "View storage plan";
    if (focus) {
      title.focus({ preventScroll: true });
      card.scrollIntoView({ block: card.offsetHeight > guide.closest(".site-scroll-area").clientHeight ? "start" : "nearest" });
    }
  }
  install.addEventListener("toggle", labelHelp);
  back.addEventListener("click", () => {
    index = Math.max(0, index - 1);
    render(true);
  });
  next.addEventListener("click", () => {
    if (index < steps.length) {
      index++;
      render(true);
    } else {
      dashboard.open = true;
      document.getElementById("storage-plan-heading").focus();
    }
  });
  render(false);
}
/* END: Public Personal Storage guide */

export function initializeLocalPinning({ openManual }) {
  const get = id => document.getElementById(id);
  document.documentElement.dataset.localPinInterface = "guest";
  document.documentElement.dataset.publicSite = "true";
  get("local-companion-summary").textContent = "No node access";
  get("local-companion-connection").textContent =
    "PinHive Connect is in development. No public installer is available. This site cannot access your IPFS node. " +
    "If you have an approved build, start IPFS Desktop, then choose Connect to PinHive in the app. " +
    "Use the new local tab. Approve in Connect only if the address and code match. See Storage → Personal for setup.";
  get("companion-connection").querySelector(".peer-details").hidden = true;
  get("kubo-storage").hidden = true;
  get("share-community-feed").textContent = "Prepare publication";
  get("publication-step-label").textContent = "Step 1 of 3 · Select Pin Requests";
  get("publication-step-progress").max = 3;
  get("my-pins-guest").hidden = false;
  get("my-pins-guest").firstChild.textContent =
    "Local pin counts are unavailable here. Requests and publications are saved in this browser. ";
  get("personal-guest").hidden = false;
  get("personal-guest").textContent = "Your plan stays in this browser. It reserves no space on your device.";

  const dashboard = get("contributor-tools");
  initializeGuestGuide(dashboard);
  dashboard.removeAttribute("data-default-open");
  dashboard.open = false;
  get("storage-preview").hidden = false;
  get("storage-preview").textContent = "Contribution plan and safety controls";

  const inspect = get("preview-entered-cid");
  inspect.textContent = "Inspect CID";
  inspect.removeAttribute("aria-expanded");
  inspect.setAttribute("aria-controls", "pin-cid-message");
  get("pin-preview-empty").querySelector("strong").textContent = "Browse without a wallet";
  get("pin-preview-empty").querySelector(".muted-note").textContent =
    "Inspect CID checks the address without fetching content. To view files manually, use IPFS Desktop.";
  const manual = get("pin-to-device");
  manual.type = "button";
  manual.querySelector('[data-pin-label="default"]').textContent = "How to pin";
  manual.addEventListener("click", openManual);
  get("pin-device-description").textContent = "Use IPFS Desktop yourself. This site cannot change your pins.";
  if (!get("prepare-pin-request-button")) {
    get("request-preservation").lastChild.textContent = "Prepare request";
    get("request-requirement").textContent = "Drafts stay in this browser. Saving a draft does not send a request.";
    get("save-draft-button").classList.replace("button-outline", "button-primary");
  }

  return Object.freeze({
    publicOnly: true, canReadOffline: false,
    observedPin: noReading, measuredSize: noReading, pinEvidence: noReading,
    localPreservationSummary: noReading, recordInventoryEvidence: noReading,
    onEvidence: noReading, startConnectionWatch: noReading, leaveWorkspace: noReading,
    select: noReading, matchesSelection: () => false,
    checkHealthPin: async () => ({ state: "verification-unavailable" }),
    measure: refuse, metrics: refuse, previewContent: refuse, pinInventory: refuse,
    checkLocalPreservation: refuse,
    cardActions: () => element("div", null, "request-actions local-card-pin-actions"),
    evidenceBadge(cid, fallback = "") {
      const badge = element("p", fallback, "record-note muted-note local-pin-evidence");
      badge.hidden = !fallback;
      return badge;
    },
    sizeBadge(cid, fallback, { optional = false } = {}) {
      const badge = element(optional ? "span" : "p", fallback || "Size unknown", "record-note muted-note");
      badge.hidden = optional;
      return badge;
    }
  });
}
