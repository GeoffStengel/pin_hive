import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { SigningKey, TypedDataEncoder, computeAddress } from "ethers";
import { APP_CONFIG, APP_VERSION, FOUNDING_PUBLICATION_SOURCE, MOOP_CONFIG } from "../js/config.js";
import { REQUEST_DOMAIN, REQUEST_TYPES, createRequest, makeSignedEnvelope, requireValidSignature } from "../js/requests.js";
import { createFeed } from "../js/feeds.js";
import { feedBlockCid } from "../js/gateway.js";
import { FEED_STORAGE_KEY } from "../js/community-store.js";
import { accessDomain, accessTypes } from "../js/wallet.js";
import { artifactName, primary, releaseContents, readPublicFile, verifyRelease, verifyReleaseSource, viewerFiles } from "../tools/release.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const site = "https://pinhive.xyz";

async function assets(enabled = false) {
  if (!enabled || process.env.PINHIVE_PREVIEW_ONLY === "1") return releaseContents(root, APP_VERSION, enabled ? primary : "restricted-wallet-free");
  const candidate = join(root, "release", artifactName(APP_VERSION, primary));
  const record = await verifyRelease(candidate, APP_VERSION, primary);
  await verifyReleaseSource(root, record);
  const files = new Map();
  for (const { path } of record.files) files.set(path, await readPublicFile(join(candidate, "site"), path));
  return files;
}

// No server, network passthrough, real wallet, browser profile reuse or local client.
// Deliberately omit headers.json to exercise the HTML policy on static hosting.
async function offlineBrowser(t, retained) {
  const files = retained ?? await assets();
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true, args: [
    "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND"
  ] });
  t.after(() => browser.close());
  return async () => offlinePage(t, browser, files);
}

async function offlinePage(t, browser, files) {
  const context = await browser.newContext({ serviceWorkers: "block", offline: true, reducedMotion: "reduce" });
  const rejected = [], errors = [];
  let throttled = 0;
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    const name = url.pathname.slice(1) || "index.html";
    if (request.method() === "GET" && url.origin === site && files.has(name) && types[extname(name)]) {
      return route.fulfill({ body: files.get(name), contentType: types[extname(name)] });
    }
    if (request.method() === "GET" && ["https://ipfs.io", "https://gateway.pinata.cloud"].includes(url.origin) &&
        url.pathname === "/ipns/" + FOUNDING_PUBLICATION_SOURCE.name) {
      throttled++;
      return route.fulfill({ status: 429, headers: { "access-control-allow-origin": "*", "retry-after": "60" } });
    }
    rejected.push(request.resourceType());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => errors.push(e.stack?.slice(0, 240) ?? e.name));
  page.on("console", m => { if (/violates.*security policy/i.test(m.text())) errors.push("CSP refusal"); });
  page.on("download", () => errors.push("Unexpected download"));
  page.on("popup", () => errors.push("Unexpected popup"));
  const verify = () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(rejected, []);
  };
  t.after(verify);
  return { page, context, browser, errors, rejected, get throttled() { return throttled; } };
}

for (const enabled of [false, true]) test("public guest navigation and community fallback with all requests intercepted " +
    (enabled ? "with wallet support" : "without wallet support"), { timeout: 90000 }, async t => {
  const open = await accessProfile(t, enabled);
  const guest = await open();
  const { page, context, browser, errors, rejected } = guest;
  await page.goto(site);
  const el = id => page.locator("#" + id);
  assert.deepEqual(errors, []);
  assert.equal(await page.locator("html").getAttribute("data-local-pin-interface"), "guest");
  assert.equal(await page.locator("input[type=password],#setup-access,#submit-local-pin,#feed-publication-dialog").count(), 0);
  assert.equal(await page.locator("a[href$='.exe'],a[href$='.msix'],a[href$='.msi'],a[href^='http:']").count(), 0);
  assert.equal(await page.locator("meta[name=referrer]").getAttribute("content"), "no-referrer");
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  assert.match(policy, /default-src 'none'.*script-src 'self'.*form-action 'none'/);
  assert.doesNotMatch(policy, /localhost|127\.0\.0\.1|unsafe-inline|unsafe-eval/);
  assert.equal(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
  assert.equal(await page.getByRole("tablist", { name: "Main navigation" }).getByRole("tab").count(), 4);
  const artwork = await page.evaluate(async () => {
    const { cardIcon } = await import("/js/content-cards.js");
    const icons = ["content", "request", "edit", "copy", "preview", "view", "pin", "health", "add", "share", "hide", "chevron", "refresh"];
    const symbols = icons.map(cardIcon);
    const graphics = [...document.querySelectorAll("svg:not([role=img])"), ...symbols];
    return {
      paths: symbols.filter(svg => svg.getAttribute("viewBox") === "0 0 24 24" &&
        svg.getAttribute("aria-hidden") === "true" && svg.querySelector("path").getTotalLength() > 0).length,
      references: graphics.filter(svg => svg.querySelector("image,use,script,foreignObject,[href]")).length,
      plots: [...document.querySelectorAll("svg[role=img]")].map(svg => svg.id),
      hive: document.querySelector(".hive-art svg").getAttribute("viewBox")
    };
  });
  assert.deepEqual(artwork, { paths: 13, references: 0, plots: ["node-history-plot", "accounting-plot"], hive: "0 0 216 108" });
  assert.equal(await page.locator(".app-header .brand-tagline").innerText(), "Explore & preserve IPFS content");
  assert.equal(await page.locator("#preview-source, #pin-entry-intro").count(), 0);
  assert.equal(await page.locator("html[data-palette],.preview-palettes").count(), 0);
  assert.equal(await page.locator(".app-tabs .tab-icon svg").count(), 4);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement)
    .getPropertyValue("--background").trim()), "#0d1020");
  assert.equal(await page.evaluate(() => typeof window.ethereum), "undefined");
  await el("explore-tab").click();
  await el("community-feeds").waitFor();
  assert.equal(await el("explore-tab").getAttribute("aria-selected"), "true");
  await el("pin-tab").click();
  await el("pin-tab").focus();
  await page.keyboard.press("ArrowRight");
  await el("community-feeds").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), "explore-tab");
  await page.waitForFunction(() => document.querySelector("#founding-publication-evidence")?.textContent.includes("Displayed revision 1"));
  await page.waitForFunction(() => document.querySelector("#founding-publication-status")?.textContent.includes("Showing the last verified Founding Hive publication"));
  assert.ok(guest.throttled > 0);
  assert.equal(await page.locator("[data-content-preview]:visible").count(), 0);
  await el("refresh-hive-overview").click();
  await page.waitForFunction(() => document.querySelector("#hive-service-status").textContent.includes("Cooling down"));
  await el("my-hive-tab").click();
  await el("my-pins-tab").press("ArrowRight");
  assert.equal(await el("my-requests-tab").getAttribute("aria-selected"), "true");
  await el("my-publications-tab").click();
  await el("new-publication").click();
  assert.equal(await el("publication-step-progress").getAttribute("max"), "3");
  await el("my-requests-tab").click();
  await el("settings-button").click();
  assert.ok(await el("settings-connection-mount").isHidden());
  assert.match(await page.locator('[data-settings-section="connection"]').innerText(), /Your personal IPFS node/);
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "settings-button");
  await el("pin-tab").click();
  await el("cid-input").fill("invalid");
  assert.ok(await el("preview-entered-cid").isDisabled());
  for (const prefix of ["ipfs://", "https://ipfs.io/ipfs/"]) {
    const address = prefix + FOUNDING_PUBLICATION_SOURCE.checkpoint;
    await el("cid-input").fill(address);
    await el("preview-entered-cid").click();
    assert.match(await el("cid-validation-status").textContent(), /Valid CIDv1 address.*unverified/);
    assert.doesNotMatch(await el("pin-cid-message").innerText(), /Valid CID/);
  }
  await el("cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await el("cid-input").press("Enter");
  assert.match(await el("cid-validation-status").textContent(), /Valid CIDv1 address/);
  await el("preview-entered-cid").click();
  assert.doesNotMatch(await el("pin-cid-message").innerText(), /Valid CID/);
  assert.equal(await page.locator(".viewer-guide").count(), Number(enabled));
  await el("open-cid-health").press("Enter");
  const gate = page.getByRole("dialog", { name: "MOOP Access" });
  assert.ok(await gate.isVisible());
  assert.ok(await gate.getByText("Hold at least 1 MOOP to unlock this feature.").isVisible());
  assert.equal(await gate.getByRole("button", { name: "Wallet settings" }).count(), Number(enabled));
  assert.ok(await el("cid-health").isHidden());
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "open-cid-health");
  await el("pin-to-device").click();
  await el("manual-pin-cid").waitFor();
  assert.equal(await el("manual-pin-cid").inputValue(), FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await page.keyboard.press("Escape");
  await el("cid-input").fill("");
  await el("request-preservation").click();
  await el("request-panel").waitFor();
  await el("back-to-pin").click();
  await el("storage-tab").click();
  await el("storage-personal-tab").click();
  assert.equal(await el("setup-title").innerText(), "Connect my node");
  assert.match(await el("setup-intro").innerText(), /You can follow this guide without either app/);
  assert.ok(await el("download-connect").isDisabled());
  await el("storage-preview").click();
  await el("storage-amount").selectOption("custom");
  await el("custom-storage-amount").fill("0");
  await el("save-preferences-button").click();
  await page.reload();
  assert.equal(await el("custom-storage-amount").inputValue(), "0");

  // Same viewports and overflow tolerance as the integrated browser suite.
  for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    for (const id of ["pin-tab", "explore-tab", "my-hive-tab", "my-pins-tab", "my-requests-tab",
      "my-publications-tab", "storage-tab", "storage-community-tab", "storage-personal-tab", "settings-button"]) {
      await el(id).click();
      const layout = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const panels = [document.documentElement, document.querySelector("#main-content"), document.querySelector("dialog[open]")];
        return {
          overflow: Math.max(...panels.filter(Boolean).map(p => p.scrollWidth - p.clientWidth)),
          unnamed: [...document.querySelectorAll("button")].filter(b => b.getClientRects().length &&
            !b.textContent.trim() && !b.getAttribute("aria-label") && !b.getAttribute("aria-labelledby")).map(b => b.id)
        };
      });
      assert.ok(layout.overflow <= 1, id + " overflow at " + width + "px by " + layout.overflow);
      assert.deepEqual(layout.unnamed, [], "Unnamed buttons on " + id + ": " + layout.unnamed);
    }
    await page.keyboard.press("Escape");
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(rejected, []);
  // Exercise the app-level frame refusal without injecting a hosting header.
  const parent = await context.newPage();
  const refusal = parent.waitForEvent("pageerror", { predicate: e => e.message === "Open PinHive in a separate tab." });
  await parent.setContent('<iframe src="https://pinhive.xyz/"></iframe>');
  await refusal;
  assert.equal(await parent.frameLocator("iframe").locator("button, input, form").count(), 0);
  assert.deepEqual(rejected, []);
  t.diagnostic(browser.version() + " · 70 layout checks · intercepted gateway responses " + guest.throttled);
});

