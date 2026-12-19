// Static Pages entry only. No static app imports. The review builder binds the
// release constants and folds the deferred module graph into this SRI resource.
const revision = PINHIVE_REVISION;
const root = "https://pinhive.xyz/";
const marker = root + "pinhive-current.txt";
let stopped = false;
let initialized = false;
let activeCheck;
const session = new AbortController();
export const lifetime = session.signal;

// Only the bundled site's own document/window listeners join this scope.
export function listen(target, type, callback, options) {
  const settings = typeof options === "boolean" ? { capture: options } : options;
  target.addEventListener(type, callback, { ...settings, signal: lifetime });
}

function allowed() {
  return !stopped && self === top && isSecureContext && window.origin === root.slice(0, -1) &&
    location.origin === window.origin && !navigator.serviceWorker?.controller &&
    ["/", "/index.html"].includes(location.pathname) &&
    import.meta.url === root + revision + "/app.js";
}

// A failed SRI check, redirect and a transport error can all reject fetch
// with TypeError. A diagnostic response can never authorize startup.
const changed = Symbol("release changed");
const unreachable = Symbol("release marker unavailable");
async function fetchMarker(url) {
  const request = { mode: "same-origin", credentials: "omit", redirect: "error",
    cache: "no-store", referrerPolicy: "no-referrer" };
  try {
    return await fetch(url, { ...request, signal: AbortSignal.timeout(8000), integrity: PINHIVE_MARKER_SRI });
  } catch (error) {
    if (!allowed()) throw error;
    if (error.name === "TimeoutError") throw unreachable;
    if (!(error instanceof TypeError)) throw error;
    let probe;
    try {
      probe = await fetch(marker + "?check=" + crypto.randomUUID(), {
        ...request, redirect: "manual", signal: AbortSignal.timeout(3000)
      });
    } catch { throw unreachable; }
    // A dropped first request may be followed immediately by a good probe.
    // Bound the diagnostic read and still require another, SRI-checked request.
    if (probe.status === 200 && !probe.redirected && probe.body &&
        /^text\/plain(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(probe.headers.get("content-type") ?? "")) {
      const reader = probe.body.getReader();
      const expected = new TextEncoder().encode(revision + "\n");
      let offset = 0;
      let matches = true;
      try {
        while (true) {
          const { done, value } = await reader.read().catch(() => { throw unreachable; });
          if (done) break;
          if (offset + value.length > expected.length) throw error;
          for (const byte of value) if (byte !== expected[offset++]) matches = false;
        }
        if (offset === expected.length) throw matches ? unreachable : changed;
      } finally { void reader.cancel().catch(() => {}); }
    } else void probe.body?.cancel().catch(() => {});
    if (probe.status === 429 || probe.status >= 500) throw unreachable;
    throw error;
  }
}

// A failed check revokes grants without replacing the mounted interface.
let paused = false;
let retryTimer;
let retries = 0;
let generation = 0;
const delays = [1000, 3000, 8000, 30000];
const frozen = new Set();
const suspension = new EventTarget();
export function onPause(callback) {
  suspension.addEventListener("pause", callback, { signal: lifetime });
}

function schedule(immediate = false) {
  if (stopped || !paused || document.hidden) return;
  if (immediate) clearTimeout(retryTimer);
  else if (retryTimer) return;
  retryTimer = setTimeout(recover, immediate ? 0 : delays[Math.min(retries++, delays.length - 1)]);
}

function status(message, detail) {
  const site = document.getElementById("status-website");
  if (!site) return;
  const label = "Website access · " + message;
  site.setAttribute("aria-label", label);
  site.querySelector(".connect-tip").textContent = label;
  site.dataset.releaseDetail = detail;
  document.getElementById("status-icons").dispatchEvent(new Event("pinhive:status-change"));
}

function freeze(items) {
  for (const item of items) {
    if (!item.inert) { item.inert = true; frozen.add(item); }
  }
}

// Only the three existing status buttons and their panel work before startup
// or after a terminal failure. Keep the DOM in place, including form values.
function lockShell() {
  freeze(document.querySelectorAll("body > :not(.app-frame), .app-frame > :not(.app-header,#status-panel), .app-header > :not(#status-icons), #status-panel [data-open-settings]"));
}

function freezeSensitive() {
  freeze(document.querySelectorAll("#connect-wallet-button,[data-verify-access],.viewer-guide > button,#download-connect,#installer-file,[data-connect-wallet]"));
}

function pause() {
  if (stopped) return;
  if (!paused) {
    paused = true;
    generation++;
    document.documentElement.dataset.releasePaused = "true";
    if (initialized) {
      document.getElementById("wallet-dropdown")?.hidePopover();
      suspension.dispatchEvent(new Event("pause"));
      freezeSensitive();
    }
    status("Version check unavailable. Wallet actions paused.", "PinHive will retry automatically. Your inputs stay in this tab.");
  }
  schedule();
}

function stop(reason) {
  if (stopped) return;
  if (reason === unreachable && allowed()) return pause();
  stopped = true;
  generation++;
  clearTimeout(retryTimer);
  session.abort();
  document.body.inert = false;
  document.documentElement.dataset.releasePaused = "blocked";
  document.documentElement.dataset.releaseBlocked = "true";
  for (const item of document.querySelectorAll(":popover-open:not(#status-panel)")) item.hidePopover();
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  lockShell();
  status(reason === changed ? "Version changed" : "Verification failed",
    "Actions are disabled. Reload to check the current version.");
}

async function recover() {
  retryTimer = undefined;
  if (stopped || !paused || document.hidden) return;
  if (activeCheck) return schedule();
  const attempt = generation;
  try {
    await verify();
    if (!allowed()) throw Error();
    if (generation !== attempt || document.hidden) return schedule();
    paused = false;
    retries = 0;
    delete document.documentElement.dataset.releasePaused;
    status("Disconnected", "");
    if (!initialized) return await mount();
    thaw();
  } catch (error) { stop(error); }
}

function thaw() {
  for (const item of frozen) item.inert = false;
  frozen.clear();
}

async function checkRevision() {
  if (!allowed()) throw Error("Open PinHive in its own secure tab.");
  const url = marker + "?check=" + crypto.randomUUID();
  const response = await fetchMarker(url);
  if (response.status === 429 || response.status >= 500) throw unreachable;
  if (!allowed() || response.status !== 200 || response.redirected || response.url !== url ||
      !/^text\/plain(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(response.headers.get("content-type") ?? "") ||
      await response.text() !== revision + "\n") throw Error("Release changed.");
}

function verify() {
  activeCheck ??= checkRevision().finally(() => { activeCheck = undefined; });
  return activeCheck;
}

// Check again before wallet prompts and on return. No positive result is cached.
export async function requireCurrent() {
  if (paused) throw unreachable;
  const attempt = generation;
  try {
    if (!allowed()) throw Error();
    await verify();
    if (!allowed()) throw Error();
    if (paused || attempt !== generation) throw unreachable;
  } catch (error) {
    stop(error);
    throw error;
  }
}

function loadStyles() {
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    const timer = setTimeout(() => { link.remove(); reject(Error("Styles unavailable.")); }, 10000);
    link.rel = "stylesheet";
    link.href = root + revision + "/style.css";
    link.integrity = PINHIVE_STYLE_SRI;
    link.crossOrigin = "anonymous";
    link.onload = () => { clearTimeout(timer); resolve(); };
    link.onerror = () => { clearTimeout(timer); reject(Error("Style check failed.")); };
    document.head.append(link);
  });
}

