// Static Pages entry only. No static app imports. The review builder binds the
// release constants and folds the deferred module graph into this SRI resource.
const revision = PINHIVE_REVISION;
const root = "https://pinhive.xyz/";
const marker = root + "pinhive-current.txt";
let stopped = false;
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

function stop() {
  if (stopped) return;
  stopped = true;
  session.abort();
  const notice = document.createElement("p");
  notice.setAttribute("role", "alert");
  notice.textContent = "PinHive could not confirm this version. Close this tab and reopen pinhive.xyz. Do not sign anything here.";
  document.body.replaceChildren(notice);
  document.body.inert = false;
  document.body.removeAttribute("aria-busy");
}

async function checkRevision() {
  if (!allowed()) throw Error("Open PinHive in its own secure tab.");
  const url = marker + "?check=" + crypto.randomUUID();
  const response = await fetch(url, {
    mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store",
    referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000), integrity: PINHIVE_MARKER_SRI
  });
  if (!allowed() || response.status !== 200 || response.redirected || response.url !== url ||
      !/^text\/plain(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(response.headers.get("content-type") ?? "") ||
      await response.text() !== revision + "\n") throw Error("Release changed.");
}

// Check again before wallet prompts and on return. No positive result is cached.
export async function requireCurrent() {
  try {
    if (!allowed()) throw Error();
    activeCheck ??= checkRevision().finally(() => { activeCheck = undefined; });
    await activeCheck;
    if (!allowed()) throw Error();
  } catch {
    stop();
    throw Error("PinHive version unavailable.");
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
  document.body.inert = false;
  const resume = () => {
    if (stopped || document.hidden) return;
    document.body.setAttribute("aria-busy", "true");
    document.body.inert = true;
    void requireCurrent().then(() => {
      if (!allowed()) return stop();
      document.body.removeAttribute("aria-busy");
      document.body.inert = false;
    }, stop);
  };
  navigator.serviceWorker?.addEventListener("controllerchange", stop);
  addEventListener("pageshow", event => { if (event.persisted) resume(); });
  document.addEventListener("visibilitychange", resume);
}

if (self !== top) document.documentElement.replaceChildren();
else void start().catch(stop);