// Verify the selected snapshot and source before serving it in memory.
async function accessProfile(t, enabled) {
  const files = await assets(enabled);
  for (const path of viewerFiles) {
    assert.equal(files.has(path), enabled);
  }
  assert.equal(files.get("js/wallet.js").includes("createWalletSession"), enabled);
  assert.ok(!files.get("js/local-pinning.js").includes("companionCall"));
  return offlineBrowser(t, files);
}

for (const enabled of [false, true]) test("public Personal walkthrough teaches five steps without granting access " +
    (enabled ? "with wallet support" : "without wallet support"), { timeout: 90000 }, async t => {
  const open = await accessProfile(t, enabled);
  const { page, browser } = await open();
  const el = id => page.locator("#" + id);
  const titles = ["Connect my node", "Open IPFS Desktop", "Open PinHive Connect",
    "Verify your node", "Compare the codes", "Setup summary"];
  await page.goto(site);
  await el("storage-tab").click();
  await el("storage-personal-tab").click();
  await el("setup-title").waitFor();
  // Edge can request the page icon after load. Wait for the intercepted
  // document and icon to settle before measuring walkthrough navigation.
  await page.waitForLoadState("networkidle");
  const guide = el("node-walkthrough");
  const availability = el("settings-downloads");
  const originalURL = page.url();
  await el("setup-connect-download").press("Enter");
  assert.ok(await availability.evaluate(d => d.open && d.querySelector("summary") === document.activeElement));
  assert.equal(page.url(), originalURL);
  assert.match(await availability.innerText(), /No authenticated ZIP available yet/);
  assert.match(await availability.innerText(), /Windows 11 x64/);
  assert.match(await availability.innerText(), /Portable ZIP/);
  assert.equal(await el("download-connect").getAttribute("href"), null);
  assert.ok(await el("download-connect").isDisabled());
  assert.equal(await availability.locator("a").count(), 1);
  assert.equal(await availability.locator("a").getAttribute("href"), "https://github.com/ipfs/ipfs-desktop/releases");
  assert.equal(await availability.locator("a[download],form,input,[onclick]").count(), 0);
  await availability.locator(".help-topic summary").press("Enter");
  assert.match(await availability.innerText(), /Extract All[\s\S]+Compare the new tab’s address and code/);
  assert.match(await availability.innerText(), /SHA-256/);
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "setup-connect-download");
  const readState = () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  const saved = await readState();
  const requests = [];
  page.on("request", request => requests.push(request.url() === site + "/images/pin_hive_logo_128.png" ?
    "site icon" : request.resourceType()));
  for (const width of [320, 375, 390, 430, 720, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 880 });
    for (const [index, title] of titles.entries()) {
      assert.equal(await el("setup-title").innerText(), title);
      assert.equal(await el("setup-state").innerText(), "IPFS Desktop disconnected");
      assert.equal(await guide.locator(".setup-progress span").count(), 5);
      assert.equal(await guide.locator(".done").count(), index);
      assert.equal(await guide.locator(".current").count(), index < 5 ? 1 : 0);
      assert.equal(await guide.locator(".setup-progress span").last().getAttribute("data-label"), "Codes");
      assert.equal(await el("setup-back").isVisible(), index > 0);
      assert.equal(await el("setup-install").isVisible(), [1, 2].includes(index));
      assert.equal(await el("setup-summary").isVisible(), index === 5);
      assert.equal(await guide.locator("a:not(#setup-intro a,#setup-install-downloads),form,input,#setup-access").count(), 0);
      assert.equal(await el("setup-install-downloads").getAttribute("href"), "#settings-downloads");
      assert.equal(await guide.locator("#setup-intro a:visible").count(), index === 0 ? 2 : 0);
      assert.equal(await page.locator("#storage-dashboard[open]").count(), 0);
      assert.ok(await el("storage-dashboard").isHidden());
      assert.equal(await el("personal-access-heading").innerText(), "MOOP Access");
      assert.ok(await el("personal-access").getByText("Hold at least 1 MOOP to unlock this feature.").isVisible());
      assert.equal(await el("personal-access").getByRole("button", { name: "Wallet settings" }).count(), Number(enabled));
      if (index) assert.equal(await page.evaluate(() => document.activeElement.id), "setup-title");
      if (index === 0) {
        assert.equal(await el("setup-intro").textContent(),
          "IPFS Desktop runs your node. PinHive Connect securely connects it to PinHive. You can follow this guide without either app.");
        assert.ok(await guide.evaluate(node => {
          const actions = node.querySelector(".setup-actions").getBoundingClientRect();
          const items = node.querySelector("#setup-instructions").getBoundingClientRect();
          return actions.top >= items.bottom - 1 && actions.top - items.bottom < 24;
        }), "No excessive blank space before the guide action");
      }
      if (index === 2) assert.match(await el("setup-explain").innerText(), /verified portable ZIP/);
      if (index === 5) assert.match(await el("setup-summary").innerText(), /Unconfirmed[\s\S]*Not granted/);
      const layout = await guide.evaluate(node => {
        const card = node.querySelector(".setup-card");
        const buttons = [...node.querySelectorAll("button")].filter(button => !button.hidden);
        return { overflow: Math.max(...[node, card, node.closest(".site-scroll-area")].map(el => el.scrollWidth - el.clientWidth)),
          actions: buttons.every(button => button.textContent.trim() && button.offsetHeight >= 44) };
      });
      assert.ok(layout.overflow <= 1 && layout.actions, width + "px " + title + " " + JSON.stringify(layout));
      if ([1, 2].includes(index)) {
        await el("setup-install").locator("summary").press("Enter");
        assert.ok(await el("setup-install-help").isVisible());
        if (index === 2 && [320,1440].includes(width)) {
          await el("setup-install-downloads").press("Enter");
          assert.ok(await availability.evaluate(d => d.open && d.querySelector("summary") === document.activeElement));
          assert.ok(await el("download-connect").isDisabled());
          await page.keyboard.press("Escape");
          assert.equal(await el("setup-title").innerText(), title);
          assert.equal(page.url(), originalURL);
        }
        assert.ok(await guide.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      }
      if (index < 5) await el("setup-next").press("Enter");
    }
    for (let i = 4; i >= 0; i--) {
      await el("setup-back").click();
      assert.equal(await el("setup-title").innerText(), titles[i]);
      assert.equal(await el("setup-install-help").isVisible(), false);
    }
  }
  assert.equal(await readState(), saved);
  assert.deepEqual(requests, []);
  await el("setup-next").click();
  await el("storage-community-tab").click();
  await el("storage-personal-tab").click();
  assert.equal(await el("setup-title").innerText(), titles[1]);
  for (let i = 1; i <= 5; i++) await el("setup-next").click();
  assert.equal(await page.evaluate(() => document.activeElement.id), "storage-plan-heading");
  assert.ok(await el("storage-plan-heading").isVisible());
  assert.ok(await el("save-preferences-button").isEnabled());
  await el("storage-amount").selectOption("custom");
  await el("custom-storage-amount").fill("0");
  await el("save-preferences-button").click();
  assert.equal(JSON.parse(await stored(page, APP_CONFIG.preferencesStorageKey)).planBytes, "0");
  await el("storage-dashboard").evaluate(panel => { panel.open = true; });
  await page.waitForFunction(() => !document.getElementById("storage-dashboard").open);
  assert.ok(await el("storage-dashboard").isHidden());
  await page.reload();
  await el("setup-title").waitFor();
  assert.equal(await el("setup-title").innerText(), titles[0]);
  assert.equal(await page.locator("input[type=password],#setup-access,#submit-local-pin,#feed-publication-dialog").count(), 0);
  t.diagnostic(browser.version() + " · 48 walkthrough layouts, keyboard, pointer, navigation and reload");
});

// The browser receives only this in-memory provider. No extension, RPC
// endpoint, key export or transaction. Ownership is separately opt-in.
async function syntheticProvider(page, balance, accessFixture = false, expectedOrigin = site) {
  const key = new SigningKey(randomBytes(32));
  const address = computeAddress(key.publicKey);
  const state = { address, balance, chain: "0x1", proofs: 0, approvals: 0, attempts: 0, unexpected: 0, decline: true };
  const word = n => "0x" + n.toString(16).padStart(64, "0");
  await page.exposeFunction("fixtureRequest", async ({ method, params }) => {
    if (method === "eth_accounts") return state.address ? [state.address] : [];
    if (method === "eth_requestAccounts" && accessFixture) {
      state.address = address;
      state.connections = (state.connections ?? 0) + 1;
      return [address];
    }
    if (method === "eth_chainId") return state.chain;
    if (method === "eth_call") {
      const { to, data } = params[0];
      if (to.toLowerCase() !== MOOP_CONFIG.tokenAddress) return "0x"; // No ENS record.
      if (state.failure) throw Error("Fixture unavailable");
      if (data === "0x313ce567") return word(18n);
      if (data === "0x70a08231" + state.address.slice(2).toLowerCase().padStart(64, "0")) return word(state.balance);
    }
    if (method === "eth_signTypedData_v4") {
      const payload = JSON.parse(params[1]);
      assert.equal(params[0], address);
      if (accessFixture && payload.primaryType === "MoopAccess") {
        assert.deepEqual(payload, TypedDataEncoder.getPayload(accessDomain, accessTypes, payload.message));
        assert.equal(payload.message.origin, expectedOrigin);
        assert.equal(payload.message.account, address.toLowerCase());
        assert.equal(payload.message.token, MOOP_CONFIG.tokenAddress);
        if (state.declineProof) return { declined: true };
        state.expiresAtMs = Number(payload.message.expiresAt) * 1000;
        state.proofs++;
        return key.sign(TypedDataEncoder.hash(accessDomain, accessTypes, payload.message)).serialized;
      }
      state.attempts++;
      assert.equal(payload.primaryType, "PinRequest");
      assert.deepEqual(payload, TypedDataEncoder.getPayload(REQUEST_DOMAIN, REQUEST_TYPES, payload.message));
      assert.equal(payload.message.title, "Offline guest fixture");
      assert.equal(payload.message.cid, FOUNDING_PUBLICATION_SOURCE.checkpoint);
      assert.equal(payload.message.requester.toLowerCase(), address.toLowerCase());
      if (state.decline) return { declined: true };
      assert.equal(state.approvals++, 0);
      return key.sign(TypedDataEncoder.hash(REQUEST_DOMAIN, REQUEST_TYPES, payload.message)).serialized;
    }
    state.unexpected++;
    throw Error("Unexpected provider call");
  });
  await page.addInitScript(() => {
    const events = new Map();
    window.fixtureEvent = (name, value) => events.get(name)?.(value);
    window.ethereum = {
      on(name, handler) { events.set(name, handler); },
      async request(args) {
        const value = await window.fixtureRequest(args);
        if (value?.declined) throw Object.assign(new Error("Declined"), { code: 4001 });
        return value;
      }
    };
  });
  return state;
}

