import { element, action, copyText, saveViewerBytes } from "./ui.js";
import { inspectViewerBytes, viewerLimit, viewerTarget } from "./viewer-archive.js";
import { raster, staticDocument } from "./viewer-static.js";

/* START: Verified static CID viewer */
function readFile(file, signal) {
  signal.throwIfAborted();
  if (!file || file.size > viewerLimit) throw Error("Size limit");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    signal.addEventListener("abort", abort, { once: true });
    reader.onloadend = () => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted || reader.result?.byteLength !== file.size) reject(Error("Read stopped"));
      else resolve(new Uint8Array(reader.result));
    };
    reader.readAsArrayBuffer(file);
  });
}

// Bitmap decoders cannot be interrupted in every browser. Admit only one
// decode, even when the user closes a panel before the promise settles.
// Keep one foreground waiter at most. Cancelled waits detach even if the
// browser never settles the old decode. A thumbnail never queues behind one.
let decoding = false, resumeDecode;
function waitForDecoder(signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    if (resumeDecode) return reject(Error("Image decoder busy"));
    const cancel = () => {
      resumeDecode = undefined;
      reject(signal.reason);
    };
    signal.addEventListener("abort", cancel, { once: true });
    resumeDecode = () => {
      signal.removeEventListener("abort", cancel);
      resumeDecode = undefined;
      resolve();
    };
  });
}

function viewerSize(bytes, exact = false) {
  const full = bytes.toLocaleString() + (bytes === 1 ? " byte" : " bytes");
  if (bytes < 1024) return exact ? full : bytes + " B";
  const unit = bytes < 1048576 ? 1024 : 1048576;
  const short = (bytes / unit).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
    (unit === 1024 ? " KiB" : " MiB");
  return exact ? short + " (" + full + ")" : short;
}

async function renderFile(entry, source, signal, thumbnail = false) {
  signal.throwIfAborted();
  const data = entry.read();
  try {
    const image = raster(data);
    if (image) {
      if (decoding && !thumbnail) await waitForDecoder(signal);
      signal.throwIfAborted();
      if (decoding) throw Error("Image decoder busy");
      let bitmap;
      decoding = true;
      try {
        bitmap = await createImageBitmap(new Blob(image.parts ?? [data], { type: image.type }));
        signal.throwIfAborted();
        if (bitmap.width !== image.width || bitmap.height !== image.height) throw Error("Image mismatch");
        const canvas = element("canvas");
        const scale = thumbnail ? Math.min(1, 96 / Math.max(image.width, image.height)) : 1;
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", entry.name === "/" ? "Verified raster image" : entry.name);
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return { view: canvas, kind: "Image", note: image.width + " × " + image.height + " · " + image.type };
      } finally {
        bitmap?.close();
        decoding = false;
        resumeDecode?.();
      }
    }
    if (thumbnail) return null;
    if (data.length > 262144) throw Error("Text limit");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw Error("Binary content");
    const html = /^\s*<(?:!doctype\s+html|html|head|title|style|body|main|article|section|h[1-6]|div|p|script)\b/i.test(text);
    if (!source && html) {
      const result = staticDocument(text);
      if (result) {
        const frame = element("iframe");
        frame.title = "Isolated static preview";
        frame.setAttribute("sandbox", "");
        frame.referrerPolicy = "no-referrer";
        frame.srcdoc = result.html;
        return { view: frame, kind: "Static HTML", toggle: true, note: (result.active ?
          "This site may require JavaScript. View source if content is missing. " : "") +
          "Static preview only. Scripts, links, forms and external resources are disabled." };
      }
    }
    const view = element("pre", text);
    view.tabIndex = 0;
    return { view, kind: html ? "HTML source" : "Text", toggle: html && Boolean(source), note: html ?
      "Source only. JavaScript is disabled." : "Plain text · UTF-8" };
  } finally { data.fill(0); }
}

function navButton(label, icon, handle) {
  const button = action(icon, handle);
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}

