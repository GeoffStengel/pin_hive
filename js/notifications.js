/* START: Accessible, deduplicated notification rail */
const visible = new Map();
const labels = { success: "Success", error: "Error", warning: "Warning", info: "Info" };

export function dismissNotification(key) {
  visible.get(key)?.close();
}

export function notify(message, { type = "info", key = message, pending = false, announce = true } = {}) {
  const stack = document.getElementById("toast-stack");
  if (!stack || !message) return () => {};
  const existing = visible.get(key);
  if (existing?.message === message && existing.type === type && existing.pending === pending) return existing.close;
  existing?.close();
  const duplicate = [...visible.values()].find((toast) => toast.message === message && toast.type === type && toast.pending === pending);
  if (duplicate) return duplicate.close;
  if (visible.size >= 3) {
    const oldest = [...visible.values()].find((toast) => !toast.pending) ?? visible.values().next().value;
    oldest.close();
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
  };
  const duration = type === "success" ? 4600 : type === "info" ? 5000 : type === "warning" ? 9000 : 0;
  let timer;
  function schedule() {
    clearTimeout(timer);
    if (duration && !pending) timer = setTimeout(close, duration);
  }
  dismiss.addEventListener("click", close);
  toast.addEventListener("focusin", () => clearTimeout(timer));
  toast.addEventListener("focusout", schedule);
  toast.append(text, dismiss);
  visible.set(key, { message, type, pending, close });
  stack.append(toast);
  if (announce) {
    const region = document.getElementById(type === "error" ? "toast-alert" : "toast-status");
    // Replace the live region's text node so the same message can be announced after dismissal.
    region?.replaceChildren(text.textContent);
  }
  schedule();
  return close;
}
/* END: Accessible, deduplicated notification rail */
