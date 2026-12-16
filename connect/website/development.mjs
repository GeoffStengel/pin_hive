import { readFile } from "node:fs/promises";
import { bridgePort, integratedOrigin, websiteOrigin } from "./bridge.mjs";
import sessionPolicy from "./session-policy.json" with { type: "json" };

export { integratedOrigin };
export const clientPath = "/connect-status.js";
const pinHiveScript = '<script src="js/script.js" type="module"></script>';
const personalPins = `<section class="request-import connect-node-view" aria-label="IPFS Desktop pins">
        <h2>My pinned content</h2>
        <p id="connect-trial-inventory-summary" class="record-note" role="status"></p>
        <div id="connect-trial-inventory-controls" class="connect-inventory-controls" hidden>
          <label>Find a CID <input id="connect-trial-inventory-search" type="search" placeholder="Search shared CIDs" maxlength="160" autocomplete="off" spellcheck="false"></label>
          <label>Pin type <select id="connect-trial-inventory-type">
            <option value="">All types</option><option value="recursive">Recursive</option><option value="direct">Direct</option>
          </select></label>
        </div>
        <p id="connect-trial-inventory-match" class="record-note" role="status" hidden></p>
        <div id="connect-trial-inventory"></div>
        <details id="connect-trial-count-guide" hidden><summary>Why can the counts differ?</summary>
          <p class="record-note">Two records can refer to the same content. Unique roots count that content once per type. Recursive pins include linked data. Direct pins cover one block.</p>
        </details>
        <button class="button button-outline button-small" type="button" data-connect-refresh hidden>Refresh readings</button>
      </section>`;
const storageActions = `<p id="connect-trial-storage-readings" class="record-note muted-note"></p>
          <button class="button button-outline button-small" type="button" data-connect-refresh hidden>Refresh readings</button>`;

function replaceOnce(text, before, after) {
  const parts = text.split(before);
  if (parts.length !== 2) throw Error("Unexpected PinHive Connect integration source");
  return parts.join(after);
}

export async function developmentClient() {
  const script = await readFile(new URL("./status.js.txt", import.meta.url), "utf8");
  const atOrigin = replaceOnce(script, `const site = "${websiteOrigin}";`, `const site = "${integratedOrigin}";`);
  const integrated = replaceOnce(atOrigin, 'const mode = "synthetic";', 'const mode = "verified-local";');
  return Buffer.from(replaceOnce(integrated, "const lifecycle = null;", `const lifecycle = ${JSON.stringify(sessionPolicy)};`));
}

export async function developmentStyles() {
  return readFile(new URL("./status.css", import.meta.url));
}

export function connectApplication(bytes) {
  const source = replaceOnce(bytes.toString("utf8"), "initializeViewer({ access, input: cidInput,",
    "initializeViewer({ native: connectActions({ wallet, access, volunteer, cidInput, resolveCidInput, formatStorageSize }), access, input: cidInput,");
  return Buffer.from('import { connectActions } from "./connect-actions.js";\n' + source);
}

export function insertStatusPanel(html) {
  const policy = replaceOnce(html.toString("utf8"), "connect-src 'self' http://127.0.0.1:8787 ",
    `connect-src 'self' http://127.0.0.1:${bridgePort} `);
  // The status client removes the native launch fragment before the ordinary app modules run.
  const readOnly = replaceOnce(policy, "form-action 'self'", "form-action 'none'");
  const profile = replaceOnce(readOnly, '<html lang="en">', '<html lang="en" data-connect-status="local-read-v1">');
  const script = replaceOnce(profile, pinHiveScript, `<script src="${clientPath}"></script>\n  ${pinHiveScript}`);
  // Bind the shared popover to the authenticated status client in this tab only.
  let header = script;
  for (const name of ["icons", "drive", "identity", "website", "panel", "heading", "close", "state", "detail",
    "reading", "expiration", "expires-at", "management", "status", "refresh", "disconnect", "reconnect"]) {
    header = replaceOnce(header, `id="status-${name}"`, `id="connect-trial-${name}"`);
  }
  header = replaceOnce(header, 'aria-labelledby="status-heading"', 'aria-labelledby="connect-trial-heading"');
  header = replaceOnce(header, 'popovertarget="status-panel"', 'popovertarget="connect-trial-panel"');
  header = header.replaceAll('aria-controls="status-panel"', 'aria-controls="connect-trial-panel"');
  const indicator = replaceOnce(header, 'id="companion-indicator" class="connection-indicator" type="button" data-open-settings="connection"',
    'id="companion-indicator" class="connection-indicator" type="button" aria-controls="connect-trial-panel"');
  // Keep Refresh outside the storage link so a check cannot navigate away from the active workspace.
  const bar = replaceOnce(indicator, '<button id="companion-indicator"', '<div class="connect-node-actions"><button id="companion-indicator"');
  let page = replaceOnce(bar, '<a class="storage-indicator"',
    '</div><button id="connect-trial-compact-refresh" class="connect-compact-refresh" aria-label="Refresh readings" title="Refresh readings" type="button" hidden><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 5v6h-6M20 11a8 8 0 1 0-2 7"/></svg></button><a class="storage-indicator"');
  page = replaceOnce(page, '<h2 class="sr-only">My Pins</h2>', personalPins);
  page = replaceOnce(page, '<strong id="hive-pins-count" aria-hidden="true">—</strong>',
    '<strong id="connect-trial-pins-count" data-node-reading aria-hidden="true" hidden></strong><strong id="hive-pins-count" aria-hidden="true">—</strong>');
  page = replaceOnce(page, '<span id="hive-pins-count-description" class="sr-only">',
    '<span id="connect-trial-pins-description" class="sr-only"></span><span id="hive-pins-count-description" class="sr-only">');
  page = replaceOnce(page, '<div class="node-rings">', storageActions + '\n          <div class="node-rings">');
  page = replaceOnce(page, '<p id="personal-connect-guide"', '<p hidden id="personal-connect-guide"');
  page = replaceOnce(page, '<span id="frame-contributions">',
    '<span id="connect-trial-compact-status" hidden></span><span id="connect-trial-brief" aria-hidden="true" hidden></span><span id="frame-contributions">');
  page = replaceOnce(page, 'aria-expanded="false" disabled>Preview content</button>',
    'aria-controls="pin-cid-message" disabled>Inspect CID</button>');
  page = replaceOnce(page, '<strong>Preview text and JSON</strong><br><span class="muted-note">Enter a CID, then choose Preview content to read a small file already on your IPFS node.</span>',
    '<strong>Check an address without a wallet or node</strong><br><span class="muted-note">Inspect CID checks the address only. Viewing files requires MOOP Verified. <span data-connect-hint="viewer" data-fallback="Connect cannot fetch files." data-approved="Inspect cached content checks local data. Retrieve and view can use the network with approval. Neither action pins content.">Connect cannot fetch files.</span></span>');
  page = replaceOnce(page, "Use your own IPFS Desktop with separate node approval.",
    '<span data-connect-hint="personal" data-fallback="Use IPFS Desktop to pin. Connect is read-only." data-approved="Pin with Connect keeps a copy on your node. Review retrieval first, then approve pinning separately. MOOP Verified is required.">Use IPFS Desktop to pin. Connect is read-only.</span>');
  return Buffer.from(page);
}
