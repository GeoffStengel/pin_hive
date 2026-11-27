import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { Interface, Wallet, ZeroAddress } from "ethers";
import { chromium } from "playwright-core";
import { CID, digest } from "multiformats/basics";
import { APP_CONFIG, MOOP_CONFIG } from "../js/config.js";
import { cidIdentity } from "../js/cid.js";
import { COMPANION_API_VERSION, COMPANION_HOST, COMPANION_PORT, COMPANION_SERVICE } from "../js/companion-config.js";
import { createFeed, identifyFeed, parseFeedJson } from "../js/feeds.js";
import { feedBlockCid, healthGatewayTargets, parseIpnsName } from "../js/gateway.js";
import { startCompanion } from "../companion/server.mjs";
import { createHivePolicy } from "../founding/policy.mjs";
import { FEED_STORAGE_KEY, LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY } from "../js/community-store.js";
import {
  REQUEST_DOMAIN, REQUEST_TYPES, createRequest, makeSignedEnvelope,
  parseRequestContent, requireValidSignature
} from "../js/requests.js";

const cid = "bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm";
const fixtureNode = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const secondFixtureNode = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
const viewportWidths = [320, 375, 390, 430, 768, 1024, 1440];
const firstAccount = Wallet.createRandom();
const secondAccount = Wallet.createRandom();
const unit = 10n ** 18n;
const ensResolver = new Interface([
  "function reverse(bytes name, uint coinType) view returns (string primary, address resolver, address reverseResolver)"
]);
const allowedRpc = new Set(["eth_accounts", "eth_requestAccounts", "eth_chainId", "eth_call", "eth_signTypedData_v4"]);
const mediaTypes = new Map([["html", "text/html"], ["js", "text/javascript"], ["css", "text/css"], ["png", "image/png"]]);
const projectPath = "/pin-hive/";
let browser;
let server;
let siteUrl;

before(async () => {
  // Serve under a project path to exercise GitHub Pages-relative asset URLs.
  server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const relative = path === projectPath ? "index.html" : path.slice(projectPath.length);
    if (!path.startsWith(projectPath) || !/^(index\.html|(?:css|js|images)\/[\w./-]+)$/.test(relative) || relative.includes("..")) {
      response.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(new URL(`../${relative}`, import.meta.url));
      response.writeHead(200, { "Content-Type": mediaTypes.get(relative.split(".").at(-1)) }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  siteUrl = `http://127.0.0.1:${server.address().port}${projectPath}`;
  const executablePath = process.env.PINHIVE_BROWSER;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "msedge" });
});

after(async () => {
  await browser?.close();
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
});

async function fixture(testContext, options = {}) {
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"], reducedMotion: "reduce"
  });
  const external = [];
  await context.route("**/*", async (route) => {
    if (options.hive && route.request().url().startsWith(`${siteUrl}api/hive`)) return options.hive(route);
    if (route.request().url().startsWith(siteUrl)) return route.continue();
    if (options.companion && route.request().url().startsWith(`http://${COMPANION_HOST}:${COMPANION_PORT}/`)) {
      return options.companion(route);
    }
    if (route.request().url() === `http://${COMPANION_HOST}:${COMPANION_PORT}/health`) return route.abort("connectionrefused");
    const gateway = options.gatewayResponses?.get(route.request().url());
    if (gateway !== undefined) {
      return route.fulfill({ ...(typeof gateway === "string" ? { body: gateway } : gateway),
        headers: { "access-control-allow-origin": "*" } });
    }
    if (options.gatewayProbe && healthGatewayTargets(cid).some(({ url }) => url === route.request().url())) {
      return options.gatewayProbe(route);
    }
    external.push(route.request().url());
    await route.abort();
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.setDefaultTimeout(7000);
  testContext.after(async () => {
    await context.close();
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
  });
  if (options.legacy) {
    await page.addInitScript(({ key, value }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
    }, { key: APP_CONFIG.catalogStorageKey, value: options.legacy });
  }
  const mock = {
    account: options.connected ? firstAccount : null,
    chain: "0x1",
    balance: unit,
    ensName: options.ensName,
    history: []
  };
  if (options.wallet !== false) {
    await page.exposeFunction("mockWalletRequest", async ({ method, params, walletName }) => {
      mock.history.push(method);
      mock.lastWallet = walletName;
      if (!allowedRpc.has(method)) throw new Error(`Unexpected Ethereum RPC ${method}`);
      if (method === "eth_chainId") return mock.chain;
      if (method === "eth_requestAccounts") {
        if (mock.waitForConnection) await mock.waitForConnection;
        if (mock.connectionError) return { mockError: mock.connectionError };
        mock.account = firstAccount;
      }
      if (method === "eth_accounts" || method === "eth_requestAccounts") return mock.account ? [mock.account.address] : [];
      if (method === "eth_signTypedData_v4") {
        const signer = mock.account;
        if (mock.waitForSignature) await mock.waitForSignature;
        if (mock.signError) return { mockError: mock.signError };
        const payload = JSON.parse(params[1]);
        const { EIP712Domain, ...types } = payload.types;
        assert.equal(params[0], signer.address);
        assert.equal(EIP712Domain.length, 3);
        return signer.signTypedData(payload.domain, types, payload.message);
      }
      const { to, data } = params[0];
      const word = (value) => `0x${value.toString(16).padStart(64, "0")}`;
      if (to.toLowerCase() === MOOP_CONFIG.tokenAddress) {
        if (data === "0x313ce567") return word(18n);
        assert.match(data, /^0x70a08231[0-9a-f]{64}$/);
        return word(mock.balance);
      }
      if (data.startsWith(ensResolver.getFunction("reverse").selector)) {
        const name = mock.account === firstAccount ? mock.ensName : "";
        if (mock.account === firstAccount && mock.waitForEns) await mock.waitForEns;
        return ensResolver.encodeFunctionResult("reverse", [name ?? "", ZeroAddress, ZeroAddress]);
      }
      return "0x";
    });
    await page.addInitScript((multipleWallets) => {
      const listeners = new Map();
      window.mockWalletEvent = (name, event) => {
        for (const listener of listeners.get(name) ?? []) listener(event);
      };
      window.mockWalletListenerCounts = () => Object.fromEntries(
        [...listeners].map(([name, callbacks]) => [name, callbacks.length])
      );
      window.ethereum = {
        on(name, listener) {
          listeners.set(name, [...(listeners.get(name) ?? []), listener]);
        },
        async request(args) {
          const result = await window.mockWalletRequest(args);
          if (result?.mockError) throw Object.assign(new Error("Mock wallet rejection"), { code: result.mockError });
          return result;
        }
      };
      if (multipleWallets) {
        const wrapped = (walletName) => ({
          isBraveWallet: walletName === "Brave Wallet",
          isMetaMask: true,
          request: (args) => window.ethereum.request({ ...args, walletName }),
          on: window.ethereum.on
        });
        const providers = [
          { provider: wrapped("Brave Wallet"), info: { name: "Brave Wallet", rdns: "com.brave.wallet" } },
          { provider: wrapped("MetaMask"), info: { name: "MetaMask", rdns: "io.metamask" } }
        ];
        addEventListener("eip6963:requestProvider", () => {
          for (const detail of providers) dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
        });
        window.ethereum.providers = providers.map(({ provider }) => provider);
      }
    }, Boolean(options.multipleWallets));
  }
  await page.goto(siteUrl);
  return { context, page, mock };
}

async function waitForText(page, selector, value) {
  await page.locator(selector).getByText(value, { exact: false }).or(page.locator(selector).filter({ hasText: value }))
    .first().waitFor({ state: "visible" });
}

async function review(page, title) {
  await openWorkspace(page, "Pin");
  if (await page.locator("#request-panel").isHidden()) await page.locator("#request-preservation").click();
  await page.locator("#cid-input").fill(cid);
  await page.locator("#cid-title").fill(title);
  await page.getByRole("button", { name: "Review request" }).click();
  await page.getByRole("heading", { name: "Review your pin request" }).waitFor();
  assert.ok((await page.locator("#review-details").textContent()).includes(title));
}

async function closeSettings(page) {
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  if (await settings.isVisible()) {
    await settings.getByRole("button", { name: "Close settings" }).click();
    await settings.waitFor({ state: "hidden" });
  }
}

async function openAdvanced(page, tool) {
  const modal = page.locator("#app-settings");
  if (!await modal.isVisible()) await page.getByRole("button", { name: "Settings", exact: true }).click();
  const advanced = page.locator("#settings-advanced");
  if (await advanced.getAttribute("open") === null) await advanced.locator(":scope > summary").click();
  const details = advanced.locator(`#${tool}`);
  if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
  return details;
}

async function openWorkspace(page, name) {
  await closeSettings(page);
  return page.getByRole("tablist", { name: "Main navigation" }).getByRole("tab", { name, exact: true }).click();
}

async function openMyRequests(page) {
  await openWorkspace(page, "My Hive");
  await page.getByRole("tab", { name: "My Pin Requests" }).click();
}

async function openPublications(page, compose = false) {
  await openWorkspace(page, "My Hive");
  await page.getByRole("tab", { name: "My Publications", exact: true }).click();
  const composer = page.locator("#publication-composer");
  if (compose && await composer.getAttribute("open") === null) await composer.locator(":scope > summary").click();
}

async function showExploreFeed(page) {
  await openWorkspace(page, "Explore");
  const tools = page.locator("#feed-management");
  if (await tools.getAttribute("open") !== null) await tools.locator(":scope > summary").click();
}

async function continuePublication(page) {
  await page.getByRole("button", { name: "Continue to publisher" }).click();
  await page.getByRole("heading", { name: "Identify the publisher" }).waitFor();
}

async function openFeedTools(page) {
  await openWorkspace(page, "Explore");
  const tools = page.locator("#feed-management");
  if (await tools.getAttribute("open") === null) await tools.locator(":scope > summary").click();
}

async function openSavedFeeds(page) {
  await openFeedTools(page);
  const saved = page.locator("#saved-feeds-panel");
  if (await saved.getAttribute("open") === null) await saved.locator(":scope > summary").click();
}

async function exposeFeedJson(page, card) {
  await card.getByRole("button", { name: "Feed JSON and recovery" }).click();
  return page.locator("#json-export-tools");
}

async function createEnvelope(title, expiresAt, fields, signer = firstAccount) {
  const content = parseRequestContent(cid, title);
  const original = createRequest(content, signer.address);
  const request = { ...original, ...(expiresAt ? { expiresAt } : {}), ...fields };
  const signature = await signer.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request);
  return makeSignedEnvelope(request, signature);
}

test("checks the CID and title independently during a typed and pasted request", { timeout: 30_000 }, async (testContext) => {
  const testCid = "bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby";
  const titleText = "Founding Hive Test 01";
  const { page } = await fixture(testContext, { connected: true });
  const cidField = page.getByLabel("IPFS CID", { exact: true });
  const title = page.getByLabel("Content title", { exact: true });
  await page.getByRole("button", { name: "Request Pin to Hive" }).click();
  await waitForText(page, "#request-wallet-status", "Eligible to submit a Pin Request");
  assert.equal(await cidField.evaluate((node) => node === document.activeElement), true, "A missing CID should receive focus first");
  await title.pressSequentially(titleText);
  await title.press("Enter");
  await waitForText(page, "#pin-cid-message", "Enter an IPFS CID");
  assert.equal(await title.getAttribute("aria-invalid"), null);
  await page.evaluate((value) => navigator.clipboard.writeText(value), testCid);
  await cidField.focus();
  await cidField.press("Control+v");
  assert.equal(await cidField.inputValue(), testCid);
  await openWorkspace(page, "Explore");
  await openWorkspace(page, "Pin");
  assert.equal(await title.inputValue(), titleText);
  await title.fill("   ");
  await title.press("Enter");
  await waitForText(page, "#cid-title-message", "Enter a single-line title");
  assert.equal(await cidField.getAttribute("aria-invalid"), null);
  await page.evaluate((value) => navigator.clipboard.writeText(value), titleText);
  await title.press("Control+a");
  await title.press("Control+v");
  await title.press("Enter");
  await waitForText(page, "#review-details", titleText);
  await waitForText(page, "#review-details", testCid);
});

test("submits and monitors Founding Hive requests without IPFS Desktop and reviews the accepted feed", { timeout: 30_000 }, async (testContext) => {
  let measuredBytes = null;
  let submissions = 0;
  let statusFailure = false;
  let delayedFeed;
  const readingFeed = Promise.withResolvers();
  const firstSubmission = Promise.withResolvers();
  const finishSubmission = Promise.withResolvers();
  testContext.after(finishSubmission.resolve);
  const policy = createHivePolicy({ persist: async () => {}, checkEligibility: async () => true,
    measureContent: async () => measuredBytes });
  const { page, mock } = await fixture(testContext, { connected: true, async hive(route) {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/requests")) {
      if (statusFailure && request.method() === "GET" && url.searchParams.has("id")) {
        return route.fulfill({ status: 503, json: { error: "Fixture publisher unavailable." } });
      }
      if (request.method() === "POST" && ++submissions === 1) {
        firstSubmission.resolve();
        await finishSubmission.promise;
      }
      const result = request.method() === "POST" ? await policy.submit(request.postData()) :
        policy.allowance(url.searchParams.get("wallet"), url.searchParams.get("id"));
      return route.fulfill({ json: result });
    }
    if (url.pathname.endsWith("/feed")) {
      if (delayedFeed) {
        readingFeed.resolve();
        await delayedFeed.promise;
      }
      const body = await policy.acceptedFeed();
      return body ? route.fulfill({ contentType: "application/json", body }) : route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: policy.overview() });
  } });
  await openWorkspace(page, "Explore");
  await waitForText(page, "#hive-service-status", "Founding publisher only");
  await waitForText(page, "#hive-storage-label", "0 MB of 1 GB");
  await page.getByRole("button", { name: "Show content without a verified local pin" }).click();
  assert.equal(await page.getByLabel("Filter community requests").inputValue(), "needs-pin");

  await review(page, "test request pin");
  await waitForText(page, "#hive-review-allowance", "100 MB of 100 MB remaining");
  await page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(page, "#cid-form-message", "request saved locally");
  const saved = page.locator("#request-saved");
  assert.equal(await saved.locator("[data-hive-unavailable]").isHidden(), true);
  assert.equal(submissions, 0);
  assert.equal(policy.overview().pending, 0);
  await saved.getByRole("button", { name: "Submit to Founding Hive" }).click();
  await firstSubmission.promise;
  assert.equal(await saved.getByRole("button", { name: "Refresh Request Status" }).isDisabled(), true);
  await saved.getByRole("link", { name: "View My Pin Requests" }).click();
  const card = page.locator("#cid-list .cid-card");
  await card.getByText("Request details").click();
  const submit = card.getByRole("button", { name: "Submit to Founding Hive" });
  assert.equal(await submit.isDisabled(), true);
  finishSubmission.resolve();
  await card.getByText("Submitted · Waiting for size verification. No wallet allowance has been used.").waitFor();
  assert.equal(policy.overview().pending, 1);
  measuredBytes = "20";
  await submit.click();
  await card.getByText("Accepted for publication · 20 bytes measured.").waitFor();
  assert.equal(await submit.isVisible(), false);
  assert.equal(await card.getByRole("button", { name: "Refresh Request Status" }).isVisible(), true);
  assert.equal(submissions, 2);
  await openWorkspace(page, "Pin");
  await saved.getByText("Accepted for publication · 20 bytes measured.").waitFor();
  assert.equal(policy.allowance(firstAccount.address, null).remaining, "99999980");
  assert.equal(policy.overview().reserved, "0");
  assert.equal(mock.history.filter((method) => method === "eth_signTypedData_v4").length, 1);
  await saved.getByRole("button", { name: "Create another request" }).click();
  assert.equal(await page.getByLabel("IPFS CID", { exact: true }).inputValue(), "");
  assert.equal(await page.getByLabel("Content title", { exact: true }).inputValue(), "");
  assert.equal(await saved.isHidden(), true);

  await page.reload();
  await openMyRequests(page);
  await card.getByText("Request details").click();
  await card.getByRole("button", { name: "Refresh Request Status" }).click();
  await card.getByText("Accepted for publication · 20 bytes measured.").waitFor();
  await card.getByRole("button", { name: "Refresh Request Status" }).click();
  await card.getByText("Status checked just now. Status unchanged.").waitFor();
  const lastChecked = await card.locator(".hive-request time").getAttribute("datetime");
  statusFailure = true;
  await card.getByRole("button", { name: "Refresh Request Status" }).click();
  await card.getByText(/Unable to refresh request status. Previous verified status retained/).waitFor();
  assert.equal(await card.locator(".hive-request time").getAttribute("datetime"), lastChecked);
  await card.getByText("Accepted for publication · 20 bytes measured.").waitFor();
  await openPublications(page, true);
  const requestSource = page.getByLabel("Pin request source", { exact: true });
  await requestSource.selectOption("founding");
  await page.getByRole("button", { name: "Continue to publisher" }).click();
  await waitForText(page, "#feed-create-message", "Select 1 to 100 accepted Founding Hive pin requests");
  await page.getByRole("checkbox", { name: "test request pin" }).check();
  assert.equal(await page.locator("#feed-create-message").textContent(), "", "Changing the selection should clear the stale empty-selection error");
  await waitForText(page, "#feed-selection-summary", "1 selected · 20 bytes measured");
  await requestSource.selectOption("local");
  await waitForText(page, "#feed-selection-summary", "0 selected");
  assert.equal(await page.getByRole("checkbox", { name: "test request pin" }).isChecked(), false);
  delayedFeed = Promise.withResolvers();
  testContext.after(delayedFeed.resolve);
  await requestSource.selectOption("founding");
  await readingFeed.promise;
  await requestSource.selectOption("local");
  delayedFeed.resolve();
  await page.waitForFunction(() => !document.getElementById("load-hive-accepted").disabled);
  delayedFeed = null;
  await waitForText(page, "#feed-create-source", "My signed pin requests");
  await requestSource.selectOption("founding");
  await waitForText(page, "#feed-create-source", "Accepted by the Founding Hive");
  await page.getByRole("checkbox", { name: "test request pin" }).check();
  await continuePublication(page);
  await page.getByLabel("Publisher name (optional)").fill("PinHive Founding Hive");
  await page.getByRole("checkbox", { name: "Sign as Pin Request Publisher" }).check();
  await page.getByRole("button", { name: "Sign and Preview Pin Requests" }).click();
  await page.locator("#feed-preview").getByText("test request pin").waitFor();
  await page.locator("#feed-preview").getByText("Pin Request Publisher signature verified").waitFor();
});

