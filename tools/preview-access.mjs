// Operator-only development preview. Never part of either website profile.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SigningKey, TypedDataEncoder, computeAddress } from "ethers";
import { chromium } from "playwright-core";
import { APP_VERSION, MOOP_CONFIG } from "../js/config.js";
import { accessDomain, accessLifetime, accessTypes } from "../js/wallet.js";
import { productionHeaders, primary, releaseContents, releaseMediaType } from "./release.mjs";

const site = "https://preview.pinhive.invalid";
const root = fileURLToPath(new URL("../", import.meta.url));
const modes = ["guest", "insufficient", "verified"];
const unit = 10n ** 18n;
const word = n => "0x" + n.toString(16).padStart(64, "0");

export async function provideFixture(page, mode, origin = site) {
  assert.ok(origin === site || origin === "http://127.0.0.1:49770");
  const key = new SigningKey(randomBytes(32));
  const address = computeAddress(key.publicKey);
  const account = address.toLowerCase();
  const seen = new Set();
  await page.exposeBinding("previewRequest", ({ frame }, { method, params }) => {
    assert.equal(frame, page.mainFrame());
    assert.equal(new URL(frame.url()).origin, origin);
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [address];
    if (method === "eth_chainId") return "0x1";
    if (method === "eth_call") {
      const { to, data } = params[0];
      if (to.toLowerCase() !== MOOP_CONFIG.tokenAddress) return "0x";
      if (data === "0x313ce567") return word(18n);
      if (data === "0x70a08231" + account.slice(2).padStart(64, "0")) return word(mode === "verified" ? unit : unit - 1n);
    }
    if (mode === "verified" && method === "eth_signTypedData_v4" && params[0] === address) {
      const payload = JSON.parse(params[1]);
      const message = payload.message;
      assert.deepEqual(payload, TypedDataEncoder.getPayload(accessDomain, accessTypes, message));
      assert.equal(message.account, account);
      assert.equal(message.token, MOOP_CONFIG.tokenAddress);
      assert.equal(message.origin, origin);
      assert.equal(message.purpose, "Verify wallet ownership for PinHive only. No transfer or device access.");
      assert.match(message.nonce, /^0x[0-9a-f]{64}$/);
      const remaining = Number(message.expiresAt) * 1000 - Date.now();
      assert.ok(remaining > 0 && remaining <= accessLifetime && !seen.has(message.nonce));
      seen.add(message.nonce);
      return key.sign(TypedDataEncoder.hash(accessDomain, accessTypes, message)).serialized;
    }
    throw Error("Only synthetic ownership verification is available.");
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    Object.defineProperty(window, "ethereum", { value: Object.freeze({
      on() {}, request: args => window.previewRequest(args)
    }) });
  });
}

