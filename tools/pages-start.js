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
      try {
        while (true) {
          const { done, value } = await reader.read().catch(() => { throw unreachable; });
          if (done) break;
          if (value.some(byte => byte !== expected[offset++])) throw error;
        }
        if (offset === expected.length) throw unreachable;
      } finally { void reader.cancel().catch(() => {}); }
    } else void probe.body?.cancel().catch(() => {});
    if (probe.status === 429 || probe.status >= 500) throw unreachable;
    throw error;
  }
}

// An outage invalidates the grant, never the user's unsent form inputs.
// Only a separate successful SRI request may end a pause.
let paused = false;
let retryTimer;
let retries = 0;
let generation = 0;
const delays = [1000, 3000, 8000];
const frozen = new Set();
const suspension = new EventTarget();
export function onPause(callback) {
  suspension.addEventListener("pause", callback, { signal: lifetime });
}

function schedule() {
  if (stopped || !paused || retryTimer || retries >= delays.length || document.hidden) return;
  retryTimer = setTimeout(recover, delays[retries++]);
}

function pause() {
  if (!paused) {
    paused = true;
    document.documentElement.dataset.releasePaused = "true";
    document.body.inert = false;
    if (initialized) {
      for (const item of document.querySelectorAll(":popover-open")) item.hidePopover();
      for (const item of document.querySelectorAll("dialog[open]")) item.close();
      suspension.dispatchEvent(new Event("pause"));
      const icons = document.getElementById("status-icons");
      const site = document.getElementById("status-website");
      site.setAttribute("aria-label", "Website access · Version check unavailable. Actions paused. Do not sign.");
      site.querySelector(".connect-tip").textContent = site.getAttribute("aria-label");
      for (const button of icons.children) button.setAttribute("aria-disabled", "true");
      // Leave the status tooltips readable by keyboard, pointer and touch.
      for (let child = icons; child !== document.body; child = child.parentElement) {
        for (const item of child.parentElement.children) {
          if (item !== child && !item.inert) {
            item.inert = true;
            frozen.add(item);
          }
        }
      }
      document.body.removeAttribute("aria-busy");
    }
  }
  if (!initialized && retries >= delays.length && !document.querySelector('body > [role="alert"]')) {
    const notice = document.createElement("p");
    notice.setAttribute("role", "alert");
    notice.textContent = "PinHive could not reach the version check. Reconnect and reload pinhive.xyz. Do not sign anything here.";
    document.body.prepend(notice);
  }
  schedule();
}

function stop(reason) {
  if (stopped) return;
  if (reason === unreachable && allowed()) return pause();
  stopped = true;
  clearTimeout(retryTimer);
  session.abort();
  frozen.clear();
  delete document.documentElement.dataset.releasePaused;
  const brand = document.createElement("strong");
  brand.className = "brand-name";
  brand.textContent = "PinHive";
  const notice = document.createElement("p");
  notice.setAttribute("role", "alert");
  notice.textContent = "PinHive could not confirm this version. Close this tab and reopen pinhive.xyz. Do not sign anything here.";
  document.body.replaceChildren(brand, notice);
  document.body.inert = false;
  document.body.removeAttribute("aria-busy");
}

async function recover() {
  retryTimer = undefined;
  if (stopped || !paused || document.hidden || activeCheck) return;
  const attempt = generation;
  try {
    await verify();
    if (!allowed()) throw Error();
    if (generation !== attempt || document.hidden) return schedule();
    paused = false;
    retries = 0;
    delete document.documentElement.dataset.releasePaused;
    if (!initialized) return await mount();
    const site = document.getElementById("status-website");
    site.setAttribute("aria-label", "Website access · Disconnected");
    site.querySelector(".connect-tip").textContent = site.getAttribute("aria-label");
    for (const button of document.getElementById("status-icons").children) button.removeAttribute("aria-disabled");
    for (const item of frozen) item.inert = false;
    frozen.clear();
  } catch (error) { stop(error); }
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

async function start() {
  const shell = document.getElementById("pinhive-shell");
  if (!allowed() || !(shell instanceof HTMLTemplateElement) || shell.dataset.revision !== revision ||
      !shell.content.querySelector("#main-content") || !shell.content.querySelector("#cid-input")) throw Error();
  await requireCurrent();
  await mount();
}

async function mount() {
  const shell = document.getElementById("pinhive-shell");
  await loadStyles();
  if (!allowed()) throw Error();
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = root + revision + "/logo.png";
  document.head.append(icon);
  document.body.inert = true;
  document.body.replaceChildren(shell.content);
  await import("../js/script.js");
  if (!allowed() || document.documentElement.dataset.localPinInterface !== "guest" ||
      document.getElementById("app-version")?.textContent !== "v" + PINHIVE_VERSION) throw Error();
  initialized = true;
  document.body.inert = false;
}

function resume() {
  if (stopped || document.hidden) return;
  if (paused) {
    if (!retryTimer && !activeCheck) { retries = 0; schedule(); }
    return;
  }
  if (!initialized) return;
  document.body.setAttribute("aria-busy", "true");
  document.body.inert = true;
  void requireCurrent().then(() => {
    if (!allowed()) return stop();
    document.body.removeAttribute("aria-busy");
    document.body.inert = false;
  }, stop);
}

if (self !== top) document.documentElement.replaceChildren();
else {
  navigator.serviceWorker?.addEventListener("controllerchange", stop);
  addEventListener("pageshow", event => { if (event.persisted) resume(); });
  document.addEventListener("visibilitychange", resume);
  addEventListener("online", () => { if (paused) resume(); });
  addEventListener("offline", () => {
    if (!initialized || stopped) return;
    generation++;
    pause();
  });
  document.addEventListener("click", event => {
    if (!paused) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    event.target.closest(".connect-icon")?.focus();
  }, true);
  void start().catch(stop);
}