// The shared template starts with the terminal companion's compact preview.
// Paint the public guest layout while the marker is pending, without importing
// viewer or wallet code. The existing shell lock covers all these controls.
let restoreViewer;
function paintGuestViewer() {
  const get = id => document.getElementById(id);
  const item = (tag, label, className) => {
    const node = document.createElement(tag);
    node.textContent = label;
    if (className) node.className = className;
    if (tag === "button") node.type = "button";
    return node;
  };
  get("preview-entered-cid").textContent = "Inspect CID";
  get("frame-contributions").textContent = "Pins unverified · Storage unmeasured";
  get("frame-capacity").textContent = get("capacity-value").textContent + " planned";
  const original = get("pin-preview-empty");
  const card = original.cloneNode(false);
  card.classList.add("viewer-guide");
  const icon = original.querySelector(".preview-empty-icon").cloneNode(true);
  icon.querySelector("path").setAttribute("d", "M20 8H5a2 2 0 0 1 0-4h12v4M3 6v12a2 2 0 0 0 2 2h15V8m0 4h-5v4h5");
  card.append(icon, item("h3", "Connect wallet if needed"),
    item("p", "We check your MOOP balance. Sign a message if eligible.", "muted-note"),
    item("button", "Connect", "button button-primary"));
  const badge = item("span", "Content not retrieved", "viewer-progress");
  const offline = item("button", "Inspect offline content", "button button-outline button-small");
  offline.id = "inspect-offline-cid";
  original.replaceWith(card);
  get("pin-viewer-heading").append(badge);
  get("pin-preview-mount").after(offline);
  restoreViewer = () => {
    card.replaceWith(original);
    badge.remove();
    offline.remove();
  };
}

async function start() {
  const shell = document.getElementById("pinhive-shell");
  if (!allowed() || !(shell instanceof HTMLTemplateElement) || shell.dataset.revision !== revision ||
      !shell.content.querySelector("#main-content") || !shell.content.querySelector("#cid-input")) throw Error();
  await loadStyles();
  if (!allowed()) throw Error();
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = root + revision + "/logo.png";
  document.head.append(icon);
  // Render the verified layout once. Until the marker matches, only the
  // existing status popover is active. No app imports, storage or provider.
  shell.replaceWith(shell.content);
  lockShell();
  if (PINHIVE_WALLET_VIEWER) paintGuestViewer();
  bindStatusPopover(id => document.getElementById(id));
  await requireCurrent();
  await mount();
}

async function mount() {
  if (!allowed() || paused) throw Error();
  document.body.inert = true;
  thaw();
  restoreViewer?.();
  restoreViewer = undefined;
  await import("../js/script.js");
  if (!allowed() || document.documentElement.dataset.localPinInterface !== "guest" ||
      document.getElementById("app-version")?.textContent !== "v" + PINHIVE_VERSION) throw Error();
  initialized = true;
  document.body.inert = false;
}

function resume() {
  if (stopped || document.hidden) return;
  if (paused) return schedule(true);
  if (!initialized || document.documentElement.dataset.releaseChecking) return;
  document.documentElement.dataset.releaseChecking = "true";
  freezeSensitive();
  void requireCurrent().then(() => {
    if (!stopped && !paused) thaw();
  }, () => { /* requireCurrent already revoked access. */ }).finally(() => {
    delete document.documentElement.dataset.releaseChecking;
  });
}

if (self === top) {
  navigator.serviceWorker?.addEventListener("controllerchange", stop);
  addEventListener("pageshow", event => { if (event.persisted) resume(); });
  document.addEventListener("visibilitychange", resume);
  addEventListener("online", () => { if (paused) resume(); });
  addEventListener("offline", () => {
    if (stopped || (!initialized && !activeCheck && !paused)) return;
    generation++;
    pause();
  });

  void start().catch(stop);
}