async function advanced(page, id) {
  if (!(await page.locator("#app-settings").isVisible())) await page.locator("#settings-button").click();
  for (const selector of ["#settings-advanced", "#" + id]) {
    const details = page.locator(selector);
    if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
  }
}

const stored = (page, key = APP_CONFIG.requestStorageKey) => page.evaluate(k => localStorage.getItem(k), key);
const message = (page, selector, text) => page.locator(selector).filter({ hasText: text }).waitFor();

test("public Inspect CID keeps validation free and offers local inspection only after verification", async t => {
  const open = await accessProfile(t, true);
  const { page } = await open();
  await exercisePublicInspection(page);
});

async function exercisePublicInspection(page, origin = site) {
  const fixture = await syntheticProvider(page, 10n ** 18n, true, origin);
  fixture.address = null;
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(origin + "/#pin");
  const input = page.locator("#cid-input");
  const inspect = page.getByRole("button", { name: "Inspect CID", exact: true });
  // A raw block cannot have descendants. A generated UnixFS directory can.
  await input.fill("ipfs://" + FOUNDING_PUBLICATION_SOURCE.checkpoint + "/guide/index.html");
  await inspect.press("Enter");
  await message(page, "#pin-cid-message", "This viewer requires a supported SHA-256 block or UnixFS path");
  assert.equal(await page.locator(".viewer-import, #moop-dialog[open]").count(), 0);
  const { website } = await import("./viewer-fixture.mjs");
  const { root, car } = await website();
  const target = "ipfs://" + root.cid + "/site/picture.png";
  await input.fill(target);
  await page.locator(".viewer-guide button:enabled").waitFor();
  await inspect.press("Enter");
  assert.equal(await page.locator("#pin-cid-message").textContent(), "");
  assert.ok(await page.locator(".viewer-guide button:focus").isVisible());
  assert.equal(await page.locator(".viewer-import, #moop-dialog[open]").count(), 0);
  assert.equal(fixture.connections ?? 0, 0);
  const card = page.locator(".viewer-guide");
  const act = name => card.getByRole("button", { name, exact: true }).press("Enter");
  await message(page, ".viewer-guide h3", "Connect wallet if needed");
  await act("Connect");
  assert.ok(await page.locator("#wallet-dropdown").isHidden());
  await message(page, ".viewer-guide h3", "Offline inspection available");
  await message(page, ".viewer-guide", "cannot retrieve content or verify a pin");
  assert.equal(await card.getByRole("button").count(), 0);
  await page.locator("#inspect-offline-cid:focus").waitFor();
  assert.equal(await page.locator("#app-settings[open], .viewer-import").count(), 0);
  assert.equal(await input.inputValue(), target);
  await input.fill(target);
  await input.press("Enter");
  await message(page, "#pin-cid-message", "Choose a local archive");
  assert.equal(await input.inputValue(), target);
  assert.ok(await page.locator(".viewer-import select").evaluate(el => el === document.activeElement));
  await page.getByRole("button", { name: "Close viewer" }).click();
  await inspect.press("Enter");
  await message(page, "#pin-cid-message", "Choose a local archive");
  assert.ok(await page.locator(".viewer-import select").evaluate(el => el === document.activeElement));
  assert.ok(await page.locator(".viewer-import input").isEnabled());
  await page.locator(".viewer-import input").setInputFiles({
    name: "generated.car", mimeType: "application/octet-stream", buffer: car
  });
  await page.getByRole("img", { name: "picture.png" }).waitFor();
  await message(page, ".static-viewer h4", "/site/picture.png");
  await message(page, ".static-viewer", "Pin status unverified.");
  assert.equal(await input.inputValue(), target);
  assert.deepEqual([fixture.connections, fixture.proofs, fixture.attempts, fixture.unexpected], [1, 1, 0, 0]);
  return fixture;
}

test("MOOP Access offline guards dashboard and signing through changes and revocation", { timeout: 60000 }, async t => {
  const open = await accessProfile(t, true);
  const { page } = await open();
  await exercisePublicAccess(page);
});

async function exercisePublicAccess(page) {
  const unit = 10n ** 18n;
  const fixture = await syntheticProvider(page, unit - 1n, true);
  fixture.address = null;
  await page.addInitScript(() => {
    const original = Date.now;
    window.fixtureOffset = 0;
    Date.now = () => original() + window.fixtureOffset;
  });
  const el = id => page.locator("#" + id);
  const status = text => message(page, "#personal-access [data-access-message]", text);
  const change = (event, value) => page.evaluate(([name, arg]) => window.fixtureEvent(name, arg), [event, value]);
  await page.goto(site + "/#storage/personal");
  await status("Connect an Ethereum wallet");
  await el("personal-access").getByRole("button", { name: "Connect", exact: true }).press("Enter");
  await status("Insufficient balance");
  assert.equal(await page.locator(".viewer-guide h3").textContent(), "MOOP Access required");
  assert.equal(fixture.connections, 1);
  assert.ok(await el("storage-dashboard").isHidden());
  await el("pin-tab").click();
  await el("request-preservation").click();
  await el("cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await el("cid-title").fill("Offline guest fixture");
  await el("prepare-pin-request-button").evaluate(button => {
    button.disabled = false;
    button.form.requestSubmit(button);
  });
  assert.ok(await el("request-review").isHidden());
  assert.equal(fixture.attempts + fixture.proofs, 0);
  await el("storage-tab").click();
  await el("storage-personal-tab").click();
  fixture.balance = unit;
  const verify = el("personal-access").locator("button");
  await el("pin-tab").click();
  const retry = page.locator(".viewer-guide").getByRole("button", { name: "Connect", exact: true });
  assert.ok(await el("storage-dashboard").isHidden());
  await retry.evaluate(button => button.click());
  assert.equal(fixture.proofs, 0);
  await retry.click();
  await el("storage-tab").click();
  await el("storage-personal-tab").click();
  await status("MOOP Verified");
  assert.ok(await el("storage-dashboard").isVisible());
  assert.equal(fixture.proofs, 1);
  for (const width of [320, 375, 390, 430, 720, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 880 });
    assert.ok(await el("main-content").evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1),
      "Verified dashboard overflow at " + width);
  }
  await el("pin-tab").click();
  await el("request-preservation").click();
  await el("cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await el("cid-title").fill("Offline guest fixture");
  await el("prepare-pin-request-button").click();
  fixture.decline = false;
  await el("sign-request-button").click();
  await message(page, "#cid-form-message", "Signature verified and request saved locally");
  assert.equal(requireValidSignature(JSON.parse(await stored(page))[0].envelope), fixture.address);
  assert.deepEqual([fixture.proofs, fixture.approvals], [1, 1]);
  await el("storage-tab").click();
  await el("storage-personal-tab").click();
  await page.evaluate(() => { window.fixtureOffset += 28_800_000; window.dispatchEvent(new Event("focus")); });
  await status("Verification expired");
  assert.match(await page.locator(".viewer-guide").textContent(), /Account detected.*Verification expired/);
  assert.ok(await el("storage-dashboard").isHidden());
  await verify.click();
  await status("MOOP Verified");
  fixture.chain = "0x89";
  await change("chainChanged", fixture.chain);
  await status("Switch your wallet");
  assert.ok(await el("storage-dashboard").isHidden());
  fixture.chain = "0x1";
  fixture.failure = true;
  await change("chainChanged", fixture.chain);
  await status("could not be verified");
  fixture.failure = false;
  fixture.balance = unit + 1n;
  await verify.click();
  await status("MOOP Verified");
  fixture.address = "0x" + "b".repeat(40);
  await change("accountsChanged", [fixture.address]);
  await status("Sign a message");
  assert.ok(await el("storage-dashboard").isHidden());
  fixture.address = null;
  await change("disconnect");
  await status("Connect an Ethereum wallet");
  assert.equal(await page.locator(".viewer-guide h3").textContent(), "Connect wallet if needed");
  await el("storage-preview").click();
  assert.ok(await el("save-preferences-button").isEnabled());
  assert.equal(fixture.unexpected, 0);
}

// The historical signing check remains scoped to the digest-pinned fixture.
if (process.env.PINHIVE_RETAINED_SIGNING === "1") test("retained 0.9.33 signing consent", { timeout: 45000 }, async t => {
  const dir = join(root, "release/pinhive-v0.9.33");
  const manifest = await readFile(join(dir, "manifest.json"));
  assert.equal(createHash("sha256").update(manifest).digest("hex"), "e215bd926d0fcff9834ed0a4c5ad8fae794dd0396e2349f5b021baa457f482cd");
  const record = await verifyRelease(dir, "0.9.33");
  const files = new Map();
  for (const { path } of record.files) files.set(path, await readPublicFile(join(dir, "site"), path));
  const open = await offlineBrowser(t, files);
  const unit = 10n ** 18n;
  const low = (await open()).page;
  const below = await syntheticProvider(low, unit - 1n);
  await low.goto(site);
  await low.locator("#request-preservation").click();
  await message(low, "#request-wallet-status", "At least 1 MOOP is required to sign.");
  await low.locator("#cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await low.locator("#cid-title").fill("Offline guest fixture");
  assert.ok(await low.getByRole("button", { name: "Review request" }).isDisabled());
  assert.equal(below.attempts + below.unexpected, 0);
  await low.close();

  const page = (await open()).page;
  const signer = await syntheticProvider(page, unit);
  await page.goto(site);
  await page.locator("#request-preservation").click();
  await message(page, "#request-wallet-status", "Eligible to submit a Pin Request");
  await page.locator("#cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await page.locator("#cid-title").fill("Offline guest fixture");
  await page.getByRole("button", { name: "Review request" }).click();
  await message(page, "#review-details", "Offline guest fixture");
  assert.equal(signer.attempts, 0);
  const before = await stored(page);
  await page.locator("#sign-request-button").click();
  await message(page, "#toast-stack", "Wallet signature was declined");
  assert.equal(await stored(page), before);
  assert.equal(signer.approvals, 0);
  signer.decline = false;
  await page.locator("#sign-request-button").click();
  await message(page, "#cid-form-message", "Signature verified and request saved locally");
  assert.deepEqual([signer.attempts, signer.approvals, signer.unexpected], [2, 1, 0]);
  const records = JSON.parse(await stored(page));
  assert.equal(records.length, 1);
  const { envelope } = records[0];
  assert.equal(requireValidSignature(envelope), signer.address);
  assert.equal(await page.locator("[data-hive-submit]:visible").count(), 0);
  await page.close();
});

test("guest never discovers a wallet, reconnects, prompts or signs, and preserves editable drafts", { timeout: 45000 }, async t => {
  const open = await offlineBrowser(t);
  const { page } = await open();
  const calls = [];
  await page.exposeFunction("reportWalletAccess", kind => { calls.push(kind); });
  await page.addInitScript(() => {
    const provider = {
      on() { window.reportWalletAccess("subscription"); },
      async request({ method }) {
        window.reportWalletAccess(method);
        if (method === "eth_accounts") return ["0x" + "a".repeat(40)];
        throw Error("Unexpected provider request");
      }
    };
    sessionStorage.setItem("pinhive-wallet-provider", "remembered");
    for (const name of ["ethereum", "braveEthereum"]) {
      Object.defineProperty(window, name, { get() { window.reportWalletAccess(name); return provider; } });
    }
    window.addEventListener("eip6963:requestProvider", () => window.reportWalletAccess("discovery"));
    window.announceWallet = () => {
      for (const name of ["remembered", "second"]) window.dispatchEvent(new CustomEvent("eip6963:announceProvider",
        { detail: { info: { name, uuid: crypto.randomUUID(), rdns: name + ".invalid" }, provider } }));
      for (const name of ["ethereum#initialized", "focus", "pageshow"]) window.dispatchEvent(new Event(name));
      document.dispatchEvent(new Event("visibilitychange"));
    };
  });
  await page.goto(site);
  await page.evaluate(() => window.announceWallet());
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 750 });
    await page.getByRole("button", { name: "Take a tour" }).click();
    for (const id of ["pin-tab", "explore-tab", "my-hive-tab", "storage-community-tab", "storage-personal-tab", "companion-indicator"]) {
      assert.equal(await page.locator("[data-tour-highlight]").getAttribute("id"), id);
      const box = await page.locator("#guided-tour").boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 750);
      await page.locator("#tour-next").press("Enter");
    }
    await page.locator("#guided-tour").waitFor({ state: "hidden" });
  }
  assert.equal(await page.locator("#connect-wallet-button,#wallet-dropdown,#request-wallet-action,#sign-request-button,#sign-feed-publisher,#prepare-pin-request-button").count(), 0);
  await page.locator("#request-preservation").click();
  await message(page, "#request-wallet-status", "temporarily unavailable");
  await page.locator("#cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
  await page.locator("#cid-title").fill("Offline draft");
  const empty = await stored(page);
  await page.locator("#cid-form").evaluate(form => form.requestSubmit());
  await message(page, "#cid-form-message", "Only draft saving");
  assert.equal(await stored(page), empty);
  await page.locator("#save-draft-button").click();
  await message(page, "#cid-form-message", "Unsigned draft saved locally");
  const [draft] = JSON.parse(await stored(page));
  assert.equal(draft.kind, "draft");
  assert.ok(!draft.requester && !draft.envelope);
  await page.reload();
  await page.evaluate(() => window.announceWallet());
  await page.locator("#my-hive-tab").click();
  await page.locator("#my-requests-tab").click();
  await page.locator("#cid-list .content-card-toggle").click();
  await page.getByRole("button", { name: "Open draft" }).click();
  await page.locator("#cid-title").fill("Edited draft");
  await page.locator("#save-draft-button").click();
  await message(page, "#cid-form-message", "Unsigned draft saved locally");
  assert.deepEqual(JSON.parse(await stored(page)), [{ ...draft, title: "Edited draft" }]);
  assert.equal(await page.evaluate(() => sessionStorage.getItem("pinhive-wallet-provider")), "remembered");
  assert.deepEqual(calls, []);
});

