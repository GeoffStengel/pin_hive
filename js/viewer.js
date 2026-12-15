import { element, action } from "./ui.js";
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
let decoding = false;
async function renderFile(entry, source, signal) {
  const data = entry.read();
  try {
    const image = raster(data);
    if (image) {
      if (decoding) throw Error("Image decoder busy");
      let bitmap;
      decoding = true;
      try {
        bitmap = await createImageBitmap(new Blob(image.parts ?? [data], { type: image.type }));
        signal.throwIfAborted();
        if (bitmap.width !== image.width || bitmap.height !== image.height) throw Error("Image mismatch");
        const canvas = element("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", entry.name === "/" ? "Verified raster image" : entry.name);
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        return { view: canvas, note: image.width + " × " + image.height + " · " + image.type };
      } finally {
        decoding = false;
        bitmap?.close();
      }
    }
    if (data.length > 262144) throw Error("Text limit");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw Error("Binary content");
    const html = /\.html?$/i.test(entry.name) || /^\s*<(?:!doctype\s+html|html|head|body|main|h1|div|p|script)\b/i.test(text);
    if (!source && html) {
      const result = staticDocument(text);
      if (result) {
        const frame = element("iframe");
        frame.title = "Isolated static preview";
        frame.setAttribute("sandbox", "");
        frame.referrerPolicy = "no-referrer";
        frame.srcdoc = result.html;
        return { view: frame, toggle: true, note: (result.active ?
          "This site may require JavaScript. View source if content is missing. " : "") +
          "Static preview only. Scripts, links, forms and external resources are disabled." };
      }
    }
    const view = element("pre", text);
    view.tabIndex = 0;
    return { view, toggle: html && Boolean(source), note: html ?
      "Source only. JavaScript is disabled." : "Plain text · UTF-8" };
  } finally { data.fill(0); }
}

export function initializeViewer({ access, input, mount, disclosure, legacy, native }) {
  let session;
  const trigger = action("Inspect offline content", open);
  trigger.id = "inspect-offline-cid";
  trigger.setAttribute("aria-expanded", "false");
  if (document.documentElement.dataset.localPinInterface === "guest") {
    mount.querySelector(".muted-note").textContent =
      "A CID identifies content on IPFS. Inspect CID checks the address for free. Offline file inspection and health checks require MOOP Verified.";
  }
  const status = element("p", "", "muted-note");
  status.id = "offline-cid-status";
  trigger.setAttribute("aria-describedby", status.id);
  status.setAttribute("role", "status");
  mount.before(trigger, status);

  function close(message = "", focus = false) {
    const old = session;
    session = undefined;
    if (old) {
      clearInterval(old.watch);
      old.controller.abort();
      old.panel.remove();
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
    let archive;
    async function display(path, source = false, selected) {
      if (session !== current || current.busy) return;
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
          failure = remote ? "Content unavailable. Check Connect and MOOP Access, then try again." :
            "File unavailable. Select the local file again.";
          const data = remote ? await native.read(remote, cid, ticket, signal) :
            await readFile(selected, signal);
          try {
            check();
            status.textContent = "Verifying the root CID and linked blocks…";
            failure = "Cannot verify this content. Check the CID, path and format. Use a complete single-root CARv1 or the exact raw block.";
            archive = await inspectViewerBytes(target, data, signal, remote ? "car" : format.value);
            path = archive.path;
          } finally { data.fill(0); }
        }
        check();
        status.textContent = "Preparing the verified preview…";
        failure = "Preview stopped. Check MOOP Access and try again.";
        const entry = path.at(-1);
        const nav = element("div", "", "request-actions");
        if (path.length > 1) nav.append(action("Up one level", () => void display(path.slice(0, -1))));
        if (path.length > 2) nav.append(action("Root folder", () => void display(path.slice(0, 1))));
        const label = element("h4", path.length === 1 ? "Root" : "/" + path.slice(1).map(item => item.name).join("/"));
        label.tabIndex = -1;
        const details = element("p", entry.cid + " · " + entry.length.toLocaleString() + " bytes", "muted-note");
        details.dir = "ltr";
        const content = element("div");
        if (entry.children) {
          content.className = "static-directory";
          const home = entry.children.find(child => child.name === "index.html" && !child.children);
          if (home) nav.append(action("Preview index.html", () => void display([...path, home])));
          if (!entry.children.length) content.append(element("p", "Empty directory"));
          for (const child of entry.children) {
            const button = action((child.children ? "Folder · " : "File · ") + child.name,
              () => void display([...path, child]));
            button.dir = "auto";
            content.append(button);
          }
        } else {
          try {
            const { view, toggle, note } = await renderFile(entry, source, signal);
            check();
            if (toggle) nav.append(action(source ? "Static preview" : "View source", () => void display(path, !source)));
            content.append(element("p", note, "muted-note"), view);
          } catch {
            check();
            content.append(element("p", "Verified file. Preview unavailable for this type or size. Try UTF-8 text up to 256 KiB, a static HTML file, PNG or baseline JPEG. Files over 2 MiB show details only.", "muted-note"));
          }
        }
        check();
        await access.recheck(ticket);
        check();
        status.textContent = "";
        const provenance = remote === "cache" ? "Read from the node cache." :
          remote === "viewer" ? "Retrieved through Connect and checked against the node cache." :
          "File verified in memory.";
        const evidence = element("p", provenance + " Pin status unverified.", "muted-note");
        body.replaceChildren(label, details, evidence, nav, content);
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
}
/* END: Verified static CID viewer */