test("Living Hive keeps the last publisher figures scoped, retains them after failure and shows missing data on a new load", { timeout: 30_000 }, async (testContext) => {
  let failed = false;
  let refreshed = false;
  let checks = 0;
  const { page } = await fixture(testContext, { wallet: false, async hive(route) {
    assert.ok(route.request().url().endsWith("/api/hive"));
    checks++;
    if (failed) return route.fulfill({ status: 503, json: { error: "Fixture publisher unavailable." } });
    return route.fulfill({ json: {
      accepted: refreshed ? 2 : 1, pending: 0, uniqueAccepted: 1, uniqueAcceptedBytes: "20", donation: "1000000000",
      reserved: refreshed ? "250000000" : "0", remainingDonation: refreshed ? "750000000" : "1000000000", checkedAt: 1770000000
    } });
  } });
  await showExploreFeed(page);
  const overview = page.getByRole("region", { name: "The Living Hive" });
  await overview.getByText("20 bytes", { exact: true }).waitFor();
  const figures = overview.locator("#hive-publisher-stats");
  assert.deepEqual(await figures.locator(".stat-tile-highlight dd").allTextContents(), ["1", "20 bytes"]);
  assert.deepEqual(await figures.locator(".stat-tile-unknown dd [aria-hidden]").allTextContents(), ["—", "—"]);
  assert.equal(await figures.getByText(/Not yet verified/).count(), 2);
  assert.equal(await overview.locator(".hive-art").getAttribute("aria-hidden"), "true");
  assert.equal(await overview.locator("progress").getAttribute("max"), "1000000000");
  await overview.getByText("1 GB remaining", { exact: true }).waitFor();
  assert.equal(await overview.locator("progress").getAttribute("value"), "0");
  await overview.getByText("Measurement details", { exact: true }).click();
  await overview.locator("#hive-local-stats").getByText("Not checked", { exact: true }).waitFor();
  assert.deepEqual((await overview.locator("#hive-founding-details dd").allTextContents()).slice(1), ["0", "1"]);
  await openWorkspace(page, "Storage");
  await showExploreFeed(page);
  assert.equal(checks, 1);
  refreshed = true;
  await overview.getByRole("button", { name: "Refresh Hive" }).click();
  await overview.getByText("750 MB remaining", { exact: true }).waitFor();
  assert.equal(await overview.locator("progress").getAttribute("value"), "250000000");
  failed = true;
  await overview.getByRole("button", { name: "Refresh Hive" }).click();
  await overview.getByText(/Could not refresh. Showing measurements from/).waitFor();
  assert.deepEqual(await figures.locator(".stat-tile-highlight dd").allTextContents(), ["2", "20 bytes"]);
  assert.equal(await overview.locator("progress").getAttribute("value"), "250000000");
  assert.equal(checks, 3);
  await page.reload();
  await overview.getByText(/Founding Hive measurements unavailable/).waitFor();
  assert.equal(await figures.getByText("Unavailable", { exact: true }).count(), 2);
  assert.equal(await figures.isVisible(), true);
  assert.equal(await overview.locator("progress").isVisible(), false);
});

test("Explore keeps a compact two-column overview and offers the right action for each empty feed", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false, hive: (route) => route.fulfill({ json: {
    accepted: 1, pending: 0, uniqueAccepted: 1, uniqueAcceptedBytes: "20", donation: "1000000000",
    reserved: "0", remainingDonation: "1000000000", checkedAt: 1770000000
  } }) });
  await showExploreFeed(page);
  await page.getByRole("heading", { name: "No published Pin Requests discovered" }).waitFor();
  await page.getByRole("button", { name: "Find Pin Request Feeds" }).press("Enter");
  await page.getByRole("heading", { name: "Pin Request Sources" }).waitFor();
  await importFeed(page, (await createFeed([await createEnvelope("Layout fixture request")])).text);
  await waitForText(page, "#feed-import-message", "imported locally");
  await showExploreFeed(page);
  await page.getByRole("heading", { name: "Layout fixture request" }).waitFor();
  const search = page.getByRole("searchbox", { name: "Search community requests" });
  await search.fill("no such fixture");
  await page.getByRole("heading", { name: "No matching Pin Requests" }).waitFor();
  await page.getByRole("button", { name: "Clear filters" }).press("Enter");
  assert.equal(await search.evaluate((node) => node === document.activeElement), true);
  assert.equal(await search.inputValue(), "");
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    await page.waitForFunction((expected) => innerWidth === expected, width);
    await page.locator("main").evaluate((main) => { main.scrollTop = 0; });
    const { tiles, height, feedInView, motion } = await page.locator("#hive-overview").evaluate((overview) => ({
      tiles: [...overview.querySelectorAll(".stat-tile")].map((tile) => tile.getBoundingClientRect().toJSON()),
      height: overview.getBoundingClientRect().height,
      feedInView: document.querySelector(".explore-feed-heading").getBoundingClientRect().bottom <=
        document.querySelector("main").getBoundingClientRect().bottom,
      motion: getComputedStyle(overview.querySelector(".hive-art-core")).transitionDuration
    }));
    assert.equal(tiles[0].y, tiles[1].y, `${width}px first tile row`);
    assert.equal(tiles[2].y, tiles[3].y, `${width}px second tile row`);
    assert.ok(tiles[2].y > tiles[0].y && tiles[1].x > tiles[0].x);
    const heightBudget = width < 360 ? 355 : width < 620 ? 385 : 320;
    assert.ok(height <= heightBudget && feedInView, `Explore exceeds its initial view at ${width}px (${height}px overview)`);
    assert.ok(Number.parseFloat(motion) <= .001, `visible refresh animation under reduced motion at ${width}px`);
  }
});

test("zero-storage plans and My Hive subsections remain usable with keyboard and reduced motion", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  await page.evaluate(({ key, contentCid }) => localStorage.setItem(key, JSON.stringify({
    version: 2, records: [{ cid: contentCid, confirmedAt: Date.now(), nodeId: null, bytes: "20", label: "", title: "" }]
  })), { key: PIN_CONTRIBUTIONS_KEY, contentCid: cid });
  await page.reload();
  await openWorkspace(page, "Storage");
  await page.getByLabel("Storage allowance").selectOption("custom");
  await page.getByLabel("Custom allowance (MB)").fill("1");
  await waitForText(page, "#capacity-value", "1 MB");
  assert.equal(await page.locator("#storage-plan-ring").getByText("%", { exact: false }).count(), 0);
  assert.equal(await page.locator("#storage-allocation-bar > span").count(), 2);
  assert.equal(await page.locator("#storage-plan-ring").evaluate((ring) => ring.style.getPropertyValue("--plan-used")), "0.002%");
  await page.getByLabel("Custom allowance (MB)").fill("0");
  await waitForText(page, "#storage-overage", "20 bytes above planned capacity");
  await waitForText(page, "#storage-plan-description", "No planned pin capacity");
  assert.equal(await page.locator("#storage-allocation-bar").isVisible(), false);
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await page.getByLabel("Custom allowance (MB)").inputValue(), "0");
  assert.equal(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);

  await openWorkspace(page, "My Hive");
  const sections = page.getByRole("tablist", { name: "My Hive sections" });
  await sections.getByRole("tab", { name: "My Pins", exact: true }).press("ArrowRight");
  await page.getByRole("tabpanel", { name: "My Pin Requests", exact: true }).waitFor();
  await sections.getByRole("tab", { name: "My Pin Requests", exact: true }).press("ArrowRight");
  await page.getByRole("tabpanel", { name: "My Publications", exact: true }).waitFor();
  assert.equal(await page.locator("#my-hive-workspace > [role=tabpanel]:visible").count(), 1);
  await page.getByText("Publish Pin Requests", { exact: true }).filter({ visible: true }).click();
  await page.getByRole("heading", { name: "Select pin requests", exact: true }).waitFor();
  assert.equal(await page.locator("#feed-identity-stage").isVisible(), false);
  assert.equal(await page.locator("#publication-history").isVisible(), false);
});

test("follows a signed publisher without a wallet, advances the snapshot and retains it on rollback", { timeout: 30_000 }, async (testContext) => {
  const sign = ({ domain, types, message }) => firstAccount.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message);
  const publisher = { publisherAddress: firstAccount.address, sign };
  const first = await createFeed([await createEnvelope("Initial publisher request")], { ...publisher, sequence: 1 });
  const checkpoint = await feedBlockCid(Buffer.from(first.text));
  const second = await createFeed([await createEnvelope("Updated publisher request")], {
    ...publisher, sequence: 2, previousSnapshotCid: checkpoint
  });
  const ipns = `https://ipfs.io/ipns/${parseIpnsName(fixtureNode)}`;
  const gatewayResponses = new Map([[`https://ipfs.io/ipfs/${checkpoint}?format=raw`, first.text], [ipns, second.text]]);
  const { page } = await fixture(testContext, { wallet: false, gatewayResponses });
  await openFeedTools(page);
  await page.getByText("Follow a Pin Request Publisher", { exact: true }).click();
  await page.getByLabel("IPNS name", { exact: true }).fill(fixtureNode);
  await page.getByLabel("Publisher wallet", { exact: true }).fill(firstAccount.address);
  await page.getByLabel("Trusted snapshot CID or link").fill(checkpoint);
  await page.getByRole("button", { name: "Follow publisher" }).click();
  await waitForText(page, "#feed-follow-message", "Following publisher from verified sequence 1");
  await showExploreFeed(page);
  await waitForText(page, "#feed-request-list", "Initial publisher request");
  await openSavedFeeds(page);
  const saved = page.locator("#saved-feed-list .feed-card");
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(page, "#feed-storage-message", "publication version 2");
  await showExploreFeed(page);
  await waitForText(page, "#feed-request-list", "Updated publisher request");
  await openSavedFeeds(page);
  gatewayResponses.set(ipns, first.text);
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(page, "#feed-storage-message", "older or conflicting snapshot");
  await page.reload();
  await showExploreFeed(page);
  await waitForText(page, "#feed-request-list", "Updated publisher request");
});

test("connects, checks MOOP, verifies ENS, signs once, copies and downloads the exact signed envelope", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { ensName: "volunteer-test.eth" });
  await page.getByRole("button", { name: "Wallet settings", exact: true }).click();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await waitForText(page, "#moop-status-badge", "Eligible");
  await page.keyboard.press("Escape");
  await page.locator("#request-preservation").click();
  await waitForText(page, "#request-wallet-status", "Eligible to submit a Pin Request");
  await waitForText(page, "#wallet-button-label", "volunteer-test.eth");
  assert.equal(await page.locator("#connect-wallet-button").getAttribute("title"), `volunteer-test.eth (${firstAccount.address})`);
  assert.match(await page.locator("#connect-wallet-button").getAttribute("aria-label"), /volunteer-test\.eth/);
  assert.deepEqual(await page.evaluate(() => window.mockWalletListenerCounts()),
    { accountsChanged: 1, chainChanged: 1, connect: 1, disconnect: 1 });
  await review(page, "Browser-signed request");
  assert.ok((await page.locator("#review-technical-metadata").textContent()).includes(MOOP_CONFIG.tokenAddress));
  await page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(page, "#cid-form-message", "Signature verified and request saved locally");
  await openMyRequests(page);
  const card = page.locator(".cid-card").filter({ hasText: "Browser-signed request" });
  await card.getByText("Signed and saved locally", { exact: true }).waitFor();
  assert.equal(await card.getByText("Signature verified", { exact: true }).isVisible(), false);
  await card.getByText("Request details").click();
  await card.getByText("Signature verified", { exact: true }).waitFor();
  assert.match(await card.textContent(), /Verified in this browser · 1 MOOP/);
  await card.getByRole("button", { name: "Copy CID" }).click();
  await waitForText(page, "#catalog-message", "CID copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), cid);
  assert.equal(await card.getByRole("button", { name: "Copy JSON" }).isVisible(), false);
  await card.getByRole("button", { name: "Request JSON tools" }).click();
  const requestExport = page.locator("#json-export-tools");
  await requestExport.getByRole("button", { name: "Copy JSON" }).click();
  await waitForText(page, "#advanced-export-message", "Request JSON copied");
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  const [download] = await Promise.all([page.waitForEvent("download"), requestExport.getByRole("button", { name: "Export JSON" }).click()]);
  await closeSettings(page);
  assert.match(download.suggestedFilename(), /^pin-request-0x[a-f0-9]{64}\.json$/);
  assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), copied);
  assert.deepEqual(Object.keys(copied).sort(), ["domain", "primaryType", "request", "signature"]);
  assert.equal(requireValidSignature(copied), firstAccount.address);
  assert.equal(mock.history.filter((method) => method === "eth_signTypedData_v4").length, 1);
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
  assert.ok(mock.history.every((method) => allowedRpc.has(method)));
  await page.reload();
  await card.getByText("Signed and saved locally").waitFor();
  await page.getByRole("button", { name: /^Wallet settings for/ }).click();
  await page.getByRole("button", { name: "Disconnect wallet" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Wallet settings", exact: true }).click();
  await page.getByRole("button", { name: "Connect wallet", exact: true }).waitFor();
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await waitForText(page, "#wallet-button-label", "volunteer-test.eth");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
});