for (const enabled of [false, true]) test("offline signed imports verify independently and reject changes, expiry and duplicates " +
    (enabled ? "with wallet support" : "without wallet support"), { timeout: 60000 }, async t => {
  const open = await accessProfile(t, enabled);
  const key = new SigningKey(randomBytes(32));
  const address = computeAddress(key.publicKey);
  function fixture(now) {
    const request = createRequest({ cid: FOUNDING_PUBLICATION_SOURCE.checkpoint, title: "Offline guest fixture" }, address, now);
    return makeSignedEnvelope(request, key.sign(TypedDataEncoder.hash(REQUEST_DOMAIN, REQUEST_TYPES, request)).serialized);
  }
  const envelope = fixture();
  const reader = (await open()).page;
  await reader.goto(site);
  assert.equal(await reader.evaluate(() => typeof window.ethereum), "undefined");
  await advanced(reader, "request-import-tools");
  const importRequest = async (record, text) => {
    await reader.locator("#request-import-json").fill(JSON.stringify(record));
    await reader.locator("#import-request-button").click();
    await message(reader, "#request-import-message", text);
  };
  const empty = await stored(reader);
  await importRequest(fixture(Math.floor(Date.now() / 1000) - 8 * 86400), "expired");
  assert.equal(await stored(reader), empty);
  await importRequest({ ...envelope, request: { ...envelope.request, title: "Changed" } }, "signature does not match");
  assert.equal(await stored(reader), empty);
  await importRequest(envelope, "Signature verified. Request saved locally");
  const saved = await stored(reader);
  assert.deepEqual(JSON.parse(saved)[0].envelope, envelope);
  await importRequest(envelope, "already saved locally");
  assert.equal(await stored(reader), saved);

  const { text } = await createFeed([envelope]);
  const expected = await feedBlockCid(Buffer.from(text));
  await advanced(reader, "feed-import-tools");
  const importFeed = async (body, result) => {
    await reader.locator("#feed-import-file").setInputFiles({
      name: "feed.json", mimeType: "application/json", buffer: Buffer.from(body)
    });
    await reader.locator("#feed-import-cid").fill(expected);
    await reader.getByRole("button", { name: "Verify and Import Pin Request Feed" }).click();
    await message(reader, "#feed-import-message", result);
  };
  const initial = await stored(reader, FEED_STORAGE_KEY);
  await importFeed(text + " ", "bytes do not match the expected CID");
  assert.equal(await stored(reader, FEED_STORAGE_KEY), initial);
  await importFeed(text, "CID bytes verified");
  const savedFeed = await stored(reader, FEED_STORAGE_KEY);
  assert.notEqual(savedFeed, initial);
  await importFeed(text, "already saved locally");
  assert.equal(await stored(reader, FEED_STORAGE_KEY), savedFeed);
  assert.equal(await stored(reader), saved);
  const signed = await createFeed([envelope], {
    publisherAddress: address, sequence: 1,
    sign({ domain, types, message }) {
      const { EIP712Domain, ...fields } = types;
      return key.sign(TypedDataEncoder.hash(domain, fields, message)).serialized;
    }
  });
  const result = await reader.evaluate(async ({ text, envelope }) => {
    const feeds = await import("/js/feeds.js");
    const requests = await import("/js/requests.js");
    const wallet = await import("/js/wallet.js");
    const feed = await feeds.parseFeedJson(text);
    let attempts = 0;
    let refused = false, tampered = false;
    try {
      await feeds.createFeed([envelope], { publisherAddress: feed.publisherAddress, sequence: 1, sign() { attempts++; } });
    } catch (e) { refused = /signing is unavailable/.test(e.message); }
    const changed = JSON.parse(text);
    changed.publisherSignature = "0x" + "00".repeat(65);
    try { await feeds.parseFeedJson(JSON.stringify(changed)); } catch { tampered = true; }
    return [feed.publisherAddress, Object.keys(wallet), "signRequest" in requests, attempts, refused, tampered];
  }, { text: signed.text, envelope });
  if (enabled) {
    const [publisher, exports, signing, attempts, refused, tampered] = result;
    assert.ok(exports.includes("createWalletSession"));
    assert.deepEqual([publisher, signing, attempts, refused, tampered], [address, true, 1, false, true]);
    assert.equal(await stored(reader, FEED_STORAGE_KEY), savedFeed);
    assert.equal(await stored(reader), saved);
    return;
  }
  assert.deepEqual(result, [address, ["formatMoopBalance"], false, 0, true, true]);
  await reader.keyboard.press("Escape");
  await reader.locator("#my-hive-tab").click();
  await reader.locator("#my-publications-tab").click();
  await reader.locator("#new-publication").click();
  await reader.getByRole("checkbox", { name: envelope.request.title }).check();
  await reader.locator("#feed-next-stage").click();
  await message(reader, "#feed-sign-help", "temporarily unavailable");
  assert.doesNotMatch(await reader.locator("#publication-step-label").innerText(), /and sign/i);
  await reader.locator("#feed-create-form").evaluate(form => {
    const check = document.createElement("input");
    Object.assign(check, { type: "checkbox", id: "sign-feed-publisher", checked: true });
    form.append(check);
  });
  await reader.locator("#feed-create-button").click();
  await message(reader, "#feed-create-message", "Publisher signing is unavailable");
  assert.equal(await stored(reader, FEED_STORAGE_KEY), savedFeed);
  await reader.locator("#sign-feed-publisher").evaluate(node => node.remove());
  await reader.locator("#feed-create-button").click();
  await message(reader, "#feed-preview", "1 active");
  assert.equal(await stored(reader), saved);
});