export async function openPreview(browser, mode, example) {
  assert.ok(modes.includes(mode));
  if (example !== undefined) assert.ok(mode === "verified" && ["viewer", "directory", "PinHive", "MOOP"].includes(example));
  const files = await releaseContents(root, APP_VERSION, primary);
  assert.ok(files.get("js/wallet.js").includes("createWalletSession"));
  const context = await browser.newContext({ offline: true, serviceWorkers: "block", acceptDownloads: false });
  const page = await context.newPage();
  try {
    page.setDefaultTimeout(10000);
    const headers = { ...productionHeaders, "Content-Security-Policy":
      productionHeaders["Content-Security-Policy"].replace(/connect-src [^;]+/, "connect-src 'none'") };
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const file = url.pathname.slice(1) || "index.html";
      if (url.origin !== site || url.search || request.method() !== "GET" || !files.has(file) ||
          request.frame() !== page.mainFrame() || (request.isNavigationRequest() && file !== "index.html")) return route.abort();
      return route.fulfill({ headers, contentType: releaseMediaType(file), body: files.get(file) });
    });
    context.on("page", popup => void popup.close());
    await page.addInitScript(() => {
      if (window !== window.top) return;
      let text = "";
      Object.defineProperty(navigator, "clipboard", { value: {
        writeText: async value => { text = String(value); }, readText: async () => text
      } });
      const block = event => {
        const link = event.target.closest?.("a");
        if (link && (link.hasAttribute("download") || link.origin !== location.origin) ||
            event.target.closest?.('input[type="file"]')) event.preventDefault();
      };
      for (const event of ["click", "auxclick"]) addEventListener(event, block, true);
      addEventListener("drop", event => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
      // Allow the browser's plain-text paste only in the editable CID field.
      // Never read the system clipboard or inject files through paste or drop.
      addEventListener("paste", event => {
        const field = event.target;
        const data = event.clipboardData;
        if (field !== document.getElementById("cid-input") || !(field instanceof HTMLInputElement) ||
            field.readOnly || field.disabled || !data || data.files.length || !data.types.includes("text/plain") ||
            data.getData("text/plain").length > field.maxLength - field.value.length + field.selectionEnd - field.selectionStart) {
          event.preventDefault();
        }
      }, true);
    });
    if (mode !== "guest") await provideFixture(page, mode);
    await page.goto(site + "/#storage/personal");
    await page.evaluate(() => {
      const notice = document.createElement("p");
      notice.id = "preview-source";
      notice.className = "muted-note";
      notice.setAttribute("role", "status");
      const field = document.getElementById("cid-input");
      field.closest("form").before(notice);
      const manual = () => {
        notice.textContent = "Offline preview · Type or paste a public CID or IPFS link. Only the address is checked. Live retrieval and personal file selection are disabled.";
      };
      field.addEventListener("input", manual);
      manual();
    });
    await page.evaluate(label => { document.title = "PinHive offline preview · " + label; }, mode);
    const badge = page.locator("#moop-status-badge");
    await page.locator("#connect-wallet-button").click();
    await badge.filter({ hasText: mode === "guest" ? "No wallet" :
      mode === "verified" ? "Verify ownership" : "Insufficient balance" }).waitFor();
    if (mode === "verified") {
      await page.locator("#verify-access").click();
      await badge.filter({ hasText: "MOOP Verified" }).waitFor();
    }
    await page.keyboard.press("Escape");
    await page.locator(mode === "verified" ? "#storage-dashboard" : "#personal-access").waitFor();
    if (example) {
      await page.locator("#pin-tab").click();
      if (example === "viewer") {
        await page.locator("#cid-input").focus();
        return page;
      }
      const { exampleSite } = await import("../tests/viewer-sites.mjs");
      const name = example === "directory" ? "PinHive" : example;
      const { root, car } = await exampleSite(name);
      await page.locator("#cid-input").fill(root.cid.toString());
      await page.locator("#preview-source").evaluate((notice, name) => {
        notice.textContent = "Synthetic " + name + " example · Generated offline. Replace the CID to leave this example. No live retrieval.";
      }, name);
      await page.locator("#inspect-offline-cid").click();
      await page.locator(".static-viewer input").setInputFiles({
        name: example + "-synthetic.car", mimeType: "application/octet-stream", buffer: car
      });
      const index = page.getByRole("button", { name: "Preview index.html" });
      await index.waitFor();
      if (example === "directory") return page;
      await index.click();
      await page.locator(".static-viewer iframe").waitFor();
      await page.evaluate(name => { document.title = "PinHive · Synthetic " + name + " example"; }, example);
    }
    return page;
  } catch (error) {
    await context.close();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  const example = process.argv[3];
  if (![3, 4].includes(process.argv.length) || !modes.includes(mode) ||
      (example !== undefined && (mode !== "verified" || !["viewer", "directory", "PinHive", "MOOP"].includes(example))))
    throw Error("Choose guest, insufficient or verified. Only verified accepts viewer, directory, PinHive or MOOP.");
  const browser = await chromium.launch({ channel: "msedge", headless: false, chromiumSandbox: true, args: [
    "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND"
  ] });
  try {
    const page = await openPreview(browser, mode, example);
    console.log("Offline synthetic preview. Close the preview tab to finish.");
    if (!page.isClosed()) await page.waitForEvent("close", { timeout: 0 });
  } finally { await browser.close(); }
}