test("wallet choice and recheck use passive account access and coalesce an explicit authorization", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { multipleWallets: true });
  const header = page.locator("#connect-wallet-button");
  await header.getByText("Choose wallet").waitFor();
  assert.equal(mock.history.length, 0);
  await header.click();
  const settings = page.getByRole("dialog", { name: "Wallet", exact: true });
  await settings.getByLabel("Browser wallet").selectOption({ label: "Brave Wallet" });
  const connect = settings.getByRole("button", { name: "Connect wallet", exact: true });
  await waitForText(page, "#wallet-connection-status", "Not connected");
  const expectConnectionColor = (color) => page.waitForFunction((expected) =>
    getComputedStyle(document.getElementById("wallet-connection-status")).color === expected, color);
  await expectConnectionColor("rgb(158, 179, 175)");
  assert.equal(mock.lastWallet, "Brave Wallet");
  const response = Promise.withResolvers();
  testContext.after(response.resolve);
  mock.waitForConnection = response.promise;
  mock.connectionError = 4001;
  await connect.click();
  await waitForText(page, "#wallet-connection-status", "Connecting");
  await page.evaluate(() => {
    document.getElementById("settings-wallet-button").click();
    window.mockWalletEvent("connect");
  });
  response.resolve();
  await waitForText(page, "#wallet-connection-status", "Connection declined");
  await expectConnectionColor("rgb(255, 176, 166)");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
  mock.connectionError = null;
  await connect.click();
  await waitForText(page, "#moop-status-badge", "Eligible");
  await expectConnectionColor("rgb(167, 228, 109)");
  assert.equal(await settings.locator("#moop-eligibility").getByRole("button", { name: "Check MOOP balance" }).count(), 1);
  assert.equal(await settings.locator("#moop-eligibility").getByRole("button", { name: /connect wallet/i }).count(), 0);
  assert.equal(await settings.getByRole("button", { name: "Disconnect wallet", exact: true }).count(), 1);
  await settings.getByRole("button", { name: "Check MOOP balance" }).click();
  await waitForText(page, "#moop-status-badge", "Eligible");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 2);
  assert.equal(await page.locator("#companion-indicator").getAttribute("data-connected"), "false");
  await settings.getByLabel("Browser wallet").selectOption({ label: "MetaMask" });
  await waitForText(page, "#moop-status-badge", "Eligible");
  assert.equal(mock.lastWallet, "MetaMask");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 2);
  await page.reload();
  await page.getByRole("button", { name: /^Wallet settings for/ }).click();
  await waitForText(page, "#moop-status-badge", "Eligible");
  assert.equal(await settings.getByLabel("Browser wallet").locator("option:checked").textContent(), "MetaMask");
  assert.equal(mock.lastWallet, "MetaMask");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 2);
});

test("catches a silent wallet change on tab return and keeps request creation independent of IPFS Desktop", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { connected: true });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.locator("#cid-input").fill(cid);
  await page.getByRole("button", { name: "Pin to My Device", exact: true }).click();
  await waitForText(page, "#local-companion-connection", "Connect IPFS Desktop to pin content to your device");
  assert.equal(await page.locator("#local-companion-startup summary").isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Confirm pin" }).isVisible(), false);
  await page.locator("#change-pin-cid").click();
  await page.getByRole("button", { name: "Request Pin to Hive", exact: true }).click();
  await waitForText(page, "#request-wallet-status", "Eligible to submit a Pin Request");
  await review(page, "Review kept during wallet check");
  await page.locator("#connect-wallet-button").click();
  await page.getByRole("button", { name: "Check MOOP balance" }).click();
  await page.waitForFunction(() => document.getElementById("check-moop-balance").getAttribute("aria-busy") === "false");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#request-review").isVisible(), true);
  assert.equal(await page.locator("#cid-input").inputValue(), cid);

  await page.clock.install();
  await page.clock.fastForward(1500);
  mock.account = secondAccount;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await waitForText(page, "#cid-form-message", "Wallet verification changed");
  await page.waitForFunction((address) => document.getElementById("connect-wallet-button").title === address, secondAccount.address);
  await review(page, "Saved with no IPFS Desktop");
  await page.getByRole("button", { name: "Sign and save" }).click();
  const saved = page.locator("#request-saved");
  await saved.getByRole("heading", { name: "Signed request saved" }).waitFor();
  await saved.getByText("Founding Hive submission is unavailable here", { exact: false }).waitFor();
  assert.equal(await saved.getByRole("button", { name: "Submit to Founding Hive" }).isVisible(), false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.ok(!mock.history.includes("eth_requestAccounts"));
});

test("wallet dropdown supports keyboard, clipboard and mobile dismissal independently of settings", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { connected: true, ensName: "fixture-wallet.eth" });
  await waitForText(page, "#wallet-button-label", "fixture-wallet.eth");
  const trigger = page.locator("#connect-wallet-button");
  const wallet = page.getByRole("dialog", { name: "Wallet", exact: true });
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await trigger.press("Enter");
  await wallet.waitFor();
  await wallet.getByText("Ethereum mainnet", { exact: true }).last().waitFor();
  await wallet.getByRole("button", { name: "Copy wallet address" }).click();
  await waitForText(page, "#wallet-action-message", "Wallet address copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), firstAccount.address);
  assert.equal(await wallet.getByRole("link", { name: "View wallet on Etherscan" }).getAttribute("href"), `https://etherscan.io/address/${firstAccount.address}`);
  await page.keyboard.press("Escape");
  await wallet.waitFor({ state: "hidden" });
  assert.equal(await trigger.evaluate((node) => document.activeElement === node), true);
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 650 });
    await trigger.click();
    const bounds = await wallet.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 650);
    const networkLines = await wallet.locator("#wallet-network").evaluate((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      return text.getClientRects().length;
    });
    assert.equal(networkLines, 1, `Ethereum mainnet wraps at ${width}px`);
    await page.mouse.click(2, 2);
    await wallet.waitFor({ state: "hidden" });
  }
  await trigger.click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await settings.waitFor();
  assert.equal(await wallet.isVisible(), false);
  assert.equal(await settings.getByRole("button", { name: "Check MOOP balance" }).count(), 0);
  await settings.getByText("Preferences", { exact: true }).click();
  assert.equal(await settings.getByLabel("Storage allowance").count(), 0);
  await settings.getByRole("button", { name: "Open storage preferences" }).click();
  await settings.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.id === "storage-preferences-heading");
  await page.getByLabel("Storage allowance").selectOption("600");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  await openWorkspace(page, "Storage");
  assert.equal(await page.getByLabel("Storage allowance").inputValue(), "600");
  assert.ok(!mock.history.includes("eth_requestAccounts"));
});

test("request eligibility uses the single wallet dropdown and keeps the draft across network changes", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext);
  await page.getByRole("button", { name: "Request Pin to Hive", exact: true }).click();
  const context = page.locator("#request-wallet-status");
  const wallet = page.getByRole("dialog", { name: "Wallet", exact: true });
  const opener = page.getByRole("button", { name: "Open wallet", exact: true });
  await context.getByText("Connect a wallet to sign.", { exact: true }).waitFor();
  assert.equal(await page.locator("#moop-eligibility").count(), 1);
  assert.equal(await page.locator("#request-panel #moop-eligibility").count(), 0);
  assert.equal(await wallet.isVisible(), false);
  assert.equal(await page.getByRole("button", { name: "Review request" }).isDisabled(), true);
  await page.locator("#cid-title").fill("Contextual wallet draft");
  await opener.press("Enter");
  await wallet.waitFor();
  assert.equal(await mock.history.filter((method) => method === "eth_requestAccounts").length, 0);
  await page.keyboard.press("Escape");
  await wallet.waitFor({ state: "hidden" });
  assert.equal(await opener.evaluate((node) => document.activeElement === node), true);
  await opener.click();
  mock.chain = "0x89";
  await wallet.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await wallet.getByText("Wrong network", { exact: true }).waitFor();
  await wallet.getByRole("button", { name: "Close wallet" }).click();
  await context.getByText("Switch your wallet to Ethereum mainnet.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Review request" }).isDisabled(), true);
  mock.chain = "0x1";
  await page.evaluate(() => window.mockWalletEvent("chainChanged", "0x1"));
  await context.getByText("Eligible to submit a Pin Request.", { exact: true }).waitFor();
  assert.equal(await opener.isVisible(), false);
  assert.equal(await page.getByRole("button", { name: "Review request" }).isEnabled(), true);
  await openWorkspace(page, "Storage");
  await openWorkspace(page, "Pin");
  assert.equal(await page.locator("#cid-title").inputValue(), "Contextual wallet draft");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
});

test("the storage dashboard updates before saving, and only saved preferences survive a reload", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  await openWorkspace(page, "Storage");
  const allowance = page.getByLabel("Storage allowance");
  const capacity = page.locator("#remaining-storage-value");
  assert.ok((await page.locator("#storage-plan-ring").boundingBox()).width > 80);
  assert.equal(await capacity.textContent(), "250 MB");
  await allowance.selectOption("1000");
  assert.equal(await capacity.textContent(), "1 GB");
  assert.match(await page.locator("#storage-allocation-bar").getAttribute("aria-label"), /1 GB remaining/);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), APP_CONFIG.preferencesStorageKey), null);
  await page.reload();
  assert.equal(await allowance.inputValue(), "250");
  await allowance.selectOption("600");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await allowance.inputValue(), "600");
  assert.equal(await capacity.textContent(), "600 MB");
});

test("legacy plans keep their exact allowance across reloads until explicitly replaced", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const legacy = JSON.stringify({ storageMb: 501, spareCapacityPercent: 30 });
  await page.evaluate(({ key, data }) => localStorage.setItem(key, data), { key: APP_CONFIG.legacyPreferencesStorageKey, data: legacy });
  await openWorkspace(page, "Storage");
  for (let pass = 0; pass < 2; pass++) {
    await page.reload();
    await waitForText(page, "#frame-capacity", "350.7 MB planned");
    assert.equal(await page.getByLabel("Storage allowance").inputValue(), "custom");
    assert.equal(await page.getByLabel("Custom allowance (MB)").inputValue(), "350.7");
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), APP_CONFIG.preferencesStorageKey), null);
  }
  await page.getByRole("button", { name: "Save Preferences" }).click();
  assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).planBytes, APP_CONFIG.preferencesStorageKey), "350700000");
  await page.getByLabel("Storage allowance").selectOption("500");
  await waitForText(page, "#frame-capacity", "500 MB planned");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await page.getByLabel("Storage allowance").inputValue(), "500");
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), APP_CONFIG.legacyPreferencesStorageKey), legacy);
});

test("advanced tools stay in Settings, preserve unfinished inputs, and restore keyboard focus", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const cidField = page.locator("#cid-input");
  await cidField.fill(cid);
  const trigger = page.getByRole("button", { name: "Settings", exact: true });
  await trigger.press("Enter");
  const advanced = page.locator("#settings-advanced");
  assert.equal(await advanced.getAttribute("open"), null);
  assert.equal(await page.locator("main #manual-pinning, main #request-import-form, main #feed-import-form").count(), 0);
  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill('{"request":');
  await openAdvanced(page, "manual-pinning");
  await page.locator("#manual-pin-cid").fill(`ipfs://${cid}/nested/file`);
  await page.getByRole("button", { name: "Show pin commands" }).press("Enter");
  await page.getByRole("button", { name: "Use root CID", exact: true }).press("Enter");
  await waitForText(page, "#pin-command-list", `ipfs pin add ${cid}`);
  await page.keyboard.press("Escape");
  await page.locator("#app-settings").waitFor({ state: "hidden" });
  assert.equal(await trigger.evaluate((button) => document.activeElement === button), true);
  await openAdvanced(page, "request-import-tools");
  assert.equal(await page.locator("#request-import-json").inputValue(), '{"request":');
  assert.equal(await cidField.inputValue(), cid);
  await closeSettings(page);
});

/* START: Community feed and volunteer browser flows */
async function importFeed(page, text, { file = false, expectedCid, expectedPublisher } = {}) {
  const details = await openAdvanced(page, "feed-import-tools");
  if (file) {
    await page.locator("#feed-import-file").setInputFiles({ name: "feed.json", mimeType: "application/json", buffer: Buffer.from(text) });
  } else {
    await page.locator("#feed-import-text").fill(text);
  }
  if (expectedCid) await details.locator("#feed-import-cid").fill(expectedCid);
  if (expectedPublisher) await details.locator("#feed-import-publisher").fill(expectedPublisher);
  await page.getByRole("button", { name: "Verify and Import Pin Request Feed" }).click();
}

function feedRecord(envelope) {
  return { requestId: envelope.request.requestId, envelope };
}