// Opt-in offline Pages review. An unavailable deployment pin is never used as a fixture.
if (process.env.PINHIVE_STATIC_REVIEW === "1") {
  const { preparePagesReview } = await import("../tools/pages-static.mjs");
  const { withdrawalDocument } = await import("../tools/pages.mjs");
  const reviews = new Map();
  async function loadProfile(enabled) {
    const review = await preparePagesReview(enabled ? primary : "restricted-wallet-free");
    if (!enabled || process.env.PINHIVE_STORED_PAGES !== "1") return review;
    const { readPagesCandidate } = await import("../tools/pages-distribution.mjs");
    const stored = await readPagesCandidate();
    assert.equal(stored.manifest.toString(), review.manifest);
    assert.deepEqual(stored.files, review.files);
    return { ...review, files: stored.files };
  }
  const get = enabled => {
    if (!reviews.has(enabled)) reviews.set(enabled, loadProfile(enabled));
    return reviews.get(enabled);
  };

  async function sampleTab(browser, enabled, mode = "ordinary") {
    const current = await get(enabled), alternate = await get(!enabled);
    const state = { files: current.files, paths: [], checks: new Set(), blocked: [] };
    const context = await browser.newContext({ serviceWorkers: "block", offline: true, reducedMotion: "reduce",
      javaScriptEnabled: !mode.includes("disabled"), acceptDownloads: mode === "save-fixture" });
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    // Record counts only. No live extension, real accounts or retained browser state.
    await page.addInitScript(() => {
      if (location.hostname !== "pinhive.xyz") return;
      const seen = window.fixtureActivity = { storage: 0, provider: 0 };
      for (const name of ["sessionStorage", "localStorage"]) {
        const original = Object.getOwnPropertyDescriptor(window, name);
        if (!original?.get || !original.configurable) throw Error("Storage instrumentation unavailable");
        Object.defineProperty(window, name, { ...original, get() { seen.storage++; return original.get.call(window); } });
      }
      Object.defineProperty(window, "ethereum", { configurable: true,
        get() { seen.provider++; return undefined; }, set(value) { Object.defineProperty(window, "ethereum", { value }); } });
      addEventListener("eip6963:requestProvider", () => seen.provider++);
    });
    const frame = '<iframe name="subject" ' + (mode === "sandbox" ? "sandbox" :
      mode === "sandbox-scripts" ? 'sandbox="allow-scripts"' : "") + ' src="' + site + '/"></iframe>';
    const parent = mode === "same" ? site + "/test-frame" : "https://outer.invalid/";
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.url() === parent || request.url() === "https://inner.invalid/") {
        return route.fulfill({ contentType: "text/html", body: mode === "nested" && request.url() === parent ?
          '<iframe src="https://inner.invalid/"></iframe>' : frame });
      }
      // An activated, signed Downloads panel independently checks this one URL.
      if (request.method() === "GET" && /^https:\/\/api\.github\.com\/repos\/GeoffStengel\/pin_hive\/releases\/tags\/connect-v\d+(?:\.\d+){3}$/.test(url.href) &&
          state.files.get("index.html")?.includes(url.href)) return route.abort("internetdisconnected");
      if (request.method() !== "GET" || url.origin !== site) {
        state.blocked.push(request.resourceType());
        return route.abort();
      }
      const name = url.pathname.slice(1) || "index.html";
      state.paths.push(name);
      if (name === "pinhive-current.txt") {
        if (state.outage === "intermittent") { state.outage = null; return route.abort("failed"); }
        if (state.outage === "offline") return route.abort("internetdisconnected");
        if (state.outage === "busy") return route.fulfill({ status:503, body:"unavailable" });
        if (state.checks.has(url.search) || !/^\?check=[a-f0-9-]{36}$/.test(url.search) ||
            request.headers().referer || request.headers().cookie) state.blocked.push("release request");
        state.checks.add(url.search);
        if (state.delay) await state.delay;
      }
      const leaf = name.split("/").at(-1);
      // Routing disables Edge's HTTP cache. Model a previously cached asset
      // until its max-age boundary. A unique marker goes to the new origin.
      const cached = state.cache?.age < 600 && name !== "pinhive-current.txt" && state.cache.files.has(name);
      let body = (cached ? state.cache.files : state.files).get(name);
      if (leaf === "style.css" && state.styleDelay) await state.styleDelay;
      if (mode === "old-marker" && name === "pinhive-current.txt") body = alternate.files.get(name);
      if (mode === "malformed-marker" && name === "pinhive-current.txt") body = "invalid";
      if (mode === "missing-" + leaf) body = null;
      if (mode === "swap-" + leaf) {
        // Both profiles intentionally share identical Digital Network CSS.
        // Substitute a different valid stylesheet, not the same bytes under a new path.
        const other = alternate.files.get(alternate.revision + "/" + leaf);
        body = leaf === "style.css" ? Buffer.concat([other, Buffer.from("\nbody{display:none}")]) : other;
      }
      if (mode === "mixed-shell" && name === "index.html")
        body = body.toString().replace('data-revision="' + current.revision, 'data-revision="' + alternate.revision);
      if (mode === "redirect" && name === "pinhive-current.txt")
        return route.fulfill({ status: 302, headers: { location: site + "/other" } });
      if (!body) return route.fulfill({ status: 404, contentType: "text/html; charset=utf-8",
        headers: { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'" },
        body: "<!doctype html><title>Missing</title>" });
      const type = mode === "marker-mime" && name === "pinhive-current.txt" ? "text/html" :
        mode === "bad-mime" && leaf === "app.js" ? "text/plain" :
        name.endsWith(".js") ? "application/javascript" : types[extname(name)] ?? "text/plain";
      return route.fulfill({ contentType: type === "image/png" ? type : type + "; charset=utf-8", body,
        headers: { "cache-control": "max-age=600", age: cached ? String(state.cache.age) : "0" } });
    });
    return { page, context, state, parent, current, alternate };
  }

  async function blockedShell(page) {
    await page.locator("html[data-release-blocked] #status-website").waitFor();
    assert.equal(await page.locator("body > [role=alert], body > .brand-name").count(), 0);
    assert.equal(await page.locator(".app-frame").isVisible(), true);
    assert.equal(await page.locator("#cid-input").evaluate(el => !!el.closest("[inert]")), true);
    assert.equal(await page.locator("#status-icons button").count(), 3);
    await page.locator("#status-website").click();
    await page.locator("#status-panel:popover-open").waitFor();
    assert.match(await page.locator("#status-detail").innerText(), /Actions are disabled/);
    await page.locator("#status-close").click();
  }

  async function downloadLocked(page) {
    const control = page.locator("#download-connect");
    assert.equal(await control.getAttribute("href"), null);
    assert.equal(await control.evaluate(el => el.matches("button:disabled,a[aria-disabled=true]")), true);
  }

  for (const enabled of [true, false]) {
    const profile = enabled ? primary : "restricted-wallet-free";
    test("Pages static Edge rejects framed and partial startup " + profile, { timeout: 90000 }, async t => {
      const open = await offlineBrowser(t, (await get(enabled)).files);
      const { browser } = await open();
      const frames = ["same", "cross", "nested", "sandbox", "sandbox-scripts", "frame-disabled"];
      const failures = ["disabled", "missing-start.js", "missing-app.js", "missing-style.css",
        "missing-pinhive-current.txt", "swap-start.js", "swap-app.js", "swap-style.css", "mixed-shell",
        "old-marker", "malformed-marker", "marker-mime", "bad-mime", "redirect"];
      for (const mode of [...frames, ...failures]) {
        const { page, context, parent, state } = await sampleTab(browser, enabled, mode);
        try {
          const framed = frames.includes(mode);
          await page.goto(framed ? parent : site);
          const target = framed ? page.frame({ name: "subject" }) : page.mainFrame();
          assert.ok(target, mode);
          if (["old-marker", "malformed-marker", "marker-mime", "missing-pinhive-current.txt", "redirect"].includes(mode)) {
            await blockedShell(target);
            assert.equal(await target.locator("[data-local-pin-interface]").count(), 0);
          } else {
            if (["missing-style.css", "swap-style.css", "missing-app.js", "swap-app.js", "mixed-shell", "bad-mime"].includes(mode))
              await target.locator("html[data-release-blocked]").waitFor({state:"attached"});
            assert.equal(await target.locator("form,button,input,[data-local-pin-interface],body > [role=alert]").count(), 0, mode);
          }
          const counts = await target.evaluate(() => window.fixtureActivity);
          if (!mode.includes("disabled") && mode !== "sandbox") assert.deepEqual(counts, { storage: 0, provider: 0 }, mode);
          assert.deepEqual(state.blocked, [], mode);
          if (framed) assert.ok(state.paths.every(name => name === "index.html" || name.endsWith("/start.js")), mode);
          if (mode === "bad-mime" || mode === "swap-app.js") assert.ok(state.paths.some(n => n.endsWith("/app.js")), mode);
        } finally { await context.close(); }
      }
      t.diagnostic(profile + " · " + frames.length + " frame and " + failures.length + " incomplete startup cases");
    });

    test("Pages static Edge keeps responsive guest and returning sessions consistent " + profile, async t => {
      const open = await offlineBrowser(t, (await get(enabled)).files);
      const { browser } = await open();
      const { page, context, state, alternate, current } = await sampleTab(browser, enabled);
      t.after(() => context.close());
      const errors = [];
      page.on("pageerror", error => errors.push(error.stack?.slice(0, 520) ?? error.name));
      await page.goto(site);
      const ready = () => page.locator('html[data-local-pin-interface=guest] body:not([inert]) #pin-tab').waitFor();
      await ready();
      assert.equal(await page.locator("#app-version").textContent(), "v" + APP_VERSION);
      assert.equal(await page.locator("#connect-wallet-button").count(), Number(enabled));
      await downloadLocked(page);
      assert.equal(await page.locator(".preview-palettes,#preview-source").count(), 0);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--background").trim()), "#0d1020");
      for (const width of [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920, 844]) {
        await page.setViewportSize({ width, height: width === 844 ? 390 : 844 });
        for (const id of ["pin-tab", "storage-tab", "storage-personal-tab"]) {
          await page.locator("#" + id).click();
          assert.ok(await page.evaluate(() => {
            const s = document.querySelector("main"), f = document.querySelector(".app-frame").getBoundingClientRect();
            return document.documentElement.scrollWidth <= innerWidth + 1 && s.scrollWidth <= s.clientWidth + 1 &&
              Math.abs(f.right + f.left - innerWidth) <= 1;
          }), id + " at " + width);
        }
      }
      if (!enabled) assert.equal(await page.evaluate(() => window.fixtureActivity.provider), 0);
      await page.locator("#pin-tab").click();
      await page.locator("#cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
      await page.locator("#cid-input").press("Enter");
      await page.evaluate(() => localStorage.setItem("fixture-return", "retained"));
      const previousChecks = state.checks.size;
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await page.waitForFunction(() => !document.documentElement.hasAttribute("data-release-checking"));
      assert.ok(state.checks.size > previousChecks);
      assert.equal(await page.locator("#cid-input").inputValue(), FOUNDING_PUBLICATION_SOURCE.checkpoint);
      state.files = alternate.files;
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await blockedShell(page);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator("#main-content[inert]").count(), 1);
      await page.reload();
      await ready();
      assert.equal(await page.locator("#connect-wallet-button").count(), Number(!enabled));
      state.files = current.files;
      await page.reload();
      await ready();
      assert.equal(await page.locator("#connect-wallet-button").count(), Number(enabled));
      state.files = new Map([["index.html", Buffer.from(withdrawalDocument)]]);
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await blockedShell(page);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator("#main-content[inert]").count(), 1);
      await page.reload();
      assert.equal(await page.locator("form,input,button,script").count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem("fixture-return")), "retained");
      assert.ok(state.checks.size >= 5, JSON.stringify([state.checks.size, state.paths.map(path => path.split("/").at(-1))]));
      assert.deepEqual([errors, state.blocked], [[], []]);
    });
  }

  for (const enabled of [true, false]) test("Pages static Edge pauses on network loss and retries safely " + enabled, async t => {
    const open = await offlineBrowser(t, (await get(enabled)).files);
    const { browser } = await open();
    const { page, context, state, alternate } = await sampleTab(browser, enabled);
    t.after(() => context.close());
    const paused = page.locator("html[data-release-paused]");
    const ready = page.locator("html:not([data-release-paused]) body:not([inert]) #cid-input");
    state.outage = "offline";
    await page.goto(site);
    await paused.waitFor({state:"attached"});
    assert.equal(await page.locator("#cid-input").isVisible(), true);
    assert.equal(await page.locator("#main-content[inert]").count(), 1);
    await page.locator("#status-website").click();
    assert.match(await page.locator("#status-detail").innerText(), /retry automatically/);
    await page.keyboard.press("Escape");
    assert.deepEqual(await page.evaluate(() => window.fixtureActivity), {storage:0, provider:0});
    state.outage = null;
    await ready.waitFor();
    for (const [width, outage] of [[320,"busy"],[1366,"offline"],[390,"intermittent"]]) {
      await page.setViewportSize({width,height:768});
      await page.locator("#cid-input").fill("retained during outage");
      state.outage = outage;
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await paused.waitFor({state:"attached"});
      assert.equal(await page.locator("#cid-input").inputValue(), "retained during outage");
      assert.ok(await page.locator("#cid-input").isEditable());
      await page.locator("#cid-input").fill("draft preserved offline");
      assert.equal(await page.locator("#cid-input").inputValue(),"draft preserved offline");
      await page.locator("#cid-input").fill("retained during outage");
      assert.equal(await page.locator("dialog[open],:popover-open").count(), 0);
      await page.locator("#status-website").press("Enter");
      await page.locator("#status-panel:popover-open").waitFor();
      assert.equal(await page.locator("#app-settings[open]").count(), 0);
      assert.match(await page.locator("#status-website").getAttribute("aria-label"), /actions paused/);
      await page.keyboard.press("Escape");
      assert.ok(await paused.count());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      state.outage = null;
      await ready.waitFor();
      assert.equal(await ready.inputValue(), "retained during outage");
      assert.equal(await ready.evaluate(e => !!e.closest("[inert]")), false);
      await page.locator("#status-website").press("Enter");
      await page.locator("#status-panel:popover-open").waitFor();
      await page.keyboard.press("Escape");
    }
    await page.locator("#cid-input").waitFor();
    state.files = alternate.files;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await blockedShell(page);
    assert.equal(await page.locator("#cid-input").inputValue(), "retained during outage");
  });

  test("Pages static Edge bounds automatic attempts and never replays a paused wallet request", {timeout:30000}, async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true);
    t.after(() => context.close());
    const fixture = await syntheticProvider(page, 10n ** 18n, true);
    await page.goto(site + "/#my-hive");
    await message(page, "#hive-access-note", "Sign a message");
    const attempts = () => state.paths.filter(p => p === "pinhive-current.txt").length;
    const start = attempts();
    state.outage = "offline";
    await page.locator("#hive-welcome button").press("Enter");
    await page.locator("html[data-release-paused]").waitFor({state:"attached"});
    await page.waitForTimeout(14000);
    assert.equal(attempts() - start, 8); // Original and three retries, each with one diagnostic.
    assert.equal(await page.locator("dialog[open],:popover-open").count(), 0);
    assert.equal(await page.locator("#hive-welcome button").innerText(), "Connect");
    state.outage = null;
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await page.locator("html:not([data-release-paused]) #hive-welcome").waitFor();
    assert.equal(attempts() - start, 9);
    // A new offline event invalidates a check already in flight on tab return.
    const delayed = Promise.withResolvers();
    state.delay = delayed.promise;
    await page.evaluate(() => {
      dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
      dispatchEvent(new Event("offline"));
    });
    delayed.resolve();
    await page.locator("html[data-release-paused]").waitFor({state:"attached"});
    await page.locator("html:not([data-release-paused]) #hive-welcome").waitFor();
    assert.equal(attempts() - start, 11);
    assert.deepEqual([fixture.connections ?? 0,fixture.proofs,fixture.attempts,fixture.unexpected,state.blocked], [0,0,0,0,[]]);
  });

  test("Pages static Edge preserves the Content Viewer through startup and shares one wallet connection", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    for (const width of [390, 1366]) {
      const { page, context, state } = await sampleTab(browser, true);
      t.after(() => context.close());
      const fixture = await syntheticProvider(page, 10n ** 18n, true);
      fixture.address = null;
      await page.setViewportSize({ width, height: 844 });
      const header = page.locator("#connect-wallet-button");
      const wallet = page.locator("#settings-wallet-button");
      const guide = page.locator("#pin-preview-empty.viewer-guide");
      const layout = () => page.evaluate(() => ["#pin-viewer-section", "#pin-preview-empty",
        "#pin-preview-empty button", "#inspect-offline-cid", "#pin-entry-actions"].map(selector => {
        const [el, duplicate] = document.querySelectorAll(selector);
        if (!el || duplicate) throw Error("Missing or duplicate viewer element " + selector);
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      }));
      const hold = Promise.withResolvers();
      state.delay = hold.promise;
      let initial;
      try {
        await page.goto(site, { waitUntil: "domcontentloaded" });
        await page.locator("#main-content[inert] .viewer-guide").waitFor();
        assert.equal(await guide.locator("h3").innerText(), "Connect wallet if needed");
        assert.equal(await guide.locator("button").innerText(), "Connect");
        assert.equal(await page.locator("#preview-entered-cid").innerText(), "Inspect CID");
        assert.deepEqual(await page.evaluate(() => window.fixtureActivity), { storage: 0, provider: 0 });
        initial = await layout();
      } finally { hold.resolve(); }
      await page.locator("html[data-local-pin-interface=guest] body:not([inert]) .viewer-guide").waitFor();
      assert.deepEqual(await layout(), initial);
      assert.ok(initial[2][3] >= 44 && initial[3][3] >= 44);
      const viaHeader = width === 1366;
      if (viaHeader) {
        await header.click();
        assert.ok(await wallet.isHidden());
        assert.deepEqual([fixture.connections ?? 0, fixture.proofs], [0, 0]);
        await page.locator("#wallet-dropdown:popover-open #verify-access").click();
      } else await guide.getByRole("button", { name: "Connect", exact: true }).click();
      await message(page, ".viewer-guide h3", "Offline inspection available");
      assert.equal(await wallet.textContent(), "Disconnect wallet");
      assert.match(await header.getAttribute("aria-label"), /Wallet settings for 0x/);
      assert.deepEqual([fixture.connections, fixture.proofs], [1, 1]);
      assert.equal(await page.locator("button:visible").filter({hasText:/^Verify ownership$/i}).count(), 0);
      if (viaHeader) await page.keyboard.press("Escape");
      await page.locator("#wallet-dropdown").waitFor({state:"hidden"});
      assert.equal(await guide.getByRole("button").count(), 0);
      if (!viaHeader) await page.locator("#inspect-offline-cid:focus").waitFor();
      await page.locator("#storage-tab").click();
      await page.locator("#storage-personal-tab").click();
      await page.locator("#storage-dashboard").waitFor();
      await page.locator("#pin-tab").click();
      assert.deepEqual([fixture.connections, fixture.proofs, fixture.unexpected], [1, 1, 0]);
      await header.click();
      await wallet.click();
      await message(page, ".viewer-guide h3", "Connect wallet if needed");
      assert.equal(await header.getAttribute("aria-label"), "Wallet menu");
      assert.deepEqual(state.blocked, []);
    }
  });

  for (const width of [390, 1366]) test("Pages static Edge My Hive, status and Desktop settings at " + width, async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true);
    t.after(() => context.close());
    const fixture = await syntheticProvider(page, 10n ** 18n, true);
    fixture.address = null;
    const capture = async name => {
      if (process.env.PINHIVE_UI_REVIEW !== "1") return;
      const output = join(root, "test-results/header");
      await mkdir(output, {recursive:true});
      await writeFile(join(output, name + "-" + width + ".png"), await page.screenshot({animations:"disabled"}));
    };
    const welcome = page.locator("#hive-welcome");
    const action = welcome.locator("button");
    const cards = page.locator(".hive-dashboard button");
    await page.setViewportSize({width, height:width === 390 ? 844 : 900});
    await page.goto(site + "/#my-hive");
    await welcome.waitFor();
    await page.waitForFunction(() => [...document.images].every(i => i.complete));
    assert.equal(await action.innerText(), "Connect");
    assert.equal(await page.locator("#wallet-button-label").textContent(), "Wallet");
    const centered = () => page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const header = box(".app-header"), icons = box(".connect-icons"), actions = box(".app-header-actions");
      return Math.abs(icons.left + icons.right - header.left - header.right) <= 1 &&
        (icons.right <= actions.left || actions.bottom <= icons.top);
    });
    assert.equal(await cards.count(), 3);
    assert.equal(await cards.locator("strong:visible").count(), 0);
    assert.equal(await page.locator("#self-reported-pin-count").isVisible(), false);
    assert.equal(await page.locator("#my-pins-guest a").getAttribute("href"), "#explore");
    assert.equal(await page.locator(".connect-icon").count(), 3);
    assert.deepEqual(await page.locator(".connect-icon").evaluateAll(items => items.map(item =>
      getComputedStyle(item).color)), Array(3).fill("rgb(130, 153, 156)"));
    assert.equal(await page.locator("#local-companion-summary").innerText(), "IPFS Desktop disconnected");
    await capture("welcome");
    for (const w of [320, 360, 375, 390, 414, 429, 430, 600, 768, 1024, 1280, 1440, 1920, width]) {
      await page.setViewportSize({width:w, height:w === 390 ? 844 : 900});
      assert.ok(await centered(), "status center at " + w);
      const boxes = await cards.evaluateAll(items => items.map(item => item.getBoundingClientRect()));
      assert.equal(boxes[0].y === boxes[2].y, w >= 640);
      assert.ok(await page.evaluate(() => {
        const header = document.querySelector(".app-header");
        return [document.documentElement, header, document.querySelector("main")].every(node => node.scrollWidth <= node.clientWidth + 1) &&
          [...document.querySelectorAll(".connect-icon, #hive-welcome button, [data-hive]")].every(button => {
            const rect = button.getBoundingClientRect();
            return rect.height >= 44 && rect.width >= 44 && rect.right <= innerWidth;
          });
      }), "controls at " + w);
    }
    if (width === 390) await page.setViewportSize({width:320, height:640});
    await cards.first().press(width === 390 ? "ArrowDown" : "ArrowRight");
    await page.locator("#community").waitFor();
    assert.ok(await page.evaluate(() => document.querySelector("#community h2").getBoundingClientRect().bottom <
      document.querySelector("main").getBoundingClientRect().bottom));
    await cards.nth(1).press("Home");
    await page.setViewportSize({width,height:width === 390 ? 844 : 900});
    for (const [key, label] of [["drive","Not checked"],["identity","Unverified"],["website","Disconnected"]]) {
      const icon = page.locator("#status-" + key);
      assert.match(await icon.getAttribute("aria-label"), new RegExp(label));
      assert.notEqual(await icon.getAttribute("data-confirmed"), "true");
      await icon.press("Enter");
      const panel = page.locator("#status-panel:popover-open");
      await panel.waitFor();
      assert.equal(await page.locator("#app-settings").isVisible(), false);
      assert.equal(await icon.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator("#status-state").innerText(), label);
      assert.equal(await panel.locator("#status-close:focus").count(), 1);
      assert.equal(await panel.locator("#status-local,#status-refresh,#status-disconnect").count(), 0);
      assert.equal((await panel.boundingBox()).width, Math.min(width - 24, 370));
      const anchor = await icon.boundingBox();
      assert.ok((await panel.boundingBox()).y >= anchor.y + anchor.height);
      if (key === "website") {
        assert.match(await panel.innerText(), /No public Connect installer/);
        await capture("status");
      }
      if (key === "drive") await page.keyboard.press("Escape");
      else await page.locator("#status-close").click();
      await panel.waitFor({state:"hidden"});
      assert.equal(await icon.evaluate(b => b === document.activeElement), true);
      await icon.click();
      await page.mouse.click(4, 4);
      await panel.waitFor({state:"hidden"});
      await icon.click();
      await panel.locator("summary").click();
      assert.match(await panel.innerText(), /address and code match/);
      assert.equal(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
      await panel.getByRole("button", {name:key === "drive" ? "Downloads" : "Connection troubleshooting"}).click();
      await panel.waitFor({state:"hidden"});
      await page.locator(key === "drive" ? "#settings-downloads[open]" : "#guide-troubleshoot[open]").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await icon.evaluate(b => b === document.activeElement), true);
      await page.locator("#settings-button").click();
      const section = page.locator('#app-settings[open] [data-settings-section="connection"][open]');
      await section.waitFor();
      const desktop = section.locator(".desktop-install");
      assert.equal(await desktop.getAttribute("href"), "https://github.com/ipfs/ipfs-desktop/releases");
      assert.equal(await desktop.locator("svg").count(), 1);
      assert.equal(await section.locator("a:visible").count(), 2);
      if (key === "drive") {
        await capture("settings");
        await section.locator('a[href="#settings-downloads"]').press("Enter");
        await page.locator("#settings-downloads[open]").waitFor();
        await downloadLocked(page);
      } else {
        await section.getByText("Connection troubleshooting").click();
        await page.locator("#guide-troubleshoot[open]").waitFor();
      }
      await page.keyboard.press("Escape");
    }
    assert.deepEqual([fixture.connections ?? 0,fixture.proofs,fixture.attempts], [0,0,0]);
    fixture.declineProof = true;
    await action.press("Enter");
    await message(page, "#hive-access-note", "Signature declined");
    assert.ok(await centered());
    assert.equal(await page.locator("#wallet-button-label").textContent(), "Wallet");
    assert.ok(await page.locator("#wallet-dropdown").isHidden());
    await page.locator("#status-identity").click();
    await page.locator("#status-panel:popover-open").waitFor();
    assert.equal(await page.locator("#status-state").textContent(), "Unverified");
    assert.equal(fixture.proofs, 0);
    await page.keyboard.press("Escape");
    assert.equal(await cards.locator("strong:visible").count(), 0);
    assert.equal(await action.innerText(), "Connect");
    fixture.declineProof = false;
    await action.press("Enter");
    await welcome.waitFor({state:"hidden"});
    assert.equal(await cards.locator("strong:visible").count(), 3);
    assert.equal(await page.locator(".connect-icon[data-confirmed=true]").count(), 0);
    await page.locator("#connect-wallet-button").click();
    await page.locator("#settings-wallet-button").click();
    await welcome.waitFor();
    assert.equal(await action.innerText(), "Connect");
    await page.keyboard.press("Escape");
    fixture.balance = 10n ** 18n - 1n;
    await action.click();
    await message(page, "#hive-access-note", "Insufficient balance");
    assert.equal(await action.innerText(), "Connect");
    assert.equal(await cards.locator("strong:visible").count(), 0);
    // Disconnect is tab-local. The fixture still returns the account from eth_accounts.
    assert.deepEqual([fixture.connections,fixture.proofs,fixture.attempts,fixture.unexpected,state.blocked], [1,1,0,0,[]]);
  });

  test("Pages static Edge opens the first-pin fixture and saves only the verified file bytes", async t => {
    const { block, parent, archive } = await import("./viewer-fixture.mjs");
    const file = await block("untrusted file");
    const folder = await parent([["sample.txt", file]]);
    const car = archive(folder, file);
    const sha = bytes => createHash("sha256").update(bytes).digest("hex");
    assert.equal(sha(car), "ef697a04129b756c7263c97655e28ad86f6820ef31f2c7c6929a0741ccdc0493");
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true, "save-fixture");
    t.after(() => context.close());
    const fixture = await exercisePublicInspection(page);
    await page.getByRole("button", {name:"Close viewer"}).click();
    const input = page.locator("#cid-input");
    await input.fill(folder.cid.toString());
    const inspect = async buffer => {
      await input.press("Enter");
      await page.locator(".viewer-import input").setInputFiles({
        name:"sample.car", mimeType:"application/octet-stream", buffer
      });
    };
    const broken = Buffer.from(car);
    broken[broken.length - 1] ^= 1;
    await inspect(broken);
    await message(page, "#offline-cid-status", "Cannot verify this content");
    assert.equal(await page.locator("#viewer-save").count(), 0);
    await inspect(car);
    await page.getByRole("button", {name:/File . sample\.txt/}).click();
    await message(page, ".viewer-content", "untrusted file");
    const [saved] = await Promise.all([page.waitForEvent("download"), page.locator("#viewer-save").click()]);
    assert.equal(saved.suggestedFilename(), "pinhive-" + file.cid + ".bin");
    const bytes = await readFile(await saved.path());
    assert.equal(bytes.length, 14);
    assert.equal(sha(bytes), "5d5291825b2ad9bd65c806621d8908b5cc8b15d8b2c83c6bfe3b3abc836a224d");
    await saved.delete();
    await message(page, ".viewer-message", "original .bin file is untrusted");
    assert.deepEqual([state.blocked, fixture.attempts, fixture.unexpected], [[],0,0]);
  });

  test("Pages static Edge hides protected data when a verified session loses its marker", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true);
    t.after(() => context.close());
    const fixture = await syntheticProvider(page, 10n ** 18n, true);
    await page.goto(site + "/#storage/personal");
    const area = page.locator("#personal-access");
    await message(page, "#personal-access [data-access-message]", "Sign a message");
    await area.locator("button").click();
    await page.locator("#storage-dashboard").waitFor();
    state.outage = "offline";
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.locator("html[data-release-paused]").waitFor({state:"attached"});
    assert.equal(await page.locator("#storage-dashboard").isVisible(), false);
    assert.equal(await area.locator('[data-eligible="true"]').count(), 0);
    assert.equal(await page.locator("#connect-wallet-button").getAttribute("aria-label"), "Wallet menu");
    state.outage = null;
    await page.locator("html:not([data-release-paused]) #personal-access").waitFor();
    assert.equal(await page.locator("#storage-dashboard").isVisible(), false);
    assert.equal(fixture.proofs, 1);
    assert.equal(fixture.attempts, 0);
  });

  test("Pages static Edge simulates the 600-second boundary for update, rollback and withdrawal", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state, current, alternate } = await sampleTab(browser, true);
    t.after(() => context.close());
    const errors = [];
    page.on("pageerror", e => errors.push(e.name));
    await page.addInitScript(() => {
      const original = window.fetch;
      window.fetch = function (url, options) {
        if (String(url).includes("/pinhive-current.txt?")) {
          const policy = [options.cache, options.credentials, options.redirect, options.mode];
          if (options.integrity) window.markerPolicy = policy;
          else window.diagnosticPolicy = policy;
        }
        return original.call(this, url, options);
      };
    });
    const maintenance = new Map([["index.html", Buffer.from(withdrawalDocument)]]);
    for (const [prior, next] of [[current.files, alternate.files], [alternate.files, current.files],
      [current.files, maintenance]]) {
      state.files = next;
      state.cache = { files: prior, age: 599 };
      const checks = state.checks.size;
      await page.goto(site + "/index.html");
      await blockedShell(page);
      // Edge rejects a wrong SRI marker as a network error. Only the first
      // request can authorize. One diagnostic distinguishes transport loss.
      const attempts = state.checks.size - checks;
      assert.ok(attempts === 1 || attempts === 2);
      if (attempts === 2) assert.deepEqual(await page.evaluate(() => window.diagnosticPolicy),
        ["no-store", "omit", "manual", "same-origin"]);
      assert.deepEqual(await page.evaluate(() => window.markerPolicy), ["no-store", "omit", "error", "same-origin"]);
      assert.deepEqual(await page.evaluate(() => window.fixtureActivity), { storage: 0, provider: 0 });
      assert.equal(await page.locator("#main-content[inert]").count(), 1);
      state.cache.age = 600;
      state.paths.length = 0;
      await page.reload();
      if (next === maintenance) {
        assert.deepEqual(state.paths, ["index.html"]);
        assert.equal(await page.locator("form,input,button,script").count(), 0);
      } else {
        await page.locator('html[data-local-pin-interface="guest"] body:not([inert]) #pin-tab').waitFor();
        assert.equal(await page.locator("#connect-wallet-button").count(), Number(next === current.files));
        assert.ok(state.paths.every(path => next.has(path)));
        assert.equal(state.checks.size, checks + attempts + 1);
      }
    }
    assert.deepEqual([errors, state.blocked], [[], []]);
  });

  test("Pages static Edge checks the isolated rehearsal origin with synthetic ownership only", async t => {
    const { rehearsalHandler, rehearsalOrigin } = await import("../tools/wallet-rehearsal.mjs");
    const handle = await rehearsalHandler();
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const context = await browser.newContext({ serviceWorkers: "block", offline: true, reducedMotion: "reduce", acceptDownloads: false });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.name));
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== rehearsalOrigin) { errors.push("off-origin"); return route.abort(); }
      const doc = request.isNavigationRequest();
      // Offline interception has no socket. Supply its address and the browser's
      // expected fetch metadata. Negative HTTP cases run separately.
      let status, headers, body;
      handle({ method: request.method(), url: url.pathname + url.search,
        socket: { localAddress: url.hostname, remoteAddress: url.hostname },
        headers: { ...request.headers(), host: url.host, "sec-fetch-site": doc ? "none" : "same-origin",
          "sec-fetch-mode": doc ? "navigate" : "cors", "sec-fetch-dest": doc ? "document" : request.resourceType() } },
      { writeHead(code, fields) { status = code; headers = { ...fields }; return this; }, end(data) { body = data; } });
      if (status !== 200) errors.push(status);
      delete headers["Content-Length"];
      return route.fulfill({ status, headers, body });
    });
    await page.addInitScript(() => {
      const now = Date.now;
      window.fixtureOffset = 0;
      Date.now = () => now() + window.fixtureOffset;
    });
    const fixture = await exercisePublicInspection(page, rehearsalOrigin);
    assert.equal(await page.title(), "LOCAL TEST · PinHive");
    assert.equal(await page.locator("#request-panel[inert],#publication-composer[inert]").count(), 2);
    await downloadLocked(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("#storage-tab").click();
    await page.locator("#storage-personal-tab").click();
    const status = text => message(page, "#personal-access [data-access-message]", text);
    const change = (name, value) => page.evaluate(([event, arg]) => window.fixtureEvent(event, arg), [name, value]);
    const verify = page.locator("#personal-access button");
    await status("MOOP Verified");
    await page.evaluate(() => { window.fixtureOffset += 28_800_000; window.dispatchEvent(new Event("focus")); });
    await status("Verification expired");
    fixture.declineProof = true;
    await verify.click();
    await status("declined");
    fixture.declineProof = false;
    await verify.click();
    await status("MOOP Verified");
    fixture.chain = "0x89";
    await change("chainChanged", fixture.chain);
    await status("Switch your wallet");
    fixture.chain = "0x1";
    fixture.failure = true;
    await change("chainChanged", fixture.chain);
    await status("could not be verified");
    fixture.failure = false;
    await verify.click();
    await status("MOOP Verified");
    fixture.address = "0x" + "b".repeat(40);
    fixture.balance = 10n ** 18n - 1n;
    await change("accountsChanged", [fixture.address]);
    await status("Insufficient balance");
    assert.ok(await page.locator("#storage-dashboard").isHidden());
    await page.locator("#connect-wallet-button").click();
    await page.locator("#wallet-provider-select").press("End");
    await page.keyboard.press("Escape");
    await status("Connect an Ethereum wallet");
    assert.deepEqual([fixture.proofs, fixture.attempts, fixture.unexpected], [3, 0, 0]);
    assert.deepEqual(errors, []);
  });

  test("Pages static Edge revokes an open archive when mainnet or account eligibility changes", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true);
    t.after(() => context.close());
    const errors = [];
    page.on("pageerror", e => errors.push(e.name));
    const fixture = await exercisePublicInspection(page);
    const change = (name, value) => page.evaluate(([event, arg]) => window.fixtureEvent(event, arg), [name, value]);
    const guide = text => message(page, ".viewer-guide", text);
    const closed = async () => {
      assert.equal(await page.locator(".viewer-import, .static-viewer").count(), 0);
      assert.ok(await page.locator("#storage-dashboard").isHidden());
    };
    fixture.chain = "0x89";
    await change("chainChanged", fixture.chain);
    await guide("Switch your wallet to Ethereum mainnet");
    await closed();
    fixture.failure = true;
    fixture.chain = "0x1";
    await change("chainChanged", fixture.chain);
    await guide("balance could not be verified");
    await closed();
    fixture.failure = false;
    assert.equal(fixture.proofs, 1);
    await page.locator(".viewer-guide").getByRole("button", { name: "Connect", exact: true }).click();
    await guide("Offline inspection available");
    await page.locator("#cid-input").press("Enter");
    await page.locator(".viewer-import input").waitFor();
    fixture.address = "0x" + "b".repeat(40);
    fixture.balance = 10n ** 18n - 1n;
    await change("accountsChanged", [fixture.address]);
    await guide("Hold at least 1 MOOP");
    await closed();
    await page.locator("#cid-input").press("Enter");
    await closed();
    assert.deepEqual([fixture.proofs, fixture.attempts, fixture.unexpected], [2, 0, 0]);
    assert.deepEqual([errors, state.blocked], [[], []]);
  });

  // Opt in only for qualification. Exercise the real inactivity timer without
  // advancing either clock, refocusing the page or interacting during the wait.
  if (process.env.PINHIVE_ELAPSED_EXPIRY === "1") {
    test("Pages static Edge expires idle access on the signed deadline", { timeout: 28_850_000 }, async t => {
      const candidate = await get(true);
      assert.equal(candidate.sha256, "f45d5436ddfc070306f97ad0529d6e21e9793d41cb155bcf29411a4a35f29024");
      const open = await offlineBrowser(t, candidate.files);
      const { browser } = await open();
      const { page, context, state } = await sampleTab(browser, true);
      t.after(() => context.close());
      const errors = [];
      page.on("pageerror", e => errors.push(e.name));
      const fixture = await syntheticProvider(page, 10n ** 18n, true);
      await page.goto(site + "/#storage/personal");
      const status = page.locator("#personal-access [data-access-message]");
      await status.filter({ hasText: "Sign a message" }).waitFor();
      const start = Date.now();
      await page.locator("#personal-access button").click();
      await status.filter({ hasText: "MOOP Verified" }).waitFor();
      const dashboard = page.locator("#storage-dashboard");
      assert.ok(await dashboard.isVisible());
      const deadline = fixture.expiresAtMs;
      assert.ok(deadline >= start + 28_799_000 && deadline <= Date.now() + 28_800_000);
      await status.filter({ hasText: "Verification expired" }).waitFor({ timeout: 28_815_000 });
      const end = Date.now();
      t.diagnostic("Elapsed " + (end - start) + " ms. Expired display observed " + (end - deadline) + " ms after signed deadline.");
      assert.ok(end >= deadline && end - deadline < 5000);
      assert.ok(await dashboard.isHidden());
      assert.match(await page.locator(".viewer-guide").textContent(), /Account detected.*Verification expired/);
      assert.deepEqual([fixture.proofs, fixture.attempts, fixture.unexpected], [1, 0, 0]);
      assert.deepEqual([errors, state.blocked], [[], []]);
    });
  }

  test("Pages static Edge paints dark before CSS on first visit and refresh, without a fallback", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true);
    t.after(() => context.close());
    // Capture the compositor directly. page.screenshot waits for fonts,
    // which also waits for the very stylesheet this test deliberately holds.
    const capture = await context.newCDPSession(page);
    const pixel = async () => {
      const { data } = await capture.send("Page.captureScreenshot", {
        format:"png", clip:{x:2, y:2, width:1, height:1, scale:1}
      });
      const png = Buffer.from(data, "base64");
      return page.evaluate(async bytes => {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], {type:"image/png"}));
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      }, Array.from(png));
    };
    for (const refresh of [false, true]) {
      const hold = Promise.withResolvers();
      state.styleDelay = hold.promise;
      const loading = page.waitForRequest(r => r.url().endsWith("/style.css"));
      try {
        const options = {waitUntil:"domcontentloaded"};
        if (refresh) await page.reload(options);
        else await page.goto(site, options);
        await loading;
        assert.deepEqual(await pixel(), [13, 16, 32, 255]);
        assert.equal(await page.locator("body > [role=alert],noscript").count(), 0);
        assert.deepEqual(await page.evaluate(() => window.fixtureActivity), {storage:0, provider:0});
      } finally { hold.resolve(); }
      await page.locator("html[data-local-pin-interface=guest] body:not([inert]) #pin-tab").waitFor();
      // The Digital Network gradient tints the corner after CSS arrives.
      const [r, g, b, alpha] = await pixel();
      assert.ok(Math.max(r, g, b) < 80 && alpha === 255);
    }
  });

  test("Pages static Edge recovers after the initial retry window without an online signal", {timeout:55000}, async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state } = await sampleTab(browser, true);
    t.after(() => context.close());
    await page.goto(site);
    await page.locator("html[data-local-pin-interface=guest] #pin-tab").waitFor();
    await page.locator("#request-preservation").click();
    await page.locator("#cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
    await page.locator("#cid-title").fill("Keep this draft");
    state.outage = "busy";
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.locator("html[data-release-paused]").waitFor({state:"attached"});
    await page.waitForTimeout(14000);
    assert.equal(await page.locator("#cid-title").inputValue(), "Keep this draft");
    state.outage = null;
    await page.locator("html:not([data-release-paused]) #cid-title").waitFor({timeout:35000});
    assert.equal(await page.locator("#cid-title").inputValue(), "Keep this draft");
    assert.equal(await page.locator("#cid-input").inputValue(), FOUNDING_PUBLICATION_SOURCE.checkpoint);
    assert.equal(await page.locator("body > [role=alert]").count(), 0);
  });

  test("Pages static Edge pending status keeps all application code inert and rejects a late update", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state, alternate } = await sampleTab(browser, true);
    t.after(() => context.close());
    let release;
    state.delay = new Promise(resolve => { release = resolve; });
    const requested = page.waitForRequest(req => req.url().startsWith(site + "/pinhive-current.txt?"));
    try {
      await page.goto(site, { waitUntil: "domcontentloaded" });
      await requested;
      assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor,
        getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).visibility]),
        ["rgb(13, 16, 32)", "rgb(13, 16, 32)", "visible"]);
      assert.equal(await page.locator("#cid-input").isVisible(), true);
      assert.equal(await page.locator("#main-content[inert]").count(), 1);
      assert.deepEqual(await page.evaluate(() => window.fixtureActivity), { storage: 0, provider: 0 });
      assert.ok(state.paths.some(p => p.endsWith("/style.css")));
      state.files = alternate.files;
    } finally { release(); }
    await blockedShell(page);
    assert.deepEqual(await page.evaluate(() => window.fixtureActivity), { storage: 0, provider: 0 });
    assert.deepEqual(state.blocked, []);
  });

  for (const exercise of [exercisePublicAccess, exercisePublicInspection]) {
    test("Pages static Edge " + exercise.name, { timeout: 60000 }, async t => {
      const open = await offlineBrowser(t, (await get(true)).files);
      const { browser } = await open();
      const { page, context, state } = await sampleTab(browser, true);
      t.after(() => context.close());
      const errors = [];
      page.on("pageerror", () => errors.push("page error"));
      await exercise(page);
      assert.deepEqual([errors, state.blocked], [[], []]);
    });
  }

  test("Pages static Edge stops withdrawn account and ownership prompts after provider preflight", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    for (const connected of [false, true]) {
      const { page, context, state, alternate } = await sampleTab(browser, true);
      try {
        const errors = [];
        page.on("pageerror", error => errors.push([error.name, error.stack?.match(/app\.js:\d+:\d+/)?.[0]]));
        const fixture = await syntheticProvider(page, 10n ** 18n, true);
        if (!connected) fixture.address = null;
        await page.goto(site + "/#storage/personal");
        const area = page.locator("#personal-access");
        if (connected) await message(page, "#personal-access [data-access-message]", "Sign a message");
        else await area.getByRole("button", { name: "Connect", exact: true }).waitFor();
        const checks = state.checks.size;
        // Change the release while the provider is reading eth_accounts.
        await page.exposeFunction("changeReview", () => { state.files = alternate.files; });
        await page.evaluate(() => {
          const request = window.ethereum.request;
          window.ethereum.request = async args => {
            if (args.method === "eth_accounts") await window.changeReview();
            return request(args);
          };
        });
        await area.locator("button").click();
        await blockedShell(page);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(state.checks.size > checks);
        assert.deepEqual([fixture.connections ?? 0, fixture.proofs, fixture.attempts, fixture.unexpected], [0, 0, 0, 0]);
        assert.deepEqual([errors, state.blocked], [[], []]);
      } finally { await context.close(); }
    }
  });

  test("Pages static Edge rechecks the release before synthetic wallet prompts", async t => {
    const open = await offlineBrowser(t, (await get(true)).files);
    const { browser } = await open();
    const { page, context, state, alternate } = await sampleTab(browser, true);
    t.after(() => context.close());
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack?.slice(0, 400)));
    const fixture = await syntheticProvider(page, 10n ** 18n, true);
    fixture.address = null;
    await page.goto(site + "/#storage/personal");
    const area = page.locator("#personal-access");
    await area.getByRole("button", { name: "Connect", exact: true }).click();
    await message(page, "#personal-access [data-access-message]", "MOOP Verified");
    assert.equal(fixture.connections, 1);
    assert.equal(fixture.proofs, 1);
    await page.locator("#pin-tab").click();
    await page.locator("#request-preservation").click();
    await page.locator("#cid-input").fill(FOUNDING_PUBLICATION_SOURCE.checkpoint);
    await page.locator("#cid-title").fill("Offline guest fixture");
    await page.locator("#prepare-pin-request-button").click();
    state.files = alternate.files;
    await page.locator("#sign-request-button").click();
    await blockedShell(page);
    await page.evaluate(async () => {
      window.fixtureEvent("accountsChanged", []);
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.deepEqual(errors, []);
    assert.equal(await page.locator("#cid-title").inputValue(), "Offline guest fixture");
    assert.equal(fixture.attempts, 0);
    assert.equal(fixture.unexpected, 0);
    assert.deepEqual(state.blocked, []);
  });
}