function viewerGuide({ mount, disclosure, trigger, access, walletState, requestAccess, openConnection }) {
  const card = mount.querySelector(".preview-empty");
  const icon = card.querySelector(".preview-empty-icon");
  const localPreview = document.documentElement.dataset.localPinInterface === "terminal" ? {
    path: icon.querySelector("path").getAttribute("d"),
    title: card.querySelector("strong").textContent,
    note: card.querySelector(".muted-note").textContent
  } : null;
  const heading = element("h3");
  heading.setAttribute("aria-live", "polite");
  const note = element("p", "", "muted-note");
  note.id = "viewer-guide-note";
  note.setAttribute("role", "status");
  const next = action("", async event => {
    if (!event.isTrusted) return;
    if (card.dataset.step === "node") {
      if (access.current()) openConnection();
    } else {
      await requestAccess(event);
      // The access button disappears on success. Move focus without starting an inspection.
      if (access.current() && document.activeElement === document.body && disclosure.open) {
        const target = retrieve && !slot.hidden && !retrieve.hidden && !retrieve.disabled ? retrieve : trigger;
        target.focus({ preventScroll: true });
      }
    }
  });
  next.className = "button button-primary";
  next.setAttribute("aria-describedby", note.id);
  const badge = element("span", "Content not retrieved", "viewer-progress");
  disclosure.querySelector("summary").append(badge);
  card.classList.add("viewer-guide");
  card.replaceChildren(icon, heading, note, next);
  // Move the original capability-gated control, retaining its trusted click handler.
  const retrieve = disclosure.querySelector('[data-connect-action="viewer"]');
  const node = retrieve && document.getElementById("companion-indicator");
  const slot = element("span");
  if (retrieve) {
    retrieve.textContent = "Retrieve Content";
    retrieve.className = next.className;
    slot.append(retrieve);
    card.append(slot);
    const changes = new MutationObserver(() => refresh());
    changes.observe(retrieve, { attributeFilter: ["hidden", "disabled"] });
    if (node) changes.observe(node, { attributeFilter: ["data-connected"] });
  }
  function show(step, path, title, text, label) {
    card.dataset.step = step;
    icon.querySelector("path").setAttribute("d", path);
    if (heading.textContent !== title) heading.textContent = title;
    note.textContent = text;
    next.hidden = !label;
    next.textContent = label || "";
    slot.hidden = step !== "ready";
  }
  function refresh() {
    const verified = access.current();
    // The paired text preview reports its own availability inside the viewer.
    if (localPreview) badge.hidden = Boolean(verified);
    const { status, connection, message, label, disabled } = walletState();
    next.disabled = disabled;
    const wallet = "M20 8H5a2 2 0 0 1 0-4h12v4M3 6v12a2 2 0 0 0 2 2h15V8m0 4h-5v4h5";
    if (verified) {
      if (localPreview) {
        show("node", localPreview.path, localPreview.title, localPreview.note);
      } else if (retrieve && !retrieve.hidden && !retrieve.disabled) {
        show("ready", "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5", "Ready to explore",
          "Node connected. Approve retrieval in Connect to verify the content. Viewing does not pin it.");
      } else {
        const linked = node?.dataset.connected === "true";
        show("node", "M9 7H7a5 5 0 0 0 0 10h2m6 0h2a5 5 0 0 0 0-10h-2M7 12h10",
          !retrieve ? "Offline inspection available" : linked ? "Retrieval unavailable" : "Connect your node",
          !retrieve ? "Choose a local archive or block below. This public page cannot retrieve content or verify a pin on your node." :
            linked ? "Node detected. This session does not currently offer network retrieval." :
            "Live retrieval needs an approved Connect session. You can inspect an offline archive here without a node.",
          retrieve && !linked ? "Connect My Node" : undefined);
      }
    } else {
      const blocked = ["ineligible", "checkFailed", "wrongNetwork"].includes(status);
      const connected = connection === "connected";
      show(blocked ? "balance" : connected ? "verify" : "wallet", wallet,
        blocked ? "MOOP Access required" : connected ? "Account detected" : "Connect wallet if needed",
        message, label);
    }
  }
  refresh();
  return { badge, refresh, next };
}

