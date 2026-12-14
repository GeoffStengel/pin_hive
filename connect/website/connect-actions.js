// Embedded site only. No bridge URL, bearer credential, launch ticket or
// page key is exported. Status installs a sender only after signed approval.
let channel, repaint;
export function attachOperations(capabilities, send) {
  channel = send ? { capabilities: new Set(capabilities), send } : undefined;
  repaint?.();
}

export async function requestOperation(send, wallet, access, command, ticket, signal) {
  if (!ticket) return send(command, signal);
  access.assert(ticket);
  const { message } = await send({ action: "challenge", address: ticket.address }, signal);
  access.assert(ticket);
  const signature = await wallet.signHostChallenge(message, ticket, signal);
  signal.throwIfAborted();
  access.assert(ticket);
  const result = await send({ ...command, signature }, signal);
  signal.throwIfAborted();
  access.assert(ticket);
  return result;
}

export function decodedArchive(result, cid) {
  if (result.cid !== cid || typeof result.car !== "string" || !result.car.length ||
      result.car.length > 11184812 || result.car.length % 4) throw Error("Invalid archive");
  const binary = atob(result.car);
  if (binary.length > 8388608 || btoa(binary) !== result.car) throw Error("Invalid archive");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function connectActions({ wallet, access, volunteer, cidInput, parseCidInput, formatStorageSize }) {
  let pending, closeViewer, monitoring, interval;
  const note = document.createElement("p");
  note.className = "muted-note";
  note.setAttribute("role", "status");
  note.hidden = true;
  const available = name => channel?.capabilities.has(name);
  function reset() {
    pending?.abort();
    clearInterval(interval);
    monitoring = null;
    closeViewer?.();
    note.textContent = "";
    note.hidden = true;
  }
  repaint = () => {
    if (!channel) reset();
    tools.hidden = !available("traffic") && !available("monitor") && !monitoring;
    for (const hint of document.querySelectorAll("[data-connect-hint]")) {
      const key = hint.dataset.connectHint;
      hint.textContent = available(key) ? hint.dataset.approved : hint.dataset.fallback;
    }
    for (const control of document.querySelectorAll("[data-connect-action]")) {
      const key = control.dataset.connectAction;
      if (key === "cancel") continue;
      control.hidden = key === "stop" ? !monitoring : !available(key) || !!monitoring;
    }
  };
  const control = (name, label, perform) => {
    const button = document.createElement("button");
    button.className = "button button-outline button-small";
    button.type = "button";
    button.textContent = label;
    button.hidden = !available(name) || !!monitoring;
    button.dataset.connectAction = name;
    button.addEventListener("click", event => {
      if (event.isTrusted && !button.hidden) perform(button);
    });
    return button;
  };
  async function operate(command, ticket, signal) {
    if (!available(command.action) || pending || monitoring) throw Error("Busy");
    signal.throwIfAborted();
    if (ticket) access.assert(ticket);
    const operation = pending = new AbortController();
    const combined = AbortSignal.any([operation.signal, signal, AbortSignal.timeout(74000)]);
    try { return await requestOperation(channel.send, wallet, access, command, ticket, combined); }
    finally { if (pending === operation) pending = null; }
  }
  const tell = (target, text) => { target.hidden = false; target.textContent = text; };
  const usage = view => {
    const count = view.combined == null ? "awaiting measurements" : formatStorageSize(view.combined);
    const billing = view.billingBytes == null ? "" : " Billing period · " + formatStorageSize(view.billingBytes) + ".";
    const alert = view.threshold ? " Reached " + view.threshold + "% of the advisory allowance." : "";
    tell(note, "Monitoring this session · Last hour · " + count + "." + billing + alert +
      " Partial observations are estimates. No throttling.");
  };
  async function stop() {
    const send = channel?.send;
    reset();
    repaint();
    try { await send?.({ action: "stop" }, AbortSignal.timeout(5000)); }
    catch { /* A lost control response ends the signed session. */ }
  }
  document.addEventListener("pinhive:access-change", () => {
    if (!access.current() || (monitoring && monitoring !== access.current())) {
      if (monitoring) void stop();
      else reset();
    }
  });
  const group = (parent, action, label, prepare, protectedAction, target = note) => {
    const button = control(action, label, async () => {
      if (pending || monitoring) return;
      const ticket = protectedAction ? access.require() : null;
      if (protectedAction && !ticket) return;
      const cancel = new AbortController();
      const interrupt = () => cancel.abort();
      const sensitive = action === "personal" || action === "contribute";
      const stopButton = control("cancel", "Cancel", interrupt);
      stopButton.hidden = false;
      button.after(stopButton);
      button.disabled = true;
      if (action === "personal" || action === "verify") cidInput.addEventListener("input", interrupt);
      try {
        const command = await prepare();
        tell(target, "Review the operation in Connect. No automatic retry.");
        const result = await operate({ action, ...command }, ticket, cancel.signal);
        if (action === "monitor") {
          monitoring = ticket;
          usage(result);
          repaint();
          interval = setInterval(async () => {
            if (!monitoring) return;
            if (access.current() !== monitoring) return stop();
            try {
              const view = await channel.send({ action: "usage" }, AbortSignal.timeout(5000));
              if (monitoring === ticket) usage(view);
            } catch { await stop(); }
          }, 65000);
        } else if (action === "traffic") {
          tell(target, "Node totals · Received " + formatStorageSize(result.incoming) +
            " · Sent " + formatStorageSize(result.outgoing));
        } else if (result.status === "observed-only") {
          tell(target, "Recursive pin observed. A saved operation remains unresolved. No new credit or retry.");
        } else if (result.reconciliationRequired) {
          tell(target, "Unresolved operation. Check the local record before continuing. Do not retry.");
        } else if (result.status === "verified-publication") tell(target, "Signed publication verified on this node.");
        else if (result.status === "verified-recursive") tell(target, "Recursive pin and content verified on this node.");
        else tell(target, "No new pin confirmed. Check existing pins and prior records.");
      } catch {
        tell(target, sensitive ? "Pin unconfirmed. Check the record before trying again." :
          "Operation stopped or unavailable. Check the address and Connect access.");
      } finally {
        cidInput.removeEventListener("input", interrupt);
        stopButton.remove();
        button.disabled = false;
      }
    });
    parent.append(button);
  };
  const status = () => {
    const item = document.createElement("span");
    item.setAttribute("role", "status");
    item.hidden = true;
    return item;
  };
  volunteer.connectContribution = (parent, root, envelope) => {
    const message = status();
    const request = () => ({ root, volunteerRequest: JSON.stringify(envelope) });
    group(parent, "contribute", "Contribute with Connect", request, false, message);
    group(parent, "check-contribution", "Check contribution", request, false, message);
    parent.append(message);
  };
  volunteer.connectPublication = (parent, report, cid) => {
    const message = status();
    group(parent, "publication", "Verify with Connect", async () => ({
      text: report.text, cid: await cid(), feedId: report.feed.feedId }), false, message);
    parent.append(message);
  };
  const storage = document.getElementById("connect-trial-storage-readings");
  const tools = document.createElement("div");
  storage.after(tools);
  group(tools, "traffic", "Check traffic", () => ({}), true);
  group(tools, "monitor", "Monitor this session", () => ({}), true);
  tools.append(control("stop", "Stop monitoring", () => void stop()), note);
  return {
    viewer(trigger, open, close) {
      closeViewer = close;
      const actions = document.createElement("span");
      const message = status();
      const root = () => ({ root: parseCidInput(cidInput.value).cid });
      actions.append(control("cache", "Inspect cached content", () => open("cache")),
        control("viewer", "Retrieve and view", () => open("viewer")));
      group(actions, "personal", "Pin with Connect", root, true, message);
      group(actions, "verify", "Verify local pin", root, true, message);
      trigger.after(actions, message);
      repaint();
    },
    async read(action, root, ticket, signal) {
      return decodedArchive(await operate({ action, root }, ticket, signal), root);
    }
  };
}