test("creates and exports a feed, then imports and volunteers offline in a wallet-free profile", { timeout: 30_000 }, async (testContext) => {
  const source = await fixture(testContext, { wallet: false });
  const envelopes = await Promise.all([createEnvelope("Local library archive"), createEnvelope("Historical maps")]);
  await openMyRequests(source.page);
  await openAdvanced(source.page, "request-import-tools");
  for (const envelope of envelopes) {
    await source.page.locator("#request-import-json").fill(JSON.stringify(envelope));
    await source.page.locator("#import-request-button").click();
    await waitForText(source.page, "#request-import-message", "Signature verified. Request saved locally");
  }
  await openPublications(source.page, true);
  for (const envelope of envelopes) await source.page.getByRole("checkbox", { name: envelope.request.title }).check();
  await continuePublication(source.page);
  await source.page.getByLabel("Publisher name (optional)").fill("Archive volunteers");
  await source.page.getByRole("button", { name: "Preview Pin Requests" }).click();
  const preview = source.page.locator("#feed-preview");
  await preview.getByText("Publication not confirmed", { exact: true }).waitFor();
  await preview.getByText("2 valid · 0 expired · 0 with issues").waitFor();
  const feedExport = await exposeFeedJson(source.page, preview);
  const [download] = await Promise.all([source.page.waitForEvent("download"), feedExport.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  await closeSettings(source.page);
  const text = await readFile(await download.path(), "utf8");
  const { feed } = await parseFeedJson(text);
  assert.deepEqual(feed.requests.map(({ requestId }) => requestId).sort(), envelopes.map(({ request }) => request.requestId).sort());
  assert.match(download.suggestedFilename(), /^community-feed-[a-f0-9]{64}\.json$/);
  await preview.getByRole("button", { name: "Save Pin Request Feed" }).click();
  await waitForText(source.page, "#feed-create-message", "Pin Request Feed saved in this browser");
  await preview.getByRole("button", { name: "Copy raw feed CID" }).click();
  await preview.locator(".raw-feed-cid").waitFor();
  assert.equal(await preview.locator(".raw-feed-cid").textContent(), await feedBlockCid(new TextEncoder().encode(text)));

  const { page, context } = await fixture(testContext, { wallet: false });
  await context.setOffline(true);
  await importFeed(page, text, { file: true });
  await waitForText(page, "#feed-import-message", "Feed imported locally. 2 valid");
  await importFeed(page, text);
  await waitForText(page, "#feed-import-message", "already saved locally");
  await openSavedFeeds(page);
  const savedFeed = page.locator("#saved-feed-list .feed-card");
  await savedFeed.getByText("Imported Pin Request Feed", { exact: true }).waitFor();
  await savedFeed.getByText("Pin Request Feed details").click();
  await savedFeed.getByRole("link", { name: "Inspect request" }).first().click();
  assert.equal(await page.locator("#feed-request-list details[open]").count(), 1);
  await page.getByRole("searchbox", { name: "Search community requests" }).fill("local library");
  const card = page.locator("#feed-request-list .community-request-card");
  assert.equal(await card.count(), 1);
  const requestDetails = card.getByText("Request details and gateway link");
  if (!await card.locator("details[open]").count()) await requestDetails.click();
  await card.getByText("Feed only", { exact: true }).waitFor();
  assert.ok((await card.textContent()).includes(envelopes[0].request.requester));
  await card.getByText("Unknown IPFS content may be unsafe", { exact: false }).waitFor();
  const contentLink = card.getByRole("link", { name: "View Content" });
  assert.equal(await contentLink.getAttribute("href"), `https://ipfs.io/ipfs/${cid}`);
  assert.equal(await contentLink.getAttribute("target"), "_blank");
  assert.equal(await contentLink.getAttribute("rel"), "noopener noreferrer");
  assert.equal(await card.getByRole("button", { name: "Copy verified request JSON" }).isVisible(), false);
  await card.getByRole("button", { name: "Request JSON tools" }).click();
  await page.getByRole("button", { name: "Copy verified request JSON" }).click();
  await waitForText(page, "#advanced-export-message", "Request JSON copied");
  await closeSettings(page);
  assert.equal(requireValidSignature(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))), firstAccount.address);
  await card.getByRole("button", { name: "Add to Local Requests" }).click();
  await card.getByText("Saved locally", { exact: true }).waitFor();
  assert.equal(await page.locator("#valid-local-request-count").textContent(), "1");
  assert.equal(await page.locator("#community-cid-count").textContent(), "1");
  assert.equal(await page.locator("#imported-feed-count").textContent(), "1");

  await card.getByRole("button", { name: "How to pin" }).click();
  assert.equal(await page.locator("#manual-pin-cid").inputValue(), cid);
  assert.deepEqual(await page.locator("#pin-command-list code").allTextContents(), [`ipfs pin add ${cid}`, `ipfs pin ls ${cid}`, "ipfs pin verify"]);
  await page.getByRole("button", { name: "Copy pin add" }).click();
  await waitForText(page, "#pin-tool-message", "Command copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `ipfs pin add ${cid}`);
  await page.getByLabel("Personal pin status").selectOption("pinned");
  await page.getByRole("button", { name: "Save personal status" }).click();
  await waitForText(page, "#pin-tool-message", "Personal pin status saved");
  assert.equal(await page.locator("#self-reported-pin-count").textContent(), "1");
  await context.setOffline(false);
  await page.reload();
  await openWorkspace(page, "My Hive");
  await waitForText(page, "#self-reported-pin-count", "1");
  await page.getByText("Self-reported pins (1)").click();
  await page.locator("#personal-pins-list").getByText("Self-reported · unverified").waitFor();
  await openWorkspace(page, "Pin");
  await openAdvanced(page, "manual-pinning");
  await page.locator("#manual-pin-cid").fill(cid);
  await page.getByRole("button", { name: "Show pin commands" }).click();
  assert.equal(await page.getByLabel("Personal pin status").inputValue(), "pinned");
  await openSavedFeeds(page);
  await savedFeed.getByText("Pin Request Feed details").click();
  await savedFeed.getByRole("button", { name: "Remove Pin Request Feed" }).click();
  await waitForText(page, "#feed-storage-message", "Pin Request Feed removed from this browser");
  assert.equal(await page.locator("#cid-list .cid-card").count(), 1);
});

test("reports partial feed failures and identifier conflicts while preserving unaffected requests", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const now = Math.floor(Date.now() / 1000);
  const [valid, expired, changed, conflicting] = await Promise.all([
    createEnvelope("<img src=x onerror=alert(1)>"), createEnvelope("Expired archive", now - 1, { createdAt: now - 30 }),
    createEnvelope("Original title"), createEnvelope("Conflicting A")
  ]);
  const tampered = { ...changed, request: { ...changed.request, title: "Changed title" } };
  const body = { formatVersion: 1, createdAt: now, requests: [valid, tampered, expired, valid, conflicting].map(feedRecord) };
  const text = JSON.stringify({ ...body, feedId: await identifyFeed(body) });
  const oversized = page.locator("#feed-import-file");
  await openFeedTools(page);
  await openAdvanced(page, "feed-import-tools");
  await oversized.setInputFiles({ name: "oversized.json", mimeType: "application/json", buffer: Buffer.alloc(262145) });
  await page.getByRole("button", { name: "Verify and Import Pin Request Feed" }).click();
  await waitForText(page, "#feed-import-message", "256 KiB or smaller");
  await oversized.setInputFiles([]);
  await importFeed(page, text);
  await waitForText(page, "#feed-import-message", "2 valid · 1 expired · 2 with issues");
  await openSavedFeeds(page);
  const saved = page.locator("#saved-feed-list .feed-card");
  await saved.getByText("Pin Request Feed details").click();
  await saved.getByText("Invalid request", { exact: false }).waitFor();
  await saved.getByText("Duplicate request", { exact: false }).waitFor();
  await showExploreFeed(page);
  await page.getByRole("heading", { name: valid.request.title, exact: true }).waitFor();
  assert.equal(await page.locator("#feed-request-list img").count(), 0);

  const alternate = await createEnvelope("Conflicting B", undefined, { requestId: conflicting.request.requestId });
  await importFeed(page, (await createFeed([alternate])).text);
  await waitForText(page, "#feed-import-message", "1 valid");
  await showExploreFeed(page);
  const filter = page.getByRole("combobox", { name: "Filter community requests" });
  await filter.selectOption("conflict");
  assert.equal(await page.locator("#feed-request-list .community-request-card").count(), 2);
  assert.equal(await page.locator("#feed-request-list").getByRole("button", { name: "Add to Local Requests" }).count(), 0);
  await filter.selectOption("expired");
  await page.getByRole("heading", { name: "Expired archive" }).waitFor();
  assert.equal(await page.locator("#feed-request-list").getByRole("button", { name: "Add to Local Requests" }).count(), 0);
  await filter.selectOption("verified");
  await page.locator("#feed-request-list .request-card-details > summary").click();
  assert.equal(await page.locator("#feed-request-list").getByRole("button", { name: "Add to Local Requests" }).count(), 1);
  await filter.selectOption("invalid");
  await page.getByRole("heading", { name: "Invalid record 2" }).waitFor();
  assert.equal(await page.locator("#feed-request-list a, #feed-request-list button").count(), 0);
});

test("gateway discovery checks exact CID bytes, labels IPNS as unverified, and rejects unsafe addresses", { timeout: 30_000 }, async (testContext) => {
  const [rawFeed, namedFeed] = await Promise.all([
    createFeed([await createEnvelope("Immutable gateway feed")]),
    createFeed([await createEnvelope("Named gateway feed")])
  ]);
  const rawCid = await feedBlockCid(new TextEncoder().encode(rawFeed.text));
  const rawUrl = `https://ipfs.io/ipfs/${rawCid}?format=raw`;
  const gatewayResponses = new Map([[rawUrl, `${rawFeed.text}\n`], ["https://ipfs.io/ipns/example.com", namedFeed.text]]);
  const { page } = await fixture(testContext, { wallet: false, gatewayResponses });
  await openFeedTools(page);
  await page.getByText("Discover from IPFS or IPNS", { exact: true }).click();
  const input = page.getByLabel("CID, share link, or IPNS name");
  const fetch = page.getByRole("button", { name: "Find Pin Requests" });
  await input.fill("http://127.0.0.1:5001/api/v0");
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "valid CID or an IPFS share link");
  await input.fill(rawCid);
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "gateway bytes do not match");
  gatewayResponses.set(rawUrl, rawFeed.text);
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "CID bytes verified");
  await page.getByLabel("Address type").selectOption("ipns");
  await input.fill("localhost");
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "Enter an IPNS peer key");
  await input.fill("Example.COM");
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "Network source unverified");
  await openSavedFeeds(page);
  const saved = page.locator("#saved-feed-list");
  await saved.getByText("CID bytes verified", { exact: true }).waitFor();
  await saved.getByText("Network source unverified", { exact: true }).waitFor();
  assert.equal(await saved.getByText("Publication not confirmed", { exact: true }).count(), 2);
  assert.equal(await page.locator("#community-cid-count").textContent(), "0");
});

test("publishes a signed snapshot export from My Requests and verifies and refreshes it in wallet-free profiles", { timeout: 30_000 }, async (testContext) => {
  const source = await fixture(testContext, { connected: true });
  await review(source.page, "Signed library snapshot");
  await source.page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(source.page, "#cid-form-message", "request saved locally");
  await openMyRequests(source.page);
  const localCard = source.page.locator("#cid-list .cid-card");
  await localCard.getByText("Request details").click();
  await localCard.getByRole("button", { name: "Publish in a Pin Request Feed" }).click();
  assert.equal(await source.page.getByRole("checkbox", { name: "Signed library snapshot" }).isChecked(), true);
  await continuePublication(source.page);
  await source.page.getByRole("checkbox", { name: "Sign as Pin Request Publisher" }).check();
  const sign = source.page.getByRole("button", { name: "Sign and Preview Pin Requests" });
  source.mock.signError = 4001;
  await sign.click();
  await waitForText(source.page, "#feed-create-message", "You declined the publisher signature");
  assert.equal(await source.page.locator("#feed-preview").isHidden(), true);
  source.mock.signError = null;
  await sign.click();
  const preview = source.page.locator("#feed-preview");
  await preview.getByText("Pin Request Publisher signature verified").waitFor();
  await preview.getByRole("button", { name: "Save Pin Request Feed" }).click();
  await waitForText(source.page, "#feed-create-message", "Pin Request Feed saved in this browser");
  const feedExport = await exposeFeedJson(source.page, preview);
  const [download] = await Promise.all([source.page.waitForEvent("download"), feedExport.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  await closeSettings(source.page);
  const bytes = await readFile(await download.path());
  const text = bytes.toString("utf8");
  assert.equal((await parseFeedJson(text)).publisherAddress, firstAccount.address);
  const rawCid = await feedBlockCid(bytes);
  const shareLink = `ipfs://${rawCid}`;
  await preview.getByRole("button", { name: "Copy IPFS link" }).click();
  await waitForText(source.page, "#feed-create-message", "Feed share link copied");
  assert.equal(await source.page.evaluate(() => navigator.clipboard.readText()), shareLink);
  await openMyRequests(source.page);
  await localCard.getByText("Included in a saved Pin Request Feed").waitFor();

  const rawUrl = `https://ipfs.io/ipfs/${rawCid}?format=raw`;
  const gatewayResponses = new Map([[rawUrl, text]]);
  const reader = await fixture(testContext, { wallet: false, gatewayResponses });
  await openFeedTools(reader.page);
  await reader.page.getByText("Discover from IPFS or IPNS", { exact: true }).click();
  const form = reader.page.locator("#feed-discover-form");
  await form.locator("#feed-discover-address").fill(shareLink);
  await form.locator("#feed-expected-publisher").fill(secondAccount.address);
  await form.getByRole("button", { name: "Find Pin Requests" }).click();
  await waitForText(reader.page, "#feed-discover-message", "no verified signature from your selected publisher");
  await form.locator("#feed-expected-publisher").fill(firstAccount.address);
  await form.getByRole("button", { name: "Find Pin Requests" }).click();
  await waitForText(reader.page, "#feed-discover-message", "CID bytes verified");
  await showExploreFeed(reader.page);
  await reader.page.getByText("Measurement details", { exact: true }).click();
  await waitForText(reader.page, "#active-discovered-count", "1");
  await openSavedFeeds(reader.page);
  const saved = reader.page.locator("#saved-feed-list .feed-card");
  await saved.getByText("Matches your selected publisher").waitFor();
  await saved.getByText("Publication not confirmed").waitFor();
  const refreshTime = () => reader.page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key)).records[0].source.lastRefreshAt, FEED_STORAGE_KEY);
  const previous = await refreshTime();
  gatewayResponses.set(rawUrl, { status: 503, body: "Offline" });
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(reader.page, "#feed-storage-message", "HTTP 503");
  assert.equal(await refreshTime(), previous);
  gatewayResponses.set(rawUrl, text);
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(reader.page, "#feed-storage-message", "Publication checked");
  assert.ok(await refreshTime() > previous);
  await reader.page.reload();
  await openSavedFeeds(reader.page);
  await saved.getByText("Matches your selected publisher").waitFor();
  await saved.getByRole("button", { name: "Remove Pin Request Feed" }).click();
  await waitForText(reader.page, "#feed-storage-message", "Pin Request Feed removed");
  assert.equal(await reader.page.locator("#active-discovered-count").textContent(), "0");

  await reader.context.setOffline(true);
  await importFeed(reader.page, `${text}\n`, { file: true, expectedCid: shareLink, expectedPublisher: firstAccount.address });
  await waitForText(reader.page, "#feed-import-message", "bytes do not match the expected CID");
  await importFeed(reader.page, text, { file: true, expectedCid: shareLink, expectedPublisher: firstAccount.address });
  await waitForText(reader.page, "#feed-import-message", "CID bytes verified");
  await openSavedFeeds(reader.page);
  await saved.getByText("Matches your selected publisher").waitFor();
  await saved.getByText("Pin Request Feed details").click();
  await saved.getByText("Last successful gateway check").waitFor();
  await saved.getByText("Unavailable", { exact: true }).waitFor();
});