export function initializeViewer({ access, input, mount, disclosure, legacy, native, preparePreservation,
  walletState, requestAccess, openConnection }) {
  let session;
  const trigger = action("Inspect offline content", open);
  trigger.id = "inspect-offline-cid";
  trigger.setAttribute("aria-expanded", "false");
  const status = element("p", "", "muted-note");
  status.id = "offline-cid-status";
  trigger.setAttribute("aria-describedby", status.id);
  status.setAttribute("role", "status");
  mount.before(status);
  mount.after(trigger);

  function close(message = "", focus = false) {
    const old = session;
    session = undefined;
    if (old) {
      clearInterval(old.watch);
      old.controller.abort();
      if (old.panel.contains(status)) mount.before(status);
      old.panel.remove();
      guide.badge.hidden = false;
      guide.refresh();
    }
    trigger.hidden = false;
    trigger.setAttribute("aria-expanded", "false");
    status.textContent = message;
    if (focus) trigger.focus();
  }

  function open(remote) {
    if (typeof remote !== "string") remote = null;
    const ticket = access.require();
    if (!ticket) return;
    const target = input.value;
    let cid;
    try { ({ cid } = viewerTarget(target)); } catch {
      close(target.trim() ? "Check the CID and file path. This viewer supports SHA-256 raw blocks and UnixFS content." :
        "Enter a CID or IPFS link first.");
      input.focus();
      return;
    }
    close();
    mount.dispatchEvent(new Event("pinhive:reset-preview", { bubbles: true }));
    trigger.hidden = true;
    guide.badge.hidden = true;
    trigger.setAttribute("aria-expanded", "true");
    const panel = element("section", "", "content-viewer static-viewer");
    const heading = element("div", "", "preview-heading");
    const exit = action("Close viewer", () => close(session?.busy ? "Inspection cancelled. No content was pinned." : "", true));
    const origin = remote === "cache" ? "Connect · Local cache" :
      remote === "viewer" ? "Connect · Retrieval" : "Offline CID viewer";
    heading.append(element("h3", origin), exit);
    const body = element("div");
    panel.append(heading, body);
    mount.append(panel);
    const controller = new AbortController();
    const current = { panel, controller, watch: setInterval(() => {
      if (access.current() !== ticket || input.value !== target || panel.closest("[hidden]")) close();
    }, 250) };
    session = current;
    const format = element("select");
    format.setAttribute("aria-label", "Content format");
    format.append(new Option("IPFS archive (.car)", "car"), new Option("Single IPFS block", "block"));
    const file = element("input");
    file.type = "file";
    file.setAttribute("aria-label", "Choose offline content");
    const controls = element("div", "", "viewer-import");
    const kind = element("label", "Content format");
    const picker = element("label", "Choose offline content");
    kind.append(format);
    picker.append(file);
    controls.append(kind, picker);
    body.append(element("p", "Choose a local CARv1 archive (up to 8 MiB) or the exact IPFS block (up to 2 MiB). " +
      "PinHive checks the CID in memory. No upload, gateway lookup or pin.", "muted-note"), controls);
    format.focus();
    let archive, thumbnails, cursor = -1, grid = false, detailsOpen = false;
    const history = [];
    async function display(path, source = false, selected, position = null) {
      if (session !== current || current.busy) return;
      thumbnails?.abort();
      current.busy = true;
      body.setAttribute("aria-busy", "true");
      exit.textContent = "Cancel inspection";
      let failure = "Access could not be confirmed. Check MOOP Access and try again.";
      const duration = remote && !archive ? 75000 : 10000;
      const deadline = performance.now() + duration;
      const timer = setTimeout(() => {
        if (session === current) close("Inspection timed out. Choose a smaller file.", true);
      }, duration);
      const signal = controller.signal;
      function check() {
        signal.throwIfAborted();
        access.assert(ticket);
        if (input.value !== target || session !== current || !disclosure.open || performance.now() >= deadline ||
            !panel.isConnected || panel.closest("[hidden]")) throw Error("Stale");
      }
      try {
        check();
        body.replaceChildren();
        if (remote === "viewer" && !archive) {
          const waiting = element("div", "", "viewer-guide");
          const icon = mount.querySelector(".preview-empty-icon").cloneNode(true);
          exit.textContent = "Cancel";
          heading.hidden = true;
          waiting.append(icon, element("h3", "Retrieving content"), status, exit);
          body.append(waiting);
        }
        status.textContent = "Checking MOOP Access…";
        exit.focus();
        await access.recheck(ticket);
        check();
        if (selected || (remote && !archive)) {
          const single = !remote && format.value === "block";
          if (selected && selected.size > (single ? viewerLimit / 4 : viewerLimit)) {
            close(single ? "Block exceeds 2 MiB. Choose a smaller block." : "Archive exceeds 8 MiB. Choose a smaller export.", true);
            return;
          }
          status.textContent = remote ? "Check your wallet, then review the request in Connect…" : "Reading the selected file…";
          failure = remote === "cache" ? "Content unavailable in the local check. Check node access and cached blocks. No network retrieval was requested." :
            remote ? "Content unavailable. Check Connect, MOOP Access and your retrieval allowance. The archive limit is 8 MiB." :
            "File unavailable. Select the local file again.";
          const data = remote ? await native.read(remote, cid, ticket, signal) :
            await readFile(selected, signal);
          try {
            check();
            status.textContent = "Verifying the root CID and linked blocks…";
            failure = "Cannot verify this content. Check the CID and path. Use a complete single-root CARv1 up to 8 MiB with supported blocks up to 2 MiB, or the exact raw block.";
            archive = await inspectViewerBytes(target, data, signal, remote ? "car" : format.value);
            path = archive.path;
          } finally { data.fill(0); }
        }
        check();
        status.textContent = "Preparing the verified preview…";
        failure = "Preview stopped. Check MOOP Access and try again.";
        const entry = path.at(-1);
        const folder = Boolean(entry.children);
        const content = element("div", "", "viewer-content");
        const layout = element("div", "", "viewer-layout");
        const toolbar = element("div", "", "viewer-toolbar");
        const navigation = element("div", "", "viewer-nav");
        const options = element("div", "", "viewer-options");
        const feedback = element("p", "", "muted-note viewer-message");
        feedback.setAttribute("role", "status");
        const crumbs = element("nav", "", "viewer-crumbs");
        crumbs.setAttribute("aria-label", "Content path");
        const label = element("h4", path.length === 1 ? "Root" : "/" + path.slice(1).map(item => item.name).join("/"), "sr-only");
        label.tabIndex = -1;
        const currentView = () => session === current && !current.busy && layout.isConnected &&
          !signal.aborted && disclosure.open && !panel.closest("[hidden]") && input.value === target &&
          access.current() === ticket;
        const visit = next => void display(next);
        const index = position ?? cursor + 1;
        const back = navButton("Back", "←", () => void display(history[cursor - 1], false, null, cursor - 1));
        const forward = navButton("Forward", "→", () => void display(history[cursor + 1], false, null, cursor + 1));
        const up = navButton("Up one level", "↑", () => visit(path.slice(0, -1)));
        back.disabled = index <= 0;
        forward.disabled = position === null || index >= history.length - 1;
        up.disabled = path.length === 1;
        navigation.append(back, forward, up);
        path.forEach((item, depth) => {
          const name = depth ? item.name : item.children ? "Root folder" : "Root file";
          const node = depth === path.length - 1 ? element("strong", name) :
            action(name, () => visit(path.slice(0, depth + 1)));
          node.dir = "auto";
          if (depth === path.length - 1) node.setAttribute("aria-current", "location");
          if (depth) {
            const separator = element("span", "›");
            separator.setAttribute("aria-hidden", "true");
            crumbs.append(separator);
          }
          crumbs.append(node);
        });
        navigation.append(crumbs);
        let kind = "Folder";
        const entries = [];
        if (folder) {
          content.classList.add("static-directory");
          const home = entry.children.find(child => child.name === "index.html" && !child.children);
          if (home) options.append(action("Preview index.html", () => visit([...path, home])));
          const list = action("List", () => arrange(false));
          const tiles = action("Grid", () => arrange(true));
          function arrange(useGrid) {
            grid = useGrid;
            content.classList.toggle("viewer-grid", grid);
            list.setAttribute("aria-pressed", String(!grid));
            tiles.setAttribute("aria-pressed", String(grid));
          }
          arrange(grid);
          options.append(list, tiles);
          if (!entry.children.length) content.append(element("p", "Empty directory. There are no files or folders here.", "muted-note"));
          for (const child of entry.children) {
            const button = action("", () => visit([...path, child]));
            const name = (child.children ? "Folder · " : "File · ") + child.name;
            const fileName = element("span", name, "viewer-name");
            const icon = element("span", "", child.children ? "viewer-folder" : "viewer-file");
            const size = element("span", viewerSize(child.length), "viewer-bytes");
            size.title = viewerSize(child.length, true);
            button.setAttribute("aria-description", size.title);
            icon.setAttribute("aria-hidden", "true");
            fileName.dir = "auto";
            button.setAttribute("aria-label", name);
            button.append(icon, fileName, size);
            content.append(button);
            if (!child.children) entries.push({ child, icon });
          }
          if (entries.length) {
            const thumbs = action("Thumbnails", async event => {
              if (!event.isTrusted || !currentView() || thumbs.disabled) return;
              thumbs.disabled = true;
              feedback.textContent = "Preparing thumbnails… You can open a file at any time.";
              thumbnails = new AbortController();
              const batch = AbortSignal.any([signal, thumbnails.signal, AbortSignal.timeout(10000)]);
              let count = 0, budget = viewerLimit / 4;
              const stopAt = performance.now() + 10000;
              // No child lookup or parallel decoding. Only inspect this verified directory.
              for (const { child, icon } of entries.slice(0, 12)) {
                if (batch.aborted || !currentView() || count === 6 || performance.now() >= stopAt) break;
                if (child.length > budget) continue;
                budget -= child.length;
                try {
                  const result = await renderFile(child, false, batch, true);
                  if (result && currentView() && performance.now() < stopAt) {
                    result.view.setAttribute("aria-hidden", "true");
                    icon.replaceWith(result.view);
                    count++;
                  }
                } catch { /* Unsupported or unavailable image. Keep the file icon. */ }
              }
              if (currentView()) feedback.textContent = count + " thumbnails shown. Up to six supported images from the first 12 files, within 2 MiB.";
            });
            options.append(thumbs);
          }
        } else {
          kind = "File";
          try {
            const rendered = await renderFile(entry, source, signal);
            check();
            kind = rendered.kind;
            if (rendered.toggle) {
              const preview = navButton("Static preview", "Preview", () => void display(path, false, null, cursor));
              const code = navButton("View source", "Source", () => void display(path, true, null, cursor));
              preview.disabled = !source;
              code.disabled = source;
              preview.setAttribute("aria-pressed", String(!source));
              code.setAttribute("aria-pressed", String(source));
              options.append(preview, code);
            }
            content.append(element("p", rendered.note, "muted-note"), rendered.view);
          } catch {
            check();
            content.append(element("p", "Verified file. Preview unavailable for this type or size. Supported previews include UTF-8 text up to 256 KiB, static HTML, PNG and baseline JPEG. Files over 2 MiB show details only.", "muted-note"));
          }
        }
        const provenance = remote === "cache" ? "Read from the node cache." :
          remote === "viewer" ? "Retrieved through Connect and checked against the node cache." :
          folder ? "Directory verified in memory." : "File verified in memory.";
        const details = element("details", "", "viewer-details");
        const info = action("Info", () => {
          details.open = !details.open;
          if (details.open) summary.focus();
        });
        const summary = element("summary", "Details");
        details.id = "viewer-details";
        info.setAttribute("aria-controls", details.id);
        details.open = detailsOpen;
        info.setAttribute("aria-expanded", String(detailsOpen));
        details.addEventListener("toggle", () => {
          if (!details.isConnected) return;
          detailsOpen = details.open;
          info.setAttribute("aria-expanded", String(details.open));
          if (!details.open && !details.getClientRects().length &&
              (document.activeElement === summary || document.activeElement === document.body)) info.focus();
        });
        const copy = action("Copy CID", async event => {
          if (!event.isTrusted || !currentView()) return;
          const copied = await copyText(entry.cid, "CID", copy);
          if (currentView()) short.textContent = copied ? abbreviated : entry.cid;
        });
        const abbreviated = entry.cid.slice(0, 10) + "…" + entry.cid.slice(-8);
        const short = element("code", abbreviated);
        short.dir = "ltr";
        const identity = element("div", "", "viewer-identity");
        identity.append(short, copy);
        const facts = element("dl", "", "viewer-facts");
        for (const [key,value] of [["Type",kind],[folder ? "File bytes in tree" : "Size",viewerSize(entry.length, true)],
          ["Integrity","CID verified"],["Preservation","Unverified"]]) {
          const fact = element("div");
          fact.append(element("dt", key), element("dd", value));
          facts.append(fact);
        }
        details.append(summary, identity, facts, element("p", provenance + " Pin status unverified. " +
          "A matching CID confirms integrity. Preservation requires a separate recursive pin check.", "muted-note"));
        navigation.append(info);
        const actions = element("div", "", "viewer-options viewer-actions");
        const preserve = action("Preserve", async event => {
          if (!event.isTrusted || !currentView()) return;
          preserve.disabled = true;
          try { await access.recheck(ticket); }
          catch {
            if (currentView()) feedback.textContent = "Check MOOP Access before selecting a CID.";
            return;
          } finally { preserve.disabled = false; }
          if (!currentView()) return;
          close();
          preparePreservation(entry.cid);
        });
        preserve.title = folder ? "Select this folder CID for recursive preservation review" : "Select this file CID for preservation review";
        actions.append(preserve);
        if (!folder && entry.length <= viewerLimit / 4) {
          const save = action("Save file", async event => {
            if (!event.isTrusted || !currentView() || save.disabled) return;
            save.disabled = true;
            try {
              await access.recheck(ticket);
              if (!currentView()) return;
              const bytes = entry.read();
              try { saveViewerBytes(bytes, entry.cid); }
              finally { bytes.fill(0); }
              feedback.textContent = "Download requested. The original .bin file is untrusted. Check it before opening.";
            } catch {
              if (currentView()) feedback.textContent = "Could not save. Check MOOP Access and try again.";
            } finally { save.disabled = false; }
          });
          save.id = "viewer-save";
          save.title = "Save the original untrusted bytes as a .bin file";
          actions.append(save);
          details.append(element("p", "Save file keeps the original bytes as .bin. Verification does not mean a file is safe to open.", "muted-note"));
        }
        toolbar.append(options, actions);
        layout.append(content, details);
        check();
        await access.recheck(ticket);
        check();
        if (position === null) {
          history.splice(cursor + 1);
          history.push(path);
          if (history.length > 32) history.shift();
          cursor = history.length - 1;
        } else cursor = position;
        status.textContent = "";
        heading.hidden = false;
        heading.append(exit);
        mount.before(status);
        body.replaceChildren(label, navigation, toolbar, feedback, layout);
        body.setAttribute("aria-busy", "false");
        exit.textContent = "Close viewer";
        label.focus();
      } catch {
        if (session === current) close(failure, true);
      } finally {
        clearTimeout(timer);
        current.busy = false;
      }
    }
    if (remote) {
      current.native = true;
      void display(null);
      return;
    }
    file.addEventListener("change", () => {
      const selected = file.files[0];
      file.value = "";
      if (selected) void display(null, false, selected);
    });
  }
  native?.viewer(trigger, open, () => { if (session?.native) close("Connect access ended."); });
  const guide = viewerGuide({ mount, disclosure, trigger, access, walletState, requestAccess, openConnection });
  input.addEventListener("input", () => close());
  legacy.addEventListener("click", () => close());
  window.addEventListener("pagehide", () => close());
  document.addEventListener("pinhive:access-change", () => close());
  document.addEventListener("pinhive:reset-preview", event => {
    if (session && event.target.contains(session.panel)) close();
  });
  document.addEventListener("keydown", event => {
    if (session && event.key === "Escape") close(session.busy ? "Inspection cancelled." : "", true);
  });
  disclosure.addEventListener("toggle", () => { if (!disclosure.open) close(); });

  // Inspect CID never selects a remote operation or initiates a wallet prompt.
  function guideInspection() {
    try { viewerTarget(input.value); }
    catch { return "This viewer requires a supported SHA-256 block or UnixFS path."; }
    const cache = disclosure.querySelector('[data-connect-action="cache"]:enabled:not([hidden])');
    const retrieve = disclosure.querySelector('[data-connect-action="viewer"]:enabled:not([hidden])');
    if (!access.current()) {
      guide.next.focus();
      return "";
    }
    if (cache || retrieve) {
      (cache ?? retrieve).focus();
      return cache ? "Inspect cached content checks your node locally." : "";
    }
    open();
    return "Choose a local archive or block below. For node access, use the tab approved in Connect. Live retrieval is unavailable here.";
  }
  guideInspection.refresh = guide.refresh;
  return guideInspection;
}
/* END: Verified static CID viewer */
