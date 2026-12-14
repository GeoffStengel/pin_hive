/* START: Accessible, deduplicated notification rail */
const visible = new Map();
const labels = { success: "Success", error: "Error", warning: "Warning", info: "Info" };
let positionObserver;

function positionWorkspaceNotifications(stack) {
  const workspace = document.getElementById("main-content");
  if (!positionObserver) {
    function position() {
      if (!stack.children.length) {
        stack.removeAttribute("data-positioned");
        return;
      }
      const area = workspace.getBoundingClientRect();
      const rail = stack.getBoundingClientRect();
      const focused = document.activeElement;
      const controls = [...workspace.querySelectorAll(
        "h1, .button-primary, .preview-controls, .preview-heading, [data-hive], [data-storage-view], input:not([type=hidden]), select, textarea"
      )];
      if (workspace.contains(focused) && focused.matches("button, a, summary")) controls.push(focused);
      const obstacles = controls.map((control) => control.getBoundingClientRect())
        .filter((box) => box.width && box.height && box.right > rail.left && box.left < rail.right &&
          box.bottom > area.top && box.top < area.bottom)
        .sort((a, b) => a.top - b.top);
      let top = area.top + 4;
      for (const box of obstacles) {
        if (top + rail.height + 4 <= box.top) break;
        if (top < box.bottom + 4) top = box.bottom + 4;
      }
      stack.style.setProperty("--toast-top", `${Math.ceil(top - area.top)}px`);
      // On a densely packed screen, the live announcement and persistent result remain available.
      stack.toggleAttribute("data-positioned", top + rail.height <= area.bottom - 4);
    }
    let pending;
    function schedule() {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = undefined;
        position();
      });
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(stack);
    resize.observe(workspace);
    workspace.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("focusin", schedule);
    positionObserver = { position, mutations: new MutationObserver(schedule) };
  }
  const { position, mutations } = positionObserver;
  if (stack.children.length) mutations.observe(workspace,
    { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open"] });
  else mutations.disconnect();
  position();
}

export function dismissNotification(key) {
  visible.get(key)?.close();
}

export function clearWorkspaceNotifications() {
  for (const item of visible.values()) {
    if (!item.important) item.close();
  }
}

function overlayRegion(scope) {
  let region = scope.querySelector(":scope > .notification-overlay");
  if (!region) {
    region = document.createElement("div");
    region.className = "notification-overlay";
    const stack = document.createElement("div");
    stack.className = "toast-stack";
    stack.setAttribute("aria-label", "Notifications");
    region.append(stack);
    for (const role of ["status", "alert"]) {
      const live = document.createElement("div");
      live.className = "sr-only";
      live.setAttribute("role", role);
      region.append(live);
    }
    scope.append(region);
  }
  return region;
}

export function notify(message, { type = "info", key = message, pending = false, announce = true, duration, overlay = false,
  anchor = document.activeElement, important = false } = {}) {
  const popup = overlay && anchor?.closest("dialog[open], [popover]:popover-open");
  const region = popup ? overlayRegion(popup) : document;
  const stack = popup ? region.querySelector(".toast-stack") : document.getElementById("toast-stack");
  if (!stack || !message) return () => {};
  const existing = visible.get(key);
  if (existing?.stack === stack && existing.message === message && existing.type === type && existing.pending === pending) return existing.close;
  existing?.close();
  const duplicate = [...visible.values()].find((toast) =>
    toast.stack === stack && toast.message === message && toast.type === type && toast.pending === pending);
  if (duplicate) return duplicate.close;
  if (visible.size >= 3) {
    const oldest = [...visible.values()].find((toast) => !toast.important && !toast.pending);
    if (oldest) oldest.close();
    else if (!important) return () => {};
  }

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  const text = document.createElement("span");
  text.textContent = `${labels[type] ?? labels.info}. ${message}`;
  if (pending) {
    const spinner = document.createElement("span");
    spinner.className = "loading-indicator";
    spinner.setAttribute("aria-hidden", "true");
    toast.append(spinner);
  }
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.textContent = "×";
  dismiss.setAttribute("aria-label", "Dismiss notification");
  const close = () => {
    if (visible.get(key)?.close !== close) return;
    clearTimeout(timer);
    toast.remove();
    visible.delete(key);
    if (!popup) positionWorkspaceNotifications(stack);
  };
  const timeout = important ? 0 : type === "success" ? Math.min(duration ?? 3000, 3000) :
    duration ?? (type === "info" ? 5000 : type === "warning" ? 9000 : 0);
  let timer;
  function schedule() {
    clearTimeout(timer);
    if (timeout && !pending) timer = setTimeout(close, timeout);
  }
  dismiss.addEventListener("click", close);
  toast.addEventListener("focusin", () => clearTimeout(timer));
  toast.addEventListener("focusout", schedule);
  toast.append(text, dismiss);
  visible.set(key, { message, type, pending, important, close, stack });
  stack.append(toast);
  if (!popup) {
    stack.scrollTop = Math.max(0, toast.offsetTop - 1);
    positionWorkspaceNotifications(stack);
  }
  if (announce) {
    const live = popup ? region.querySelector(type === "error" ? '[role="alert"]' : '[role="status"]') :
      document.getElementById(type === "error" ? "toast-alert" : "toast-status");
    // Replace the live region's text node so the same message can be announced after dismissal.
    if (popup && live) requestAnimationFrame(() => {
      if (toast.isConnected) live.replaceChildren(text.textContent);
    });
    else live?.replaceChildren(text.textContent);
  }
  schedule();
  return close;
}
/* END: Accessible, deduplicated notification rail */