test("publishes only after explicit confirmation and keeps verified sharing actions available after reload", { timeout: 35_000 }, async (testContext) => {
  const token = "b".repeat(64);
  const confirmation = "f".repeat(64);
  const replyToPublication = Promise.withResolvers();
  testContext.after(replyToPublication.resolve);
  let snapshot;
  let address;
  let writes = 0;
  let publicationState = "publication-timeout";
  const { page, mock } = await fixture(testContext, { connected: true, companion: async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (json) => route.fulfill({ json, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION });
    if (pathname === "/pair") return reply({ token });
    assert.equal((await request.allHeaders()).authorization, `Bearer ${token}`);
    if (pathname === "/node") return reply({ state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode });
    if (pathname === "/feed-publication-intent") {
      snapshot = request.postDataBuffer();
      address = await feedBlockCid(snapshot);
      return reply({ cid: address, confirmation, nodeId: fixtureNode });
    }
    assert.equal(pathname, "/feed-publication");
    assert.deepEqual(request.postDataJSON(), { cid: address, confirmation });
    writes++;
    if (publicationState === "published") await replyToPublication.promise;
    return reply({ state: publicationState, cid: address, nodeId: fixtureNode });
  } });
  await waitForText(page, "#local-companion-summary", "Connect IPFS Desktop");
  await page.locator("#companion-indicator").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for publishing snapshots");
  await settings.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await settings.getByRole("button", { name: "Close settings" }).click();
  await openMyRequests(page);
  const envelope = await createEnvelope("Publication fixture");
  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(JSON.stringify(envelope));
  await page.locator("#import-request-button").click();
  await waitForText(page, "#request-import-message", "Request saved locally");
  await closeSettings(page);
  await page.getByRole("button", { name: "Publish Pin Requests" }).click();
  await page.getByRole("checkbox", { name: "Publication fixture" }).check();
  await continuePublication(page);
  await page.getByLabel("Publisher name (optional)").fill("PinHive fixture publisher");
  await page.getByRole("checkbox", { name: "Sign as Pin Request Publisher" }).check();
  await page.waitForFunction(() => document.getElementById("feed-version-summary").textContent.includes("Publication version 1"));
  await page.getByRole("button", { name: "Sign and Preview Pin Requests" }).click();
  const preview = page.locator("#feed-preview");
  const feedExport = await exposeFeedJson(page, preview);
  assert.equal(await page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true }))), false);
  await feedExport.getByRole("button", { name: "Copy exact JSON" }).click();
  await waitForText(page, "#advanced-export-message", "Feed JSON copied");
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  const [download] = await Promise.all([page.waitForEvent("download"), feedExport.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  await closeSettings(page);
  const exact = await readFile(await download.path());
  assert.equal(clipboard.replace(/\r\n/g, "\n"), exact.toString("utf8"));
  const firstPublication = (await parseFeedJson(exact.toString("utf8"))).feed;
  assert.equal(firstPublication.requests[0].requestId, envelope.request.requestId);
  assert.equal(firstPublication.sequence, 1);
  assert.equal(firstPublication.previousSnapshotCid, undefined);
  assert.equal(firstPublication.previousFeedId, undefined);
  const publish = preview.getByRole("button", { name: "Publish Pin Requests to IPFS", exact: true });
  const review = page.getByRole("dialog", { name: "Publish these Pin Requests to IPFS?" });
  await publish.click();
  await review.waitFor();
  assert.equal(writes, 0);
  assert.ok(snapshot.equals(exact), "The companion receives the exact exported JSON bytes");
  await review.getByText("This Pin Request Feed is intended for public sharing.", { exact: false }).click();
  assert.equal(await review.isVisible(), true);
  await page.mouse.click(2, 2);
  await review.waitFor({ state: "hidden" });
  await waitForText(page, "#feed-create-message", "Publication review cancelled");
  assert.equal(await publish.evaluate((node) => node === document.activeElement), true);
  await publish.click();
  await review.waitFor();
  await page.keyboard.press("Escape");
  await review.waitFor({ state: "hidden" });
  await publish.click();
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await review.waitFor({ state: "hidden" });
  await publish.click();
  await review.getByRole("button", { name: "Close publication review" }).click();
  await review.waitFor({ state: "hidden" });
  assert.equal(writes, 0);
  await publish.click();
  await review.getByRole("button", { name: "Confirm publication" }).click();
  await waitForText(page, "#feed-create-message", "Publication timed out and its result is unknown");
  await preview.getByText("Publication not confirmed").waitFor();
  await page.waitForFunction(() => document.getElementById("feed-version-summary").textContent.includes("Publication version 1"));
  publicationState = "published";
  await publish.click();
  await review.getByRole("button", { name: "Confirm publication" }).click();
  await waitForText(page, "#feed-create-message", "Publishing and verifying");
  await openWorkspace(page, "Storage");
  replyToPublication.resolve();
  await openPublications(page);
  await preview.getByText("Published to IPFS", { exact: true }).waitFor();
  await waitForText(page, "#feed-create-message", "Published to IPFS and verified");
  await page.waitForFunction(() => document.getElementById("feed-selection-summary").textContent.includes("0 selected") &&
    document.getElementById("feed-version-summary").textContent.includes("Publication version 2"));
  assert.equal(await page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true }))), true);
  assert.equal(await preview.locator(".raw-feed-cid").textContent(), address);
  await preview.getByRole("button", { name: "Copy share link" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `ipfs://${address}`);
  await preview.getByRole("button", { name: "View Pin Request Feed" }).click();
  await preview.getByText("Local publication verified").waitFor();
  await preview.getByRole("button", { name: "Return to My Pin Requests" }).click();
  assert.equal(await page.locator("#my-requests-tab").getAttribute("aria-selected"), "true");
  await page.reload();
  await openPublications(page);
  await page.locator("#my-publication-list").getByText("Published to IPFS", { exact: true }).waitFor();
  await openMyRequests(page);
  await page.getByRole("button", { name: "Publish Pin Requests", exact: true }).click();
  await page.getByRole("checkbox", { name: "Publication fixture" }).check();
  await continuePublication(page);
  assert.equal(await page.getByLabel("Publisher name (optional)").inputValue(), "PinHive fixture publisher");
  await page.getByRole("checkbox", { name: "Sign as Pin Request Publisher" }).check();
  await waitForText(page, "#feed-version-summary", "Publication version 2");
  await page.getByRole("button", { name: "Sign and Preview Pin Requests" }).click();
  await preview.getByText("Pin Request Publisher signature verified").waitFor();
  const secondExport = await exposeFeedJson(page, preview);
  const [secondDownload] = await Promise.all([page.waitForEvent("download"),
    secondExport.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  await closeSettings(page);
  const second = (await parseFeedJson(await readFile(await secondDownload.path(), "utf8"))).feed;
  assert.equal(second.sequence, 2);
  assert.equal(second.previousSnapshotCid, address);
  assert.equal(second.previousFeedId, firstPublication.feedId);
  mock.account = secondAccount;
  await page.evaluate((walletAddress) => window.mockWalletEvent("accountsChanged", [walletAddress]), secondAccount.address);
  await page.waitForFunction(() => document.getElementById("feed-version-summary").textContent.includes("Publication version 1"));
  await preview.getByText(/This preview uses earlier choices/).waitFor();
  assert.equal(await preview.getByRole("button", { name: "Publish Pin Requests to IPFS" }).count(), 0);
  await preview.getByRole("button", { name: "Discard preview" }).click();
  await page.getByRole("button", { name: "Advanced Publishing Details", exact: true }).click();
  await page.getByRole("checkbox", { name: "Set publication history manually" }).check();
  await page.getByLabel("Publication Version", { exact: true }).fill("");
  await closeSettings(page);
  await page.getByRole("button", { name: "Sign and Preview Pin Requests" }).click();
  await page.locator("#app-settings").waitFor();
  assert.equal(await page.locator("#feed-advanced").getAttribute("open"), "");
  await page.getByLabel("Publication Version", { exact: true }).fill("2");
  await page.getByLabel("Previous Publication CID", { exact: true }).fill(address);
  await closeSettings(page);
  await page.getByRole("button", { name: "Sign and Preview Pin Requests" }).click();
  await waitForText(page, "#feed-create-message", "The preceding publication does not match this wallet");
  assert.equal(writes, 2);
});

test("Explore deduplicates across snapshots, groups CID aliases and sorts known sizes without inventing unknown sizes", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const alias = cidIdentity(fixtureNode);
  const now = Math.floor(Date.now() / 1000);
  const measurement = { confirmedAt: Date.now(), nodeId: fixtureNode, label: "", title: "" };
  await page.evaluate(({ key, records }) => localStorage.setItem(key, JSON.stringify({ version: 2, records })), {
    key: PIN_CONTRIBUTIONS_KEY, records: [{ cid: alias, ...measurement, bytes: "850000" }, { cid, ...measurement, bytes: "20" }]
  });
  await page.reload();
  const first = await createEnvelope("First archive signer", now + 3600, { cid: fixtureNode, createdAt: now - 5 });
  const second = await createEnvelope("Second archive signer", now + 3600, { cid: alias, createdAt: now - 4 }, secondAccount);
  const small = await createEnvelope("Small archive", now + 3600, { createdAt: now - 3 });
  const unknown = await createEnvelope("Unknown size archive", now + 3600, { cid: secondFixtureNode, createdAt: now - 2 });
  const snapshots = await Promise.all([createFeed([first, small, unknown]), createFeed([first, second])]);
  for (const { text } of snapshots) await importFeed(page, text);
  await showExploreFeed(page);
  const cards = page.locator("#feed-request-list .community-request-card");
  await page.getByText("Measurement details", { exact: true }).click();
  await waitForText(page, "#active-discovered-count", "4");
  assert.equal(await cards.count(), 4);
  assert.equal(await cards.getByText("2 active requests for this CID").count(), 2);
  assert.equal(await cards.getByText("0.85 MB measured", { exact: true }).count(), 2);
  assert.equal(await cards.getByText("Size unknown", { exact: true }).count(), 1);
  assert.deepEqual(await cards.locator("h4").allTextContents(), ["Unknown size archive", "Small archive", "Second archive signer", "First archive signer"]);
  const sort = page.getByLabel("Sort community requests");
  await sort.selectOption("smallest");
  assert.deepEqual(await cards.locator("h4").allTextContents(), ["Small archive", "Second archive signer", "First archive signer", "Unknown size archive"]);
  await sort.selectOption("largest");
  assert.deepEqual(await cards.locator("h4").allTextContents(), ["Second archive signer", "First archive signer", "Small archive", "Unknown size archive"]);
  const search = page.getByRole("searchbox", { name: "Search community requests" });
  await search.fill(`ipfs://${fixtureNode}`);
  assert.deepEqual(await cards.locator("h4").allTextContents(), ["Second archive signer", "First archive signer"]);
  await search.fill(secondAccount.address.toLowerCase());
  assert.deepEqual(await cards.locator("h4").allTextContents(), ["Second archive signer"]);
  await waitForText(page, "#explore-contribution-count", "No IPFS node connected");
  await cards.locator(".request-card-details > summary").click();
  await cards.getByRole("button", { name: "Add to Local Requests" }).click();
  await waitForText(page, "#feed-request-message", "Verified request saved");
  await openSavedFeeds(page);
  const report = page.locator("#saved-feed-list .feed-card").first();
  await report.locator(".request-card-details summary").click();
  assert.equal(await report.getByText("0.85 MB measured", { exact: true }).count(), 2);
  await openMyRequests(page);
  await page.locator("#cid-list").getByText("0.85 MB measured", { exact: true }).waitFor();
});

test("community tools and navigation fit all required viewport widths and work by keyboard", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const name = "Volunteer archive ".repeat(4);
  const seed = await createFeed([await createEnvelope("A".repeat(80))], { publisherName: name });
  await importFeed(page, seed.text);
  await waitForText(page, "#feed-import-message", "Feed imported locally");
  await openSavedFeeds(page);
  await page.locator("#saved-feed-list .request-card-details summary").click();
  await showExploreFeed(page);
  await page.locator("#feed-request-list .request-card-details > summary").click();
  await openFeedTools(page);
  await page.getByText("Discover from IPFS or IPNS", { exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Find Pin Requests" }).isVisible(), true);
  assert.equal(await page.locator("#feed-import-form").isVisible(), false);
  assert.equal(await page.locator("#feed-create-form").isVisible(), false);
  assert.equal(await page.locator("#saved-feed-list").isVisible(), false);
  const navigation = page.getByRole("tablist", { name: "Main navigation" });
  const appSource = await Promise.all(["community.js", "volunteer.js", "hive.js"].map((name) => readFile(new URL(`../js/${name}`, import.meta.url), "utf8")));
  const referencedIds = appSource.flatMap((source) => [...source.matchAll(/(?:getElementById|(?<![\w.])get)\("([\w-]+)"\)/g)]
    .map((match) => match[1]));
  for (const id of new Set(referencedIds)) assert.equal(await page.locator(`#${id}`).count(), 1, id);
  const ids = await page.locator("[id]").evaluateAll((elements) => elements.map(({ id }) => id));
  assert.equal(ids.length, new Set(ids).size);

  await page.getByText("Follow a Pin Request Publisher", { exact: true }).click();
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    await navigation.getByRole("tab", { name: "Explore" }).press("Enter");
    await page.waitForFunction(() => location.hash === "#explore");
    const size = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth }));
    assert.equal(size.viewport, width);
    assert.ok(size.document <= width + 1, `horizontal overflow at ${width}px (${size.document}px)`);
  }
  await navigation.getByRole("tab", { name: "Explore" }).press("Home");
  await openAdvanced(page, "manual-pinning");
  await page.locator("#manual-pin-cid").fill(`${cid};invalid`);
  await page.getByRole("button", { name: "Show pin commands" }).click();
  await waitForText(page, "#pin-tool-message", "valid CIDv0 or CIDv1");
  assert.equal(await page.locator("#pin-command-output").isHidden(), true);
});
/* END: Community feed and volunteer browser flows */

/* START: Companion browser flows */
test("an absent companion stays quiet until an explicit reconnection", { timeout: 30_000 }, async (testContext) => {
  let healthChecks = 0;
  let available = false;
  let oversized = false;
  const { page } = await fixture(testContext, { wallet: false, companion: async (route) => {
    assert.ok(route.request().url().endsWith("/health"));
    healthChecks++;
    if (!available) return route.abort("connectionrefused");
    return route.fulfill({ json: { service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION,
      ...(oversized ? { extra: "x".repeat(257 * 1024) } : {}) },
      headers: { "access-control-allow-origin": new URL(siteUrl).origin } });
  } });
  await waitForText(page, "#local-companion-summary", "IPFS Desktop unavailable");
  await page.clock.install();
  await page.clock.fastForward(180_000);
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await page.locator("#companion-indicator").click();
  assert.equal(healthChecks, 1);
  available = true;
  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Connect IPFS Desktop", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").waitFor();
  assert.equal(healthChecks, 2);
  oversized = true;
  await page.locator("#companion-connection .peer-details summary").click();
  await page.getByRole("button", { name: "Run connection check", exact: true }).click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connection requires an update");
  assert.equal(healthChecks, 3);
});

test("checks the companion at startup, restores a same-tab pairing, and recovers without initiating a pin", { timeout: 35_000 }, async (testContext) => {
  const token = "c".repeat(64);
  let available = true;
  let node = true;
  let acceptedToken = true;
  const calls = [];
  const staleNode = Promise.withResolvers();
  testContext.after(staleNode.resolve);
  let holdNode = false;
  const readingStaleNode = Promise.withResolvers();
  const healthTimeout = Promise.withResolvers();
  testContext.after(healthTimeout.resolve);
  const { page } = await fixture(testContext, { wallet: false, companion: async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (json, status = 200) => route.fulfill({ json, status, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(pathname);
    if (available === "timeout") {
      await healthTimeout.promise;
      return route.abort("timedout").catch(() => {});
    }
    if (!available) return route.abort("connectionrefused");
    if (pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION });
    if (pathname === "/pair") {
      acceptedToken = true;
      return reply({ token });
    }
    assert.equal(pathname, "/node");
    assert.equal((await request.allHeaders()).authorization, `Bearer ${token}`);
    if (holdNode) {
      readingStaleNode.resolve();
      await staleNode.promise;
    }
    if (!acceptedToken) return reply({ error: "Pair this browser first." }, 401);
    return reply(node ? { state: "kubo-connected", nodeId: fixtureNode, version: "0.36.0" } : { state: "kubo-unavailable" });
  } });
  const connected = () => waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  const summary = page.locator("#local-companion-summary");
  const settings = page.getByRole("dialog", { name: "Settings" });
  async function pairTab() {
    await page.locator("#companion-indicator").click();
    await settings.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for local companion");
    await settings.locator("#pair-local-companion").click();
    await connected();
    await settings.getByRole("button", { name: "Close settings" }).click();
  }
  await waitForText(page, "#local-companion-summary", "Connect IPFS Desktop");
  assert.deepEqual(calls, ["/health"]);
  await pairTab();
  await page.clock.install();
  await page.reload();
  await connected();
  assert.equal(calls.filter((path) => path === "/pair").length, 1);
  assert.equal(await page.locator("#wallet-button-label").textContent(), "No wallet");
  await page.locator("#companion-indicator").click();
  assert.equal(await settings.locator("#ipfs-desktop-actions button:visible").count(), 1);
  assert.equal(await settings.locator("#companion-service-state").isVisible(), false);
  await settings.locator("#companion-connection .peer-details summary").click();
  await settings.locator("#companion-service-state").getByText("Paired", { exact: true }).waitFor();
  await settings.getByRole("button", { name: "Run connection check" }).waitFor();
  await settings.getByRole("button", { name: "Close settings" }).click();
  const backgroundCheck = async () => {
    await page.clock.fastForward(30_100);
  };
  node = false;
  await backgroundCheck();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop unavailable");
  node = true;
  await backgroundCheck();
  await connected();
  available = false;
  await backgroundCheck();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  assert.equal(await page.evaluate(() => sessionStorage.getItem("pinhive-companion-session-v5")), token);
  available = true;
  await backgroundCheck();
  await connected();
  available = "timeout";
  await backgroundCheck();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  healthTimeout.resolve();
  available = true;
  await backgroundCheck();
  await connected();
  acceptedToken = false;
  await backgroundCheck();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  assert.equal(await page.evaluate(() => sessionStorage.getItem("pinhive-companion-session-v5")), null);
  await pairTab();
  holdNode = true;
  const previousNodeChecks = calls.filter((path) => path === "/node").length;
  await backgroundCheck();
  await readingStaleNode.promise;
  await page.locator("#companion-indicator").click();
  await settings.getByRole("button", { name: "Disconnect IPFS Desktop" }).click();
  staleNode.resolve();
  assert.equal(calls.filter((path) => path === "/node").length, previousNodeChecks + 1);
  assert.equal(await summary.textContent(), "IPFS Desktop disconnected");
  await settings.getByRole("heading", { name: "Settings" }).click();
  assert.equal(await settings.isVisible(), true);
  await page.mouse.click(2, 2);
  await settings.waitFor({ state: "hidden" });
  assert.equal(await page.locator("#companion-indicator").evaluate((node) => node === document.activeElement), true);
  holdNode = false;
  await pairTab();
  available = false;
  const beforeFailures = calls.length;
  for (let attempt = 0; attempt < 3; attempt++) {
    const failed = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/health"));
    await backgroundCheck();
    await failed;
    await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  }
  await backgroundCheck();
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  assert.equal(calls.length, beforeFailures + 3);
  assert.equal(await page.evaluate(() => sessionStorage.getItem("pinhive-companion-session-v5")), token);
  assert.ok(calls.every((path) => ["/health", "/node", "/pair"].includes(path)));
});

