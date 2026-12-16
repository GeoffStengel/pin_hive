import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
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
  assert.match(await el("local-companion-connection").innerText(), /cannot access your IPFS node.*Settings → Downloads/);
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
  assert.equal(await gate.getByRole("button", { name: "Connect Wallet" }).count(), Number(enabled));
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
  assert.match(await availability.innerText(), /No public installer yet/);
  assert.match(await availability.innerText(), /Windows 11 x64/);
  assert.match(await availability.innerText(), /Development version 0\.9\.37\.49.*Installer size pending verification/);
  assert.equal(await el("download-connect").getAttribute("href"), null);
  assert.ok(await el("download-connect").isDisabled());
  assert.equal(await availability.locator("a").count(), 1);
  assert.equal(await availability.locator("a").getAttribute("href"), "https://docs.ipfs.tech/install/ipfs-desktop/");
  assert.equal(await availability.locator("a[download],form,input,[onclick]").count(), 0);
  await availability.locator(".help-topic summary").press("Enter");
  assert.match(await availability.innerText(), /Windows Start[\s\S]+Compare the new tab’s address and code/);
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
      assert.equal(await el("setup-state").innerText(), "No node access");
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
      assert.equal(await el("personal-access").getByRole("button", { name: "Connect Wallet" }).count(), Number(enabled));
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
      if (index === 2) assert.match(await el("setup-explain").innerText(), /no public installer/);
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
async function syntheticProvider(page, balance, accessFixture = false) {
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
        assert.equal(payload.message.origin, site);
        assert.equal(payload.message.account, address.toLowerCase());
        assert.equal(payload.message.token, MOOP_CONFIG.tokenAddress);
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
  const fixture = await syntheticProvider(page, 10n ** 18n, true);
  fixture.address = null;
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(site + "/#pin");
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
  await inspect.press("Enter");
  assert.equal(await page.locator("#pin-cid-message").textContent(), "");
  assert.ok(await page.locator(".viewer-guide button:focus").isVisible());
  assert.equal(await page.locator(".viewer-import, #moop-dialog[open]").count(), 0);
  assert.equal(fixture.connections ?? 0, 0);
  const card = page.locator(".viewer-guide");
  const act = name => card.getByRole("button", { name, exact: true }).press("Enter");
  await message(page, ".viewer-guide h3", "Connect your wallet");
  await act("Connect Wallet");
  await message(page, ".viewer-guide h3", "Verify your access");
  await act("Verify Ownership");
  await message(page, ".viewer-guide h3", "Connect your node");
  await act("Connect My Node");
  await page.locator('#app-settings[open] [data-settings-section="connection"][open]').waitFor();
  await page.keyboard.press("Escape");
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
});

test("MOOP Access offline guards dashboard and signing through changes and revocation", { timeout: 60000 }, async t => {
  const open = await accessProfile(t, true);
  const { page } = await open();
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
  await el("personal-access").getByRole("button", { name: "Connect Wallet" }).press("Enter");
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
  await page.locator(".viewer-guide").getByRole("button", { name: "Check MOOP Balance" }).click();
  await message(page, ".viewer-guide h3", "Verify your access");
  await el("storage-tab").click();
  await el("storage-personal-tab").click();
  await status("Sign a message");
  assert.ok(await el("storage-dashboard").isHidden());
  await verify.evaluate(button => button.click());
  assert.equal(fixture.proofs, 0);
  await verify.click();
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
  await page.evaluate(() => { window.fixtureOffset += 301000; window.dispatchEvent(new Event("focus")); });
  await status("Verification expired");
  assert.match(await page.locator(".viewer-guide").textContent(), /Verify your access.*Verification expired/);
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
  assert.equal(await page.locator(".viewer-guide h3").textContent(), "Connect your wallet");
  await el("storage-preview").click();
  assert.ok(await el("save-preferences-button").isEnabled());
  assert.equal(fixture.unexpected, 0);
});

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