test("Edge pairs inline, verifies two mock Kubo pin writes, and separates existing roots", { timeout: 30_000 }, async (testContext) => {
  const phrase = "browser integration pairing phrase";
  const rpcCalls = [];
  const secondCid = "bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby";
  const existingCid = cidIdentity(secondFixtureNode);
  const rootSizes = new Map([[cid, 130], [secondCid, 20], [existingCid, 6650023]]);
  // Model Kubo's separate pin-list keys for CIDv0 and CIDv1 of the same DAG-PB root.
  const pinned = new Set([secondFixtureNode]);
  let currentNode = fixtureNode;
  const rpc = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const target = url.searchParams.get("arg");
    if (url.pathname !== "/api/v0/id") rpcCalls.push([req.method, url.pathname]);
    if (url.pathname === "/api/v0/pin/add") pinned.add(target);
    const roots = [...pinned].filter((root) => (!target || root === target) && url.searchParams.get("type") !== "direct");
    const pinListing = Object.fromEntries(roots.map((root) => [root, { Type: "recursive" }]));
    const responses = {
      "/api/v0/version": { Version: "0.36.0" },
      "/api/v0/id": { ID: currentNode, Addresses: ["/ip4/127.0.0.1"] },
      "/api/v0/pin/add": { Pins: [target] },
      "/api/v0/pin/ls": { Keys: pinListing },
      "/api/v0/repo/stat": { RepoSize: 4200, StorageMax: 10000 },
      "/api/v0/dag/stat": { DagStats: [{ Cid: target, Size: rootSizes.get(target), NumBlocks: 2 }] }
    };
    const response = responses[url.pathname];
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(response));
  });
  function close(server) {
    return new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
  rpc.listen(0, COMPANION_HOST);
  await once(rpc, "listening");
  testContext.after(() => close(rpc));
  const companion = await startCompanion({ siteOrigin: new URL(siteUrl).origin,
    kuboOrigin: `http://${COMPANION_HOST}:${rpc.address().port}`, phrase, port: 0 });
  testContext.after(() => close(companion));
  const { page } = await fixture(testContext, { wallet: false, companion: (route) => {
    // Route to the test listener so a volunteer's running companion can keep its usual port.
    const url = new URL(route.request().url());
    url.port = String(companion.address().port);
    return route.continue({ url: url.href });
  } });
  await page.locator("#cid-input").fill(cid);
  await page.locator("#pin-to-device").click();
  assert.equal(await page.locator("#app-settings").isVisible(), false);
  await page.getByLabel("IPFS Desktop connection phrase").fill(phrase);
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  const confirm = page.getByRole("button", { name: "Confirm pin", exact: true });
  await confirm.waitFor();
  assert.equal(await page.locator("#pin-cid-form").isHidden(), true);
  assert.equal(await page.locator("#inline-connection-mount").isHidden(), true);
  assert.equal(await page.locator("#manual-pinning").isHidden(), true);
  assert.equal(await page.locator("#local-pin-confirmation-heading").evaluate((node) => node === document.activeElement), true);
  const lookup = ["POST", "/api/v0/pin/ls"];
  const dag = ["POST", "/api/v0/dag/stat"];
  assert.deepEqual(rpcCalls, [["POST", "/api/v0/version"], lookup, dag]);
  await page.locator("#local-pin-confirmation-details").getByText("130 bytes", { exact: true }).waitFor();
  assert.equal(await page.locator("#local-pin-confirmation-exact").isVisible(), false);
  await page.locator("#local-pin-confirmation-technical summary").click();
  await waitForText(page, "#local-pin-confirmation-exact", "130 bytes across 2 blocks");
  await confirm.click();
  await page.getByRole("heading", { name: "Successfully pinned" }).waitFor();
  await waitForText(page, "#local-pin-status", "Your connected IPFS node is preserving this content.");
  await waitForText(page, "#frame-contributions", "1 confirmed · 130 bytes measured");
  await page.locator("#toast-stack .toast-success").getByText("Content size is 130 bytes.", { exact: false }).waitFor();
  assert.deepEqual(rpcCalls, [["POST", "/api/v0/version"], lookup, dag, lookup, ["POST", "/api/v0/pin/add"], lookup]);
  assert.equal(await page.locator("#review-local-pin").isHidden(), true);

  await page.getByRole("button", { name: "Pin more content" }).click();
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  assert.equal(await page.locator("#cid-input").evaluate((node) => node === document.activeElement), true);
  await page.locator("#cid-input").fill(secondCid);
  await page.locator("#pin-to-device").click();
  await confirm.waitFor();
  await confirm.click();
  await waitForText(page, "#frame-contributions", "2 confirmed · 150 bytes measured");
  await waitForText(page, "#local-pin-measured-size", "20 bytes measured");
  for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    const layout = await page.locator("#main-content").evaluate((node) => ({
      scrollTop: node.scrollTop, clientWidth: node.clientWidth, scrollWidth: node.scrollWidth
    }));
    assert.ok(layout.scrollWidth <= layout.clientWidth + 1, `success view overflow at ${width}px`);
    assert.equal(layout.scrollTop, 0);
    assert.equal(await page.locator("#local-pin-panel [data-pin-screen]:visible").count(), 1);
  }
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.getByRole("link", { name: "View My Pins" }).click();
  await page.locator("#pin-contribution-list li").filter({ hasText: "20 bytes" }).waitFor();
  await page.goBack();
  await page.getByRole("heading", { name: "Successfully pinned" }).waitFor();
  for (const input of [secondFixtureNode, `https://${existingCid}.ipfs.dweb.link/`]) {
    await page.getByRole("button", { name: "Pin more content" }).click();
    await page.locator("#cid-input").fill(input);
    await page.locator("#pin-to-device").click();
    await page.getByRole("heading", { name: "Already pinned", exact: true }).waitFor();
    await waitForText(page, "#local-pin-measured-size", "6.65 MB measured");
    assert.equal(await confirm.isHidden(), true);
    assert.equal(rpcCalls.filter(([, route]) => route.endsWith("/pin/add")).length, 2);
  }
  await waitForText(page, "#frame-contributions", "2 confirmed · 150 bytes measured");
  const untrustedTitle = "<img src=x onerror=alert(8)>";
  await importFeed(page, (await createFeed([await createEnvelope(untrustedTitle)])).text);
  await showExploreFeed(page);
  const measuredCard = page.locator(".community-request-card").filter({ hasText: untrustedTitle });
  await measuredCard.getByText("130 bytes measured").waitFor();
  await measuredCard.locator(".request-card-details > summary").click();
  await measuredCard.getByRole("button", { name: "Add to Local Requests" }).click();
  await measuredCard.getByText("Saved locally", { exact: true }).waitFor();
  await openWorkspace(page, "My Hive");
  const history = page.locator("#pin-contribution-list");
  assert.equal(await history.locator("li").count(), 2);
  assert.deepEqual((await history.locator("code.cid-value").allTextContents()).sort(), [cid, secondCid].sort());
  const originalRecord = history.locator("li").filter({ hasText: cid });
  await originalRecord.getByText(untrustedTitle, { exact: true }).waitFor();
  assert.equal(await originalRecord.locator("img").count(), 0);
  await originalRecord.getByText("Pin details", { exact: true }).click();
  await originalRecord.getByLabel("Local label").fill("<img src=x onerror=alert(9)>");
  await originalRecord.getByRole("button", { name: "Save label" }).click();
  await originalRecord.getByText("<img src=x onerror=alert(9)>", { exact: true }).waitFor();
  assert.equal(await originalRecord.locator("img").count(), 0);
  assert.equal(await page.getByText("Existing IPFS Pins", { exact: true }).locator("..").getAttribute("open"), "");
  await page.getByRole("button", { name: "Refresh local pins" }).click();
  await page.locator("#existing-pins-list").getByText("Local pin verified", { exact: true }).waitFor();
  await page.locator("#existing-pins-list").getByText("Pin details", { exact: true }).click();
  await page.locator("#existing-pins-list").getByText(/Its origin is unknown/).waitFor();
  assert.deepEqual(await page.locator("#existing-pins-list code.cid-value").allTextContents(), [existingCid]);
  assert.equal(await page.locator("#existing-pins-list li").count(), 1);

  await openWorkspace(page, "Storage");
  await openAdvanced(page, "kubo-storage");
  await page.getByRole("button", { name: "Refresh storage metrics" }).click();
  await waitForText(page, "#kubo-metrics-message", "Local storage metrics refreshed");
  await page.locator("#kubo-metrics-result").getByText("Kubo storage setting (StorageMax)", { exact: true }).waitFor();
  await page.locator("#kubo-metrics-result").getByText("3 (3 recursive, 0 direct-only)").waitFor();
  await page.locator("#kubo-metrics-result li").filter({ hasText: cid }).getByRole("button", { name: "Inspect CID" }).click();
  await page.getByRole("button", { name: "Measure local size" }).click();
  await page.getByText("Technical details and gateway links").click();
  await page.locator("#cid-health-result").getByText("130 bytes across 2 blocks").waitFor();
  const callsBeforeReload = rpcCalls.length;
  await page.reload();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await waitForText(page, "#frame-contributions", "2 confirmed · 150 bytes measured");
  assert.ok(rpcCalls.length > callsBeforeReload);
  assert.ok(rpcCalls.slice(callsBeforeReload).every(([, route]) => route === "/api/v0/version"));
  await openWorkspace(page, "Explore");
  await measuredCard.getByText("130 bytes measured").waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await page.locator("#companion-connection .peer-details summary").click();
  await waitForText(page, "#local-node-peer-id", fixtureNode);
  currentNode = secondFixtureNode;
  await page.locator("#check-companion-connection").click();
  await waitForText(page, "#local-node-peer-id", secondFixtureNode);
  await waitForText(page, "#frame-contributions", "0 confirmed");
  await page.keyboard.press("Escape");
  await openWorkspace(page, "My Hive");
  await page.getByText("Node Details", { exact: true }).click();
  await page.locator("#pin-history-scope").selectOption(fixtureNode);
  assert.equal(await history.locator("li").count(), 2);
  await waitForText(page, "#frame-contributions", "0 confirmed");
  assert.equal(await history.getByText("Current pin status unchecked.").count(), 2);
  await history.locator("li").filter({ hasText: "20 bytes" }).waitFor();
  await history.getByText("<img src=x onerror=alert(9)>", { exact: true }).waitFor();
});

test("volunteer pairing, status and explicit confirmation work without a wallet or background pins", { timeout: 30_000 }, async (testContext) => {
  const phrase = "browser test phrase for local pairing";
  const token = "a".repeat(64);
  const challenge = "b".repeat(64);
  const calls = [];
  const release = Promise.withResolvers();
  const verify = Promise.withResolvers();
  testContext.after(release.resolve);
  testContext.after(verify.resolve);
  let companionAvailable = false;
  let apiVersion = COMPANION_API_VERSION;
  let rejectSession = false;
  let kuboConnected = false;
  let pinned = false;
  let pinFailure;
  let statusOverride;
  let pendingLookup;
  let activePhase;
  let measuredContent = null;
  const { page } = await fixture(testContext, { wallet: false, companion: async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (body, status = 200) => route.fulfill({ json: body, status, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(url.pathname);
    if (!companionAvailable) return route.abort("connectionrefused");
    if (url.pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion });
    if (url.pathname === "/pair") {
      assert.equal(request.method(), "POST");
      const match = request.postDataJSON().phrase === phrase;
      return match ? reply({ token }) : reply({ error: "The pairing phrase did not match." }, 401);
    }
    assert.equal((await request.allHeaders()).authorization, `Bearer ${token}`);
    if (rejectSession) return reply({ error: "Pair this browser with the local companion first." }, 401);
    if (url.pathname === "/node") return reply(kuboConnected ? { state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode } : { state: "kubo-unavailable" });
    if (url.pathname === "/cid-size") return reply({ size: measuredContent, nodeId: fixtureNode });
    if (url.pathname === "/pin-intent") {
      assert.equal(request.method(), "POST");
      assert.deepEqual(request.postDataJSON(), { cid });
      return reply({ cid, confirmation: challenge, state: statusOverride ?? "not-pinned", nodeId: fixtureNode });
    }
    if (url.pathname === "/pin-status") {
      assert.equal(request.method(), "GET");
      assert.equal(url.searchParams.get("cid"), cid);
      if (activePhase) return reply({ state: activePhase, nodeId: fixtureNode });
      const state = statusOverride ?? (pinned ? "pinned" : "not-pinned");
      if (pendingLookup) await pendingLookup.promise;
      return reply({ state, nodeId: fixtureNode });
    }
    assert.equal(url.pathname, "/pin");
    assert.equal(request.method(), "POST");
    assert.deepEqual(request.postDataJSON(), { cid, confirmation: challenge });
    if (pinFailure) return reply({ state: pinFailure, nodeId: fixtureNode });
    activePhase = "pinning";
    await release.promise;
    activePhase = "verifying";
    await verify.promise;
    activePhase = null;
    pinned = true;
    return reply({ state: "pinned", performed: true, nodeId: fixtureNode });
  } });

  const title = "Archive contents ".repeat(4).trim();
  const feed = await createFeed([await createEnvelope(title)]);
  await importFeed(page, feed.text);
  await waitForText(page, "#feed-import-message", "Feed imported locally");
  assert.deepEqual(calls, ["/health"]);
  await closeSettings(page);
  await page.getByRole("button", { name: "Settings", exact: true }).press("Enter");
  const checkConnection = page.locator("#check-companion-connection");
  await checkConnection.click();
  await waitForText(page, "#local-companion-connection", "Connect IPFS Desktop to pin content to your device");
  await page.locator("#local-companion-startup summary").click();
  await page.locator("#local-companion-startup").getByText("winpty node.exe companion/start.mjs").waitFor();
  assert.equal(await checkConnection.textContent(), "Connect IPFS Desktop");
  companionAvailable = true;
  apiVersion += 1;
  await checkConnection.click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connection requires an update");
  assert.equal(await page.locator("#local-companion-pair-form").isHidden(), true);
  apiVersion = COMPANION_API_VERSION;
  await checkConnection.click();
  await waitForText(page, "#local-companion-connection", "Enter the connection phrase you set when starting PinHive.");
  const phraseField = page.getByLabel("IPFS Desktop connection phrase");
  await phraseField.fill("wrong test phrase for pairing");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-pair-message", "The connection phrase did not match");
  assert.equal(await phraseField.inputValue(), "");
  await phraseField.fill(phrase);
  await phraseField.press("Enter");
  await waitForText(page, "#local-companion-connection", "IPFS Desktop unavailable");
  kuboConnected = true;
  await checkConnection.click();
  await waitForText(page, "#local-companion-connection", "IPFS Desktop connected");
  await page.keyboard.press("Escape");

  const card = page.locator(".community-request-card");
  await showExploreFeed(page);
  await card.getByRole("button", { name: "Review and Pin" }).waitFor();
  await card.locator(".request-card-details > summary").click();
  assert.equal(await card.getByRole("button", { name: "Pin locally" }).count(), 0);
  statusOverride = "pinned";
  await card.getByRole("button", { name: "Check local pin status" }).click();
  await page.getByRole("heading", { name: "Already pinned", exact: true }).waitFor();
  assert.equal(await page.locator("#review-local-pin").isHidden(), true);
  statusOverride = "verification-unavailable";
  await page.locator("#local-pin-result-technical summary").click();
  await page.locator("#recheck-pinned-cid").click();
  await waitForText(page, "#local-pin-status", "Verification unavailable");
  assert.equal(await page.locator("#review-local-pin").isHidden(), true);
  statusOverride = "direct";
  await page.locator("#check-local-pin").click();
  await waitForText(page, "#local-pin-status", "Only the starting block is pinned on this device.");
  statusOverride = "indirect";
  await page.locator("#check-local-pin").click();
  await waitForText(page, "#local-pin-status", "This content is kept on this device as part of another pin.");
  assert.equal(calls.filter((call) => call === "/pin").length, 0);
  await openWorkspace(page, "Explore");
  await card.getByRole("button", { name: "Review and Pin" }).click();
  const review = page.locator("#local-pin-confirmation");
  await review.getByRole("heading", { name: "Confirm local pin" }).waitFor();
  await waitForText(page, "#local-pin-status", "Awaiting confirmation.");
  assert.equal(await page.getByText("Checking the CID before confirmation…", { exact: true }).count(), 0);
  assert.ok((await review.textContent()).includes(title));
  assert.ok((await review.textContent()).includes(cid));
  assert.ok((await review.textContent()).includes(firstAccount.address));
  await review.getByText("Size unknown. It may exceed your plan.", { exact: true }).waitFor();
  await review.getByText("Unknown", { exact: true }).waitFor();

  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 740 });
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scrollWidth <= width + 1, `horizontal overflow with confirmation at ${width}px (${scrollWidth}px)`);
    assert.equal(await page.locator("#local-pin-panel [data-pin-screen]:visible").count(), 1);
    assert.equal(await page.locator("#inline-connection-mount").isHidden(), true);
    assert.equal(await page.locator("#pin-cid-form").isHidden(), true);
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await page.waitForFunction(() => innerWidth === 320 &&
    document.querySelector(".app-frame").getBoundingClientRect().width === 320);
  const frameBefore = await page.locator(".app-header").boundingBox();
  const confirmBounds = await page.getByRole("button", { name: "Confirm pin", exact: true }).boundingBox();
  const workBounds = await page.locator("#main-content").boundingBox();
  assert.ok(confirmBounds.y + confirmBounds.height <= workBounds.y + workBounds.height,
    `confirmation is initially in view at 320px (${confirmBounds.y + confirmBounds.height} <= ${workBounds.y + workBounds.height})`);
  await page.keyboard.press("Escape");
  await review.waitFor({ state: "hidden" });
  await waitForText(page, "#pin-cid-message", "Pin cancelled.");
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
  assert.equal(await page.locator("#cid-input").evaluate((node) => node === document.activeElement), true);
  assert.deepEqual(await page.locator(".app-header").boundingBox(), frameBefore);
  await waitForText(page, "#frame-contributions", "0 confirmed");
  assert.equal(calls.filter((call) => call === "/pin").length, 0);
  await openWorkspace(page, "Explore");
  await card.getByRole("button", { name: "Review and Pin" }).click();
  await review.getByRole("button", { name: "Confirm pin", exact: true }).press("Enter");
  await waitForText(page, "#local-pin-status", "Retrieving and pinning content");
  assert.equal(await page.locator("#local-pin-panel [data-pin-screen]:visible").count(), 1);
  assert.equal(await page.locator("#local-pin-confirmation").isHidden(), true);
  await page.locator("#toast-stack .loading-indicator").waitFor();
  release.resolve();
  await page.getByRole("heading", { name: "Verifying pin" }).waitFor();
  verify.resolve();
  await page.getByRole("heading", { name: "Successfully pinned" }).waitFor();
  assert.deepEqual(await page.locator(".app-header").boundingBox(), frameBefore);
  const pinToast = page.locator("#toast-stack .toast-success").filter({ hasText: "Successfully pinned on this device" });
  await pinToast.waitFor();
  assert.equal(await page.locator("#toast-stack .loading-indicator").count(), 0);
  await pinToast.getByRole("button", { name: "Dismiss notification" }).click();
  await pinToast.waitFor({ state: "detached" });
  await waitForText(page, "#frame-contributions", "1 confirmed");
  await page.getByRole("button", { name: "Back to Explore" }).click();
  assert.equal(await card.getByRole("button", { name: "Review and Pin" }).evaluate((node) => node === document.activeElement), true);
  await page.getByText("Measurement details", { exact: true }).click();
  await waitForText(page, "#explore-contribution-count", "1 confirmed contribution recorded for this node");
  await openWorkspace(page, "Storage");
  await waitForText(page, "#storage-plan-description", "Contribution size unknown");
  await waitForText(page, "#storage-measured", "Size unknown · 1 unmeasured");
  await openWorkspace(page, "Explore");
  await card.locator("[data-local-pin-evidence]").getByText("Pinned on this device", { exact: false }).waitFor();
  await openWorkspace(page, "Pin");
  assert.equal(calls.filter((call) => call === "/pin").length, 1);
  assert.equal(await page.locator("#review-local-pin").isHidden(), true);
  statusOverride = undefined;
  await page.locator("#local-pin-result-technical summary").click();
  await page.locator("#recheck-pinned-cid").click();
  await page.getByRole("heading", { name: "Already pinned", exact: true }).waitFor();
  assert.equal(calls.filter((call) => call === "/pin").length, 1);
  assert.equal(await page.locator("#self-reported-pin-count").textContent(), "0");
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...localStorage })), new RegExp(token));
  assert.equal(await page.evaluate(() => sessionStorage.getItem("pinhive-companion-session-v5")), token);

  rejectSession = true;
  await page.locator("#local-pin-result-technical summary").click();
  await page.locator("#recheck-pinned-cid").click();
  await waitForText(page, "#local-companion-connection", "Your IPFS Desktop connection expired or changed");
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  assert.equal(await phraseField.isVisible(), true);
  rejectSession = false;
  await phraseField.fill(phrase);
  await phraseField.press("Enter");
  await page.getByRole("heading", { name: "Already pinned", exact: true }).waitFor();

  companionAvailable = false;
  await page.locator("#local-pin-result-technical summary").click();
  await page.locator("#recheck-pinned-cid").click();
  await waitForText(page, "#local-companion-connection", "Connect IPFS Desktop to pin content to your device");
  assert.equal(await page.locator("#local-pin-result").isHidden(), true);
  assert.equal(await page.locator("#inline-connection-mount").isVisible(), true);
  companionAvailable = true;
  pinned = false;
  await checkConnection.click();
  await waitForText(page, "#local-pin-status", "Not pinned locally");
  assert.equal(await phraseField.isVisible(), false);
  pinFailure = "pin-failed";
  measuredContent = { bytes: "20", blocks: "1" };
  await page.locator("#review-local-pin").click();
  await review.getByText("20 bytes", { exact: true }).waitFor();
  await review.getByText("Remaining planned capacity is unknown because recorded sizes are unavailable.").waitFor();
  await review.getByRole("button", { name: "Confirm pin", exact: true }).click();
  await waitForText(page, "#local-pin-status", "Pin failed");
  await page.getByRole("heading", { name: "Pin not confirmed" }).waitFor();
  await page.locator("#toast-stack .toast-error").getByText("The IPFS node could not pin this content", { exact: false }).waitFor();
  assert.equal(await page.locator("#toast-stack .loading-indicator").count(), 0);

  pinFailure = "pin-timeout";
  await page.locator("#check-local-pin").click();
  await waitForText(page, "#local-pin-status", "Not pinned locally");
  await page.locator("#review-local-pin").click();
  await review.getByRole("button", { name: "Confirm pin", exact: true }).click();
  await page.locator("#toast-stack .toast-error").getByText("Pin timed out", { exact: false }).waitFor();
  assert.equal(await page.locator("#toast-stack .loading-indicator").count(), 0);
  await waitForText(page, "#frame-contributions", "1 confirmed");

  pendingLookup = Promise.withResolvers();
  testContext.after(pendingLookup.resolve);
  const writesBeforeManual = calls.filter((call) => call === "/pin").length;
  statusOverride = "indirect";
  await page.locator("#check-local-pin").click();
  await waitForText(page, "#local-pin-status", "Checking whether this content is pinned");
  const alternateCid = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("button", { name: "Open manual pinning" }).click();
  await page.locator("#manual-pin-cid").fill(alternateCid);
  await page.getByRole("button", { name: "Show pin commands" }).click();
  pendingLookup.resolve();
  await page.waitForFunction(() => !document.getElementById("check-local-pin").disabled);
  await waitForText(page, "#pin-command-list", alternateCid);
  assert.equal(await page.locator("#app-settings").isVisible(), true);
  await closeSettings(page);
  await waitForText(page, "#local-pin-status", "kept on this device as part of another pin");
  assert.equal(await page.locator("#local-pin-panel").isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Confirm pin", exact: true }).isVisible(), false);
  assert.equal(calls.filter((call) => call === "/pin").length, writesBeforeManual);
});

test("CID health preserves the last gateway success, measures local evidence, and records unverified reports", { timeout: 30_000 }, async (testContext) => {
  let ipfsStatus = 200;
  let blockBrowserProbe = false;
  const methods = [];
  const { page } = await fixture(testContext, { wallet: false, gatewayProbe: (route) => {
    methods.push(route.request().method());
    if (blockBrowserProbe && route.request().url().includes("dweb.link")) return route.abort("failed");
    return route.fulfill({ status: route.request().url().includes("ipfs.io") ? ipfsStatus : 503,
      headers: { "Access-Control-Allow-Origin": "*" } });
  } });
  const section = page.locator("#cid-health");
  const input = page.getByLabel("IPFS CID", { exact: true });
  await input.fill("http://127.0.0.1:5001");
  await page.locator("#open-cid-health").click();
  await page.locator("#toast-stack .toast-error").getByText("valid CID", { exact: false }).waitFor();
  assert.deepEqual(methods, []);
  await input.fill(cid);
  await section.getByRole("button", { name: "Refresh health" }).click();
  await waitForText(page, "#cid-health-message", "1 of 2 gateways responded successfully");
  const results = page.locator(".gateway-results");
  assert.equal(await results.isVisible(), false);
  await section.getByText("Technical details and gateway links").click();
  await results.getByText("Successful HEAD probe · HTTP 200", { exact: false }).waitFor();
  const success = await results.locator("li").first().getByText("Last successful check", { exact: false }).textContent();
  assert.doesNotMatch(success, /none/);
  await results.getByText("Gateway HTTP error · HTTP 503", { exact: false }).waitFor();
  ipfsStatus = 429;
  blockBrowserProbe = true;
  await section.getByRole("button", { name: "Refresh health" }).click();
  await results.getByText("Rate limited · HTTP 429", { exact: false }).waitFor();
  await results.getByText("Browser check inconclusive", { exact: false }).waitFor();
  assert.equal(await results.locator("li").first().getByText("Last successful check", { exact: false }).textContent(), success);
  assert.deepEqual(methods, ["HEAD", "HEAD", "HEAD", "HEAD"]);
  await section.getByText("Self-reported remote pins", { exact: true }).last().click();
  await section.getByLabel("Operator label").fill("Example operator");
  await section.getByRole("button", { name: "Save report" }).click();
  await section.getByText("Example operator", { exact: true }).waitFor();
  assert.match(await page.locator("#cid-health-result").textContent(), /Verified remote replicasUnavailable/);
  await openWorkspace(page, "Storage");
  await openAdvanced(page, "kubo-storage");
  await page.getByRole("button", { name: "Refresh storage metrics" }).click();
  await waitForText(page, "#kubo-metrics-message", "Connect IPFS Desktop from Settings first");
  await openWorkspace(page, "Pin");
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    const layout = await page.evaluate(() => {
      const area = document.querySelector(".site-scroll-area");
      return { scrollWidth: area.scrollWidth, contentWidth: area.clientWidth,
        pageBottom: area.getBoundingClientRect().bottom,
        toastTop: document.getElementById("toast-stack").getBoundingClientRect().top };
    });
    assert.ok(layout.scrollWidth <= layout.contentWidth + 1, `CID health overflow at ${width}px`);
    if (width <= 700) assert.ok(layout.pageBottom <= layout.toastTop + 1, `Mobile toast overlaps controls at ${width}px`);
  }
});

test("signature decline and verified local save use distinct notifications with timed dismissal", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { connected: true });
  await page.clock.install();
  await page.locator("#request-preservation").click();
  await waitForText(page, "#request-wallet-status", "Eligible to submit a Pin Request");
  await review(page, "Notification request");
  mock.signError = 4001;
  await page.locator("#sign-request-button").click();
  await page.locator("#toast-stack .toast-warning").getByText("Wallet signature was declined", { exact: false }).waitFor();
  assert.equal(await page.locator("#cid-list article").count(), 0);
  mock.signError = null;
  await page.locator("#sign-request-button").click();
  await page.locator("#toast-stack .toast-success").getByText("Signed request saved locally", { exact: false }).waitFor();
  assert.equal(await page.locator("#toast-stack").getByText("Successfully pinned on this device", { exact: false }).count(), 0);
  await page.clock.fastForward(4700);
  assert.equal(await page.locator("#toast-stack .toast-success").count(), 0);
  await openMyRequests(page);
  await page.locator("#cid-list").getByText("Notification request", { exact: true }).waitFor();
  await page.getByRole("button", { name: /^Wallet settings for/ }).click();
  await page.getByRole("button", { name: "Disconnect wallet" }).click();
  await page.keyboard.press("Escape");
  await page.evaluate((address) => window.mockWalletEvent("accountsChanged", [address]), firstAccount.address);
  await page.getByRole("button", { name: "Wallet settings", exact: true }).click();
  await page.getByRole("button", { name: "Connect wallet" }).waitFor();
});

test("oversized pasted request or feed JSON is rejected rather than truncated into a valid import", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const envelope = await createEnvelope("Oversized paste");
  await openMyRequests(page);
  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(JSON.stringify(envelope).padEnd(8193));
  await page.locator("#import-request-button").click();
  await waitForText(page, "#request-import-message", "8 KB or smaller");
  const feed = await createFeed([envelope]);
  await importFeed(page, feed.text.padEnd(262145));
  await waitForText(page, "#feed-import-message", "256 KiB or smaller");
  assert.equal(await page.locator("#community-cid-count").textContent(), "0");
  assert.equal(await page.locator("#imported-feed-count").textContent(), "0");
});
/* END: Companion browser flows */

test("wallet account and network transitions block stale signing and clear stale ENS", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { connected: true, ensName: "first-account.eth" });
  await waitForText(page, "#wallet-button-label", "first-account.eth");
  await review(page, "Must recheck balance");
  mock.balance = unit - 1n;
  await page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(page, "#cid-form-message", "needs at least 1 MOOP");
  await page.locator("#connect-wallet-button").click();
  await waitForText(page, "#moop-status-badge", "Not eligible");
  await page.keyboard.press("Escape");
  assert.equal(mock.history.filter((method) => method === "eth_signTypedData_v4").length, 0);

  mock.balance = unit;
  mock.account = secondAccount;
  await page.evaluate((address) => window.mockWalletEvent("accountsChanged", [address]), secondAccount.address);
  await page.waitForFunction((address) => document.querySelector("#connect-wallet-button").title === address, secondAccount.address);
  await waitForText(page, "#wallet-button-label", secondAccount.address.slice(0, 6));
  await waitForText(page, "#cid-form-message", "Wallet verification changed");

  await review(page, "Typed-data not supported");
  mock.signError = 4200;
  await page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(page, "#cid-form-message", "does not support EIP-712 signing");
  mock.signError = null;
  let finishSignature;
  mock.waitForSignature = new Promise((resolve) => { finishSignature = resolve; });
  await page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(page, "#cid-form-message", "Approve the typed pin request");
  mock.chain = "0x89";
  await page.evaluate(() => window.mockWalletEvent("chainChanged", "0x89"));
  await page.locator("#connect-wallet-button").click();
  await waitForText(page, "#moop-status-badge", "Wrong network");
  assert.equal(await page.locator("#wallet-connection-status").getAttribute("data-tone"), "success");
  await page.keyboard.press("Escape");
  finishSignature();
  await waitForText(page, "#cid-form-message", "wallet account or network changed");
  assert.equal(await page.locator("#cid-list .cid-card").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Review request" }).isDisabled(), true);

  mock.account = null;
  await page.evaluate(() => window.mockWalletEvent("disconnect"));
  await waitForText(page, "#request-wallet-status", "Connect a wallet to sign");
  assert.equal(await page.locator("#connect-wallet-button").getAttribute("title"), "");
  assert.equal(await page.locator("#moop-wallet-ens").isHidden(), true);
  assert.ok(mock.history.every((method) => allowedRpc.has(method)));
});

test("imports shared JSON safely, handles file and duplicate errors, and surfaces expiry", { timeout: 30_000 }, async (testContext) => {
  const { page, context } = await fixture(testContext, { wallet: false });
  const markupTitle = "<img src=x onerror=alert(1)>";
  const now = Math.floor(Date.now() / 1000);
  await page.clock.install({ time: now * 1000 });
  const envelope = await createEnvelope(markupTitle, now + 120);
  const raw = JSON.stringify(envelope);
  const mirror = await context.newPage();
  await mirror.goto(siteUrl);
  await openMyRequests(mirror);
  await page.bringToFront();
  await openMyRequests(page);
  await openAdvanced(page, "request-import-tools");
  const submit = page.getByRole("button", { name: "Verify and import" });
  await page.locator("#request-import-json").fill(JSON.stringify({ ...envelope, request: { ...envelope.request, title: "Tampered" } }));
  await submit.click();
  await waitForText(page, "#request-import-message", "signature does not match");
  await page.locator("#request-import-json").fill("");
  const fileInput = page.locator("#request-import-file");
  await fileInput.setInputFiles({ name: "large.json", mimeType: "application/json", buffer: Buffer.alloc(8193) });
  await submit.click();
  await waitForText(page, "#request-import-message", "8 KB or smaller");
  await fileInput.setInputFiles({ name: "request.json", mimeType: "application/json", buffer: Buffer.from(raw) });
  await submit.click();
  await waitForText(page, "#request-import-message", "Signature verified. Request saved locally.");
  await closeSettings(page);
  const card = page.locator("#cid-list .cid-card");
  await card.getByRole("heading", { name: markupTitle }).waitFor();
  assert.equal(await card.locator("img").count(), 0);
  await card.getByText("Request details").click();
  await card.getByText("No local check recorded").waitFor();
  await mirror.locator("#cid-list .cid-card").getByText("Signed and saved locally").waitFor();

  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(raw);
  await submit.click();
  await waitForText(page, "#request-import-message", "already saved locally");
  await closeSettings(page);
  await page.locator("#request-filter").selectOption("expired");
  assert.equal(await card.count(), 0);
  await page.clock.fastForward(121_000);
  await card.getByText("Expired", { exact: true }).waitFor();
  await card.getByText("Signed and saved locally").waitFor();
  await openAdvanced(page, "request-import-tools");
  await submit.click();
  await waitForText(page, "#request-import-message", "request has expired");
  await closeSettings(page);
  await card.getByText("Request details").click();
  await card.getByRole("button", { name: "Delete locally" }).press("Enter");
  await waitForText(page, "#catalog-message", "deleted from this browser");
  await mirror.locator("#cid-list .cid-card").waitFor({ state: "detached" });
});

test("migrates legacy drafts, edits a CID without a wallet, and preserves storage preferences", { timeout: 30_000 }, async (testContext) => {
  const legacy = [{ title: "Old record", cid: "bafyapproximate", addedAt: "2026-01-01T00:00:00Z" }];
  const { page } = await fixture(testContext, { wallet: false, legacy });
  await openMyRequests(page);
  await page.locator("#request-filter").selectOption("draft");
  const oldCard = page.locator("#cid-list .cid-card");
  await oldCard.getByText("Open this draft to correct its CID.").waitFor();
  await oldCard.getByRole("button", { name: "Open draft" }).click();
  assert.equal(await page.locator("#cid-input").inputValue(), legacy[0].cid);
  await page.locator("#cid-input").fill(cid);
  await page.getByRole("button", { name: "Save draft" }).click();
  await waitForText(page, "#cid-form-message", "Unsigned draft saved locally");
  await openMyRequests(page);
  assert.equal(await oldCard.count(), 1);
  await oldCard.getByText("Request details").click();
  await oldCard.getByRole("button", { name: "Copy CID" }).waitFor();
  assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), APP_CONFIG.catalogStorageKey), legacy);
  await page.locator("#cid-search").fill("unknown title");
  await page.getByText("No matching requests").waitFor();
  await page.locator("#cid-search").fill("");
  await page.locator("#request-filter").selectOption("signed");
  assert.equal(await oldCard.count(), 0);
  await openWorkspace(page, "Storage");
  await page.locator("#storage-amount").selectOption("1000");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await page.locator("#storage-amount").inputValue(), "1000");
  assert.equal(await page.locator("#capacity-value").textContent(), "1 GB");
  assert.equal(await page.locator("#pin-count-value").textContent(), "10");
  await page.locator("#storage-amount").selectOption("custom");
  const customAllowance = page.getByLabel("Custom allowance (MB)");
  await customAllowance.fill("-1");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await waitForText(page, "#preferences-message", "with up to six decimal places");
  await customAllowance.fill("2345");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await page.locator("#storage-amount").inputValue(), "custom");
  assert.equal(await customAllowance.inputValue(), "2345");
  assert.equal(await page.locator("#remaining-storage-value").textContent(), "2.35 GB");
});

test("nested IPFS links require an explicit root choice and pasted hosts receive no requests", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  await page.locator("#cid-input").fill(` ipfs://${secondFixtureNode}/docs/file.txt `);
  await page.locator("#request-preservation").click();
  await page.locator("#cid-title").fill("Selected root");
  await page.getByRole("button", { name: "Back to Pin" }).click();
  await page.locator("#request-preservation").click();
  assert.equal(await page.locator("#cid-title").inputValue(), "Selected root");
  await page.getByRole("button", { name: "Save draft" }).click();
  await waitForText(page, "#pin-cid-message", "This link points to a nested path.");
  assert.equal(await page.locator("#cid-list article").count(), 0);
  await page.getByRole("button", { name: "Use root CID" }).click();
  assert.equal(await page.locator("#cid-input").inputValue(), secondFixtureNode);
  await page.getByRole("button", { name: "Save draft" }).click();
  await waitForText(page, "#cid-form-message", "Unsigned draft saved locally");
  await openMyRequests(page);
  assert.equal(await page.locator("#cid-list .cid-value").textContent(), secondFixtureNode);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("button", { name: "Open manual pinning" }).click();
  await page.locator("#manual-pin-cid").fill(`https://paste-only.invalid/ipfs/${secondFixtureNode}?filename=readme`);
  await page.getByRole("button", { name: "Show pin commands" }).click();
  await waitForText(page, "#pin-command-list", `ipfs pin add ${secondFixtureNode}`);
});

test("unassigned contribution history preserves V10 storage math and reports capacity overage", { timeout: 30_000 }, async (testContext) => {
  let inventoryRevision = "fixture-a";
  const inventoryReads = [];
  const { page } = await fixture(testContext, { wallet: false, companion: (route) => {
    const headers = {
      "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST"
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const responses = {
      "/health": { service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION },
      "/pair": { token: "d".repeat(64) },
      "/node": { state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode }
    };
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/recursive-pins") {
      const next = url.searchParams.get("offset") === "1";
      inventoryReads.push(url.searchParams.get("offset"));
      return route.fulfill({ json: { nodeId: fixtureNode, revision: inventoryRevision, total: 2,
        roots: [next ? cid : legacyCid], nextOffset: next ? null : 1 }, headers });
    }
    assert.ok(Object.hasOwn(responses, path));
    return route.fulfill({ json: responses[path], headers });
  } });
  const legacyCid = cidIdentity(secondFixtureNode);
  await page.addInitScript(({ key, cid }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key,
      JSON.stringify({ version: 1, records: [{ cid, confirmedAt: 1_700_000_000_000, bytes: "6650023" }] }));
  }, { key: LEGACY_PIN_CONTRIBUTIONS_KEY, cid: legacyCid });
  await page.reload();
  await openWorkspace(page, "Storage");
  for (const [id, value] of [["capacity-value", "250 MB"], ["remaining-storage-value", "243.35 MB"], ["storage-measured", "6.65 MB"]]) {
    assert.equal(await page.locator(`#${id}`).textContent(), value);
  }
  assert.equal(await page.locator("#storage-measured-bytes").textContent(), "6,650,023 bytes");
  await page.getByText("Planning details", { exact: true }).click();
  await waitForText(page, "#storage-history-source", "Older records · node unknown");
  assert.equal(await page.locator("#storage-overage").isHidden(), true);
  await page.locator("#storage-amount").selectOption("custom");
  await page.getByLabel("Custom allowance (MB)").fill("5");
  await waitForText(page, "#storage-overage", "1.65 MB above planned capacity");
  assert.equal(await page.locator("#remaining-storage-value").textContent(), "0 MB");
  assert.equal(await page.locator("#allocation-remaining").evaluate(({ style }) => style.flexGrow), "0");
  assert.equal(await page.locator("#allocation-measured").evaluate(({ style }) => Number(style.flexGrow)), 5_000_000);
  await openWorkspace(page, "My Hive");
  await page.getByText("Current pin status unchecked.", { exact: true }).waitFor();
  assert.equal(await page.locator("#pin-history-count").textContent(), "1");
  assert.equal(await page.locator("#pin-history-size").textContent(), "6.65 MB");
  assert.equal(await page.locator("#pin-contribution-list .cid-value").isVisible(), false);
  await page.locator("#pin-contribution-list").getByRole("button", { name: "Copy CID" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), legacyCid);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("test-only phrase for history scope");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-connection", "IPFS Desktop connected");
  await page.keyboard.press("Escape");
  await waitForText(page, "#pin-history-connection", "IPFS Desktop connected");
  assert.equal(await page.locator("#pin-history-node").isVisible(), false);
  assert.equal(await page.locator("#pin-history-count").textContent(), "0");
  await page.getByText("Node Details", { exact: true }).press("Enter");
  await waitForText(page, "#pin-history-node", fixtureNode);
  await waitForText(page, "#older-contribution-summary", "1 recorded · 6.65 MB measured");
  await waitForText(page, "#frame-contributions", "0 confirmed · 0 MB measured");
  await page.locator("#pin-history-scope").selectOption({ label: "Older records · node unknown" });
  await waitForText(page, "#pin-history-source", "Older records · node unknown");
  assert.equal(await page.locator("#pin-history-count").textContent(), "1");
  await page.getByText("Current pin status unchecked.", { exact: true }).waitFor();
  await waitForText(page, "#frame-contributions", "0 confirmed · 0 MB measured");
  const inventory = page.locator("#existing-pins-list");
  await page.getByRole("button", { name: "Refresh local pins" }).click();
  await waitForText(page, "#existing-pins-message", "1–1 of 2 local pins checked");
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [legacyCid]);
  await page.getByRole("button", { name: "Next page" }).click();
  await waitForText(page, "#existing-pins-message", "2–2 of 2 local pins checked");
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [cid]);
  await page.getByRole("button", { name: "Previous page" }).click();
  await waitForText(page, "#existing-pins-message", "1–1 of 2 local pins checked");
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [legacyCid]);
  inventoryRevision = "fixture-b";
  await page.getByRole("button", { name: "Next page" }).click();
  await waitForText(page, "#existing-pins-message", "The list of local pins changed. Refresh to start again.");
  assert.deepEqual(inventoryReads, ["0", "1", "0", "1"]);
  assert.equal(await inventory.locator("li").count(), 0);
});

test("a quota error leaves the verified signature available to export or save without prompting again", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { connected: true });
  await review(page, "Recover after quota error");
  await page.evaluate((key) => {
    const realSetItem = Storage.prototype.setItem;
    window.mockBlockRequestWrite = true;
    Storage.prototype.setItem = function (storageKey, value) {
      if (window.mockBlockRequestWrite && storageKey === key) throw new DOMException("Full", "QuotaExceededError");
      return realSetItem.call(this, storageKey, value);
    };
  }, APP_CONFIG.requestStorageKey);
  await page.getByRole("button", { name: "Sign and save" }).click();
  await page.getByRole("heading", { name: "Signed request awaiting local save" }).waitFor();
  assert.equal(await page.locator("#cid-list .cid-card").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Export signed JSON" }).isVisible(), false);
  await page.locator("#request-recovery").press("Enter");
  await page.getByRole("button", { name: "Export signed JSON" }).waitFor();
  await closeSettings(page);
  await page.evaluate(() => { window.mockBlockRequestWrite = false; });
  await page.getByRole("button", { name: "Retry local save" }).click();
  await waitForText(page, "#cid-form-message", "Signature verified and request saved locally");
  assert.equal(mock.history.filter((method) => method === "eth_signTypedData_v4").length, 1);
});

test("the app frame keeps one workspace visible and preserves CID and review state across its routes", { timeout: 45_000 }, async (testContext) => {
  const longTitle = "A".repeat(80);
  const longCid = CID.createV1(0x55, digest.create(0, new Uint8Array(200).fill(42))).toString();
  const { page } = await fixture(testContext, {
    connected: true,
    ensName: `${"longlabel".repeat(5)}.eth`,
    legacy: [{ cid: longCid, title: longTitle }]
  });
  assert.equal(await page.locator("#pin-workspace").isVisible(), true);
  assert.equal(await page.locator("#moop-eligibility").isVisible(), false);
  assert.equal(await page.getByRole("button", { name: "Pin to My Device", exact: true }).isVisible(), true);
  await review(page, longTitle);
  await openMyRequests(page);
  await openAdvanced(page, "request-import-tools");
  await closeSettings(page);
  await page.locator(".request-card-details summary").click();
  const duplicates = await page.locator("[id]").evaluateAll((nodes) => {
    const ids = nodes.map(({ id }) => id);
    return ids.filter((id, index) => ids.indexOf(id) !== index);
  });
  assert.deepEqual(duplicates, []);
  const files = await Promise.all(["script.js", "dashboard.js"].map((name) => readFile(new URL(`../js/${name}`, import.meta.url), "utf8")));
  const selectors = files.flatMap((source) => [...source.matchAll(/document\.querySelector\("(#[\w-]+)"\)/g)].map((match) => match[1]));
  for (const selector of new Set(selectors)) assert.equal(await page.locator(selector).count(), 1, selector);

  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    const assertFits = async () => {
      const layout = await page.evaluate(() => {
        const main = document.querySelector("main");
        const frame = document.querySelector(".app-frame").getBoundingClientRect();
        return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
          mainWidth: main.clientWidth, mainScroll: main.scrollWidth, frameWidth: frame.width, pageY: window.scrollY };
      });
      assert.equal(layout.width, width);
      assert.ok(layout.scroll <= width + 1, `horizontal overflow at ${width}px (${layout.scroll}px)`);
      assert.ok(layout.mainScroll <= layout.mainWidth + 1, `workspace overflow at ${width}px`);
      assert.ok(layout.frameWidth <= 760);
      assert.equal(layout.pageY, 0);
      assert.equal(await page.locator("main > .workspace:visible").count(), 1);
    };
    for (const name of ["Pin", "Explore", "My Hive", "Storage"]) {
      await openWorkspace(page, name);
      await assertFits();
    }
  }
  await page.getByRole("tab", { name: "Storage" }).press("Home");
  assert.equal(await page.getByRole("tab", { name: "Pin", exact: true }).getAttribute("aria-selected"), "true");
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
  await page.locator("#review-details").getByText(longTitle, { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Pin", exact: true }).press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "Explore" }).getAttribute("aria-selected"), "true");
  await page.goBack();
  await page.locator("#pin-workspace").waitFor();
  await page.goForward();
  await page.locator("#community-feeds").waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("dialog", { name: "Settings" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#settings-button").evaluate((button) => button === document.activeElement), true);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("button", { name: "Open manual pinning" }).click();
  assert.match(await page.getByRole("link", { name: "Kubo pinning reference" }).getAttribute("href"), /docs\.ipfs\.tech/);
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
  assert.equal(await page.locator('link[rel="icon"]').getAttribute("href"), "images/pin_hive_logo_transparent_BKGD.png");
});
