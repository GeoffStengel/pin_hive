import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { Interface, TypedDataEncoder, Wallet, ZeroAddress } from "ethers";
import { chromium } from "playwright-core";
import { CID, digest } from "multiformats/basics";
import { installThemePreview, modelOpening, openPreview, themedStyles } from "../tools/preview-access.mjs";
import { archive as viewerArchive, block, parent as viewerParent, website } from "./viewer-fixture.mjs";
import { APP_CONFIG, APP_VERSION, FOUNDING_PUBLICATION_SOURCE, MOOP_CONFIG } from "../js/config.js";
import { cidIdentity } from "../js/cid.js";
import { COMPANION_API_VERSION, COMPANION_HOST, COMPANION_PORT, COMPANION_SERVICE } from "../js/companion-config.js";
import { createFeed, identifyFeed, parseFeedJson } from "../js/feeds.js";
import { feedBlockCid, healthGatewayTargets, parseIpnsName } from "../js/gateway.js";
import { startCompanion } from "../companion/server.mjs";
import { createHivePolicy } from "../founding/policy.mjs";
import { productionHeaders, publicFiles, readPublicFile, releaseContents, releaseMediaType, viewerFiles } from "../tools/release.mjs";
import { accessDomain, accessTypes } from "../js/wallet.js";
import { createSignedAudit } from "../tools/preservation-audit.mjs";
import { DIAGNOSTIC_STORAGE_KEY } from "../js/logger.js";
import { FEED_STORAGE_KEY, LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY } from "../js/community-store.js";
import {
  REQUEST_DOMAIN, REQUEST_TYPES, createRequest, makeSignedEnvelope,
  parseRequestContent, requireValidSignature, signedRequestFingerprint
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
const projectPath = "/pin-hive/";
let browser;
const root = fileURLToPath(new URL("../", import.meta.url));
const siteUrl = "http://127.0.0.1:8181" + projectPath;
const productionSiteUrl = "https://pinhive.invalid" + projectPath;
const development = new Map();
let production;

before(async () => {
  // The project path exercises Pages-relative imports. No site server or release output.
  for (const file of [...publicFiles, ...viewerFiles]) development.set(file, await readPublicFile(root, file));
  production = await releaseContents(root, APP_VERSION, "restricted-wallet-free");
  browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true,
    args: ["--disable-background-networking", "--disable-component-update", "--disable-sync",
      "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND"] });
});

after(async () => { await browser?.close(); });

// APIRequestContext bypasses route interception. Exercise the page's own origin instead.
async function probe(page, url, method = "GET") {
  const result = await page.evaluate(async ([target, verb]) => {
    const response = await fetch(target, { method: verb });
    return { status: response.status, headers: Object.fromEntries(response.headers) };
  }, [url, method]);
  return { status: () => result.status, headers: () => result.headers };
}

async function fixture(testContext, options = {}) {
  const appUrl = options.production ? productionSiteUrl : siteUrl;
  const context = await browser.newContext({
    reducedMotion: "reduce", ...options.contextOptions, serviceWorkers: "block", offline: !options.loopback
  });
  await context.addInitScript(() => {
    if (window !== window.top) return;
    let value = "";
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => { value = String(text); }, readText: async () => value
    } });
  });
  const external = [];
  await context.route("**/*", async (route) => {
    if (options.hive && route.request().url().startsWith(`${siteUrl}api/hive`)) return options.hive(route);
    if ((!options.production || options.auditSource || Object.hasOwn(options, "auditSnapshot")) &&
        route.request().url() === `${appUrl}js/config.js`) {
      let source = (options.production ? production : development).get("js/config.js").toString("utf8");
      if (!options.production) {
        const declaration = /^export const FOUNDING_PUBLICATION_SOURCE = (?:null|\{[\s\S]*?^\});/m;
        assert.match(source, declaration);
        source = source.replace(declaration, `export const FOUNDING_PUBLICATION_SOURCE = ${JSON.stringify(options.foundingSource ?? null)};`);
      }
      if (options.auditSource) source = source.replace("export const PRESERVATION_AUDIT_SOURCE = null;",
        `export const PRESERVATION_AUDIT_SOURCE = ${JSON.stringify(options.auditSource)};`);
      if (Object.hasOwn(options, "auditSnapshot")) {
        const declaration = /^export const PRESERVATION_AUDIT_SNAPSHOT = (?:null|\{[\s\S]*?^\});/m;
        assert.match(source, declaration);
        source = source.replace(declaration,
          () => `export const PRESERVATION_AUDIT_SNAPSHOT = ${JSON.stringify(options.auditSnapshot)};`);
      }
      return route.fulfill({ contentType: "text/javascript", body: source });
    }
    const url = new URL(route.request().url());
    if (url.origin === new URL(appUrl).origin) {
      const headers = options.production ? productionHeaders : {};
      const method = route.request().method();
      if (!["GET", "HEAD"].includes(method)) return route.fulfill({ status: 405, headers });
      const file = url.pathname.startsWith(projectPath) && (url.pathname.slice(projectPath.length) || "index.html");
      const bytes = (options.production ? production : development).get(file);
      if (!bytes) return route.fulfill({ status: 404, headers });
      return route.fulfill({ headers, contentType: releaseMediaType(file), body: method === "HEAD" ? "" : bytes });
    }
    if (options.companion && route.request().url().startsWith(`http://${COMPANION_HOST}:${COMPANION_PORT}/`)) {
      return options.companion(route);
    }
    if (route.request().url() === `http://${COMPANION_HOST}:${COMPANION_PORT}/health`) return route.abort("connectionrefused");
    const gateway = options.gatewayResponses?.get(route.request().url());
    if (gateway !== undefined) {
      if (typeof gateway === "function") return gateway(route);
      return route.fulfill({ ...(typeof gateway === "string" ? { body: gateway } : gateway),
        headers: { "access-control-allow-origin": "*" } });
    }
    if (options.gatewayProbe && healthGatewayTargets(cid).some(({ url }) => url === route.request().url())) {
      return options.gatewayProbe(route);
    }
    if (options.production && [
      `https://ipfs.io/ipns/${FOUNDING_PUBLICATION_SOURCE.name}`,
      `https://gateway.pinata.cloud/ipns/${FOUNDING_PUBLICATION_SOURCE.name}`
    ].includes(route.request().url())) {
      return route.fulfill({ status: 429, headers: { "access-control-allow-origin": "*",
        "access-control-expose-headers": "Retry-After", "retry-after": "60" } });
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
    account: options.connected || options.verified ? firstAccount : null,
    proofs: 0, signatures: 0,
    chain: "0x1",
    balance: unit,
    ensName: options.ensName,
    history: []
  };
  if (options.wallet !== false) {
    await page.exposeBinding("mockWalletRequest", async ({ frame }, { method, params, walletName }) => {
      assert.equal(frame, page.mainFrame());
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
        const payload = JSON.parse(params[1]);
        const { EIP712Domain, ...types } = payload.types;
        if (payload.primaryType === "MoopAccess") {
          mock.proofs++;
          mock.proofStarted?.resolve();
          if (mock.waitForProof) await mock.waitForProof;
          if (mock.proofError) return { mockError: mock.proofError };
          assert.deepEqual(payload, TypedDataEncoder.getPayload(accessDomain, accessTypes, payload.message));
          assert.equal(payload.message.token, MOOP_CONFIG.tokenAddress);
          assert.equal(payload.message.origin, new URL(appUrl).origin);
          assert.equal(payload.message.account.toLowerCase(), signer.address.toLowerCase());
          assert.match(payload.message.nonce, /^0x[0-9a-f]{64}$/);
        } else {
          if (payload.primaryType === "PinRequest") {
            assert.deepEqual(payload, TypedDataEncoder.getPayload(REQUEST_DOMAIN, REQUEST_TYPES, payload.message));
            assert.equal(payload.message.requester, signer.address.toLowerCase());
          } else {
            assert.equal(payload.primaryType, "FeedSnapshot");
            assert.deepEqual(payload, TypedDataEncoder.getPayload({ name: "PinHive Feed Snapshot", version: "1", chainId: 1 },
              { FeedSnapshot: [{ name: "digest", type: "bytes32" }] }, payload.message));
          }
          mock.signatures++;
          mock.signatureStarted?.resolve();
          if (mock.waitForSignature) await mock.waitForSignature;
          if (mock.signError) return { mockError: mock.signError };
        }
        assert.equal(params[0], signer.address);
        assert.equal(EIP712Domain.length, 3);
        return signer.signTypedData(payload.domain, types, payload.message);
      }
      const { to, data } = params[0];
      const word = (value) => `0x${value.toString(16).padStart(64, "0")}`;
      if (to.toLowerCase() === MOOP_CONFIG.tokenAddress) {
        if (data === "0x313ce567") return word(18n);
        assert.match(data, /^0x70a08231[0-9a-f]{64}$/);
        if (mock.failBalance) throw Error("Synthetic balance unavailable");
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
      if (window !== window.top) return;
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
  // Simulate only availability notifications for the discovery fixture. Transport stays offline.
  if (options.auditSource) await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true }));
  if (options.clock) await page.clock.install();
  await page.goto(appUrl);
  if (options.verified) await verifyMoop(page);
  return { context, page, mock };
}

async function waitForText(page, selector, value) {
  await page.locator(selector).getByText(value, { exact: false }).or(page.locator(selector).filter({ hasText: value }))
    .first().waitFor({ state: "visible" });
}

async function verifyMoop(page) {
  const badge = page.locator("#moop-status-badge");
  if (await badge.textContent() === "MOOP Verified") return;
  const closed = !await badge.isVisible();
  if (closed) await page.locator("#connect-wallet-button").click();
  await waitForText(page, "#moop-status-badge", "Ready to verify");
  await page.locator("#verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  if (closed) await page.keyboard.press("Escape");
}

async function review(page, title) {
  await verifyMoop(page);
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

function waitForCopyConfirmation(page, message) {
  return page.waitForFunction((expected) => document.getElementById("clipboard-status").textContent.includes(expected), message);
}

async function openCardDetails(header) {
  const toggle = header.getByRole("button", { name: /^(Pin|Request) details$/ });
  const panel = header.locator("xpath=following-sibling::*[1]");
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  return panel;
}

async function verifyWorkspaceWidths(page) {
  const original = page.viewportSize();
  for (const width of [320, 375, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const overflow = await page.evaluate(() => {
      const main = document.getElementById("main-content");
      const dialog = document.querySelector("dialog[open]");
      return Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth,
        dialog ? dialog.scrollWidth - dialog.clientWidth : 0);
    });
    assert.ok(overflow <= 1, `Layout overflow at ${width}px`);
  }
  await page.setViewportSize(original);
}

async function openWorkspace(page, name) {
  await closeSettings(page);
  return page.getByRole("tablist", { name: "Main navigation" }).getByRole("tab", { name, exact: true }).click();
}

async function openPersonalStorage(page) {
  await openWorkspace(page, "Storage");
  await page.getByRole("tablist", { name: "Storage views" }).getByRole("tab", { name: "Personal", exact: true }).click();
  const tools = page.locator("#contributor-tools");
  if (await tools.isVisible() && await tools.getAttribute("open") === null) await page.locator("#storage-preview").click();
}

async function openMyRequests(page) {
  await openWorkspace(page, "My Hive");
  await page.getByRole("tab", { name: "My Requests" }).click();
}

async function openPublications(page, compose = false) {
  await openWorkspace(page, "My Hive");
  await page.getByRole("tab", { name: "Publications", exact: true }).click();
  const composer = page.locator("#publication-composer");
  if (compose && await composer.getAttribute("open") === null) await page.getByRole("button", { name: "New Publication" }).click();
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
  await card.getByRole("button", { name: "Publication JSON and recovery" }).click();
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
  const { page } = await fixture(testContext, { verified: true });
  const cidField = page.getByLabel("IPFS CID", { exact: true });
  const title = page.getByLabel("Content title", { exact: true });
  await page.getByRole("button", { name: "Request Pin to Hive" }).click();
  await waitForText(page, "#request-wallet-status", "MOOP Verified");
  assert.equal(await cidField.evaluate((node) => node === document.activeElement), true, "A missing CID should receive focus first");
  await title.pressSequentially(titleText);
  await title.press("Enter");
  await waitForText(page, "#pin-cid-message", "Enter an IPFS CID");
  assert.equal(await title.getAttribute("aria-invalid"), null);
  await page.evaluate((value) => navigator.clipboard.writeText(value), testCid);
  await cidField.focus();
  await page.keyboard.insertText(await page.evaluate(() => navigator.clipboard.readText()));
  assert.equal(await cidField.inputValue(), testCid);
  await page.getByRole("button", { name: "Back to Pin", exact: true }).click();
  await openWorkspace(page, "Explore");
  await openWorkspace(page, "Pin");
  assert.equal(await cidField.inputValue(), "");
  await page.getByRole("button", { name: "Request Pin to Hive" }).click();
  assert.equal(await cidField.inputValue(), testCid);
  assert.equal(await title.inputValue(), titleText);
  await title.fill("   ");
  await title.press("Enter");
  await waitForText(page, "#cid-title-message", "Enter a single-line title");
  assert.equal(await cidField.getAttribute("aria-invalid"), null);
  await page.evaluate((value) => navigator.clipboard.writeText(value), titleText);
  await title.press("Control+a");
  await page.keyboard.insertText(await page.evaluate(() => navigator.clipboard.readText()));
  await title.press("Enter");
  await waitForText(page, "#review-details", titleText);
  await waitForText(page, "#review-details", testCid);
});

for (const change of ["expired proof", "lower balance", "different signer"]) {
  test("Founding Hive submission refuses " + change, { timeout: 20000 }, async t => {
    const policy = createHivePolicy({ persist: async () => {}, checkEligibility: async () => true,
      measureContent: async () => 20 });
    let submissions = 0;
    const { page, mock } = await fixture(t, { verified: true, clock: true, hive(route) {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "POST") { submissions++; return route.abort(); }
      return route.fulfill({ json: url.pathname.endsWith("/requests") ?
        policy.allowance(url.searchParams.get("wallet"), url.searchParams.get("id"), url.searchParams.get("fingerprint")) : policy.overview() });
    } });
    await review(page, "Local copy remains available");
    await waitForText(page, "#hive-review-allowance", "100 MB of 100 MB remaining");
    await page.locator("#sign-request-button").click();
    await waitForText(page, "#cid-form-message", "request saved locally");
    const saved = page.locator("#request-saved");
    if (change === "expired proof") await page.clock.fastForward(28_800_000);
    if (change === "lower balance") mock.balance = unit - 1n;
    if (change === "different signer") {
      mock.account = secondAccount;
      await page.evaluate(address => window.mockWalletEvent("accountsChanged", [address]), secondAccount.address);
      await page.waitForFunction(address => document.querySelector("#connect-wallet-button").title === address, secondAccount.address);
      assert.ok(await page.locator("#storage-dashboard").isHidden());
      await verifyMoop(page);
      assert.equal(mock.proofs, 2);
    }
    await saved.getByRole("button", { name: "Submit to Founding Hive" }).click();
    if (change === "expired proof") {
      await page.locator("#moop-dialog").waitFor();
      await page.keyboard.press("Escape");
    }
    await waitForText(page, "#request-saved", change === "expired proof" ? "Verify MOOP Access again" :
      change === "lower balance" ? "needs at least 1 MOOP" : "Connect the wallet that signed this request");
    assert.equal(submissions, 0);
    assert.equal(mock.signatures, 1);
    assert.ok(await saved.isVisible());
  });
}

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
  const { page, mock } = await fixture(testContext, { verified: true, async hive(route) {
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
        policy.allowance(url.searchParams.get("wallet"), url.searchParams.get("id"), url.searchParams.get("fingerprint"));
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
  await saved.getByRole("link", { name: "View My Requests" }).click();
  const requestHeader = page.locator("#cid-list .content-card");
  let card = await openCardDetails(requestHeader);
  const submit = card.getByRole("button", { name: "Submit to Founding Hive" });
  assert.equal(await submit.isDisabled(), true);
  finishSubmission.resolve();
  await card.getByText("Submitted · Waiting for size verification. Your request size allowance is unchanged.").waitFor();
  assert.equal(policy.overview().pending, 1);
  measuredBytes = "20";
  await submit.click();
  await card.getByText("Accepted for publication · 20 bytes measured.").waitFor();
  await card.getByText("Eligibility checked independently at admission. Current balance unverified.").waitFor();
  assert.equal(await card.getByText("MOOP balance at preparation", { exact: true }).isVisible(), false);
  await card.getByText("Technical details", { exact: true }).click();
  await card.getByText("MOOP balance at preparation", { exact: true }).waitFor();
  const toolbar = card.locator(".content-card-actions.compact-toolbar");
  await toolbar.getByRole("button", { name: "Add to publication" }).waitFor();
  assert.equal(await toolbar.getByRole("button", { name: "Preview content" }).locator("svg").count(), 1);
  assert.equal(await submit.isVisible(), false);
  assert.equal(await card.getByRole("button", { name: "Refresh Request Status" }).isVisible(), true);
  assert.equal(submissions, 2);
  await openWorkspace(page, "Pin");
  await page.getByRole("button", { name: "Request Pin to Hive" }).click();
  await saved.getByText("Accepted for publication · 20 bytes measured.").waitFor();
  assert.equal(policy.allowance(firstAccount.address, null).remaining, "99999980");
  assert.equal(policy.overview().reserved, "0");
  assert.equal(mock.signatures, 1);
  assert.equal(mock.proofs, 1);
  await saved.getByRole("button", { name: "Create another request" }).click();
  assert.equal(await page.getByLabel("IPFS CID", { exact: true }).inputValue(), "");
  assert.equal(await page.getByLabel("Content title", { exact: true }).inputValue(), "");
  assert.equal(await saved.isHidden(), true);

  await page.reload();
  await verifyMoop(page);
  await openMyRequests(page);
  card = await openCardDetails(requestHeader);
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
  await waitForText(page, "#feed-create-source", "Accepted by the Founding Hive");
  assert.equal(await page.getByRole("button", { name: "Continue to publisher" }).isDisabled(), true);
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
  const { page } = await fixture(testContext, { wallet: false, auditSnapshot: null, async hive(route) {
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
  assert.deepEqual(await figures.locator('.stat-tile-unknown dd[aria-label="Unavailable"]').allTextContents(), ["—", "—"]);
  assert.equal(await overview.locator(".hive-art").getAttribute("aria-hidden"), "true");
  assert.equal(await overview.locator("progress").getAttribute("max"), "1000000000");
  await overview.getByText("1 GB remaining", { exact: true }).waitFor();
  assert.equal(await overview.locator("progress").getAttribute("value"), "0");
  await overview.getByText("Measurement details", { exact: true }).click();
  await overview.locator("#hive-local-stats").getByText("Not checked", { exact: true }).waitFor();
  assert.deepEqual((await overview.locator("#hive-founding-details dd").allTextContents()).slice(1), ["0", "1"]);
  await openPersonalStorage(page);
  await showExploreFeed(page);
  assert.equal(checks, 1);
  refreshed = true;
  await overview.getByRole("button", { name: "Refresh Hive" }).click();
  await overview.getByText("750 MB remaining", { exact: true }).waitFor();
  assert.equal(await overview.locator("progress").getAttribute("value"), "250000000");
  failed = true;
  await page.clock.install();
  await page.clock.fastForward(61_000);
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
  await page.getByRole("button", { name: "Find Published Pin Requests" }).press("Enter");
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
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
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

test("navigation resets disclosures and scrolling while preserving drafts, filters and the wallet", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { connected: true });
  const skip = page.getByRole("link", { name: "Skip to content" });
  assert.notEqual(await skip.evaluate((link) => getComputedStyle(link).clipPath), "none");
  await page.keyboard.press("Tab");
  assert.equal(await skip.evaluate((link) => document.activeElement === link && getComputedStyle(link).clipPath === "none"), true);
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("main").evaluate((main) => main === document.activeElement), true);
  assert.notEqual(await skip.evaluate((link) => getComputedStyle(link).clipPath), "none");
  await verifyMoop(page);

  await page.locator("#cid-input").fill(cid);
  await openFeedTools(page);
  const tools = page.locator("#feed-management");
  const discover = tools.locator("details").filter({ has: page.locator("#feed-discover-form") });
  const saved = page.locator("#saved-feeds-panel");
  assert.equal(await saved.getAttribute("open"), "");
  await saved.locator("summary").click();
  await discover.locator("summary").click();
  await page.locator("#feed-discover-address").fill("unfinished source");
  await tools.locator(":scope > summary").press("Enter");
  await page.waitForFunction(() => !document.getElementById("feed-discover-form").closest("details").open);
  assert.equal(await discover.getAttribute("open"), null);
  await page.locator("#feed-request-search").fill("unfinished search");
  await page.locator("#feed-request-filter").selectOption("expired");
  await openFeedTools(page);
  await discover.locator("summary").click();
  await openWorkspace(page, "My Hive");
  assert.equal(await discover.getAttribute("open"), null);
  assert.equal(await tools.getAttribute("open"), null);
  assert.equal(await saved.getAttribute("open"), "");
  assert.equal(await page.locator("#hive-pins-count").textContent(), "—");
  await waitForText(page, "#existing-pins-message", "Connect IPFS Desktop");
  await page.getByText("Inventory coverage", { exact: true }).click();
  await openPersonalStorage(page);
  const storageDetails = page.locator("summary").filter({ hasText: "Planning details" }).locator("..");
  await storageDetails.locator("summary").click();
  await page.getByText("This does not reserve space or check free disk capacity", { exact: false }).first().waitFor();
  const wallet = page.locator("#wallet-dropdown");
  await page.locator("#connect-wallet-button").click();
  await wallet.waitFor();
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === "#storage");
  await wallet.waitFor({ state: "hidden" });
  assert.equal(await storageDetails.getAttribute("open"), null);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === "#my-hive");
  assert.equal(await page.locator(".pin-inventory-coverage details").getAttribute("open"), null);
  assert.equal(await page.locator("main").evaluate(({ scrollTop }) => scrollTop), 0);
  await page.getByRole("button", { name: /^Wallet settings for/ }).waitFor();
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 0);
  await openWorkspace(page, "Explore");
  assert.equal(await page.locator("#feed-request-search").inputValue(), "unfinished search");
  assert.equal(await page.locator("#feed-request-filter").inputValue(), "expired");
  await openFeedTools(page);
  await discover.locator("summary").click();
  assert.equal(await page.locator("#feed-discover-address").inputValue(), "unfinished source");
  await openWorkspace(page, "Pin");
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
});

test("reports a disabled Founding Hive separately from failures and retains prior figures", { timeout: 30_000 }, async (testContext) => {
  let state = "disabled";
  const { page } = await fixture(testContext, { wallet: false, hive: (route) => {
    if (state === "disabled") return route.fulfill({ json: {
      enabled: false, status: "disabled", code: "founding-hive-disabled"
    } });
    if (state === "legacy-disabled") return route.fulfill({ status: 404, json: { code: "founding-hive-disabled" } });
    if (state === "malformed") return route.fulfill({ json: { enabled: false } });
    if (state === "unavailable") return route.fulfill({ status: 503, json: { error: "Publisher temporarily unavailable." } });
    return route.fulfill({ json: {
      accepted: 2, pending: 1, uniqueAccepted: 2, uniqueAcceptedBytes: "20", donation: "1000000000",
      reserved: "0", remainingDonation: "1000000000", checkedAt: 1770000000
    } });
  } });
  await openWorkspace(page, "Explore");
  await waitForText(page, "#hive-service-status", "Founding Hive is disabled");
  assert.equal(await page.locator("#hive-storage-meter").isVisible(), false);
  state = "legacy-disabled";
  const refresh = page.getByRole("button", { name: "Refresh Hive" });
  const legacy = page.waitForResponse((response) => response.url().endsWith("/api/hive") && response.status() === 404);
  await refresh.click();
  await legacy;
  await waitForText(page, "#hive-service-status", "Founding Hive is disabled");
  await page.clock.install();
  state = "malformed";
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#hive-service-status", "Publisher statistics are unavailable");
  state = "unavailable";
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#hive-service-status", "Publisher temporarily unavailable");
  assert.match(await page.locator("[data-hive-unavailable]").textContent(), /submission is unavailable here/);
  state = "available";
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#hive-measured-value", "20 bytes");
  state = "disabled";
  await refresh.click();
  await waitForText(page, "#hive-service-status", "Showing measurements from");
  assert.equal(await page.locator("#hive-measured-value").textContent(), "20 bytes");
  assert.equal(await page.locator("#hive-storage-meter").isVisible(), true);
  assert.equal(await page.locator("#hive-service-status").evaluate((notice) => notice.classList.contains("error")), false);
});

test("Settings Diagnostics reports service transitions, retains sanitized failures, and supports copying and clearing", { timeout: 30_000 }, async (testContext) => {
  const canary = "C:/private/file?" + new URLSearchParams([["password", crypto.randomUUID()]]);
  let unavailable = false;
  let recovered = false;
  const { page } = await fixture(testContext, { wallet: false, hive: (route) => recovered ?
    route.fulfill({ json: { accepted: 1, pending: 0, uniqueAccepted: 1, checkedAt: Date.now(),
      donation: "1000000000", reserved: "0", remainingDonation: "1000000000", uniqueAcceptedBytes: "20" } }) : unavailable ?
    route.fulfill({ status: 503, json: { error: "Publisher temporarily unavailable." } }) :
    route.fulfill({ json: { enabled: false, status: "disabled", code: "founding-hive-disabled" } })
  });
  const trigger = page.getByRole("button", { name: "Settings", exact: true });
  const panel = page.locator("#diagnostics");
  const disclosure = panel.locator(":scope > summary");
  const list = page.locator("#diagnostics-reports");
  const empty = page.getByText("No technical issues recorded.", { exact: true });
  await openWorkspace(page, "Explore");
  await waitForText(page, "#hive-service-status", "Founding Hive is disabled");
  await trigger.press("Enter");
  assert.equal(await panel.getAttribute("open"), null);
  await disclosure.press("Enter");
  await list.locator("li").filter({ hasText: "service disabled" }).getByText(/Information/).waitFor();
  await closeSettings(page);

  await page.evaluate((message) => window.dispatchEvent(new ErrorEvent("error", {
    filename: new URL("./js/script.js", location.href).href, message
  })), canary);
  const refresh = page.getByRole("button", { name: "Refresh Hive" });
  unavailable = true;
  await page.clock.install();
  for (let index = 0; index < 2; index++) {
    if (index) await page.clock.fastForward(61_000);
    await refresh.click();
    await waitForText(page, "#hive-service-status", "Publisher temporarily unavailable");
  }
  recovered = true;
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#hive-measured-value", "20 bytes");
  await openPersonalStorage(page);
  await trigger.click();
  assert.equal(await panel.getAttribute("open"), null);
  await disclosure.click();
  await list.getByText("2 occurrences", { exact: false }).waitFor();
  assert.equal(await list.getByText(canary, { exact: false }).count(), 0);
  await list.locator("li").filter({ hasText: "service recovered" }).getByText(/Information/).waitFor();
  const latest = list.locator(":scope > li").filter({ hasText: "http error" });
  await latest.getByText("Technical details", { exact: true }).click();
  await latest.getByText("503", { exact: true }).waitFor();
  for (const width of [320, 375, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const overflow = await page.locator("#app-settings").evaluate((dialog) =>
      Math.max(dialog.scrollWidth - dialog.clientWidth, document.documentElement.scrollWidth - innerWidth));
    assert.ok(overflow <= 1, "Diagnostics has no horizontal overflow at " + width + "px");
  }
  await latest.getByRole("button", { name: "Copy report", exact: true }).click();
  await waitForCopyConfirmation(page, "Diagnostic report copied.");
  const single = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  assert.equal(single.length, 1);
  assert.equal(single[0].httpStatus, 503);
  assert.equal(single[0].occurrences, 2);
  await panel.getByRole("button", { name: "Copy all reports" }).click();
  await waitForCopyConfirmation(page, "Diagnostic reports copied.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.doesNotMatch(copied, /test-secret|private\/file/);
  const persisted = await page.evaluate((key) => sessionStorage.getItem(key), DIAGNOSTIC_STORAGE_KEY);
  assert.ok(persisted);
  assert.doesNotMatch(persisted, /test-secret|private\/file/);
  const found = JSON.parse(copied);
  for (const code of ["http-error", "runtime-error", "service-disabled", "service-unavailable", "service-recovered"]) {
    assert.ok(found.some((report) => report.code === code));
  }

  await page.keyboard.press("Escape");
  await page.locator("#app-settings").waitFor({ state: "hidden" });
  await trigger.click();
  assert.equal(await panel.getAttribute("open"), null);
  await disclosure.click();
  assert.equal(await latest.locator("details").getAttribute("open"), null);
  await panel.getByRole("button", { name: "Clear reports" }).click();
  assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), DIAGNOSTIC_STORAGE_KEY), null);
  await empty.waitFor();
  assert.equal(await list.locator(":scope > li").count(), 0);
  assert.equal(await disclosure.evaluate((node) => node === document.activeElement), true);

  await page.evaluate(() => window.dispatchEvent(new PromiseRejectionEvent("unhandledrejection", {
    promise: Promise.resolve(), reason: "synthetic rejection"
  })));
  await list.getByText("Unhandled rejection", { exact: false }).waitFor();
  unavailable = false;
  await page.reload();
  await trigger.click();
  await disclosure.click();
  assert.equal(await list.getByText("runtime error", { exact: true }).count(), 0);
});

test("zero-storage plans and My Hive subsections remain usable with keyboard and reduced motion", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { connected: true });
  await page.evaluate(({ key, contentCid }) => localStorage.setItem(key, JSON.stringify({
    version: 2, records: [{ cid: contentCid, confirmedAt: Date.now(), nodeId: null, bytes: "20", label: "", title: "" }]
  })), { key: PIN_CONTRIBUTIONS_KEY, contentCid: cid });
  await page.reload();
  await verifyMoop(page);
  await openPersonalStorage(page);
  await page.getByLabel("Planned contribution storage").selectOption("custom");
  await page.getByLabel("Custom contribution storage (MB)").fill("1");
  await waitForText(page, "#capacity-value", "1 MB");
  await waitForText(page, "#storage-plan-usage", "<0.1%");
  assert.equal(await page.locator("#storage-allocation-bar").count(), 0);
  assert.equal(await page.locator("#storage-plan-ring").evaluate((ring) => ring.style.getPropertyValue("--plan-used")), "0.002%");
  await page.getByLabel("Custom contribution storage (MB)").fill("0");
  await waitForText(page, "#storage-overage", "20 bytes above planned capacity");
  await waitForText(page, "#storage-plan-description", "No planned pin capacity");
  assert.equal(await page.locator("#storage-plan-ring").getAttribute("data-empty-plan"), "true");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await page.getByLabel("Custom contribution storage (MB)").inputValue(), "0");
  assert.equal(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);

  await openWorkspace(page, "My Hive");
  const sections = page.getByRole("tablist", { name: "My Hive sections" });
  await sections.getByRole("tab", { name: "My Pins", exact: true }).press("ArrowRight");
  await page.getByRole("tabpanel", { name: "My Requests", exact: true }).waitFor();
  await sections.getByRole("tab", { name: "My Requests", exact: true }).press("ArrowRight");
  await page.getByRole("tabpanel", { name: "Publications", exact: true }).waitFor();
  assert.equal(await page.locator("#my-hive-workspace > [role=tabpanel]:visible").count(), 1);
  await page.getByText("New Publication", { exact: true }).filter({ visible: true }).click();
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
  await page.clock.install();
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
  await page.clock.fastForward(61_000);
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(page, "#feed-storage-message", "publication version 2");
  await showExploreFeed(page);
  await waitForText(page, "#feed-request-list", "Updated publisher request");
  await openSavedFeeds(page);
  gatewayResponses.set(ipns, first.text);
  await page.clock.fastForward(61_000);
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(page, "#feed-storage-message", "older or conflicting snapshot");
  await page.reload();
  await showExploreFeed(page);
  await waitForText(page, "#feed-request-list", "Updated publisher request");
});

test("connects, checks MOOP, verifies ENS, signs once, copies and downloads the exact signed envelope", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { ensName: "volunteer-test.eth" });
  await page.locator("#connect-wallet-button").click();
  await page.locator("#verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  await page.keyboard.press("Escape");
  await page.locator("#request-preservation").click();
  await waitForText(page, "#request-wallet-status", "MOOP Verified");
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
  const card = page.locator("#cid-list .content-card").filter({ hasText: "Browser-signed request" });
  await card.getByText("Signed and saved locally", { exact: true }).waitFor();
  assert.equal(await card.getByText("Signature verified", { exact: true }).isVisible(), false);
  const details = await openCardDetails(card);
  await details.getByText("Signature verified", { exact: true }).waitFor();
  assert.match(await details.textContent(), /Browser observation · 1 MOOP/);
  assert.match(await details.textContent(), /Current MOOP eligibilityUnverified for this request/);
  await card.getByRole("button", { name: "Copy Content CID" }).click();
  await waitForCopyConfirmation(page, "CID copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), cid);
  assert.equal(await details.getByRole("button", { name: "Request JSON tools" }).isVisible(), false);
  await details.getByText("Technical details", { exact: true }).click();
  await details.getByRole("button", { name: "Request JSON tools" }).click();
  const requestExport = page.locator("#json-export-tools");
  await requestExport.getByRole("button", { name: "Copy JSON" }).click();
  await waitForCopyConfirmation(page, "Request JSON copied");
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  const [download] = await Promise.all([page.waitForEvent("download"), requestExport.getByRole("button", { name: "Export JSON" }).click()]);
  await closeSettings(page);
  assert.match(download.suggestedFilename(), /^pin-request-0x[a-f0-9]{64}\.json$/);
  assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), copied);
  assert.deepEqual(Object.keys(copied).sort(), ["domain", "primaryType", "request", "signature"]);
  assert.equal(requireValidSignature(copied), firstAccount.address);
  assert.equal(mock.signatures, 1);
  assert.equal(mock.proofs, 1);
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
  assert.ok(mock.history.every((method) => allowedRpc.has(method)));
  await page.reload();
  await card.getByText("Signed and saved locally").waitFor();
  await page.getByRole("button", { name: /^Wallet settings for/ }).click();
  await waitForText(page, "#wallet-connection-status", "Account detected");
  assert.ok(await page.locator("#settings-wallet-button").isHidden());
  await page.locator("#wallet-provider-select").press("End");
  await waitForText(page, "#wallet-connection-status", "Not connected");
  assert.equal(mock.proofs, 1);
  await page.reload();
  await page.locator("#connect-wallet-button").click();
  await page.locator("#verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  await waitForText(page, "#wallet-button-label", "volunteer-test.eth");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
});

test("wallet choice and recheck use passive account access and coalesce an explicit authorization", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { multipleWallets: true });
  const header = page.locator("#connect-wallet-button");
  await header.getByText("Wallet", { exact: true }).waitFor();
  assert.equal(mock.history.length, 0);
  await header.click();
  const settings = page.getByRole("dialog", { name: "Wallet", exact: true });
  await settings.getByLabel("Browser wallet").selectOption({ label: "Brave Wallet" });
  const connect = page.locator("#verify-access");
  await waitForText(page, "#wallet-connection-status", "Not connected");
  const expectConnectionColor = (color) => page.waitForFunction((expected) =>
    getComputedStyle(document.getElementById("wallet-connection-status")).color === expected, color);
  // The wallet dialog uses Digital Network tokens. Only the status glyphs retain the original palette.
  await expectConnectionColor("rgb(184, 200, 230)");
  assert.equal(mock.lastWallet, "Brave Wallet");
  const response = Promise.withResolvers();
  testContext.after(response.resolve);
  mock.waitForConnection = response.promise;
  mock.connectionError = 4001;
  await connect.click();
  await waitForText(page, "#wallet-connection-status", "Connecting");
  await page.evaluate(() => {
    document.getElementById("verify-access").click();
    window.mockWalletEvent("connect");
  });
  response.resolve();
  await waitForText(page, "#wallet-connection-status", "Connection declined");
  await expectConnectionColor("rgb(255, 152, 152)");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
  mock.connectionError = null;
  await connect.click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  await expectConnectionColor("rgb(188, 247, 124)");
  assert.equal(await settings.locator("#moop-eligibility").getByRole("button", { name: "Check MOOP balance" }).count(), 0);
  assert.equal(await settings.locator("#moop-eligibility").getByRole("button", { name: /connect wallet/i }).count(), 0);
  assert.equal(await settings.getByRole("button", { name: "Disconnect wallet", exact: true }).count(), 1);
  mock.balance = 2n * unit;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await waitForText(page, "#moop-token-balance", "2 MOOP");
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 2);
  assert.equal(await page.locator("#companion-indicator").getAttribute("data-connected"), "false");
  await verifyMoop(page);
  assert.equal(mock.proofs, 1);
  await settings.getByLabel("Browser wallet").selectOption({ label: "MetaMask" });
  await waitForText(page, "#moop-status-badge", "Ready to verify");
  assert.equal(mock.proofs, 1);
  assert.equal(mock.lastWallet, "MetaMask");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 2);
  await page.reload();
  await page.getByRole("button", { name: /^Wallet settings for/ }).click();
  await waitForText(page, "#moop-status-badge", "Ready to verify");
  assert.equal(await settings.getByLabel("Browser wallet").locator("option:checked").textContent(), "MetaMask");
  assert.equal(mock.lastWallet, "MetaMask");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 2);
});

test("catches a silent wallet change on tab return and keeps request creation independent of IPFS Desktop", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { verified: true, clock: true });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.locator("#cid-input").fill(cid);
  await page.getByRole("button", { name: "Pin to My Device", exact: true }).click();
  await waitForText(page, "#local-companion-connection", "PinHive could not reach its local connection service");
  assert.equal(await page.locator("#local-companion-startup summary").isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Confirm pin" }).isVisible(), false);
  await page.locator("#change-pin-cid").click();
  await page.getByRole("button", { name: "Request Pin to Hive", exact: true }).click();
  await waitForText(page, "#request-wallet-status", "MOOP Verified");
  await review(page, "Review kept during wallet check");
  await page.locator("#connect-wallet-button").click();
  mock.balance = 2n * unit;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await waitForText(page, "#moop-token-balance", "2 MOOP");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#request-review").isVisible(), true);
  assert.equal(await page.locator("#cid-input").inputValue(), cid);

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
  const copy = wallet.getByRole("button", { name: "Copy address", exact: true });
  const icon = await copy.locator("svg path").getAttribute("d");
  const addressRow = wallet.locator(".wallet-address-row");
  const idleBorder = await addressRow.evaluate(row => getComputedStyle(row).borderColor);
  await copy.hover();
  assert.ok(await copy.evaluate(button => {
    const style = getComputedStyle(button);
    return style.backgroundColor === "rgba(0, 0, 0, 0)" && style.borderWidth === "0px";
  }));
  await copy.press("Enter");
  await waitForCopyConfirmation(page, "Wallet address copied");
  assert.equal(await copy.locator("svg path").getAttribute("d"), icon);
  assert.ok(await copy.evaluate(button => {
    const check = getComputedStyle(button, "::after");
    const row = getComputedStyle(button.closest(".wallet-address-row"));
    const style = getComputedStyle(button);
    return style.backgroundColor === "rgba(0, 0, 0, 0)" && style.borderWidth === "0px" &&
      button === document.activeElement && check.content.includes("\u2713") &&
      check.color === row.borderColor && check.color !== style.color && check.top === "1px" && check.right === "2px";
  }));
  assert.notEqual(await addressRow.evaluate(row => getComputedStyle(row).borderColor), idleBorder);
  await wallet.locator("#copy-wallet-address.clipboard-confirmed").waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await addressRow.evaluate(row => getComputedStyle(row).borderColor), idleBorder);
  assert.equal(await copy.locator("svg path").getAttribute("d"), icon);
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
    const row = await addressRow.boundingBox();
    const identity = await wallet.locator(".wallet-identity").boundingBox();
    const button = await copy.boundingBox();
    assert.ok(button.width >= 44 && button.height >= 44 && button.x >= identity.x + identity.width &&
      button.x + button.width <= row.x + row.width && button.y >= row.y &&
      button.y + button.height <= row.y + row.height, "Copy address at " + width);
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
  assert.equal(await settings.getByLabel("Planned contribution storage").count(), 0);
  await settings.getByRole("button", { name: "Open storage preferences" }).click();
  await settings.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.id === "storage-preferences-heading");
  await page.getByLabel("Planned contribution storage").selectOption("600");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  await openPersonalStorage(page);
  assert.equal(await page.getByLabel("Planned contribution storage").inputValue(), "600");
  assert.ok(!mock.history.includes("eth_requestAccounts"));
});

test("request eligibility uses the single wallet dropdown and keeps the draft across network changes", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext);
  await page.getByRole("button", { name: "Request Pin to Hive", exact: true }).click();
  const context = page.locator("#request-wallet-status");
  const wallet = page.getByRole("dialog", { name: "Wallet", exact: true });
  const opener = page.locator("#connect-wallet-button");
  await context.getByText(/Connect an Ethereum wallet if needed/).waitFor();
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
  await page.locator("#verify-access").click();
  await wallet.getByText("Wrong network", { exact: true }).waitFor();
  await wallet.getByRole("button", { name: "Close wallet" }).click();
  await context.getByText("Switch your wallet to Ethereum mainnet.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Review request" }).isDisabled(), true);
  mock.chain = "0x1";
  await page.evaluate(() => window.mockWalletEvent("chainChanged", "0x1"));
  await context.getByText(/Sign a message if eligible/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Review request" }).isDisabled(), true);
  assert.equal(mock.proofs, 0);
  await page.locator("#request-wallet-action").click();
  await context.getByText("MOOP Verified", { exact: true }).waitFor();
  assert.equal(await page.locator("#request-wallet-action").isVisible(), false);
  assert.equal(await page.getByRole("button", { name: "Review request" }).isEnabled(), true);
  await openPersonalStorage(page);
  await openWorkspace(page, "Pin");
  assert.equal(await page.locator("#cid-title").inputValue(), "Contextual wallet draft");
  assert.equal(mock.history.filter((method) => method === "eth_requestAccounts").length, 1);
});

test("the storage dashboard updates before saving, and only saved preferences survive a reload", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { verified: true });
  await openPersonalStorage(page);
  const allowance = page.getByLabel("Planned contribution storage");
  const capacity = page.locator("#remaining-storage-value");
  const capacityRing = await page.locator("#storage-plan-ring").boundingBox();
  const incomingRing = await page.locator("#node-bandwidth-ring").boundingBox();
  assert.deepEqual([capacityRing.width, capacityRing.height], [incomingRing.width, incomingRing.height]);
  assert.equal(await capacity.textContent(), "250 MB");
  await allowance.selectOption("1000");
  assert.equal(await capacity.textContent(), "1 GB");
  assert.equal(await page.locator("#capacity-value").textContent(), "1 GB");
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), APP_CONFIG.preferencesStorageKey), null);
  await page.reload();
  assert.ok(await page.locator("#storage-dashboard").isHidden());
  await openPersonalStorage(page);
  assert.equal(await allowance.inputValue(), "250");
  await allowance.selectOption("600");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await allowance.inputValue(), "600");
  assert.equal(await capacity.textContent(), "600 MB");
  await verifyMoop(page);
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    // Measure in one frame so scroll anchoring during resize cannot move only one sample.
    const [capacity, uptime, incoming] = await page.evaluate(() => [document.querySelector(".capacity-panel"),
      document.querySelector("#node-uptime").parentElement, document.querySelector("#node-bandwidth-ring").parentElement]
      .map(node => node.getBoundingClientRect().toJSON()));
    if (width >= 640) {
      assert.equal(capacity.y, uptime.y);
      assert.ok(capacity.x >= uptime.x + uptime.width);
      assert.equal(capacity.height, incoming.height);
      assert.ok(uptime.height < capacity.height);
    } else assert.ok(capacity.y >= uptime.y + uptime.height);
  }
});

test("wallet-free pin size warning stays separate from storage planning", async t => {
  const { page } = await fixture(t, { wallet: false });
  await openPersonalStorage(page);
  const field = page.locator("#pin-warning-mb");
  await page.getByText("Pin size warning", { exact: true }).click();
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 800 });
    const box = await field.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width);
  }
  await field.fill("0");
  await field.press("Enter");
  await waitForText(page, "#pin-warning-status", "positive amount");
  await field.fill("125.5");
  await field.press("Enter");
  await waitForText(page, "#pin-warning-status", "saved in this browser");
  await page.reload();
  await openPersonalStorage(page);
  assert.equal(await field.inputValue(), "125.5");
  assert.equal(await page.evaluate(key => localStorage.getItem(key), APP_CONFIG.preferencesStorageKey), null);
  if (!await field.isVisible()) await page.getByText("Pin size warning", { exact: true }).click();
  await field.fill("");
  await field.press("Enter");
  await waitForText(page, "#pin-warning-status", "warning off");
});

test("legacy plans keep their exact allowance across reloads until explicitly replaced", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const legacy = JSON.stringify({ storageMb: 501, spareCapacityPercent: 30 });
  await page.evaluate(({ key, data }) => localStorage.setItem(key, data), { key: APP_CONFIG.legacyPreferencesStorageKey, data: legacy });
  await openPersonalStorage(page);
  for (let pass = 0; pass < 2; pass++) {
    await page.reload();
    await waitForText(page, "#frame-capacity", "350.7 MB planned");
    assert.equal(await page.getByLabel("Planned contribution storage").inputValue(), "custom");
    assert.equal(await page.getByLabel("Custom contribution storage (MB)").inputValue(), "350.7");
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), APP_CONFIG.preferencesStorageKey), null);
  }
  await openPersonalStorage(page);
  await page.getByRole("button", { name: "Save Preferences" }).click();
  assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).planBytes, APP_CONFIG.preferencesStorageKey), "350700000");
  await page.getByLabel("Planned contribution storage").selectOption("500");
  await waitForText(page, "#frame-capacity", "500 MB planned");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  assert.equal(await page.getByLabel("Planned contribution storage").inputValue(), "500");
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
  assert.equal(await advanced.getAttribute("open"), null);
  assert.equal(await page.locator("#request-import-tools").getAttribute("open"), null);
  assert.equal(await page.locator("#manual-pinning").getAttribute("open"), null);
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

test("the shipped logo and favicon decode with transparency on light and dark surfaces at high DPI", {
  timeout: 30_000
}, async (testContext) => {
  const logoPath = "images/pin_hive_logo_128.png";
  const configurations = [
    { width: 375, scale: 3, theme: "dark", background: "#0b1517" },
    { width: 1440, scale: 2, theme: "light", background: "#f4f7f6" }
  ];
  for (const { width, scale, theme, background } of configurations) {
    const { page } = await fixture(testContext, { production: true, wallet: false, contextOptions: {
      viewport: { width, height: 850 }, deviceScaleFactor: scale, colorScheme: theme
    } });
    const logo = page.locator(".brand img");
    const favicon = page.locator('link[rel="icon"]');
    assert.equal(await favicon.getAttribute("href"), logoPath);
    assert.equal(await favicon.getAttribute("sizes"), "128x128");
    assert.equal(await favicon.getAttribute("type"), "image/png");
    const response = await probe(page, `${productionSiteUrl}${logoPath}`);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()["content-type"], "image/png");
    assert.equal((await probe(page, `${productionSiteUrl}images/pin_hive_logo_transparent_BKGD.png`)).status(), 404);
    assert.equal(await logo.getAttribute("src"), logoPath);
    const result = await logo.evaluate(async (image, { theme, background }) => {
      await image.decode();
      const icon = new Image();
      icon.src = document.querySelector('link[rel="icon"]').href;
      await icon.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 30 * devicePixelRatio;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const alpha = data.filter((_, index) => index % 4 === 3);
      context.fillStyle = background;
      context.globalCompositeOperation = "destination-over";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const composite = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const backgroundIndex = alpha.indexOf(0) * 4;
      return {
        size: [image.naturalWidth, image.naturalHeight, icon.naturalWidth, icon.naturalHeight],
        scale: devicePixelRatio, themeMatches: matchMedia(`(prefers-color-scheme: ${theme})`).matches,
        cssSize: [image.getBoundingClientRect().width, image.getBoundingClientRect().height],
        transparent: backgroundIndex >= 0, opaque: alpha.includes(255),
        background: [...composite.slice(backgroundIndex, backgroundIndex + 3)]
      };
    }, { theme, background });
    assert.deepEqual(result, {
      size: [128, 128, 128, 128], scale, themeMatches: true, cssSize: [30, 30], transparent: true, opaque: true,
      background: theme === "dark" ? [11, 21, 23] : [244, 247, 246]
    });
    await openPersonalStorage(page);
    await page.getByLabel("Planned contribution storage").waitFor();
    await waitForText(page, "#storage-plan-help", "repository target is separate");
    await waitForText(page, "#resource-protection", "Monthly totals, alerts and live history are unavailable here");
  }
});

function feedRecord(envelope) {
  return { requestId: envelope.request.requestId, envelope };
}

test("the in-memory public profile applies restrictive headers, excludes wallets and preserves signed import and export", {
  timeout: 30_000
}, async (testContext) => {
  const envelope = await createEnvelope("Release publication fixture");
  const { text } = await createFeed([envelope]);
  const feedCid = await feedBlockCid(new TextEncoder().encode(text));
  const { page, mock } = await fixture(testContext, {
    production: true,
    companion: () => assert.fail("The public artifact contacted the local companion."),
    gatewayResponses: new Map([[`https://ipfs.io/ipfs/${feedCid}?format=raw`, text]])
  });
  const homepage = await probe(page, productionSiteUrl, "HEAD");
  assert.equal(homepage.status(), 200);
  assert.ok(new URL(page.url()).pathname.startsWith(projectPath));
  await waitForText(page, "#app-version", "v" + APP_VERSION);
  assert.equal(await page.locator("#app-version").textContent(), "v" + APP_VERSION);
  assert.equal((await probe(page, new URL("/", productionSiteUrl).href, "HEAD")).status(), 404);
  for (const [name, value] of Object.entries(productionHeaders)) assert.equal(homepage.headers()[name.toLowerCase()], value);
  assert.match((await probe(page, `${productionSiteUrl}js/script.js`, "HEAD")).headers()["content-type"], /text\/javascript/);
  assert.equal((await probe(page, `${productionSiteUrl}api/hive`)).status(), 404);
  assert.equal((await probe(page, `${productionSiteUrl}api/hive/submit`, "POST")).status(), 405);
  assert.equal((await probe(page, `${productionSiteUrl}.pinhive/ledger.json`)).status(), 404);
  for (const extra of ["package.json", "companion/server.mjs", "docs/RELEASE.md", "manifest.json", "headers.json"]) {
    assert.equal((await probe(page, productionSiteUrl + extra)).status(), 404);
  }
  assert.equal(await page.getByRole("tablist", { name: "Main navigation" }).getByRole("tab").count(), 4);

  await openWorkspace(page, "Explore");
  await waitForText(page, "#founding-publication-evidence", "Displayed revision 1");
  await waitForText(page, "#founding-publication-status", "Showing the last verified Founding Hive publication");
  await page.getByRole("button", { name: "Refresh Hive" }).click();
  await waitForText(page, "#hive-service-status", "Cooling down");
  const gatewayBytes = await page.evaluate(async (cid) => {
    const response = await fetch(`https://ipfs.io/ipfs/${cid}?format=raw`, { credentials: "omit" });
    return response.text();
  }, feedCid);
  assert.equal(gatewayBytes, text);
  await importFeed(page, gatewayBytes, { file: true, expectedCid: feedCid });
  await waitForText(page, "#feed-import-message", "CID bytes verified");
  await verifyWorkspaceWidths(page);
  await closeSettings(page);

  assert.equal(await page.locator("#connect-wallet-button,#sign-request-button,#sign-feed-publisher").count(), 0);
  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(JSON.stringify(envelope));
  await page.locator("#import-request-button").click();
  await waitForText(page, "#request-import-message", "Signature verified. Request saved locally");
  await closeSettings(page);
  assert.deepEqual(mock.history, []);
  await openMyRequests(page);
  const details = await openCardDetails(page.locator("#cid-list .content-card").filter({ hasText: envelope.request.title }));
  await details.getByText("Technical details", { exact: true }).click();
  await details.getByRole("button", { name: "Request JSON tools" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"),
    page.locator("#json-export-tools").getByRole("button", { name: "Export JSON" }).click()]);
  assert.equal(requireValidSignature(JSON.parse(await readFile(await download.path(), "utf8"))), firstAccount.address);
});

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
  await preview.getByText("2 active · 0 expired").waitFor();
  const composerHeading = source.page.locator("#publication-composer > summary");
  const previewDetails = preview.locator(".request-card-details");
  await previewDetails.locator("summary").click();
  await composerHeading.click();
  await source.page.waitForFunction(() => !document.querySelector("#feed-preview .request-card-details").open);
  await source.page.getByRole("button", { name: "New Publication" }).click();
  await preview.getByText("2 active · 0 expired").waitFor();
  assert.equal(await previewDetails.getAttribute("open"), null);
  const feedExport = await exposeFeedJson(source.page, preview);
  const [download] = await Promise.all([source.page.waitForEvent("download"), feedExport.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  await closeSettings(source.page);
  const text = await readFile(await download.path(), "utf8");
  const { feed } = await parseFeedJson(text);
  assert.deepEqual(feed.requests.map(({ requestId }) => requestId).sort(), envelopes.map(({ request }) => request.requestId).sort());
  assert.match(download.suggestedFilename(), /^community-feed-[a-f0-9]{64}\.json$/);
  await preview.getByRole("button", { name: "Save publication draft" }).click();
  await waitForText(source.page, "#feed-create-message", "Pin Request Feed saved in this browser");
  await preview.getByRole("button", { name: "Copy Publication CID" }).click();
  await waitForCopyConfirmation(source.page, "Publication CID copied");
  assert.equal(await source.page.evaluate(() => navigator.clipboard.readText()), await feedBlockCid(new TextEncoder().encode(text)));

  const { page, context } = await fixture(testContext, { wallet: false });
  await context.setOffline(true);
  await importFeed(page, text, { file: true });
  await waitForText(page, "#feed-import-message", "Feed imported locally. 2 valid");
  await importFeed(page, text);
  await waitForText(page, "#feed-import-message", "already saved locally");
  await showExploreFeed(page);
  const search = page.getByRole("searchbox", { name: "Search community requests" });
  const filter = page.getByRole("combobox", { name: "Filter community requests" });
  await search.fill("no matching fixture");
  await filter.selectOption("expired");
  await openSavedFeeds(page);
  const savedFeed = page.locator("#saved-feed-list .feed-card");
  await savedFeed.getByText("Imported Pin Requests", { exact: true }).waitFor();
  await savedFeed.getByText("Publication details").click();
  await savedFeed.getByRole("link", { name: "Inspect request" }).first().click();
  assert.equal(await page.locator("#feed-request-list details[open]").count(), 1);
  assert.equal(await search.inputValue(), "no matching fixture");
  assert.equal(await filter.inputValue(), "expired");
  await filter.selectOption("all");
  await search.fill("local library");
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
  await waitForCopyConfirmation(page, "Request JSON copied");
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
  await waitForCopyConfirmation(page, "Command copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `ipfs pin add ${cid}`);
  await page.getByLabel("Personal pin status").selectOption("pinned");
  await page.getByRole("button", { name: "Save personal status" }).click();
  await waitForText(page, "#pin-tool-message", "Personal pin status saved");
  assert.equal(await page.locator("#self-reported-pin-count").textContent(), "1");
  await page.reload();
  await openWorkspace(page, "My Hive");
  await waitForText(page, "#self-reported-pin-count", "1");
  await page.getByText("Self-reported pins (1)").click();
  await page.locator("#personal-pins-list .content-card-summary").getByText("Self-reported · unverified").waitFor();
  await openWorkspace(page, "Pin");
  await openAdvanced(page, "manual-pinning");
  await page.locator("#manual-pin-cid").fill(cid);
  await page.getByRole("button", { name: "Show pin commands" }).click();
  assert.equal(await page.getByLabel("Personal pin status").inputValue(), "pinned");
  await openSavedFeeds(page);
  await savedFeed.getByText("Publication details").click();
  await savedFeed.getByRole("button", { name: "Remove saved copy" }).click();
  await waitForText(page, "#feed-storage-message", "Saved copy removed from this browser");
  assert.equal(await page.locator("#cid-list .content-card").count(), 1);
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
  await saved.getByText("Publication details").click();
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
  await page.clock.install();
  await openFeedTools(page);
  await page.getByText("Discover Pin Requests", { exact: true }).click();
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
  await waitForText(page, "#feed-discover-message", "Cooling down");
  await page.clock.fastForward(61_000);
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "CID bytes verified");
  await page.getByLabel("Address type").selectOption("ipns");
  await input.fill("localhost");
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "Enter an IPNS peer key");
  await input.fill("Example.COM");
  await page.clock.fastForward(61_000);
  await fetch.click();
  await waitForText(page, "#feed-discover-message", "Network source unverified");
  await openSavedFeeds(page);
  const saved = page.locator("#saved-feed-list");
  await saved.getByText("CID bytes verified", { exact: true }).waitFor();
  await saved.getByText("Network source unverified", { exact: true }).waitFor();
  assert.equal(await saved.getByText("Publication not confirmed", { exact: true }).count(), 2);
  assert.equal(await page.locator("#community-cid-count").textContent(), "0");
});

test("wallet-free discovery falls back after a visible 429 and waits for a slow verified response", { timeout: 40_000 }, async (testContext) => {
  const { text } = await createFeed([await createEnvelope("Slow gateway request")]);
  const address = await feedBlockCid(Buffer.from(text));
  const path = `/ipfs/${address}?format=raw`;
  const responseHeaders = { "access-control-allow-origin": "*" };
  let cancel = false;
  let fallbackCalls = 0;
  const gatewayResponses = new Map([
    ["https://ipfs.io" + path, route => route.fulfill({ status: 429, body: "busy", headers: {
      ...responseHeaders, "access-control-expose-headers": "Retry-After", "retry-after": "120"
    } })],
    ["https://gateway.pinata.cloud" + path, async (route) => {
      fallbackCalls++;
      assert.equal(route.request().headers().authorization, undefined);
      if (cancel) return route.abort("failed");
      await new Promise((resolve) => setTimeout(resolve, 16_100));
      return route.fulfill({ body: text, headers: responseHeaders });
    }]
  ]);
  const { page } = await fixture(testContext, { wallet: false, gatewayResponses });
  await page.clock.install();
  await openFeedTools(page);
  const discover = page.getByText("Discover Pin Requests", { exact: true });
  await discover.click();
  await page.locator("#feed-discover-address").fill(address);
  await page.getByRole("button", { name: "Find Pin Requests" }).click();
  await waitForText(page, "#publication-retrieval-progress", "gateway.pinata.cloud");
  assert.equal(await page.getByRole("button", { name: "Cancel lookup" }).isVisible(), true);
  await page.getByText("Pin Request Feed fetched and saved locally.", { exact: false }).waitFor({ timeout: 22_000 });
  assert.equal(fallbackCalls, 1);
  cancel = true;
  await page.clock.fastForward(61_000);
  await page.getByRole("button", { name: "Find Pin Requests" }).click();
  await waitForText(page, "#feed-discover-message", "could not be reached");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#diagnostics > summary").click();
  const reports = page.locator("#diagnostics-reports");
  await reports.getByText("gateway rate limited", { exact: true }).waitFor();
  await reports.getByText("gateway cooldown active", { exact: true }).waitFor();
  await reports.locator("li").filter({ hasText: "gateway fallback succeeded" }).getByText(/Information/).waitFor();
  await reports.getByText("gateway failure", { exact: true }).waitFor();
  assert.ok(!(await reports.textContent()).includes(address));
  assert.equal(fallbackCalls, 2);
});

test("a wallet-free Founding Hive reader discovers its checkpoint and retains the latest verified revision", { timeout: 35_000 }, async (testContext) => {
  const publisher = Wallet.createRandom();
  const options = { publisherName: "Trusted founding fixture", publisherAddress: publisher.address,
    sequence: 1, sign: ({ domain, types, message }) => publisher.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message) };
  const report = await createFeed([await createEnvelope("Automatically discovered request")], options);
  const checkpoint = await feedBlockCid(Buffer.from(report.text));
  const now = Math.floor(Date.now() / 1000);
  const updated = await createFeed([await createEnvelope("Newest Founding Hive request"),
    await createEnvelope("Expired Founding Hive request", now - 60, { createdAt: now - 3_600 })], {
    ...options, sequence: 2, previousSnapshotCid: checkpoint, previousFeedId: report.feed.feedId
  });
  const name = parseIpnsName(fixtureNode);
  const ipns = `https://ipfs.io/ipns/${name}`;
  const gatewayResponses = new Map([[ipns, report.text], [`https://ipfs.io/ipfs/${checkpoint}?format=raw`, report.text]]);
  const { page } = await fixture(testContext, { wallet: false, gatewayResponses, foundingSource: { name, wallet: publisher.address, checkpoint } });
  await page.clock.install();
  await openWorkspace(page, "Explore");
  await waitForText(page, "#founding-publication-status", "Founding Hive publication verified");
  const request = page.locator("#feed-request-list").getByRole("heading", { name: "Automatically discovered request" });
  await request.waitFor();
  assert.equal(await page.locator("#feed-management").getAttribute("open"), null);
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  const refresh = page.getByRole("button", { name: "Check Founding Hive publications" });
  const alternate = ipns.replace("ipfs.io", "gateway.pinata.cloud");
  gatewayResponses.set(ipns, route => route.abort("failed"));
  gatewayResponses.set(alternate, updated.text);
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "Cooling down");
  await page.clock.fastForward(61_000);
  await openWorkspace(page, "Storage");
  await page.locator("#refresh-community-publication").click();
  await waitForText(page, "#community-refresh-status", "Founding Hive publication verified · version 2.");
  gatewayResponses.set(alternate, { status: 503, body: "unavailable" });
  await openWorkspace(page, "Explore");
  const latest = page.locator("#feed-request-list").getByRole("heading", { name: "Newest Founding Hive request" });
  const expired = page.locator("#feed-request-list").getByRole("heading", { name: "Expired Founding Hive request" });
  await latest.waitFor();
  assert.equal(await page.locator("#feed-request-filter").inputValue(), "verified");
  await expired.waitFor({ state: "hidden" });
  await page.locator("#feed-request-filter").selectOption("expired");
  await expired.waitFor();
  await latest.waitFor({ state: "hidden" });
  await page.locator("#feed-request-list").getByText("Expired request", { exact: true }).waitFor();
  assert.equal(await page.locator("#active-discovered-count").textContent(), "1");
  await page.locator("#feed-request-filter").selectOption("verified");
  await expired.waitFor({ state: "hidden" });
  await latest.waitFor();
  gatewayResponses.set(ipns, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    return route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" } }).catch(() => {});
  });
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#publication-retrieval-progress", "ipfs.io");
  await page.getByRole("button", { name: "Cancel lookup" }).click();
  await waitForText(page, "#founding-publication-status", "Publication lookup cancelled");
  await latest.waitFor();
  gatewayResponses.set(ipns, { status: 503, body: "unavailable" });
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "Showing the last verified Founding Hive publication");
  await waitForText(page, "#founding-publication-status", "Latest publication unavailable.");
  await latest.waitFor();
  gatewayResponses.set(ipns, (route) => route.abort("internetdisconnected"));
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "Showing the last verified Founding Hive publication");
  await latest.waitFor();
  gatewayResponses.set(ipns, report.text);
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "older or conflicting snapshot");
  await latest.waitFor();
  const malformed = "invalid routing fixture";
  gatewayResponses.set(ipns, { body: malformed, contentType: "application/vnd.ipfs.ipns-record" });
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "Cooling down");
  await page.clock.fastForward(3_600_000);
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "did not return a valid PinHive publication");
  await latest.waitFor();
  gatewayResponses.set(ipns, updated.text);
  await page.clock.fastForward(61_000);
  await refresh.click();
  await waitForText(page, "#founding-publication-status", "Founding Hive publication verified · version 2.");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#diagnostics > summary").click();
  await page.getByRole("button", { name: "Copy all reports" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const diagnostics = JSON.parse(copied);
  assert.ok(diagnostics.some(({ operation, httpStatus }) => operation === "resolve-ipns" && httpStatus === 503));
  const networkFailure = diagnostics.find(({ reason, operation }) => operation === "resolve-ipns" && reason === "network-error");
  assert.equal(networkFailure?.code, "gateway-failure");
  assert.equal(networkFailure.httpStatus, undefined);
  assert.ok(diagnostics.some(({ code, occurrences }) => code === "verified-publication-retained" && occurrences === 4));
  assert.ok(diagnostics.some(({ operation, code }) => operation === "retrieve-publication" && code === "invalid-publication"));
  assert.ok(diagnostics.some(({ code, severity }) => code === "publisher-refresh-recovered" && severity === "information"));
  for (const value of [name, checkpoint, publisher.address, malformed]) assert.ok(!copied.includes(value));
  await page.reload();
  await openWorkspace(page, "Explore");
  await latest.waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#diagnostics > summary").click();
  const retainedReport = page.locator("#diagnostics-reports li").filter({ hasText: "verified publication retained" });
  await retainedReport.getByText("4 occurrences", { exact: false }).waitFor();
  await retainedReport.getByRole("button", { name: "Copy report", exact: true }).click();
  await waitForCopyConfirmation(page, "Diagnostic report copied.");
  const [restored] = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  assert.deepEqual(restored, diagnostics.find(({ code }) => code === "verified-publication-retained"));
  await openWorkspace(page, "Storage");
  await waitForText(page, "#community-storage-publication", "verified revision 2");
  assert.equal(await page.locator("#community-storage-active").textContent(), "1");
  assert.equal(await page.locator("#community-storage-request-counts").textContent(), "1 active · 1 expired");
  const counts = await page.locator("#community-request-days .community-request-count").allTextContents();
  assert.equal(counts.length, 7);
  assert.equal(counts.reduce((total, count) => total + Number(count), 0), 2);
  const fresh = await fixture(testContext, { wallet: false, gatewayResponses, foundingSource: { name, wallet: publisher.address, checkpoint } });
  await openWorkspace(fresh.page, "Explore");
  await waitForText(fresh.page, "#founding-publication-evidence", "Displayed revision 2");
  await fresh.page.getByRole("heading", { name: "Newest Founding Hive request" }).waitFor();
});

test("Community Storage is the wallet-free default and Personal works while disconnected", { timeout: 30_000 }, async (testContext) => {
  // Exercise the missing-evidence state independently of the shipped historical checkpoint.
  const { page } = await fixture(testContext, { production: true, wallet: false, auditSnapshot: null });
  let discoveryCalls = 0;
  await page.route("https://ipfs.io/ipns/*", (route) => {
    discoveryCalls++;
    return route.abort();
  });
  const views = page.getByRole("tablist", { name: "Storage views" });
  const community = views.getByRole("tab", { name: "Community", exact: true });
  const personal = views.getByRole("tab", { name: "Personal", exact: true });
  const storage = page.getByRole("tab", { name: "Storage", exact: true });
  assert.equal(await page.locator("#wallet-button-label").count(), 0);
  await openWorkspace(page, "Storage");
  await waitForText(page, "#community-storage-publication", "verified revision 1");
  assert.equal(await community.getAttribute("aria-selected"), "true");
  assert.match(await page.locator("#community-storage-active").textContent(), /^\d+$/);
  assert.deepEqual(await page.locator(".community-storage-metrics dd").allTextContents(), Array(5).fill("—"));
  assert.equal(await page.locator("#community-storage-verified time").count(), 1);
  assert.equal(await page.locator("#preserve-version").textContent(), "v" + APP_VERSION);
  assert.match(await page.locator("#preserve-size").textContent(), /^\d+(\.\d+)? MB$/);
  await waitForText(page, "#preserve-status", "Verified release CID pending.");
  assert.equal(await page.getByRole("button", { name: "Copy release CID" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Preserve PinHive" }).isDisabled(), true);
  assert.equal(await page.locator("#personal-storage").isHidden(), true);
  assert.equal(await storage.getAttribute("aria-describedby"), "storage-tip");
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    await personal.click({ trial: true });
    const before = await personal.boundingBox();
    await community.press("ArrowRight");
    assert.equal(await personal.getAttribute("aria-selected"), "true");
    assert.ok(await page.locator("#storage-dashboard").isHidden());
    await page.locator("#node-walkthrough").waitFor();
    if (await page.locator("#contributor-tools").getAttribute("open") === null) await page.locator("#storage-preview").click();
    assert.ok(await page.getByLabel("Planned contribution storage").isVisible());
    const after = await personal.boundingBox();
    assert.deepEqual([after.width, after.height], [before.width, before.height]);
    assert.ok(await page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth + 1));
    await personal.press("ArrowLeft");
    assert.equal(await community.getAttribute("aria-selected"), "true");
    assert.ok(await page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth + 1));
  }
  await storage.press("End");
  assert.equal(await page.locator("#storage-tip").isVisible(), true);
  await personal.click();
  await page.reload();
  assert.equal(await personal.getAttribute("aria-selected"), "true");
  await waitForText(page, "#setup-state", "IPFS Desktop disconnected");
  assert.equal(await page.locator("#node-walkthrough a:not(#setup-intro a,#setup-install-downloads), #setup-access").count(), 0);
  assert.equal(await page.locator("#setup-install-downloads").getAttribute("href"), "#settings-downloads");
  assert.equal(await page.locator("#setup-intro a:visible").count(), 2);
  assert.equal(discoveryCalls, 0);
});

test("wallet-free readers verify, deduplicate, expire and withdraw signed preservation audit copies", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { production: true, wallet: false, auditSnapshot: null });
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  await page.clock.install();
  const now = await page.evaluate(() => Math.floor(Date.now() / 1000));
  const content = await feedBlockCid(new Uint8Array(51));
  const first = { participant: "a".repeat(32), cid: content, bytes: 51, observedAt: now - 100 };
  const second = { ...first, participant: "b".repeat(32), observedAt: now - 10 };
  const draft = { schema: "pinhive-preservation-audit-v1", sequence: 2, issuedAt: now, copies: [first, first, second] };
  const signed = createSignedAudit(JSON.stringify(draft), privateKey, now);
  const older = createSignedAudit(JSON.stringify({ ...draft, sequence: 1, copies: [first] }), privateKey, now);
  const counts = () => page.locator(".community-storage-metrics dd").allTextContents();
  async function importAudit(packet, fingerprint = signed.fingerprint) {
    await page.getByLabel("Trusted verifier fingerprint").fill(fingerprint);
    await page.getByLabel("Signed audit file").setInputFiles({
      name: "signed-test-audit.json", mimeType: "application/json", buffer: Buffer.from(packet.envelope)
    });
    await page.getByRole("button", { name: "Verify audit", exact: true }).click();
  }
  await openWorkspace(page, "Storage");
  assert.deepEqual(await counts(), Array(5).fill("—"));
  await page.getByText("Import preservation audit", { exact: true }).click();
  await importAudit(signed, "0".repeat(64));
  await waitForText(page, "#preservation-audit-status", "does not match the trusted verifier");
  assert.deepEqual(await counts(), Array(5).fill("—"));
  await importAudit(signed);
  await waitForText(page, "#preservation-audit-status", "Audit signature verified.");
  assert.deepEqual(await counts(), ["2", "1", "102 bytes", "2 copies", "—"]);
  await waitForText(page, "#community-storage-evidence-note", "51 bytes of unique content");
  await importAudit(older);
  await waitForText(page, "#preservation-audit-status", "older, conflicting");
  assert.deepEqual(await counts(), ["2", "1", "102 bytes", "2 copies", "—"]);
  await page.reload();
  await page.getByText("Import preservation audit", { exact: true }).click();
  await importAudit(older);
  await waitForText(page, "#preservation-audit-status", "older, conflicting");
  assert.deepEqual(await counts(), Array(5).fill("—"));
  await importAudit(signed);
  await waitForText(page, "#audit-copies", "2 copies");
  await page.clock.fastForward(801_000);
  assert.deepEqual(await counts(), ["1", "1", "51 bytes", "1 copy", "—"]);
  await page.clock.fastForward(90_000);
  assert.deepEqual(await counts(), ["2", "1", "102 bytes", "2 copies", "—"]);
  assert.equal(await page.locator(".community-storage-metrics [data-historical-audit]").count(), 4);
  await waitForText(page, "#community-storage-evidence-note", "No recent observations.");
  const withdrawnAt = await page.evaluate(() => Math.floor(Date.now() / 1000));
  const withdrawn = createSignedAudit(JSON.stringify({ ...draft, sequence: 3, issuedAt: withdrawnAt, copies: [] }), privateKey, withdrawnAt);
  await importAudit(withdrawn);
  await waitForText(page, "#preservation-audit-status", "Audit signature verified.");
  await waitForText(page, "#audit-bytes", "0 MB");
  assert.deepEqual(await counts(), ["0", "0", "0 MB", "—", "—"]);
  // The public adapter cannot run local verification.
  assert.ok(await page.locator(".community-local-evidence").isHidden());
});

test("configured preservation audits discover automatically across both dashboards and retain a fresh cache offline", { timeout: 30_000 }, async (testContext) => {
  const now = Math.floor(Date.now() / 1000) - 2;
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const content = await feedBlockCid(new Uint8Array(51));
  const copies = ["a", "b", "b"].map((id) => ({ participant: id.repeat(32), cid: content, bytes: 51, observedAt: now }));
  const draft = { schema: "pinhive-preservation-audit-v2", freshnessSeconds: 86_400, complete: true,
    sequence: 1, issuedAt: now, copies: [copies[0]] };
  const checkpoint = createSignedAudit(JSON.stringify(draft), privateKey, now);
  const latest = createSignedAudit(JSON.stringify({ ...draft, sequence: 2, copies }), privateKey, now);
  const name = parseIpnsName(secondFixtureNode);
  const source = { name, sequence: 1, schema: draft.schema,
    checkpoint: await feedBlockCid(Buffer.from(checkpoint.envelope)), fingerprint: latest.fingerprint };
  const calls = [];
  let available = true;
  const primary = `https://ipfs.io/ipns/${name}`;
  const fallback = `https://gateway.pinata.cloud/ipns/${name}`;
  const gatewayResponses = new Map([
    [primary, (route) => { calls.push("primary"); return route.abort("failed"); }],
    [fallback, (route) => {
      calls.push("fallback");
      return available ? route.fulfill({ body: latest.envelope, headers: { "access-control-allow-origin": "*" } }) : route.abort("failed");
    }]
  ]);
  const { page } = await fixture(testContext, { production: true, wallet: false, auditSnapshot: null, auditSource: source, gatewayResponses });
  await page.clock.install({ time: now * 1000 + 2_000 });
  await page.clock.pauseAt(now * 1000 + 3_000);
  assert.deepEqual(calls, []);
  await openWorkspace(page, "Storage");
  await waitForText(page, "#audit-bytes", "102 bytes");
  assert.deepEqual(calls, ["primary", "fallback"]);
  await openWorkspace(page, "Explore");
  assert.equal(await page.locator("#hive-audit-nodes").textContent(), "2");
  assert.equal(await page.locator("#hive-audit-copies").textContent(), "2");
  assert.equal(await page.locator("#hive-accepted-value .sr-only").textContent(), "Unavailable");
  assert.deepEqual(calls, ["primary", "fallback"]);
  await openWorkspace(page, "Storage");
  available = false;
  await page.clock.fastForward(3_599_000);
  assert.deepEqual(calls, ["primary", "fallback"]);
  await page.clock.fastForward(2_000);
  await waitForText(page, "#community-storage-evidence-note", "Refresh unavailable.");
  assert.equal(await page.locator("#audit-bytes").textContent(), "102 bytes");
  assert.deepEqual(calls, ["primary", "fallback", "primary", "fallback"]);
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { value: false, configurable: true }));
  await page.evaluate(() => sessionStorage.removeItem("pinhive-configured-audit-v1"));
  await page.reload();
  await waitForText(page, "#audit-bytes", "102 bytes");
  await page.clock.fastForward(82_801_000);
  await waitForText(page, "#community-storage-evidence-note", "No recent observations.");
  await waitForText(page, "#community-storage-evidence-note", "Historical only · 2 nodes · 1 CID · 2 copies · 102 bytes");
  assert.equal(await page.locator("#community-storage-evidence-note time").count(), 1);
  assert.equal(await page.locator("#audit-bytes").textContent(), "102 bytes");
  assert.equal(await page.locator("#audit-bytes").getAttribute("aria-label"), "102 bytes, historical");
  assert.equal(await page.locator("#hive-audit-copies").textContent(), "2");
  assert.equal(await page.locator("#hive-audit-copies").getAttribute("aria-label"), "2, historical");
  assert.deepEqual(calls, ["primary", "fallback", "primary", "fallback"]);
});

test("a reviewed same-origin audit checkpoint works without IPFS and expires into history", { timeout: 25_000 }, async (t) => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const now = Math.floor(Date.now() / 1000) - 2;
  const schema = "pinhive-preservation-audit-v2";
  const text = JSON.stringify({ schema, freshnessSeconds: 86_400, sequence: 1, issuedAt: now, complete: true,
    copies: [{ participant: "a".repeat(32), cid, bytes: 51, observedAt: now }] });
  const { envelope, fingerprint } = createSignedAudit(text, privateKey, now);
  const auditSnapshot = { schema, name: parseIpnsName(secondFixtureNode), fingerprint, text: envelope,
    sequence: 1, checkpoint: await feedBlockCid(Buffer.from(envelope)) };
  const options = { wallet: false, auditSnapshot, clock: true };
  const { page } = await fixture(t, options);
  await openWorkspace(page, "Storage");
  await waitForText(page, "#audit-bytes", "51 bytes");
  await openWorkspace(page, "Explore");
  await waitForText(page, "#hive-audit-copies", "1");
  const updated = JSON.parse(text);
  updated.sequence = 2;
  updated.copies.push({ ...updated.copies[0], participant: "b".repeat(32) });
  const renewal = createSignedAudit(JSON.stringify(updated), privateKey, now).envelope;
  options.auditSnapshot = { ...auditSnapshot, sequence: 2, text: renewal, checkpoint: await feedBlockCid(Buffer.from(renewal)) };
  await page.reload();
  await waitForText(page, "#hive-audit-copies", "2");
  options.auditSnapshot = auditSnapshot;
  await page.reload();
  await waitForText(page, "#hive-audit-copies", "2");
  await page.getByText("Measurement details", { exact: true }).click();
  await page.clock.fastForward(86_400_000);
  await waitForText(page, "#hive-audit-scope", "Historical only");
  assert.equal(await page.locator("#hive-audit-copies").textContent(), "2");
  assert.equal(await page.locator("#hive-audit-copies").getAttribute("aria-label"), "2, historical");
  await page.reload();
  await openWorkspace(page, "Storage");
  await waitForText(page, "#community-storage-evidence-note", "Historical only");
  assert.equal(await page.locator("#audit-bytes").textContent(), "102 bytes");
  assert.equal(await page.locator("#audit-bytes").getAttribute("aria-label"), "102 bytes, historical");
});

test("browser resource admission is single-flight across tabs and survives reload", { timeout: 15_000 }, async (t) => {
  const { page, context } = await fixture(t, { wallet: false });
  const other = await context.newPage();
  await other.goto(page.url());
  const reserve = (target) => target.evaluate(async () => {
    const { browserRequestBudget } = await import(new URL("./js/resource-protection.js", location.href));
    return browserRequestBudget("cross-tab-fixture", { cooldown: 60_000, limit: 6 })();
  });
  const results = await Promise.all([reserve(page), reserve(other)]);
  assert.equal(results.filter(result => result === null).length, 1);
  const cutoff = results.find(result => result !== null);
  assert.ok(cutoff > Date.now());
  await other.reload();
  assert.equal(await reserve(other), cutoff);
  await other.close();
});

test("the tour is optional, anchored and keyboard accessible without activating the highlighted controls", { timeout: 25_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { production: true, connected: true });
  const trigger = page.getByRole("button", { name: "Take a tour" });
  const dialog = page.locator("#guided-tour");
  const headings = ["Pin", "Explore", "My Hive", "Community Storage", "Personal Storage", "IPFS Desktop"];
  const targets = ["pin-tab", "explore-tab", "my-hive-tab", "storage-community-tab", "storage-personal-tab", "companion-indicator"];
  const initialHash = await page.evaluate(() => location.hash);
  let discoveryCalls = 0;
  await page.route("https://ipfs.io/ipns/*", (route) => {
    discoveryCalls++;
    return route.abort();
  });
  assert.equal(await dialog.isHidden(), true);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 650 });
    await trigger.click({ trial: true });
    const tab = page.locator("#storage-tab");
    const initialSize = await tab.boundingBox();
    await trigger.press("Enter");
    assert.equal(await dialog.getByRole("button", { name: "Back" }).isDisabled(), true);
    for (let index = 0; index < headings.length; index++) {
      const title = dialog.getByRole("heading", { name: headings[index], exact: true });
      assert.equal(await title.evaluate((element) => element === document.activeElement), true);
      assert.equal(await page.locator("[data-tour-highlight]").getAttribute("id"), targets[index]);
      if (index === 0) {
        await waitForText(page, "#tour-description", "Inspect a CID, check public availability or learn how to pin it on your own node.");
      }
      if (index === 3 || index === 4) {
        assert.equal(await page.locator("[data-tour-highlight]").getAttribute("aria-selected"), "true");
        assert.equal(await page.locator(index === 3 ? "#community-storage" : "#personal-storage").isVisible(), true);
      }
      assert.deepEqual(await tab.boundingBox(), initialSize);
      const box = await dialog.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 650);
      if (index === 1) {
        await dialog.getByRole("button", { name: "Back" }).press("Enter");
        await dialog.getByRole("heading", { name: "Pin", exact: true }).waitFor();
        await dialog.getByRole("button", { name: "Next" }).press("Enter");
      }
      await dialog.getByRole("button", { name: index === headings.length - 1 ? "Finish" : "Next" }).press("Enter");
    }
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
    await page.locator("[data-tour-highlight]").waitFor({ state: "detached" });
  }
  await trigger.click();
  await dialog.getByRole("button", { name: "Skip" }).click();
  await dialog.waitFor({ state: "hidden" });
  await trigger.click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => location.hash), initialHash);
  assert.equal(await page.locator("#pin-workspace").isVisible(), true);
  const settings = page.locator("#settings-button");
  assert.equal(await settings.getAttribute("aria-describedby"), "settings-tip");
  await settings.hover();
  assert.equal(await page.locator("#settings-tip").isVisible(), true);
  await page.mouse.move(0, 0);
  await page.locator(".app-header .brand").focus();
  await page.keyboard.press("Tab");
  assert.equal(await settings.evaluate((button) => button === document.activeElement), true);
  assert.equal(await page.locator("#settings-tip").isVisible(), true);
  assert.equal(discoveryCalls, 0);
  assert.deepEqual(mock.history, []);
});

test("Community local evidence counts each CID once, expires checks and keeps the two paired nodes separate", { timeout: 30_000 }, async (testContext) => {
  const pin = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";
  const alias = cidIdentity(pin);
  const calls = [];
  let nodeId = fixtureNode;
  let state = "pinned";
  const { page } = await fixture(testContext, { wallet: false, auditSnapshot: null, companion: async (route) => {
    const url = new URL(route.request().url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin, "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (json) => route.fulfill({ headers, json });
    if (url.pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION });
    if (url.pathname === "/pair") return reply({ token: "e".repeat(64) });
    if (url.pathname === "/node") return reply({ state: "kubo-connected", version: nodeId === fixtureNode ? "0.36.0" : "0.43.1", nodeId });
    assert.equal(route.request().method(), "GET");
    assert.equal(route.request().headers().authorization, `Bearer ${"e".repeat(64)}`);
    assert.equal(cidIdentity(url.searchParams.get("cid")), alias);
    calls.push(url.pathname);
    if (url.pathname === "/pin-status") return reply({ state, nodeId });
    assert.equal(url.pathname, "/cid-size");
    return reply(nodeId === fixtureNode ? { nodeId, size: { bytes: "20", blocks: "1" } } :
      { nodeId, state: "measurement-incomplete" });
  } });
  await page.clock.install();
  await openWorkspace(page, "Storage");
  const form = page.locator("#community-local-check");
  assert.equal(await form.isHidden(), true);
  const connect = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for community evidence");
    await page.locator("#pair-local-companion").click();
    await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
    await closeSettings(page);
    await form.waitFor();
  };
  const check = async (cid) => {
    await form.getByLabel("CID to check offline").fill(cid);
    await form.getByRole("button", { name: "Check local pin" }).click();
    await waitForText(page, "#community-local-message", "Last result");
  };
  await connect();
  assert.deepEqual(calls, []);
  await check(pin);
  await page.clock.fastForward(16_000);
  await check(alias);
  assert.equal(await page.locator("#community-local-pins").textContent(), "1");
  assert.equal(await page.locator("#community-local-size").textContent(), "20 bytes");
  assert.equal(await page.locator("#community-local-contributions").textContent(), "0");
  await waitForText(page, "#community-local-status", "1 distinct root");
  assert.equal(await page.locator("#community-local-time time").isVisible(), true);
  await page.clock.fastForward(61_000);
  await waitForText(page, "#community-local-pins", "—");
  assert.equal(await page.locator("#community-local-size").textContent(), "—");
  assert.equal(await page.locator("#community-local-time").isHidden(), true);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Disconnect IPFS Desktop" }).click();
  await closeSettings(page);
  nodeId = secondFixtureNode;
  await connect();
  await check(alias);
  assert.equal(await page.locator("#community-local-pins").textContent(), "1");
  assert.equal(await page.locator("#community-local-size").textContent(), "—");
  await waitForText(page, "#community-local-coverage", "0 of 1 recursive pins measured");
  state = "not-pinned";
  await page.clock.fastForward(16_000);
  await check(alias);
  assert.equal(await page.locator("#community-local-pins").textContent(), "0");
  assert.deepEqual(await page.locator(".community-storage-metrics dd").allTextContents(), Array(5).fill("—"));
  assert.deepEqual(calls, ["/pin-status", "/cid-size", "/pin-status", "/cid-size", "/pin-status", "/cid-size", "/pin-status"]);
});

test("the bundled Founding Hive checkpoint works without a gateway copy and a failed name check does not start the success cooldown", { timeout: 30_000 }, async (testContext) => {
  const { name, checkpoint } = FOUNDING_PUBLICATION_SOURCE;
  let checks = 0;
  const gatewayResponses = new Map([[`https://ipfs.io/ipns/${name}`, (route) => {
    checks++;
    const headers = { "access-control-allow-origin": "*", "access-control-expose-headers": "X-Ipfs-Roots, Retry-After",
      "x-ipfs-roots": checkpoint };
    if (checks === 1) return route.fulfill({ status: 403, headers });
    if (checks === 2) return route.fulfill({ status: 429, headers: { ...headers, "retry-after": "120" } });
    return route.fulfill({ status: 200, headers, body: "The reader already has these verified bytes." });
  }]]);
  gatewayResponses.set(`https://gateway.pinata.cloud/ipns/${name}`, route => route.fulfill({
    status: checks === 2 ? 429 : 403, headers: { "access-control-allow-origin": "*",
      "access-control-expose-headers": "Retry-After", "retry-after": "120" }
  }));
  const { page } = await fixture(testContext, { wallet: false, gatewayResponses, foundingSource: FOUNDING_PUBLICATION_SOURCE });
  await page.clock.setFixedTime(new Date("2026-12-04T00:00:00Z"));
  await openWorkspace(page, "Explore");
  await waitForText(page, "#founding-publication-status", "Latest publication unavailable.");
  assert.equal(await page.locator("#active-discovered-count").textContent(), "0");
  await page.getByLabel("Filter community requests").selectOption("verified");
  await waitForText(page, "#explore-empty-heading", "No active community requests");
  await page.clock.setFixedTime(new Date("2026-12-04T00:01:01Z"));
  await page.reload();
  await waitForText(page, "#founding-publication-status", "Try again after the gateway cooldown.");
  assert.equal(checks, 2);
  await page.reload();
  await waitForText(page, "#founding-publication-status", "Cooling down");
  assert.equal(checks, 2);
  await page.clock.setFixedTime(new Date("2026-12-04T00:03:02Z"));
  await page.getByRole("button", { name: "Check Founding Hive publications" }).click();
  await waitForText(page, "#founding-publication-status", "Founding Hive publication verified · version 1. No active Founding Hive requests.");
  assert.equal(checks, 3);
  await page.reload();
  await waitForText(page, "#founding-publication-status", "Founding Hive publication verified · version 1.");
  assert.equal(checks, 3);
  await verifyWorkspaceWidths(page);
});

test("leaving Explore cancels an automatic Founding Hive lookup and a late response cannot replace verified bytes", { timeout: 30_000 }, async (testContext) => {
  const publisher = Wallet.createRandom();
  const name = parseIpnsName(fixtureNode);
  const signing = { publisherAddress: publisher.address,
    sign: ({ domain, types, message }) => publisher.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message) };
  const first = await createFeed([await createEnvelope("Founding checkpoint request")], { ...signing, sequence: 1 });
  const checkpoint = await feedBlockCid(new TextEncoder().encode(first.text));
  const second = await createFeed([await createEnvelope("Late Founding candidate")],
    { ...signing, sequence: 2, previousSnapshotCid: checkpoint, previousFeedId: first.feed.feedId });
  const hinted = Promise.withResolvers();
  const release = Promise.withResolvers();
  testContext.after(release.resolve);
  let checks = 0;
  const target = `https://ipfs.io/ipns/${name}`;
  const gatewayResponses = new Map([[`https://ipfs.io/ipfs/${checkpoint}?format=raw`, first.text], [target, async (route) => {
    checks++;
    hinted.resolve();
    await release.promise;
    await route.fulfill({ body: second.text, headers: { "access-control-allow-origin": "*" } }).catch(() => {});
  }]]);
  const { page } = await fixture(testContext, { wallet: false, gatewayResponses,
    foundingSource: { name, wallet: publisher.address, checkpoint } });
  await openWorkspace(page, "Explore");
  await hinted.promise;
  const cancelled = page.waitForEvent("requestfailed", (request) => request.url() === target);
  await openPersonalStorage(page);
  await cancelled;
  release.resolve();
  await openWorkspace(page, "Explore");
  await waitForText(page, "#founding-publication-status", "Publication lookup cancelled.");
  await page.getByRole("heading", { name: "Founding checkpoint request" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Late Founding candidate" }).count(), 0);
  assert.equal(checks, 1);
});

test("Node Activity measures only while visible, preserves stale data, and keeps storage controls stable", { timeout: 35_000 }, async (testContext) => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  testContext.after(() => release.resolve());
  const calls = [];
  let mode = "zero";
  const { page, mock } = await fixture(testContext, { verified: true, clock: true, companion: async (route) => {
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin, "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST" };
    const reply = (json) => route.fulfill({ headers, json });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(route.request().url());
    if (url.pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, nodeActivity: "read-v1" });
    if (url.pathname === "/pair") return reply({ token: "e".repeat(64) });
    if (url.pathname === "/node") return reply({ state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode });
    assert.equal(url.pathname, "/node-activity");
    assert.equal(route.request().headers().authorization, `Bearer ${"e".repeat(64)}`);
    const repository = url.searchParams.get("repository");
    calls.push(repository);
    const state = mode;
    if (state === "hold") {
      started.resolve();
      await release.promise;
    }
    const bandwidth = state === "invalid" ? { totalIn: "-1" } : {
      totalIn: state === "zero" ? "0" : state === "reset" ? "3" : "3000",
      totalOut: state === "zero" ? "0" : state === "reset" ? "1" : "1000",
      rateIn: state === "zero" ? 0 : 22,
      rateOut: state === "zero" ? 0 : 500,
      sampledAt: await page.evaluate(() => Date.now())
    };
    return reply({ nodeId: fixtureNode, bandwidth, peers: state === "hold" ? 999 : state === "invalid" ? null : 0,
      repository: repository ? { bytes: "1000000000", limit: "4000000000", ...(repository === "full" ? { objects: "0" } : {}) } : null
    }).catch((error) => { if (state !== "hold") throw error; });
  } });
  await openPersonalStorage(page);
  const panel = page.locator("#node-activity");
  const summary = panel.locator(":scope > summary");
  const protection = page.locator("#resource-protection");
  assert.equal(await panel.getAttribute("open"), "");
  assert.equal(await protection.getAttribute("open"), "");
  await waitForText(page, "#node-activity-status", "Connect IPFS Desktop");
  assert.equal(await page.locator("#node-peers").textContent(), "—");
  await protection.getByText("Monitoring and alerts do not throttle network traffic.", { exact: false }).waitFor();
  await protection.locator(":scope > summary").press("Enter");
  assert.equal(await protection.getAttribute("open"), null);
  assert.deepEqual(calls, []);
  await panel.getByRole("button", { name: "IPFS Desktop settings" }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for node activity");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await closeSettings(page);
  await waitForText(page, "#node-repository-share", "25%");
  assert.deepEqual(calls, ["size"]);
  assert.equal(await page.locator("#node-peers").textContent(), "0");
  assert.equal(await page.locator("#node-rate-in").textContent(), "0 B/s");
  assert.equal(await page.locator("#node-total-in").textContent(), "0 bytes");
  assert.equal(await page.locator("#node-bandwidth-share").textContent(), "—");
  assert.equal(await page.locator("#node-objects").textContent(), "—");
  await verifyWorkspaceWidths(page);
  await page.setViewportSize({ width: 320, height: 850 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const count = panel.getByRole("button", { name: "Count stored objects" });
  await page.locator("#node-activity-status").waitFor({ state: "hidden" });
  await page.evaluate(() => document.fonts.ready);
  const figurePosition = () => panel.evaluate((element) => {
    const figure = element.querySelector("figure");
    const top = element.getBoundingClientRect().top;
    return { offset: figure.getBoundingClientRect().top - top,
      leading: [...element.children].slice(0, [...element.children].indexOf(figure))
        .map(node => [node.id || node.tagName, node.getBoundingClientRect().height]) };
  });
  const before = await figurePosition();
  mode = "traffic";
  await count.click();
  await waitForText(page, "#node-bandwidth-share", "75%");
  assert.equal(await page.locator("#node-total-in").textContent(), "3 kB");
  assert.equal(await page.locator("#node-objects").textContent(), "0");
  assert.equal(await page.locator("#node-rate-in").textContent(), "22 B/s");
  assert.deepEqual(await figurePosition(), before);
  mode = "reset";
  await page.clock.fastForward(15_500);
  await panel.getByRole("img", { name: /3 measured samples/ }).waitFor();
  assert.equal((await page.locator("#node-history-in").getAttribute("d")).match(/M/g).length, 2);
  mode = "invalid";
  await page.clock.fastForward(15_500);
  await waitForText(page, "#node-peers", "Stale");
  assert.equal(await page.locator("#node-peers").textContent(), "0Stale");
  mode = "hold";
  await page.clock.fastForward(15_500);
  await started.promise;
  await summary.press("Space");
  await count.waitFor({ state: "hidden" });
  const beforePause = calls.length;
  release.resolve();
  await page.clock.fastForward(30_500);
  assert.equal(calls.length, beforePause);
  mode = "traffic";
  await summary.press("Enter");
  await page.locator("#node-activity-status").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#node-peers").textContent(), "0");
  await page.evaluate(() => {
    // Keep both browser visibility signals consistent before advancing the
    // clock. A visible wallet RPC would otherwise time out inside the jump.
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const walletReads = mock.history.length;
  const beforeHidden = calls.length;
  await page.clock.fastForward(45_000);
  assert.equal(calls.length, beforeHidden);
  assert.equal(mock.history.length, walletReads);
  await page.evaluate(() => {
    delete document.hidden;
    delete document.visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => document.visibilityState === "visible");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(mock.history.length > walletReads);
  await page.locator("#node-activity-status").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#moop-status-badge").textContent(), "MOOP Verified");
  assert.ok(await panel.isVisible());
  const settings = page.getByRole("dialog", { name: "Settings" });
  await panel.getByRole("button", { name: "IPFS Desktop settings" }).click();
  await settings.getByRole("button", { name: "Disconnect IPFS Desktop" }).click();
  await closeSettings(page);
  await waitForText(page, "#node-activity-status", "Showing stale readings");
  await openWorkspace(page, "Pin");
  await openPersonalStorage(page);
  assert.equal(await panel.getAttribute("open"), "");
  assert.equal(await protection.getAttribute("open"), "");
});

test("bandwidth settings and advisories stay free while history requires a verified wallet", { timeout: 30_000 }, async (testContext) => {
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  testContext.after(() => release.resolve());
  let settings = { enabled: false, budgetEnabled: true, budgetBytes: "5", billingDay: 1, alerts: true };
  let level = 75;
  let reads = 0;
  const from = Date.UTC(2026, 10, 1);
  const span = { from, to: from + 60_000, covered: 60_000, incoming: "500000000", outgoing: "250000000" };
  const { page } = await fixture(testContext, { connected: true, clock: true, companion: async (route) => {
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin, "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST" };
    const reply = (json) => route.fulfill({ headers, json });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(route.request().url());
    if (url.pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, bandwidthAccounting: "local-v1" });
    if (url.pathname === "/pair") return reply({ token: "e".repeat(64) });
    if (url.pathname === "/node") return reply({ state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode });
    assert.equal(route.request().headers().authorization, `Bearer ${"e".repeat(64)}`);
    if (url.pathname === "/bandwidth-settings") {
      const input = route.request().postDataJSON();
      settings = { enabled: input.enabled === "true", budgetEnabled: input.budgetEnabled === "true",
        budgetBytes: input.budgetBytes || null, billingDay: Number(input.billingDay), alerts: input.alerts === "true" };
    } else {
      assert.equal(url.pathname, "/bandwidth-accounting");
      reads++;
    }
    const range = url.searchParams.get("range");
    if (range === "24h") { held.resolve(); await release.promise; }
    const summary = { ...span, to: from + 120_000, outgoing: level === 90 ? "400000000" : span.outgoing,
      combined: level === 90 ? "900000000" : "750000000", coverage: "partial" };
    return reply({ settings, nodeId: fixtureNode, startedAt: from, sampledAt: summary.to, state: settings.enabled ? "measured" : "paused",
      events: [{ at: from, code: "accounting-counter-reset" }],
      daily: summary, billing: { ...summary, endsAt: Date.UTC(2026, 11, 1), threshold: settings.budgetEnabled ? level : null },
      history: { ...summary, combined: range === "24h" ? "999000000" : summary.combined, points: [span] }
    }).catch((error) => { if (range !== "24h") throw error; });
  } });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("test-only bandwidth accounting phrase");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await closeSettings(page);
  await openPersonalStorage(page);
  const dashboard = page.locator("#node-activity");
  const protection = page.locator("#resource-protection");
  const ready = async () => {
    assert.equal(await dashboard.getAttribute("open"), "");
    assert.equal(await protection.getAttribute("open"), "");
    await page.locator("#bandwidth-settings").waitFor();
  };
  await ready();
  assert.ok(await page.locator("#storage-dashboard").isHidden());
  const input = page.getByLabel("Monthly data allowance (GB)", { exact: true });
  const save = page.getByRole("button", { name: "Save bandwidth settings" });
  assert.equal(await input.getAttribute("type"), "text");
  assert.equal(await input.getAttribute("inputmode"), "decimal");
  assert.equal(await input.inputValue(), "0.000000005");
  await input.press("ArrowUp");
  assert.equal(await input.inputValue(), "0.000000005");
  await waitForText(page, "#bandwidth-saved-amount", "Saved data allowance is 5 bytes");
  for (const invalid of ["", "-5", "5e-9", "5 GB", "1000001", "0.0000000001"]) {
    await input.fill(invalid);
    await save.click();
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(settings.budgetBytes, "5");
  }
  await input.fill("5");
  await page.getByLabel("Monthly reset day", { exact: true }).selectOption("31");
  await save.click();
  await waitForText(page, "#bandwidth-budget-share", "15%");
  await waitForText(page, "#bandwidth-budget-remaining", "Data allowance remaining · 4.25 GB");
  assert.equal(await page.locator("#bandwidth-projection").isHidden(), true);
  assert.equal(settings.budgetBytes, "5000000000");
  assert.equal(settings.billingDay, 31);
  assert.equal(await protection.locator("#bandwidth-advisory").isHidden(), true);
  await page.reload();
  await openPersonalStorage(page);
  await ready();
  assert.equal(await input.inputValue(), "5");
  assert.equal(await page.getByLabel("Monthly reset day", { exact: true }).inputValue(), "31");
  await page.getByLabel("Count traffic while the local service runs").check();
  await page.getByLabel("Monitor a monthly data allowance").check();
  await input.fill("1");
  await save.click();
  await waitForText(page, "#bandwidth-budget-share", "75%");
  assert.equal(settings.budgetBytes, "1000000000");
  await verifyMoop(page);
  const range = page.getByLabel("Bandwidth history", { exact: true });
  await range.selectOption("24h");
  await held.promise;
  await range.selectOption("7d");
  await waitForText(page, "#accounting-combined", "750 MB");
  release.resolve();
  assert.equal(await page.locator("#accounting-combined").textContent(), "750 MB");
  assert.ok(await page.locator("#accounting-plot-in").getAttribute("d"));
  await verifyWorkspaceWidths(page);
  await page.reload();
  await openPersonalStorage(page);
  await ready();
  await waitForText(page, "#bandwidth-advisory", "75% of your data allowance");
  assert.equal(await page.locator("#bandwidth-alert-status").textContent(), "");
  level = 90;
  await verifyMoop(page);
  await range.selectOption("5m");
  await waitForText(page, "#bandwidth-advisory", "90% of your data allowance");
  assert.match(await page.locator("#bandwidth-alert-status").textContent(), /90%/);
  await page.getByLabel("Monitor a monthly data allowance").uncheck();
  await save.click();
  await page.locator("#bandwidth-budget-card").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#accounting-combined").textContent(), "900 MB");
  await range.selectOption("live");
  await protection.locator(":scope > summary").press("Enter");
  const protectionClosed = reads;
  await page.clock.fastForward(31_000);
  assert.equal(reads, protectionClosed);
  assert.equal(await protection.getAttribute("open"), null);
  await range.selectOption("5m");
  await waitForText(page, "#accounting-combined", "900 MB");
  assert.equal(await protection.getAttribute("open"), null);
  await page.locator("#node-activity > summary").press("Enter");
  const closedReads = reads;
  await page.clock.fastForward(31_000);
  assert.equal(reads, closedReads);
});

test("Help guides are wallet-free and contextual topics restore keyboard focus", { timeout: 30_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "unavailable");
  await openPersonalStorage(page);
  const trigger = page.getByRole("button", { name: "About contribution plans" });
  await trigger.press("Enter");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.waitFor();
  const guides = settings.locator("#help-guides");
  assert.equal(await guides.getAttribute("open"), "");
  assert.equal(await guides.locator(".help-topic").count(), 8);
  const storage = guides.locator("#guide-storage > summary");
  assert.equal(await storage.evaluate((element) => element === document.activeElement), true);
  await waitForText(page, "#guide-storage", "The target applies no hard filesystem quota.");
  await storage.press("Space");
  assert.equal(await guides.locator("#guide-storage").getAttribute("open"), null);
  await guides.locator("#guide-configure > summary").press("Enter");
  await waitForText(page, "#guide-configure", "Peer counts can exceed those thresholds.");
  const metered = guides.locator("#guide-metered > summary");
  await metered.press("Enter");
  await guides.getByRole("button", { name: "How to pause IPFS safely" }).click();
  const pause = guides.locator("#guide-pause > summary");
  assert.equal(await pause.evaluate((element) => element === document.activeElement), true);
  assert.equal(await guides.locator("#guide-metered").getAttribute("open"), null);
  await waitForText(page, "#guide-pause", "Let ongoing writes finish first.");
  assert.doesNotMatch(await guides.locator("#guide-pause").innerText(), /curl\.exe|127\.0\.0\.1/);
  await verifyWorkspaceWidths(page);
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 670 });
  await pause.scrollIntoViewIfNeeded();
  assert.equal(await settings.getByRole("button", { name: "Close settings" }).evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight;
  }), true);
  await page.setViewportSize(originalViewport);
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
  assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  assert.equal(await guides.locator(".help-topic[open]").count(), 0);
  await guides.locator("#guide-troubleshoot > summary").press("Enter");
  await guides.getByRole("button", { name: "Open Diagnostics" }).click();
  await settings.locator("#diagnostics[open]").waitFor();
  await settings.getByRole("button", { name: "Close settings" }).click();
  assert.equal(await page.getByRole("tablist", { name: "Main navigation" }).getByRole("tab").count(), 4);
});

test("a paired offline node leaves coverage unknown and hides estimates until measured, then keeps stale history", { timeout: 35_000 }, async (testContext) => {
  let online = false;
  let returns = false;
  const from = Date.UTC(2026, 11, 1);
  const day = 86_400_000;
  const now = from + 10 * day;
  const settings = { enabled: true, budgetEnabled: true, budgetBytes: "5000000000", billingDay: 1, alerts: true };
  const { page } = await fixture(testContext, { wallet: false, companion: async (route) => {
    const request = route.request();
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (json, status = 200) => route.fulfill({ headers, status, json });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { pathname } = new URL(request.url());
    if (pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, bandwidthAccounting: "local-v1" });
    if (pathname === "/pair") return reply({ token: "e".repeat(64) });
    assert.equal(request.headers().authorization, `Bearer ${"e".repeat(64)}`);
    if (pathname === "/node") return reply(online ? { state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode } :
      { state: "kubo-unavailable" });
    assert.equal(pathname, "/bandwidth-accounting");
    const measured = returns ? { incoming: "500000000", outgoing: "460000000", combined: "960000000", covered: 9.6 * day, coverage: "partial" } :
      { incoming: null, outgoing: null, combined: null, covered: 0, coverage: "unknown" };
    const period = { from, to: now, ...measured };
    return reply({ settings, nodeId: returns ? fixtureNode : null, sampledAt: returns ? now : null,
      state: returns ? "measured" : "unavailable",
      issue: returns ? null : "accounting-unavailable",
      events: returns ? [] : [{ code: "accounting-unavailable", at: now }],
      billing: { ...period, endsAt: from + 31 * day }, history: { ...period, points: [] } });
  } });
  await page.clock.install({ time: now });
  await page.locator("#companion-indicator").click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("fixture stream accounting pairing");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "unavailable");
  await closeSettings(page);
  await openPersonalStorage(page);
  await waitForText(page, "#bandwidth-account-status", "Bandwidth accounting is unavailable");
  assert.equal(await page.locator("#bandwidth-billing").textContent(), "—");
  assert.equal(await page.locator("#bandwidth-projection").isHidden(), true);
  online = true;
  returns = true;
  await page.locator("#companion-indicator").click();
  await page.locator("#check-companion-connection").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await closeSettings(page);
  await page.reload();
  await openPersonalStorage(page);
  await waitForText(page, "#bandwidth-projection", "Estimated data usage · 100 MB per day and 3.1 GB this tracking period");
  await waitForText(page, "#bandwidth-budget-pace", "Suggested rate based on recorded traffic");
  assert.equal(await page.locator("#bandwidth-budget-share").textContent(), "19%");
  await waitForText(page, "#bandwidth-billing-coverage", "96% measured");
  online = false;
  await page.clock.fastForward(31_000);
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "unavailable");
  await waitForText(page, "#bandwidth-account-status", "Showing stale accounting readings.");
  assert.equal(await page.locator("#bandwidth-billing").textContent(), "960 MB");
  assert.equal(await page.getByLabel("Monthly data allowance (GB)", { exact: true }).inputValue(), "5");
  assert.equal(await page.locator("#bandwidth-projection").isHidden(), true);
});

test("the static Content Security Policy blocks inline scripts", { timeout: 15_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const result = await page.evaluate(() => new Promise((resolve) => {
    const report = (directive) => resolve({ directive, marker: document.body.dataset.inlineFixture });
    const timer = setTimeout(() => report(null), 3_000);
    document.addEventListener("securitypolicyviolation", (event) => {
      if (event.blockedURI !== "inline" || event.effectiveDirective !== "script-src-elem") return;
      clearTimeout(timer);
      report(event.effectiveDirective);
    }, { once: true });
    const script = document.createElement("script");
    script.textContent = "document.body.dataset.inlineFixture = 'ran';";
    document.head.append(script);
    script.remove();
  }));
  assert.deepEqual(result, { directive: "script-src-elem", marker: undefined });
  assert.equal(await page.getByRole("button", { name: "Settings", exact: true }).isVisible(), true);
});

test("closing the wallet signature keeps a single session action and never logs in on return", async t => {
  for (const connected of [false, true]) {
    const width = connected ? 375 : 1280;
    const { page, mock } = await fixture(t, { connected, contextOptions: { viewport: { width, height: 740 } } });
    const header = page.locator("#connect-wallet-button");
    const menu = page.locator("#wallet-dropdown");
    const connection = page.locator("#wallet-connection-status");
    const actions = menu.locator("#verify-access:visible, #settings-wallet-button:visible");
    const assertAction = async label => assert.deepEqual(await actions.allInnerTexts(), [label]);
    const expected = connected ? "Account detected" : "Not connected";
    await page.locator("#cid-input").fill(cid);
    await header.click();
    await waitForText(page, "#moop-status-badge", connected ? "Ready to verify" : "Not connected");
    await assertAction("Connect");
    assert.equal(await connection.innerText(), expected);
    assert.equal(mock.proofs, 0);
    const release = Promise.withResolvers();
    t.after(release.resolve);
    mock.waitForProof = release.promise;
    mock.proofStarted = Promise.withResolvers();
    mock.proofError = 4001;
    await actions.click();
    await mock.proofStarted.promise;
    await assertAction("Cancel and disconnect");
    assert.equal(await connection.innerText(), "Verifying…");
    release.resolve();
    await waitForText(page, "#moop-status-badge", "Verification declined");
    await assertAction("Connect");
    await page.evaluate(() => {
      window.mockWalletEvent("connect");
      window.dispatchEvent(new Event("focus"));
    });
    await page.waitForFunction(() => !document.querySelector("#verify-access").disabled);
    assert.equal(await connection.innerText(), expected);
    assert.equal(await connection.getAttribute("data-tone"), "neutral");
    assert.match(await menu.innerText(), /Signature declined/);
    assert.equal(await header.getAttribute("title"), connected ? firstAccount.address : null);
    assert.ok(await page.locator("#storage-dashboard").isHidden());
    assert.equal(mock.proofs, 1);
    assert.equal(await page.locator("#cid-input").inputValue(), cid);
    await assertAction("Connect");
    mock.proofError = null;
    await actions.click();
    await waitForText(page, "#moop-status-badge", "MOOP Verified");
    await assertAction("Disconnect wallet");
    assert.equal(await connection.innerText(), "Connected");
    assert.equal(mock.history.filter(method => method === "eth_requestAccounts").length, Number(!connected));
    assert.equal(mock.proofs, 2);
    await actions.click();
    await assertAction("Connect");
    assert.equal(await connection.innerText(), "Not connected");
  }
});

test("a detected account can be disconnected without signing", async t => {
  const { page, mock } = await fixture(t, { connected: true });
  await page.locator("#connect-wallet-button").click();
  await waitForText(page, "#moop-status-badge", "Ready to verify");
  const select = page.locator("#wallet-provider-select");
  await select.press("End");
  await waitForText(page, "#wallet-connection-status", "Not connected");
  await page.reload();
  await page.locator("#connect-wallet-button").click();
  await waitForText(page, "#wallet-connection-status", "Not connected");
  assert.ok(await page.locator("#settings-wallet-button").isHidden());
  assert.equal(mock.proofs, 0);
  assert.ok(!mock.history.includes("eth_requestAccounts"));
});

test("MOOP Access checks a connected balance before signing and expires after eight hours without reconnecting", async t => {
  const { page, mock } = await fixture(t, { connected: true, clock: true });
  const guide = page.locator(".viewer-guide");
  const action = guide.getByRole("button", { name: "Connect", exact: true });
  const header = page.locator("#connect-wallet-button");
  await page.locator("#cid-input").fill(cid);
  await header.click();
  await waitForText(page, "#moop-status-badge", "Ready to verify");
  await page.keyboard.press("Escape");
  await openPersonalStorage(page);
  await openWorkspace(page, "Pin");
  assert.equal(mock.proofs, 0);
  mock.balance = unit - 1n;
  await action.click();
  await waitForText(page, ".viewer-guide", "Insufficient balance");
  assert.equal(mock.proofs, 0);
  mock.balance = unit;
  mock.failBalance = true;
  await action.click();
  await waitForText(page, ".viewer-guide", "balance could not be verified");
  assert.equal(mock.proofs, 0);
  mock.failBalance = false;
  await page.clock.fastForward(15_001);
  mock.proofError = 4001;
  await action.click();
  await waitForText(page, ".viewer-guide", "Signature declined");
  assert.equal(mock.proofs, 1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await action.waitFor();
  assert.match(await guide.innerText(), /Signature declined/);
  mock.proofError = null;
  await action.click();
  await waitForText(page, ".viewer-guide", "Preview text and JSON");
  await page.clock.fastForward(300_001);
  await openPersonalStorage(page);
  assert.ok(await page.locator("#storage-dashboard").isVisible());
  await openWorkspace(page, "Pin");
  assert.equal(mock.proofs, 2);
  await page.clock.fastForward(28_500_000);
  await waitForText(page, ".viewer-guide", "Verification expired");
  assert.equal(await header.getAttribute("title"), firstAccount.address);
  await action.click();
  await waitForText(page, ".viewer-guide", "Preview text and JSON");
  assert.equal(mock.proofs, 3);
  assert.ok(!mock.history.includes("eth_requestAccounts"));
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
});

test("MOOP Access coalesces prompts across sections and discards an interrupted signature", async t => {
  const { page, mock } = await fixture(t);
  const release = Promise.withResolvers();
  t.after(release.resolve);
  mock.waitForProof = release.promise;
  mock.proofStarted = Promise.withResolvers();
  await page.locator("#cid-input").fill(cid);
  await page.locator(".viewer-guide button").dblclick();
  await mock.proofStarted.promise;
  await openPersonalStorage(page);
  assert.ok(await page.locator("#personal-access button").isDisabled());
  await page.locator("#connect-wallet-button").click();
  assert.ok(await page.locator("#verify-access").isDisabled());
  await page.locator("#settings-wallet-button").click();
  release.resolve();
  await waitForText(page, "#wallet-connection-status", "Not connected");
  assert.ok(await page.locator("#storage-dashboard").isHidden());
  assert.equal(mock.proofs, 1);
  assert.equal(mock.history.filter(method => method === "eth_requestAccounts").length, 1);
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
});

test("wallet prompt deadlines remain five minutes for connection and website signing", async t => {
  for (const connected of [false, true]) {
    const { page, mock } = await fixture(t, { connected, clock: true });
    const release = Promise.withResolvers();
    t.after(release.resolve);
    if (connected) mock.waitForProof = release.promise;
    else mock.waitForConnection = release.promise;
    await page.locator("#connect-wallet-button").click();
    await page.locator("#verify-access").click();
    await waitForText(page, "#moop-verification-message", connected ? "Approve the ownership" : "Approve the account");
    await page.clock.fastForward(299_000);
    assert.ok(await page.locator("#verify-access").isDisabled());
    await page.clock.fastForward(1_000);
    await waitForText(page, "#moop-status-badge", connected ? "Signature failed" : "Connection failed");
    release.resolve();
    assert.ok(await page.locator("#storage-dashboard").isHidden());
    assert.equal(mock.proofs, Number(connected));
  }
});

test("direct master preview shows the centered Content Viewer and shares the header wallet", async t => {
  for (const width of [390, 1366]) {
    const { page, mock } = await fixture(t, { contextOptions: { viewport: { width, height: 844 } } });
    assert.equal(await page.locator("html").getAttribute("data-local-pin-interface"), "terminal");
    const guide = page.locator("#pin-preview-empty.viewer-guide");
    const action = guide.locator("button");
    const header = page.locator("#connect-wallet-button");
    const wallet = page.locator("#settings-wallet-button");
    await waitForText(page, "#pin-viewer-heading", "Content not retrieved");
    assert.equal(await guide.locator("h3").innerText(), "Connect wallet if needed");
    assert.equal(await action.innerText(), "Connect");
    await page.locator("#cid-input").fill(cid);
    assert.equal(await guide.evaluate(el => getComputedStyle(el).alignItems), "center");
    const button = await action.boundingBox(), panel = await guide.boundingBox();
    assert.ok(button.height >= 44 && Math.abs(button.x + button.width / 2 - panel.x - panel.width / 2) < 1);
    assert.ok((await page.locator("#inspect-offline-cid").boundingBox()).y >= panel.y + panel.height);
    if (width === 1366) {
      await header.click();
      assert.equal(mock.proofs, 0);
      assert.ok(await wallet.isHidden());
      await page.locator("#verify-access").click();
      await waitForText(page, "#moop-status-badge", "MOOP Verified");
      await page.keyboard.press("Escape");
    } else await action.press("Enter");
    await waitForText(page, "#pin-preview-empty h3", "Preview text and JSON");
    assert.ok(await action.isHidden());
    if (width === 390) await page.locator("#inspect-offline-cid:focus").waitFor();
    assert.equal(await wallet.textContent(), "Disconnect wallet");
    assert.equal(await page.locator("#cid-input").inputValue(), cid);
    await page.locator("#wallet-dropdown").waitFor({state:"hidden"});
    await openPersonalStorage(page);
    assert.ok(await page.locator("#storage-dashboard").isVisible());
    await openWorkspace(page, "Pin");
    await page.locator("#request-preservation").click();
    await waitForText(page, "#request-wallet-status", "MOOP Verified");
    assert.ok(await page.locator("#request-wallet-action").isHidden());
    assert.equal(mock.proofs, 1);
    await header.click();
    await wallet.click();
    await waitForText(page, "#request-wallet-status", "Connect an Ethereum wallet");
    assert.equal(await guide.locator("h3").textContent(), "Connect wallet if needed");
    assert.equal(mock.history.filter(method => method === "eth_requestAccounts").length, 1);
    assert.equal(mock.signatures, 0);
  }
});

test("content viewer keeps local JSON inert and shares fresh inventory observations across cards", { timeout: 30_000 }, async (testContext) => {
  const json = JSON.stringify({ example: '<script>window.previewExecuted = true</script>',
    markup: '<a href="#sample" download>Sample</a><form></form><svg></svg>' });
  let previewReads = 0;
  let intentChecks = 0;
  let currentNode = fixtureNode;
  const { page } = await fixture(testContext, { verified: true, clock: true, companion: (route) => {
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin, "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(route.request().url());
    if (url.pathname === "/health") return route.fulfill({ headers, json: {
      service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, pinInventory: "explicit", localRead: "offline-v1"
    } });
    if (url.pathname === "/pair") return route.fulfill({ headers, json: { token: "d".repeat(64) } });
    if (url.pathname === "/node") return route.fulfill({ headers, json: { state: "kubo-connected", version: "0.36.0", nodeId: currentNode } });
    assert.equal(route.request().headers().authorization, `Bearer ${"d".repeat(64)}`);
    if (url.pathname === "/pin-intent") {
      intentChecks++;
      return route.fulfill({ headers, json: { state: "pinned", nodeId: fixtureNode, cid } });
    }
    if (url.pathname === "/cid-size") return route.fulfill({ headers, json: {
      nodeId: fixtureNode, size: { bytes: "62", blocks: "1" }
    } });
    if (url.pathname === "/recursive-pins") return route.fulfill({ headers, json: {
      nodeId: fixtureNode, pins: [{ cid, type: "recursive" }], revision: "fresh-fixture", total: 1, nextOffset: null
    } });
    assert.equal(url.pathname, "/content-preview");
    assert.equal(route.request().method(), "GET");
    assert.equal(url.searchParams.get("cid"), cid);
    previewReads++;
    return route.fulfill({ headers, body: json, contentType: "application/octet-stream" });
  } });
  const browserSideEffects = [];
  page.on("download", () => browserSideEffects.push("download"));
  page.on("popup", () => browserSideEffects.push("popup"));
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for content preview");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-connection", "IPFS Desktop connected");
  await closeSettings(page);
  await page.setViewportSize({ width: 320, height: 850 });
  const section = page.getByRole("region", { name: "Content Viewer", exact: true });
  const preview = page.getByRole("button", { name: "Preview content", exact: true });
  const input = page.locator("#cid-input");
  const actions = page.locator("#pin-entry-actions");
  const formButtons = actions.getByRole("button");
  const buttonPositions = async () => Promise.all((await formButtons.all()).map((button) => button.boundingBox()));
  await section.getByText("Preview text and JSON", { exact: true }).waitFor();
  assert.equal(await section.locator("details").getAttribute("open"), "");
  assert.equal(await preview.isDisabled(), true);
  assert.ok((await input.boundingBox()).y < (await preview.boundingBox()).y);
  assert.ok((await preview.boundingBox()).y < (await section.boundingBox()).y);
  assert.ok((await actions.boundingBox()).y >= (await section.boundingBox()).y + (await section.boundingBox()).height);
  const beforeCid = await buttonPositions();
  await input.fill(`ipfs://${cid}`);
  assert.equal(await preview.isEnabled(), true);
  assert.equal(await section.getByText("Preview text and JSON", { exact: true }).isVisible(), true);
  assert.equal(previewReads, 0);
  assert.deepEqual(await buttonPositions(), beforeCid);
  await section.locator("summary").click();
  assert.equal(await section.locator("details").getAttribute("open"), null);
  await preview.press("Enter");
  const viewer = section.getByRole("region", { name: "Content preview", exact: true });
  await viewer.getByText("JSON", { exact: true }).waitFor();
  assert.equal(previewReads, 1);
  assert.equal(await section.locator("details").getAttribute("open"), "");
  assert.equal(await viewer.locator("pre").textContent(), json);
  assert.equal(await viewer.locator("pre *").count(), 0);
  assert.deepEqual(browserSideEffects, []);
  assert.equal(await page.evaluate(() => window.previewExecuted), undefined);
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await viewer.getByText("Local pin status unverified.").waitFor();
  assert.equal(await viewer.getByText("Content CID", { exact: true }).count(), 0);
  await viewer.getByRole("button", { name: "Copy text", exact: true }).click();
  await waitForCopyConfirmation(page, "Content copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), json);
  await viewer.getByRole("button", { name: "Copy Content CID" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), cid);
  assert.equal(await viewer.getByRole("link", { name: "View Content" }).getAttribute("rel"), "noopener noreferrer");
  const pin = page.locator("#pin-to-device");
  await pin.scrollIntoViewIfNeeded();
  const scrollPosition = () => page.locator("#main-content").evaluate((node) => node.scrollTop);
  const beforePin = await scrollPosition();
  const pinDimensions = () => pin.evaluate((button) => ({ width: button.offsetWidth, height: button.offsetHeight }));
  const normalDimensions = await pinDimensions();
  await pin.click();
  await page.getByRole("button", { name: "Already pinned", exact: true }).waitFor();
  assert.deepEqual(await pinDimensions(), normalDimensions);
  await waitForText(page, "#pin-action-announcement", "Already pinned on this device.");
  await viewer.getByText(/Pinned on this device/).waitFor();
  assert.equal(await input.inputValue(), cid);
  assert.equal(await viewer.locator("pre").textContent(), json);
  assert.equal(previewReads, 1);
  assert.equal(intentChecks, 1);
  assert.ok(Math.abs(await scrollPosition() - beforePin) <= 1);
  assert.equal(await page.locator("#submit-local-pin").isVisible(), false);
  await page.clock.fastForward(2_100);
  await page.getByRole("button", { name: "Pin to My Device", exact: true }).waitFor();
  assert.deepEqual(await pinDimensions(), normalDimensions);
  await page.getByRole("button", { name: "Dismiss pin result" }).click();
  assert.equal(await page.locator("#local-pin-result").isHidden(), true);
  await viewer.getByText(/Pinned on this device/).waitFor();
  assert.equal(await input.inputValue(), cid);
  await verifyWorkspaceWidths(page);
  await viewer.locator("pre").press("Escape");
  await viewer.waitFor({ state: "hidden" });
  assert.equal(await page.locator("#preview-entered-cid").evaluate((node) => node === document.activeElement), true);
  await openWorkspace(page, "My Hive");
  await waitForText(page, "#existing-pins-message", "1 direct and recursive pins");
  const envelope = await createEnvelope("Request for inventoried content");
  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(JSON.stringify(envelope));
  await page.getByRole("button", { name: "Verify and import", exact: true }).click();
  await waitForText(page, "#request-import-message", "Signature verified");
  await openMyRequests(page);
  const panel = await openCardDetails(page.locator("#cid-list .content-card"));
  await waitForText(page, "#cid-list .local-pin-evidence", "Pinned on this device");
  await panel.getByRole("button", { name: "Preview content", exact: true }).click();
  await panel.getByRole("region", { name: "Content Viewer" }).getByText(/Pinned on this device/).waitFor();
  await panel.getByRole("button", { name: "Collapse Content Viewer" }).click();
  assert.equal(await panel.isVisible(), true);
  await page.clock.fastForward(60_001);
  await panel.getByText("Local preservation not checked", { exact: true }).waitFor();
  await openWorkspace(page, "Pin");
  assert.equal(await input.inputValue(), "");
  assert.equal(await section.locator("details").getAttribute("open"), "");
  await input.fill(cid);
  await preview.click();
  await viewer.getByText("JSON", { exact: true }).waitFor();
  await pin.click();
  await page.getByRole("heading", { name: "Already pinned" }).waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#companion-connection .peer-details summary").click();
  currentNode = secondFixtureNode;
  await page.locator("#check-companion-connection").click();
  await waitForText(page, "#local-node-peer-id", secondFixtureNode);
  await closeSettings(page);
  await viewer.waitFor({ state: "detached" });
  assert.equal(await page.getByRole("heading", { name: "Already pinned" }).count(), 0);
  assert.equal(await input.inputValue(), cid);
});

test("a balance loss on return closes private readings without closing safety controls", async t => {
  const { page, mock } = await fixture(t, { verified: true });
  await openPersonalStorage(page);
  assert.ok(await page.locator("#storage-dashboard").isVisible());
  mock.balance = unit - 1n;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.locator("#storage-dashboard").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#moop-status-badge").textContent(), "Insufficient balance");
  assert.ok(await page.locator("#resource-protection").isVisible());
  await page.getByLabel("Planned contribution storage").selectOption("500");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  assert.equal(mock.proofs, 1);
});

for (const change of ["expiration", "balance loss", "account switch"]) {
  test("personal pin confirmation blocks " + change, { timeout: 20000 }, async t => {
    let writes = 0;
    const { page, mock } = await fixture(t, { verified: true, clock: true, companion(route) {
      const request = route.request();
      const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
        "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const reply = json => route.fulfill({ json, headers });
      switch (new URL(request.url()).pathname) {
        case "/health": return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION });
        case "/pair": return reply({ token: "e".repeat(64) });
        case "/node": return reply({ state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode });
        case "/cid-size": return reply({ size: { bytes: "20", blocks: "1" }, nodeId: fixtureNode });
        case "/pin-intent": return reply({ cid, confirmation: "b".repeat(64), state: "not-pinned", nodeId: fixtureNode });
        case "/pin": writes++; return route.abort();
        default: assert.fail("Unexpected companion call");
      }
    } });
    await page.locator("#settings-button").click();
    await page.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for session boundary");
    await page.locator("#pair-local-companion").click();
    await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
    await closeSettings(page);
    await page.locator("#cid-input").fill(cid);
    await page.locator("#pin-to-device").click();
    const confirm = page.locator("#submit-local-pin");
    await confirm.waitFor();
    if (change === "expiration") await page.clock.fastForward(28_800_000);
    if (change === "balance loss") mock.balance = unit - 1n;
    if (change === "account switch") mock.account = secondAccount;
    if (change !== "expiration") await confirm.click();
    await confirm.waitFor({ state: "hidden" });
    // A stale event cannot reuse the old intent.
    await confirm.dispatchEvent("click");
    await page.locator("#local-pin-result").waitFor();
    assert.ok(await page.locator("#storage-dashboard").isHidden());
    assert.equal(writes, 0);
    assert.equal(mock.proofs, 1);
  });
}

test("leaving Pin drops a stale read and lets an approved pin finish in the background", { timeout: 30_000 }, async (testContext) => {
  const readStarted = Promise.withResolvers();
  const releaseRead = Promise.withResolvers();
  const writeStarted = Promise.withResolvers();
  const releaseWrite = Promise.withResolvers();
  testContext.after(releaseRead.resolve);
  testContext.after(releaseWrite.resolve);
  const confirmation = "b".repeat(64);
  let reads = 0;
  let writes = 0;
  const { page } = await fixture(testContext, { verified: true, companion: async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (json) => route.fulfill({ json, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION });
    if (pathname === "/pair") return reply({ token: "e".repeat(64) });
    if (pathname === "/node") return reply({ state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode });
    if (pathname === "/pin-status") return reply({ state: "pinning", nodeId: fixtureNode });
    if (pathname === "/cid-size") return reply({ size: { bytes: "20", blocks: "1" }, nodeId: fixtureNode });
    if (pathname === "/pin-intent") {
      if (++reads === 1) {
        readStarted.resolve();
        await releaseRead.promise;
        return reply({ cid, state: "pinned", nodeId: fixtureNode }).catch(() => {});
      }
      return reply({ cid, confirmation, state: "not-pinned", nodeId: fixtureNode });
    }
    assert.equal(pathname, "/pin");
    assert.deepEqual(request.postDataJSON(), { cid, confirmation });
    writes++;
    writeStarted.resolve();
    await releaseWrite.promise;
    return reply({ state: "pinned", performed: true, nodeId: fixtureNode });
  } });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for pin navigation");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await closeSettings(page);
  const input = page.locator("#cid-input");
  const pin = page.locator("#pin-to-device");
  await input.fill(cid);
  await pin.click();
  await readStarted.promise;
  await openWorkspace(page, "Explore");
  releaseRead.resolve();
  await openWorkspace(page, "Pin");
  assert.equal(await input.inputValue(), "");
  assert.equal(await page.locator("#local-pin-panel").isHidden(), true);
  assert.equal(await pin.getAttribute("data-pin-feedback"), null);
  assert.equal(writes, 0);
  await input.fill(cid);
  await pin.click();
  await page.getByRole("button", { name: "Confirm pin", exact: true }).click();
  await writeStarted.promise;
  await openPersonalStorage(page);
  releaseWrite.resolve();
  await waitForText(page, "#frame-contributions", "1 confirmed");
  await page.locator("#toast-stack .toast-success").getByText("Successfully pinned on this device.", { exact: false }).waitFor();
  await openWorkspace(page, "Pin");
  assert.equal(await input.inputValue(), "");
  assert.equal(await page.locator("#local-pin-panel").isHidden(), true);
  assert.equal(await pin.getAttribute("data-pin-feedback"), null);
  assert.deepEqual([reads, writes], [2, 1]);
});

test("About and Help explain MOOP eligibility and advisory data allowances without paid-access terminology", { timeout: 25_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  await page.getByRole("button", { name: "About", exact: true }).click();
  const about = page.locator('[data-settings-section="about"]');
  await about.getByText(/PinHive charges no recurring fees or request fees/).waitFor();
  await about.getByText(/Founding Hive verifies eligibility independently/).waitFor();
  await about.getByText(/Browsing and volunteering are wallet-free/).waitFor();
  await about.getByText(/internet, electricity and equipment expenses/).waitFor();
  await closeSettings(page);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByText("Managing your bandwidth", { exact: true }).click();
  const bandwidth = page.locator("#guide-bandwidth");
  await bandwidth.getByText(/allowance is a personal tracking preference/).waitFor();
  assert.doesNotMatch(await bandwidth.textContent(), /billing|subscription|budget/i);
  await openPersonalStorage(page);
  const protection = page.locator("#resource-protection > p").first();
  await waitForText(page, "#resource-protection", "Track your IPFS data use.");
  assert.doesNotMatch(await protection.textContent(), /afford|billable|billing/i);
});

test("imports the downloaded live publication byte-for-byte in an isolated Edge profile", {
  skip: !process.env.PINHIVE_PUBLICATION_FILE, timeout: 25_000
}, async (testContext) => {
  const exact = await readFile(process.env.PINHIVE_PUBLICATION_FILE);
  const expectedCid = "bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia";
  assert.equal(await feedBlockCid(exact), expectedCid);
  const report = await parseFeedJson(exact.toString("utf8"));
  assert.equal(report.feed.sequence, 1);
  assert.equal(report.feed.formatVersion, 2);
  assert.ok(report.publisherAddress);
  assert.ok(["expired", "verified"].includes(report.entries[0].status));
  const { page } = await fixture(testContext, { wallet: false });
  await importFeed(page, exact.toString("utf8"), { file: true, expectedCid });
  await openFeedTools(page);
  const card = page.locator("#saved-feed-list .feed-card");
  await card.getByRole("heading", { name: "test-pin-request_01", exact: true }).waitFor();
  await card.getByText("CID bytes verified", { exact: true }).waitFor();
  const advanced = await exposeFeedJson(page, card);
  const [download] = await Promise.all([page.waitForEvent("download"),
    advanced.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  assert.ok(exact.equals(await readFile(await download.path())));
});

test("explicit inline preview cancels stale CIDs and reports capability, unsupported and oversized results", { timeout: 40_000 }, async (testContext) => {
  let capability = false;
  let failure;
  const staleRead = Promise.withResolvers();
  const releaseStaleRead = Promise.withResolvers();
  const calls = [];
  testContext.after(releaseStaleRead.resolve);
  const { page } = await fixture(testContext, { verified: true, clock: true, companion: async (route) => {
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin, "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(route.request().url());
    if (url.pathname === "/health") return route.fulfill({ headers, json: {
      service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, ...(capability ? { localRead: "offline-v1" } : {})
    } });
    if (url.pathname === "/pair") return route.fulfill({ headers, json: { token: "d".repeat(64) } });
    if (url.pathname === "/node") return route.fulfill({ headers, json: { state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode } });
    assert.equal(url.pathname, "/content-preview");
    assert.equal(route.request().method(), "GET");
    const target = url.searchParams.get("cid");
    calls.push(target);
    if (target === cid) {
      staleRead.resolve();
      await releaseStaleRead.promise;
      return route.fulfill({ headers, body: "Old preview", contentType: "application/octet-stream" }).catch(() => {});
    }
    if (failure) return route.fulfill({ headers, status: failure.status,
      json: { error: "Fixture returned no preview", diagnostic: { code: failure.code } } });
    return route.fulfill({ headers, body: "Current preview", contentType: "application/octet-stream" });
  } });
  const input = page.locator("#cid-input");
  const toggle = page.locator("#preview-entered-cid");
  const viewer = page.getByRole("region", { name: "Content preview", exact: true });
  await input.fill("not a CID");
  assert.ok(await toggle.isDisabled());
  assert.ok(await page.locator("#pin-to-device").isDisabled());
  assert.ok(await page.locator("#request-preservation").isDisabled());
  await input.press("Enter");
  await waitForText(page, "#pin-cid-message", "valid CID");
  assert.equal(await page.locator("#toast-stack .toast-error").count(), 0);
  assert.deepEqual(calls, []);
  await input.fill(cid);
  await toggle.click();
  await waitForText(page, "#content-viewer-status", "Connect IPFS Desktop");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for changed preview CID");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-connection", "IPFS Desktop connected");
  await closeSettings(page);
  await toggle.click();
  await waitForText(page, "#content-viewer-status", "from the current checkout");
  assert.deepEqual(calls, []);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#diagnostics > summary").click();
  await page.getByText("preview capability unavailable", { exact: true }).waitFor();
  capability = true;
  await page.reload();
  await verifyMoop(page);
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await input.fill(cid);
  assert.deepEqual(calls, []);
  await toggle.click();
  await staleRead.promise;
  await waitForText(page, "#content-viewer-status", "Checking local availability");
  const clear = page.getByRole("button", { name: "Clear CID", exact: true });
  await clear.press("Enter");
  assert.equal(await input.inputValue(), "");
  assert.equal(await clear.isHidden(), true);
  assert.equal(await input.evaluate((node) => node === document.activeElement), true);
  assert.equal(await page.locator("#pin-cid-message").textContent(), "");
  await input.fill(secondFixtureNode);
  await viewer.waitFor({ state: "detached" });
  assert.deepEqual(calls, [cid]);
  await toggle.click();
  await viewer.getByText("Current preview", { exact: true }).waitFor();
  releaseStaleRead.resolve();
  assert.equal(await viewer.locator("pre").textContent(), "Current preview");
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await viewer.getByRole("button", { name: "Collapse Content Viewer" }).click();
  assert.equal(await viewer.count(), 0);
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  for (const [status, code, message] of [
    [415, "preview-directory", "Directory detected"],
    [415, "preview-unsupported", "unsupported"],
    [413, "response-too-large", "exceeds the 16 KiB preview limit"],
    [404, "preview-local-missing", "required blocks are unavailable"],
    [503, "preview-node-unavailable", "local IPFS node is disconnected"],
    [502, "preview-failed", "offline preview failed"]
  ]) {
    failure = { status, code };
    await page.clock.fastForward(6_000);
    await toggle.click();
    await waitForText(page, "#content-viewer-status", message);
    assert.equal(await viewer.locator("pre").isHidden(), true);
    await viewer.getByRole("button", { name: "Collapse Content Viewer" }).click();
  }
  await page.getByRole("button", { name: "Clear CID" }).click();
  assert.equal(await input.inputValue(), "");
  assert.equal(await viewer.count(), 0);
  await openWorkspace(page, "Explore");
  await openWorkspace(page, "Pin");
  assert.equal(await input.inputValue(), "");
});

test("wallet-free publication inspection keeps eligibility and admission separate", { timeout: 30_000 }, async (testContext) => {
  const envelope = await createEnvelope("Portable unverified eligibility");
  const sign = ({ domain, types, message }) => secondAccount.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message);
  const publication = await createFeed([envelope], { sequence: 1, publisherAddress: secondAccount.address, sign });
  const { page } = await fixture(testContext, { wallet: false });
  await importFeed(page, publication.text, { file: true, expectedCid: await feedBlockCid(Buffer.from(publication.text)) });
  await openFeedTools(page);
  const source = page.locator("#saved-feed-list .feed-card");
  await source.getByText("Publication details", { exact: true }).click();
  await source.getByRole("button", { name: "Inspect publication metadata" }).click();
  const metadata = source.getByRole("region", { name: "Publication details" });
  await metadata.getByText("Publisher signature", { exact: true }).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await metadata.getByRole("button", { name: "Collapse Content Viewer" }).click();
  await showExploreFeed(page);
  const request = page.locator(".community-request-card").filter({ hasText: "Portable unverified eligibility" });
  await request.locator("summary").click();
  await request.getByText("Unverified here. Founding Hive checks the balance at admission.", { exact: true }).waitFor();
  await request.getByText("Unverified by this publication.", { exact: true }).waitFor();
  await request.getByRole("button", { name: "Preview content" }).click();
  await page.locator("#moop-dialog").waitFor();
  assert.ok(await request.getByRole("region", { name: "Content Viewer" }).isHidden());
  await page.keyboard.press("Escape");
  assert.equal(await request.locator("details").getAttribute("open"), "");
  await request.getByRole("button", { name: "Add to Local Requests" }).click();
  await openMyRequests(page);
  const saved = await openCardDetails(page.locator("#cid-list .content-card"));
  assert.equal(await saved.getByText("No local check recorded", { exact: true }).isVisible(), false);
  await saved.getByText("Technical details", { exact: true }).click();
  await saved.getByText("No local check recorded", { exact: true }).waitFor();
  await saved.getByText("Unverified for this request", { exact: true }).waitFor();
  assert.doesNotMatch(await saved.textContent(), /Accepted for publication/);
});

test("replacing a browser record with another signed payload cannot inherit the Founding Hive receipt", { timeout: 30_000 }, async (testContext) => {
  const accepted = await createEnvelope("Accepted fixture request");
  const replacement = await createEnvelope("Replacement signed request", undefined, { requestId: accepted.request.requestId });
  const policy = createHivePolicy({ persist: async () => {}, checkEligibility: async () => true, measureContent: async () => "20" });
  await policy.submit(JSON.stringify(accepted));
  const queried = [];
  const { page } = await fixture(testContext, { wallet: false, hive: (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/requests")) {
      const fingerprint = url.searchParams.get("fingerprint");
      queried.push(fingerprint);
      return route.fulfill({ json: policy.allowance(url.searchParams.get("wallet"), url.searchParams.get("id"), fingerprint) });
    }
    return route.fulfill({ json: policy.overview() });
  } });
  async function importRequest(envelope) {
    await openAdvanced(page, "request-import-tools");
    await page.locator("#request-import-json").fill(JSON.stringify(envelope));
    await page.getByRole("button", { name: "Verify and import", exact: true }).click();
    await waitForText(page, "#request-import-message", "Signature verified");
    await openMyRequests(page);
    return openCardDetails(page.locator("#cid-list .content-card"));
  }
  const first = await importRequest(accepted);
  await first.getByRole("button", { name: "Refresh Request Status" }).click();
  await first.getByText("Accepted for publication · 20 bytes measured.", { exact: true }).waitFor();
  await first.getByRole("button", { name: "Delete locally" }).click();
  await page.locator("#cid-list .content-card").waitFor({ state: "detached" });
  const second = await importRequest(replacement);
  assert.doesNotMatch(await second.textContent(), /Accepted for publication/);
  await second.getByRole("button", { name: "Refresh Request Status" }).click();
  await second.getByText("No submission recorded for this request.", { exact: true }).waitFor();
  assert.deepEqual(queried, [signedRequestFingerprint(accepted), signedRequestFingerprint(replacement)]);
});

test("all four workspaces meet the header or navigation without an idle notification row", { timeout: 35_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  for (const tab of ["Pin", "Explore", "My Hive", "Storage"]) {
    await openWorkspace(page, tab);
    for (const width of [320, 375, 390, 430, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const dimensions = await page.evaluate(() => {
        const tabs = document.querySelector("[aria-label='Main navigation']").getBoundingClientRect();
        const main = document.getElementById("main-content");
        const firstRow = [...main.querySelectorAll(".workspace:not([hidden]) :is(.storage-tabs, #hive-welcome, h1:not(.sr-only), #pin-cid-form)")]
          .find(row => row.getClientRects().length).getBoundingClientRect();
        const compact = innerWidth < 760;
        const start = compact ? document.querySelector(".app-header").getBoundingClientRect().bottom : tabs.bottom;
        const area = main.getBoundingClientRect();
        return { rowGap: area.top - start, initialGap: firstRow.top - start,
          bottomGap: compact ? tabs.top - area.bottom : 0,
          overflow: main.scrollWidth - main.clientWidth, toast: document.getElementById("toast-stack").clientHeight };
      });
      assert.ok(Math.abs(dimensions.rowGap) <= 1, `${tab} reserved empty space at ${width}px`);
      assert.ok(Math.abs(dimensions.bottomGap) <= 1, `${tab} bottom navigation spacing at ${width}px`);
      assert.ok(dimensions.initialGap >= 0 && dimensions.initialGap <= 24, `${tab} heading spacing at ${width}px`);
      assert.ok(dimensions.overflow <= 1, `${tab} overflow at ${width}px`);
      assert.equal(dimensions.toast, 0);
    }
  }
});

test("publishes a signed snapshot export from My Requests and verifies and refreshes it in wallet-free profiles", { timeout: 30_000 }, async (testContext) => {
  const source = await fixture(testContext, { verified: true });
  await review(source.page, "Signed library snapshot");
  await source.page.getByRole("button", { name: "Sign and save" }).click();
  await waitForText(source.page, "#cid-form-message", "request saved locally");
  await openMyRequests(source.page);
  const localCard = source.page.locator("#cid-list .content-card");
  await (await openCardDetails(localCard)).getByRole("button", { name: "Add to publication" }).click();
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
  await preview.getByRole("button", { name: "Save publication draft" }).click();
  await waitForText(source.page, "#feed-create-message", "Pin Request Feed saved in this browser");
  const feedExport = await exposeFeedJson(source.page, preview);
  const [download] = await Promise.all([source.page.waitForEvent("download"), feedExport.getByRole("button", { name: "Export Pin Request Feed" }).click()]);
  await closeSettings(source.page);
  const bytes = await readFile(await download.path());
  const text = bytes.toString("utf8");
  assert.equal((await parseFeedJson(text)).publisherAddress, firstAccount.address);
  const rawCid = await feedBlockCid(bytes);
  const shareLink = `ipfs://${rawCid}`;
  await preview.getByRole("button", { name: "Copy publication link" }).click();
  await waitForCopyConfirmation(source.page, "Publication link copied");
  assert.equal(await source.page.evaluate(() => navigator.clipboard.readText()), shareLink);
  await openMyRequests(source.page);
  await (await openCardDetails(localCard)).getByText("Included in a saved collection").waitFor();

  const rawUrl = `https://ipfs.io/ipfs/${rawCid}?format=raw`;
  const gatewayResponses = new Map([[rawUrl, text]]);
  const reader = await fixture(testContext, { wallet: false, gatewayResponses });
  await reader.page.clock.install();
  await openFeedTools(reader.page);
  await reader.page.getByText("Discover Pin Requests", { exact: true }).click();
  const form = reader.page.locator("#feed-discover-form");
  await form.locator("#feed-discover-address").fill(shareLink);
  await form.locator("#feed-expected-publisher").fill(secondAccount.address);
  await form.getByRole("button", { name: "Find Pin Requests" }).click();
  await waitForText(reader.page, "#feed-discover-message", "no verified signature from your selected publisher");
  await form.locator("#feed-expected-publisher").fill(firstAccount.address);
  await reader.page.clock.fastForward(61_000);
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
  gatewayResponses.set(rawUrl.replace("ipfs.io", "gateway.pinata.cloud"), { status: 503, body: "Offline" });
  await reader.page.clock.fastForward(61_000);
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(reader.page, "#feed-storage-message", "HTTP 503");
  assert.equal(await refreshTime(), previous);
  gatewayResponses.set(rawUrl, text);
  await reader.page.clock.fastForward(61_000);
  await saved.getByRole("button", { name: "Check for New Pin Requests" }).click();
  await waitForText(reader.page, "#feed-storage-message", "Publication checked");
  assert.ok(await refreshTime() > previous);
  await reader.page.reload();
  await openSavedFeeds(reader.page);
  await saved.getByText("Matches your selected publisher").waitFor();
  await saved.getByRole("button", { name: "Remove saved copy" }).click();
  await waitForText(reader.page, "#feed-storage-message", "Saved copy removed");
  assert.equal(await reader.page.locator("#active-discovered-count").textContent(), "0");

  await reader.context.setOffline(true);
  await importFeed(reader.page, `${text}\n`, { file: true, expectedCid: shareLink, expectedPublisher: firstAccount.address });
  await waitForText(reader.page, "#feed-import-message", "bytes do not match the expected CID");
  await importFeed(reader.page, text, { file: true, expectedCid: shareLink, expectedPublisher: firstAccount.address });
  await waitForText(reader.page, "#feed-import-message", "CID bytes verified");
  await openSavedFeeds(reader.page);
  await saved.getByText("Matches your selected publisher").waitFor();
  await saved.getByText("Publication details").click();
  await saved.getByText("Last verified publication check").waitFor();
  await saved.getByText("Unavailable", { exact: true }).waitFor();
});

test("publishes only after explicit confirmation and keeps verified sharing actions available after reload", { timeout: 35_000 }, async (testContext) => {
  const token = "b".repeat(64);
  const confirmation = "f".repeat(64);
  const replyToPublication = Promise.withResolvers();
  const prepareStarted = Promise.withResolvers();
  const allowPrepare = Promise.withResolvers();
  testContext.after(replyToPublication.resolve);
  testContext.after(allowPrepare.resolve);
  let snapshot;
  let address;
  const publicationAttempts = [];
  let publicationState = "verification-unavailable";
  const { page, mock } = await fixture(testContext, { verified: true, companion: async (route) => {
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
    if (pathname === "/recursive-pins") return reply({ nodeId: fixtureNode, revision: "empty", total: 0, roots: [], nextOffset: null });
    if (pathname === "/feed-publication-intent") {
      snapshot = request.postDataBuffer();
      address = await feedBlockCid(snapshot);
      prepareStarted.resolve();
      await allowPrepare.promise;
      return reply({ cid: address, confirmation, nodeId: fixtureNode });
    }
    assert.equal(pathname, "/feed-publication");
    assert.deepEqual(request.postDataJSON(), { cid: address, confirmation });
    publicationAttempts.push(publicationState);
    if (publicationState === "published") await replyToPublication.promise;
    const diagnostic = publicationState === "verification-unavailable" ? {
      code: publicationState, stage: "existing-pin", reason: "rejected", rpcMethod: "pin/ls", rpcHttpStatus: 500,
      message: "C:/private/fixture-secret", expected: "pin-status"
    } : undefined;
    return reply({ state: publicationState, cid: address, nodeId: fixtureNode, diagnostic });
  } });
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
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
  await openPublications(page, true);
  await waitForText(page, "#publication-step-label", "Step 1 of 5");
  assert.equal(await page.getByRole("button", { name: "Continue to publisher" }).isDisabled(), true);
  await page.getByRole("checkbox", { name: "Publication fixture" }).check();
  await continuePublication(page);
  await waitForText(page, "#publication-step-label", "Step 2 of 5");
  await page.getByLabel("Publisher name (optional)").fill("PinHive fixture publisher");
  await page.getByRole("checkbox", { name: "Sign as Pin Request Publisher" }).check();
  await page.waitForFunction(() => document.getElementById("feed-version-summary").textContent.includes("Publication version 1"));
  await page.getByRole("button", { name: "Sign and Preview Pin Requests" }).click();
  const preview = page.locator("#feed-preview");
  await waitForText(page, "#publication-step-label", "Step 3 of 5");
  await verifyWorkspaceWidths(page);
  const feedExport = await exposeFeedJson(page, preview);
  assert.equal(await page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true }))), false);
  await feedExport.getByRole("button", { name: "Copy exact JSON" }).click();
  await waitForCopyConfirmation(page, "Feed JSON copied");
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
  await prepareStarted.promise;
  await openPersonalStorage(page);
  const response = page.waitForResponse((reply) => new URL(reply.url()).pathname === "/feed-publication-intent" &&
    reply.request().method() === "POST");
  allowPrepare.resolve();
  assert.equal((await response).ok(), true);
  assert.equal(await review.isVisible(), false);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === "#storage");
  assert.equal(await review.isVisible(), false);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === "#my-hive/publications");
  await review.waitFor();
  await review.getByText("Step 4 of 5", { exact: false }).waitFor();
  await verifyWorkspaceWidths(page);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === "#my-hive/requests");
  assert.equal(await review.isVisible(), true, "Browser history keeps an active confirmation open");
  assert.deepEqual(publicationAttempts, []);
  await page.evaluate(() => history.forward());
  await page.waitForFunction(() => location.hash === "#my-hive/publications");
  assert.equal(await review.isVisible(), true);
  assert.ok(snapshot.equals(exact), "The companion receives the exact exported JSON bytes");
  const preparedCid = await feedBlockCid(exact);
  assert.notEqual(preparedCid, envelope.request.cid);
  assert.equal(await review.locator("#feed-publication-cid").textContent(), preparedCid);
  await review.getByRole("button", { name: "Copy Publication CID", exact: true }).click();
  await waitForCopyConfirmation(page, "Publication CID copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), preparedCid);
  assert.deepEqual(publicationAttempts, []);
  await review.getByText("This publication is intended for public sharing.", { exact: false }).click();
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
  assert.deepEqual(publicationAttempts, []);
  await publish.click();
  await review.getByRole("button", { name: "Confirm publication" }).click();
  await waitForText(page, "#feed-create-message", "could not check whether this publication is already retained");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const diagnostics = page.locator("#diagnostics");
  await diagnostics.locator(":scope > summary").click();
  await diagnostics.getByRole("button", { name: "Copy all reports" }).click();
  await waitForCopyConfirmation(page, "Diagnostic reports copied.");
  const reports = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(!reports.includes("fixture-secret") && !reports.includes(token) && !reports.includes(confirmation));
  const [issue] = JSON.parse(reports).filter(({ component }) => component === "feed-publication");
  assert.equal(issue.operation, "publish-feed");
  assert.equal(issue.stage, "existing-pin");
  assert.equal(issue.rpcMethod, "pin/ls");
  assert.equal(issue.rpcHttpStatus, 500);
  assert.equal(issue.httpStatus, 200);
  assert.equal(issue.kuboVersion, "0.36.0");
  await closeSettings(page);
  publicationState = "publication-timeout";
  await publish.click();
  await review.getByRole("button", { name: "Confirm publication" }).click();
  await waitForText(page, "#feed-create-message", "Publication timed out and its result is unknown");
  await preview.getByText("Publication not confirmed").waitFor();
  await page.waitForFunction(() => document.getElementById("feed-version-summary").textContent.includes("Publication version 1"));
  publicationState = "published";
  await publish.click();
  await review.getByRole("button", { name: "Confirm publication" }).click();
  await waitForText(page, "#feed-create-message", "Publishing and verifying");
  await openPersonalStorage(page);
  replyToPublication.resolve();
  await openPublications(page);
  await preview.getByText("Published to IPFS", { exact: true }).waitFor();
  await waitForText(page, "#publication-step-label", "Step 5 of 5");
  await preview.getByText("Publication successful · 1 request included.", { exact: true }).waitFor();
  await preview.getByText("Verified on the publishing node during this session", { exact: true }).waitFor();
  await preview.locator(".publication-overview").getByText("Public reachability", { exact: true }).waitFor();
  assert.equal(await preview.locator(".publication-overview").getByText("Unverified", { exact: true }).isVisible(), true);
  await preview.getByRole("button", { name: "Share publication", exact: true }).waitFor();
  await preview.getByRole("button", { name: "Return to Publications", exact: true }).waitFor();
  await waitForText(page, "#feed-create-message", "Published to IPFS and verified");
  await page.waitForFunction(() => document.getElementById("feed-selection-summary").textContent.includes("0 selected") &&
    document.getElementById("feed-version-summary").textContent.includes("Publication version 2"));
  assert.equal(await page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true }))), true);
  assert.equal(await preview.locator(".raw-feed-cid").textContent(), address);
  await preview.getByRole("button", { name: "Copy publication link" }).click();
  await waitForCopyConfirmation(page, "Publication link copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `ipfs://${address}`);
  assert.equal(await page.locator("#hive-publications-count").textContent(), "1");
  await preview.getByRole("button", { name: "View publication details" }).click();
  await preview.getByText("Local publication verified").waitFor();
  await preview.getByRole("button", { name: "Return to My Requests" }).click();
  assert.equal(await page.locator("#my-requests-tab").getAttribute("aria-selected"), "true");
  await page.reload();
  await verifyMoop(page);
  await openPublications(page);
  await page.locator("#my-publication-list").getByText("Published to IPFS", { exact: true }).waitFor();
  await openPublications(page, true);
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
  assert.deepEqual(publicationAttempts, ["verification-unavailable", "publication-timeout", "published"]);
});

test("saved publications expand across the grid and verify offline separately from exact-byte republishing", { timeout: 35_000 }, async (testContext) => {
  const first = await createFeed([await createEnvelope("Preservation publication")], {
    publisherName: "Fixture library", publisherAddress: firstAccount.address, sequence: 1,
    sign: ({ domain, types, message }) => firstAccount.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
  });
  const bytes = Buffer.from(first.text);
  const root = await feedBlockCid(bytes);
  const second = await createFeed([await createEnvelope("Another publication")], {
    publisherName: "Fixture library", publisherAddress: firstAccount.address, sequence: 2,
    previousSnapshotCid: root, previousFeedId: first.feed.feedId,
    sign: ({ domain, types, message }) => firstAccount.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
  });
  const token = "c".repeat(64);
  const confirmation = "a".repeat(64);
  let reads = 0;
  let prepared = 0;
  let writes = 0;
  const { page } = await fixture(testContext, { verified: true, companion: async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (json) => route.fulfill({ json, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/health") return reply({
      service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, localRead: "offline-v1"
    });
    if (url.pathname === "/pair") return reply({ token });
    assert.equal((await request.allHeaders()).authorization, `Bearer ${token}`);
    if (url.pathname === "/node") return reply({ state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode });
    if (url.pathname === "/recursive-pins") return reply({ nodeId: fixtureNode, revision: "empty", total: 0, roots: [], nextOffset: null });
    if (url.pathname === "/publication-bytes") {
      reads++;
      assert.equal(request.method(), "GET");
      assert.equal(url.searchParams.get("cid"), root);
      return route.fulfill({ headers, body: bytes, contentType: "application/octet-stream" });
    }
    if (url.pathname === "/feed-publication-intent") {
      prepared++;
      assert.deepEqual(request.postDataBuffer(), bytes);
      return reply({ cid: root, confirmation, nodeId: fixtureNode });
    }
    assert.equal(url.pathname, "/feed-publication");
    assert.deepEqual(request.postDataJSON(), { cid: root, confirmation });
    writes++;
    return reply({ state: "already-published", cid: root, nodeId: fixtureNode });
  } });
  await page.evaluate(async ({ firstText, secondText, root, nodeId }) => {
    const { createFeedStore } = await import("./js/community-store.js");
    const store = createFeedStore();
    await store.recordPublication(firstText, { cid: root, nodeId, observedAt: Date.now() - 600_000 });
    await store.save(secondText, { kind: "local" });
  }, { firstText: first.text, secondText: second.text, root, nodeId: fixtureNode });
  await page.reload();
  await verifyMoop(page);
  await openPublications(page);
  const list = page.locator("#my-publication-list");
  const cards = list.locator(".publication-card");
  await cards.filter({ hasText: "Revision 2" }).getByText("Saved signed draft", { exact: true }).waitFor();
  const card = cards.filter({ hasText: "Revision 1" });
  await card.getByText("Published to IPFS", { exact: true }).waitFor();
  assert.equal(await list.getByText(root, { exact: true }).count(), 0);
  const expand = card.getByRole("button", { name: "Publication details" });
  assert.equal(await expand.getAttribute("aria-expanded"), "false");
  await card.getByRole("button", { name: "Copy Publication CID" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), root);
  await expand.press("Enter");
  const panel = list.locator(".publication-card-panel:visible");
  await panel.getByText(root, { exact: true }).waitFor();
  await panel.getByText(/Saved local verification receipt/).waitFor();
  await panel.getByRole("button", { name: "Verify publication", exact: true }).click();
  await panel.getByText(/Browser copy verified.*IPFS Desktop block unchecked.*Public availability unverified/).waitFor();
  assert.deepEqual([reads, prepared, writes], [0, 0, 0]);
  await verifyWorkspaceWidths(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.ok((await panel.boundingBox()).width > (await card.boundingBox()).width * 1.6);
  await panel.getByRole("button", { name: "Verify publication", exact: true }).press("Escape");
  assert.equal(await expand.getAttribute("aria-expanded"), "false");
  assert.equal(await expand.evaluate((node) => node === document.activeElement), true);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("fixture offline publication phrase");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await closeSettings(page);
  await expand.click();
  await panel.getByRole("button", { name: "Verify publication", exact: true }).click();
  await panel.getByText(/Matching bytes read from IPFS Desktop’s offline block store.*Public availability unverified/).waitFor();
  assert.deepEqual([reads, prepared, writes], [1, 0, 0]);
  await panel.getByRole("button", { name: "Republish", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Republish this exact snapshot to IPFS?" });
  await review.getByText(root, { exact: true }).waitFor();
  assert.deepEqual([reads, prepared, writes], [1, 1, 0]);
  await review.getByRole("button", { name: "Cancel" }).click();
  await waitForText(page, "#publication-history-message", "cancelled");
  assert.equal(writes, 0);
  await panel.getByRole("button", { name: "Republish", exact: true }).click();
  await review.getByRole("button", { name: "Confirm republishing", exact: true }).click();
  await waitForText(page, "#publication-history-message", "already retained and verified");
  assert.deepEqual([reads, prepared, writes], [1, 2, 1]);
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
  await page.getByText("Discover Pin Requests", { exact: true }).click();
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
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "unavailable");
  await page.locator("#status-drive").press("Enter");
  assert.equal(await page.locator("#status-local").isVisible(), false);
  await page.locator("#status-reconnect summary").click();
  assert.ok(await page.locator("#status-reconnect [data-open-settings=help]").isVisible());
  assert.equal(await page.locator("#status-reconnect ol").isVisible(), false);
  await page.keyboard.press("Escape");
  assert.equal(healthChecks, 1);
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
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "update");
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
  const waitForDotColor = (color) => page.waitForFunction((expected) =>
    getComputedStyle(document.querySelector("#companion-indicator .connection-dot")).backgroundColor === expected, color);
  const textColor = () => summary.evaluate((node) => getComputedStyle(node).color);
  const settings = page.getByRole("dialog", { name: "Settings" });
  async function pairTab() {
    await page.locator("#companion-indicator").click();
    await settings.getByLabel("IPFS Desktop connection phrase").fill("fixture phrase for local companion");
    await settings.locator("#pair-local-companion").click();
    await connected();
    await settings.getByRole("button", { name: "Close settings" }).click();
  }
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  assert.deepEqual(calls, ["/health"]);
  await page.locator("#status-drive").press("Enter");
  await page.locator("#status-panel:popover-open #status-local").waitFor();
  assert.deepEqual(calls, ["/health"]);
  await page.keyboard.press("Escape");
  await pairTab();
  await page.clock.install();
  await page.reload();
  await connected();
  const connectedTextColor = await textColor();
  await waitForDotColor("rgb(168, 229, 120)");
  assert.equal(calls.filter((path) => path === "/pair").length, 1);
  assert.equal(await page.locator("#wallet-button-label").textContent(), "Wallet");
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
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "unavailable");
  node = true;
  await backgroundCheck();
  await connected();
  available = false;
  await backgroundCheck();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await waitForDotColor("rgb(130, 153, 156)");
  assert.equal(await textColor(), connectedTextColor);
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
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "expired");
  await waitForDotColor("rgb(130, 153, 156)");
  assert.equal(await textColor(), connectedTextColor);
  assert.equal(await page.locator("#companion-indicator").getAttribute("data-state"), "expired");
  assert.equal(await page.locator("#toast-stack .toast").filter({ hasText: /pairing|connection|IPFS Desktop/i }).count(), 0);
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

test("Edge pairs inline, verifies two mock Kubo pin writes, and separates existing roots", { skip: process.env.PINHIVE_LOOPBACK_FIXTURE !== "1", timeout: 30_000 }, async (testContext) => {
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
    kuboOrigin: `http://${COMPANION_HOST}:${rpc.address().port}`, phrase, port: 0, isolatedFixture: true });
  testContext.after(() => close(companion));
  const { page } = await fixture(testContext, { verified: true, loopback: true, companion: (route) => {
    // Route to the test listener so a volunteer's running companion can keep its usual port.
    const url = new URL(route.request().url());
    url.port = String(companion.address().port);
    return route.continue({ url: url.href });
  } });
  await page.evaluate(() => localStorage.setItem("pinhive-pin-warning-mb-v1", "0.000129"));
  await page.locator("#cid-input").fill(cid);
  await page.locator("#pin-to-device").click();
  assert.equal(await page.locator("#app-settings").isVisible(), false);
  await page.getByLabel("IPFS Desktop connection phrase").fill(phrase);
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  const confirm = page.getByRole("button", { name: "Confirm pin", exact: true });
  await confirm.waitFor();
  assert.equal(await page.locator("#pin-cid-form").isVisible(), true);
  assert.equal(await page.locator("#inline-connection-mount").isHidden(), true);
  assert.equal(await page.locator("#manual-pinning").isHidden(), true);
  assert.equal(await page.locator("#local-pin-confirmation-heading").evaluate((node) => node === document.activeElement), true);
  const lookup = ["POST", "/api/v0/pin/ls"];
  const dag = ["POST", "/api/v0/dag/stat"];
  const versionCheck = ["POST", "/api/v0/version"];
  // Pairing, creating a pin intent and measuring its size each check the exact Kubo capability.
  const beforeConfirmation = [versionCheck, versionCheck, lookup, versionCheck, dag];
  await page.locator("#local-pin-confirmation-details").getByText("130 bytes", { exact: true }).waitFor();
  await waitForText(page, "#local-pin-storage-plan", "Above your pin size warning of 129 bytes");
  assert.deepEqual(rpcCalls, beforeConfirmation);
  assert.equal(await page.locator("#local-pin-confirmation-exact").isVisible(), false);
  await page.locator("#local-pin-confirmation-technical summary").click();
  await waitForText(page, "#local-pin-confirmation-exact", "130 bytes across 2 blocks");
  await confirm.click();
  await page.getByRole("button", { name: "Pinned to device", exact: true }).waitFor();
  await waitForText(page, "#pin-action-announcement", "Pinned to this device.");
  await waitForText(page, "#frame-contributions", "1 confirmed · 130 bytes measured");
  assert.equal(await page.locator("#toast-stack .toast-success").getByText("Content size is 130 bytes.", { exact: false }).count(), 0);
  assert.deepEqual(rpcCalls, [...beforeConfirmation, versionCheck, lookup, versionCheck, ["POST", "/api/v0/pin/add"], lookup]);
  assert.equal(await page.locator("#review-local-pin").isHidden(), true);

  await page.getByRole("button", { name: "Dismiss pin result" }).click();
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
  assert.equal(await page.locator("#pin-to-device").evaluate((node) => node === document.activeElement), true);
  await page.locator("#cid-input").fill(secondCid);
  await page.locator("#pin-to-device").click();
  await confirm.waitFor();
  await confirm.click();
  await waitForText(page, "#frame-contributions", "2 confirmed · 150 bytes measured");
  await page.locator("#local-pin-result-technical summary").click();
  await waitForText(page, "#local-pin-measured-size", "20 bytes measured");
  await page.locator("#local-pin-result-technical summary").click();
  for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    const layout = await page.locator("#main-content").evaluate((node) => ({
      clientWidth: node.clientWidth, scrollWidth: node.scrollWidth
    }));
    assert.ok(layout.scrollWidth <= layout.clientWidth + 1, `success view overflow at ${width}px`);
    assert.equal(await page.locator("#cid-input").inputValue(), secondCid);
    assert.equal(await page.locator("#local-pin-panel [data-pin-screen]:visible").count(), 1);
  }
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.getByRole("link", { name: "View My Pins" }).click();
  await page.locator("#pin-library-list .content-card").filter({ hasText: "20 bytes" }).waitFor();
  await page.goBack();
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  assert.equal(await page.locator("#local-pin-result").isHidden(), true);
  for (const input of [secondFixtureNode, `https://${existingCid}.ipfs.dweb.link/`]) {
    await page.locator("#cid-input").fill(input);
    await page.locator("#pin-to-device").click();
    await page.getByRole("heading", { name: "Already pinned", exact: true }).waitFor();
    await page.locator("#local-pin-result-technical summary").click();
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
  const history = page.locator("#pin-library-list");
  await waitForText(page, "#existing-pins-message", "3 direct and recursive pins");
  assert.equal(await page.locator("#hive-pins-count").textContent(), "3");
  assert.equal(await page.locator("#pin-history-count").textContent(), "2");
  assert.deepEqual((await history.locator("code.cid-value").allTextContents()).sort(), [cid, secondCid, existingCid].sort());
  const originalRecord = history.locator(`[data-content-cid="${cid}"]`);
  await originalRecord.getByText(untrustedTitle, { exact: true }).waitFor();
  assert.equal(await originalRecord.locator("img").count(), 0);
  await originalRecord.getByRole("button", { name: "Edit content name" }).click();
  const originalDetails = await openCardDetails(originalRecord);
  await originalDetails.getByLabel("Content name", { exact: true }).fill("<img src=x onerror=alert(9)>");
  await originalDetails.getByRole("button", { name: "Save name" }).click();
  await originalRecord.getByText("<img src=x onerror=alert(9)>", { exact: true }).waitFor();
  assert.equal(await originalRecord.locator("img").count(), 0);
  const other = history.locator(`[data-content-cid="${existingCid}"]`);
  await other.locator(".content-card-summary").getByText("Existing IPFS pin").waitFor();
  await (await openCardDetails(other)).getByText("Pinned on this device", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Refresh local pins" }).click();
  await waitForText(page, "#existing-pins-message", "3 direct and recursive pins");

  await openPersonalStorage(page);
  const diagnostics = await openAdvanced(page, "kubo-storage");
  await diagnostics.getByText("Not verified", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Refresh storage metrics" }).click();
  await waitForText(page, "#kubo-metrics-message", "Local storage metrics refreshed");
  assert.equal(await diagnostics.getByText("Not verified", { exact: true }).isVisible(), true);
  await page.locator("#kubo-metrics-result").getByText("Kubo storage setting (StorageMax)", { exact: true }).waitFor();
  await page.locator("#kubo-metrics-result").getByText("3 (3 recursive, 0 direct-only)").waitFor();
  await page.locator("#kubo-metrics-result li").filter({ hasText: cid }).getByRole("button", { name: "Inspect CID" }).click();
  await page.getByRole("button", { name: "Measure local size" }).click();
  await page.getByText("Technical details and gateway links").click();
  await page.locator("#cid-health-result").getByText("130 bytes across 2 blocks").waitFor();
  const callsBeforeReload = rpcCalls.length;
  await page.reload();
  await verifyMoop(page);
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
  await page.locator("#pin-history-scope").selectOption(fixtureNode);
  assert.equal(await history.locator(".content-card").count(), 2);
  await waitForText(page, "#frame-contributions", "0 confirmed");
  assert.equal(await history.getByText("Current pin status unchecked.").count(), 2);
  await history.locator(".content-card").filter({ hasText: "20 bytes" }).waitFor();
  await page.locator("#pin-library-list .content-card").getByRole("heading", { name: "<img src=x onerror=alert(9)>", exact: true }).waitFor();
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
    if (url.pathname === "/node") return reply(kuboConnected ? { state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode } :
      { state: "kubo-unavailable", reason: "not-listening" });
    if (url.pathname === "/cid-size") return reply({ size: measuredContent, nodeId: fixtureNode });
    if (url.pathname === "/pin-intent") {
      assert.equal(request.method(), "POST");
      assert.deepEqual(request.postDataJSON(), { cid });
      return reply({ cid, confirmation: challenge, state: statusOverride ?? (pinned ? "pinned" : "not-pinned"), nodeId: fixtureNode });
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
  await waitForText(page, "#local-companion-connection", "PinHive could not reach its local connection service");
  const desktop = page.locator('[data-settings-section="connection"]');
  assert.equal(await desktop.locator("#desktop-state").innerText(), "Not connected");
  assert.equal(await desktop.locator("#desktop-status #check-companion-connection").isVisible(), true);
  assert.deepEqual(await desktop.locator("details").evaluateAll(rows =>
    rows.map(row => [row.querySelector("summary").innerText, row.open])),
    [["Connection help", false], ["Technical details", false]]);
  const originalSize = page.viewportSize();
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await desktop.evaluate(section => {
      const top = selector => section.querySelector(selector).getBoundingClientRect().top;
      const title = section.querySelector(".desktop-download strong").getBoundingClientRect();
      const download = section.querySelector(".desktop-install").getBoundingClientRect();
      if (download.left < title.right || download.top >= title.bottom || download.height < 44) return false;
      return section.scrollWidth <= section.clientWidth && top("#desktop-status") < top(".desktop-install") &&
        top(".desktop-install") < top("#local-companion-startup") && top("#local-companion-startup") < top(".peer-details");
    }), `IPFS Desktop layout at ${width}px`);
  }
  await page.setViewportSize(originalSize);
  await page.locator("#local-companion-startup summary").click();
  await page.locator("#local-companion-startup").getByText("winpty node.exe companion/start.mjs").waitFor();
  assert.ok(await desktop.getByRole("button", { name: "Connection troubleshooting" }).isVisible());
  assert.equal(await checkConnection.textContent(), "Connect IPFS Desktop");
  companionAvailable = true;
  apiVersion += 1;
  await checkConnection.click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop disconnected");
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "update");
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
  await waitForText(page, "#local-companion-connection", "connection service is running, but IPFS Desktop is not responding");
  assert.equal(await page.locator("#companion-indicator").getAttribute("data-connected"), "false");
  kuboConnected = true;
  await checkConnection.click();
  await waitForText(page, "#local-companion-connection", "IPFS Desktop connected");
  assert.equal(await desktop.locator("#desktop-state").innerText(), "Connected");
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
  await page.setViewportSize({ width: 320, height: 740 });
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
  const initialConfirmation = await review.getByRole("button", { name: "Confirm pin", exact: true }).boundingBox();
  const initialFooter = await page.locator("footer").boundingBox();
  assert.ok(initialConfirmation.y + initialConfirmation.height <= initialFooter.y,
    "confirmation is in view when opened at 320px");

  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 740 });
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scrollWidth <= width + 1, `horizontal overflow with confirmation at ${width}px (${scrollWidth}px)`);
    assert.equal(await page.locator("#local-pin-panel [data-pin-screen]:visible").count(), 1);
    assert.equal(await page.locator("#inline-connection-mount").isHidden(), true);
    assert.equal(await page.locator("#pin-cid-form").isVisible(), true);
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await page.waitForFunction(() => innerWidth === 320 &&
    document.querySelector(".app-frame").getBoundingClientRect().width === 320);
  const frameBefore = await page.locator(".app-header").boundingBox();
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
  await review.waitFor();
  await openPersonalStorage(page);
  await openWorkspace(page, "Pin");
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  await page.getByRole("button", { name: "Resume local pin review" }).press("Enter");
  assert.equal(await page.locator("#cid-input").inputValue(), cid);
  assert.equal(calls.filter((call) => call === "/pin").length, 0);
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
  await page.getByRole("button", { name: "Pinned to device", exact: true }).waitFor();
  assert.equal(await page.locator("#toast-stack .loading-indicator").count(), 0);
  assert.equal(await page.locator("#toast-stack .toast-success").filter({ hasText: "Successfully pinned on this device" }).count(), 0);
  await waitForText(page, "#frame-contributions", "1 confirmed");
  await page.getByRole("button", { name: "Back to Explore" }).click();
  assert.equal(await card.getByRole("button", { name: "Review and Pin" }).evaluate((node) => node === document.activeElement), true);
  await page.getByText("Measurement details", { exact: true }).click();
  await waitForText(page, "#explore-contribution-count", "1 confirmed contribution recorded for this node");
  await openPersonalStorage(page);
  assert.ok(await page.locator("#storage-dashboard").isHidden());
  assert.equal(await page.locator("#storage-plan-description").textContent(), "Contribution size unknown");
  assert.equal(await page.locator("#storage-measured").textContent(), "—");
  await openWorkspace(page, "Explore");
  await card.locator("[data-local-pin-evidence]").getByText("Pinned on this device", { exact: false }).waitFor();
  await openWorkspace(page, "Pin");
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  assert.equal(calls.filter((call) => call === "/pin").length, 1);
  assert.equal(await page.locator("#review-local-pin").isHidden(), true);
  statusOverride = undefined;
  await openWorkspace(page, "Explore");
  await card.getByRole("button", { name: "Review and Pin" }).click();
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
  await page.waitForFunction((state) => document.getElementById("companion-indicator").dataset.state === state, "expired");
  assert.equal(await page.locator("#toast-stack .toast-error").filter({ hasText: /connection expired/i }).count(), 0);
  assert.equal(await phraseField.isVisible(), true);
  rejectSession = false;
  await phraseField.fill(phrase);
  await phraseField.press("Enter");
  await page.getByRole("heading", { name: "Already pinned", exact: true }).waitFor();

  companionAvailable = false;
  await page.locator("#local-pin-result-technical summary").click();
  await page.locator("#recheck-pinned-cid").click();
  await waitForText(page, "#local-companion-connection", "PinHive could not reach its local connection service");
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
  const { page } = await fixture(testContext, { verified: true, clock: true, gatewayProbe: (route) => {
    methods.push(route.request().method());
    if (blockBrowserProbe && route.request().url().includes("dweb.link")) return route.abort("failed");
    return route.fulfill({ status: route.request().url().includes("ipfs.io") ? ipfsStatus : 503,
      headers: { "Access-Control-Allow-Origin": "*" } });
  } });
  const section = page.locator("#cid-health");
  const input = page.getByLabel("IPFS CID", { exact: true });
  await input.fill("http://127.0.0.1:5001");
  assert.ok(await page.locator("#open-cid-health").isDisabled());
  await waitForText(page, "#pin-cid-message", "valid CID");
  assert.equal(await page.locator("#toast-stack .toast-error").count(), 0);
  assert.deepEqual(methods, []);
  // A stale enabled control must still re-parse the actual value before sending a probe.
  await input.fill(cid);
  await input.evaluate(el => { el.value = "not-a-cid"; });
  await page.locator("#open-cid-health").click();
  await waitForText(page, "#pin-cid-message", "valid CID");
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
  await waitForText(page, "#cid-health-message", "Cooling down");
  assert.deepEqual(methods, ["HEAD", "HEAD"]);
  await page.clock.fastForward(31_000);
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
  await openPersonalStorage(page);
  await openAdvanced(page, "kubo-storage");
  await page.getByRole("button", { name: "Refresh storage metrics" }).click();
  await waitForText(page, "#kubo-metrics-message", "Connect IPFS Desktop from Settings first");
  await openWorkspace(page, "Pin");
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await page.evaluate(() => {
      const area = document.querySelector(".site-scroll-area");
      return { scrollWidth: area.scrollWidth, contentWidth: area.clientWidth,
        pageTop: area.getBoundingClientRect().top,
        toast: document.getElementById("toast-stack").getBoundingClientRect().toJSON() };
    });
    assert.ok(layout.scrollWidth <= layout.contentWidth + 1, `CID health overflow at ${width}px`);
    if (layout.toast.height) assert.ok(layout.toast.top >= layout.pageTop, `Toast overlaps navigation at ${width}px`);
  }
});

test("workspace notices expire or clear without losing important warnings", async t => {
  const { page } = await fixture(t, { wallet: false });
  await page.clock.install();
  await page.evaluate(async () => {
    const { notify } = await import("./js/notifications.js");
    notify("Security review needed", { type: "warning", important: true });
    notify("Transient information");
    notify("Saved", { type: "success" });
  });
  const stack = page.locator("#toast-stack");
  await page.clock.fastForward(3100);
  assert.equal(await stack.locator(".toast-success").count(), 0);
  assert.equal(await stack.locator(".toast-info").count(), 1);
  await page.clock.fastForward(2000);
  assert.equal(await stack.locator(".toast-info").count(), 0);
  await page.evaluate(async () => { (await import("./js/notifications.js")).notify("Pin only"); });
  await page.locator("#storage-tab").click();
  assert.equal(await stack.locator(".toast-info").count(), 0);
  await page.clock.fastForward(10000);
  assert.equal(await stack.locator(".toast-warning").count(), 1);
  await stack.getByRole("button", { name: "Dismiss notification" }).click();
  assert.equal(await stack.locator(".toast-warning").count(), 0);
});

test("signature decline and verified local save use distinct notifications with timed dismissal", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { verified: true, clock: true });
  await page.locator("#request-preservation").click();
  await waitForText(page, "#request-wallet-status", "MOOP Verified");
  await review(page, "Notification request");
  const initialViewport = await page.locator("main").boundingBox();
  mock.signError = 4001;
  await page.locator("#sign-request-button").click();
  await page.locator("#toast-stack .toast-warning").getByText("Wallet signature was declined", { exact: false }).waitFor();
  assert.deepEqual(await page.locator("main").boundingBox(), initialViewport);
  const toast = await page.locator("#toast-stack").boundingBox();
  assert.ok(toast.y >= initialViewport.y);
  const sign = await page.locator("#sign-request-button").boundingBox();
  assert.ok(toast.y + toast.height <= sign.y || toast.y >= sign.y + sign.height);
  assert.equal(await page.locator("#cid-list article").count(), 0);
  mock.signError = null;
  await page.locator("#sign-request-button").click();
  await page.locator("#toast-stack .toast-success").getByText("Signed request saved locally", { exact: false }).waitFor();
  assert.equal(await page.locator("#toast-stack").getByText("Successfully pinned on this device", { exact: false }).count(), 0);
  await page.clock.fastForward(3100);
  assert.equal(await page.locator("#toast-stack .toast-success").count(), 0);
  await openMyRequests(page);
  await page.locator("#cid-list .content-card").getByRole("heading", { name: "Notification request", exact: true }).waitFor();
  await page.getByRole("button", { name: /^Wallet settings for/ }).click();
  await page.getByRole("button", { name: "Disconnect wallet" }).click();
  await page.keyboard.press("Escape");
  await page.evaluate((address) => window.mockWalletEvent("accountsChanged", [address]), firstAccount.address);
  await page.locator("#connect-wallet-button").click();
  await page.locator("#verify-access").waitFor();
  assert.ok(await page.locator("#settings-wallet-button").isHidden());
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
  await waitForText(page, "#moop-status-badge", "Insufficient balance");
  await page.keyboard.press("Escape");
  assert.equal(mock.signatures, 0);
  assert.equal(mock.proofs, 1);

  mock.balance = unit;
  mock.account = secondAccount;
  await page.evaluate((address) => window.mockWalletEvent("accountsChanged", [address]), secondAccount.address);
  await page.waitForFunction((address) => document.querySelector("#connect-wallet-button").title === address, secondAccount.address);
  await waitForText(page, "#wallet-button-label", secondAccount.address.slice(0, 6));
  assert.ok(await page.locator("#request-review").isHidden());
  assert.ok(await page.getByRole("button", { name: "Review request" }).isDisabled());
  await waitForText(page, "#request-wallet-status", "Sign a message if eligible");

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
  assert.equal(await page.locator("#wallet-connection-status").getAttribute("data-tone"), "neutral");
  await page.keyboard.press("Escape");
  finishSignature();
  await waitForText(page, "#cid-form-message", "wallet account or network changed");
  assert.equal(await page.locator("#cid-list .content-card").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Review request" }).isDisabled(), true);

  mock.account = null;
  await page.evaluate(() => window.mockWalletEvent("disconnect"));
  await waitForText(page, "#request-wallet-status", "Connect an Ethereum wallet");
  await waitForText(page, "#wallet-button-label", "Wallet");
  assert.equal(await page.locator("#connect-wallet-button").getAttribute("title"), null);
  assert.equal(await page.locator("#connect-wallet-button").getAttribute("aria-describedby"), "wallet-tip");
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
  await fileInput.setInputFiles({ name: "invalid-encoding.json", mimeType: "application/json", buffer: Buffer.from([0x7b, 0xc3, 0x7d]) });
  await submit.click();
  await waitForText(page, "#request-import-message", "must use valid UTF-8 text");
  await fileInput.setInputFiles({ name: "request.json", mimeType: "application/json", buffer: Buffer.from(raw) });
  await submit.click();
  await waitForText(page, "#request-import-message", "Signature verified. Request saved locally.");
  await closeSettings(page);
  const card = page.locator("#cid-list .content-card");
  await card.getByRole("heading", { name: markupTitle }).waitFor();
  assert.equal(await card.locator("img").count(), 0);
  const importedDetails = await openCardDetails(card);
  await importedDetails.getByText("Technical details", { exact: true }).click();
  await importedDetails.getByText("No local check recorded").waitFor();
  await mirror.locator("#cid-list .content-card").getByText("Signed and saved locally").waitFor();

  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(raw);
  await submit.click();
  await waitForText(page, "#request-import-message", "already saved locally");
  await closeSettings(page);
  await page.locator("#request-filter").selectOption("expired");
  assert.equal(await card.count(), 0);
  await page.clock.fastForward(121_000);
  await card.getByText("· Expired", { exact: false }).waitFor();
  await card.getByText("Signed and saved locally").waitFor();
  await openAdvanced(page, "request-import-tools");
  await submit.click();
  await waitForText(page, "#request-import-message", "request has expired");
  await closeSettings(page);
  await (await openCardDetails(card)).getByRole("button", { name: "Delete locally" }).press("Enter");
  await waitForText(page, "#catalog-message", "deleted from this browser");
  await mirror.locator("#cid-list .content-card").waitFor({ state: "detached" });
});

test("migrates legacy drafts, edits a CID without a wallet, and preserves storage preferences", { timeout: 30_000 }, async (testContext) => {
  const legacy = [{ title: "Old record", cid: "bafyapproximate", addedAt: "2026-01-01T00:00:00Z" }];
  const { page } = await fixture(testContext, { wallet: false, legacy });
  await openMyRequests(page);
  await page.locator("#request-filter").selectOption("draft");
  const oldCard = page.locator("#cid-list .content-card");
  const legacyDetails = await openCardDetails(oldCard);
  await legacyDetails.getByText("Open this draft to correct its CID.").waitFor();
  await legacyDetails.getByRole("button", { name: "Open draft" }).click();
  assert.equal(await page.locator("#cid-input").inputValue(), legacy[0].cid);
  await page.locator("#cid-input").fill(cid);
  await page.getByRole("button", { name: "Save draft" }).click();
  await waitForText(page, "#cid-form-message", "Unsigned draft saved locally");
  await openMyRequests(page);
  assert.equal(await oldCard.count(), 1);
  await openCardDetails(oldCard);
  await oldCard.getByRole("button", { name: "Copy Content CID" }).waitFor();
  assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), APP_CONFIG.catalogStorageKey), legacy);
  await page.locator("#cid-search").fill("unknown title");
  await page.getByText("No matching requests").waitFor();
  await page.locator("#cid-search").fill("");
  await page.locator("#request-filter").selectOption("signed");
  assert.equal(await oldCard.count(), 0);
  await openPersonalStorage(page);
  await page.locator("#storage-amount").selectOption("1000");
  await page.getByRole("button", { name: "Save Preferences" }).click();
  await page.reload();
  await openPersonalStorage(page);
  assert.equal(await page.locator("#storage-amount").inputValue(), "1000");
  assert.equal(await page.locator("#capacity-value").textContent(), "1 GB");
  assert.equal(await page.locator("#pin-count-value").textContent(), "10");
  await page.locator("#storage-amount").selectOption("custom");
  const customAllowance = page.getByLabel("Custom contribution storage (MB)");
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

test("shared card panels span their row, follow keyboard focus, and leave signed requests immutable", { timeout: 35_000 }, async (testContext) => {
  const { page } = await fixture(testContext, { wallet: false });
  const pins = await Promise.all(["One", "Two", "Three", "Four"].map(async (title, index) => ({
    cid: await feedBlockCid(new TextEncoder().encode(title)), title: (title + " " + "Archive details ".repeat(4)).trim(),
    nodeId: fixtureNode, label: "", bytes: "20", confirmedAt: 1700000000000 - index
  })));
  await page.evaluate(({ key, records }) => localStorage.setItem(key, JSON.stringify({ version: 2, records })),
    { key: PIN_CONTRIBUTIONS_KEY, records: pins });
  await page.reload();
  await openWorkspace(page, "My Hive");
  const library = page.locator("#pin-library-list");
  const headers = library.locator(".content-card");

  async function checkRow(width, index) {
    await page.setViewportSize({ width, height: 850 });
    const active = headers.nth(index);
    const toggle = active.getByRole("button", { name: "Pin details" });
    const panel = await openCardDetails(active);
    assert.equal(await panel.getAttribute("id"), await toggle.getAttribute("aria-controls"));
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    await panel.getByText("Content CID", { exact: true }).waitFor();
    assert.equal(await panel.locator("code").textContent(), pins[index].cid);
    assert.equal(await library.locator(".content-card-details:visible").count(), 1);
    const geometry = await library.evaluate((grid) => {
      const box = (node) => node.getBoundingClientRect().toJSON();
      const panel = grid.querySelector(".content-card-details:not([hidden])");
      return { grid: box(grid), cards: [...grid.querySelectorAll(".content-card")].map(box),
        panel: box(panel), actions: [...panel.querySelectorAll(".content-card-actions > *")].map(box),
        toggles: [...grid.querySelectorAll(".content-card-toggle")].map(box),
        overflow: document.documentElement.scrollWidth - innerWidth };
    });
    assert.ok(geometry.overflow <= 1);
    assert.ok(geometry.toggles.every(({ width, height }) => width >= 44 && height >= 44));
    assert.ok(Math.abs(geometry.panel.left - geometry.grid.left) <= 1);
    assert.ok(Math.abs(geometry.panel.width - geometry.grid.width) <= 1);
    assert.ok(geometry.actions.every(({ left, right }) => left >= geometry.panel.left && right <= geometry.panel.right));
    if (width >= 620) {
      const row = index - (index % 2);
      assert.equal(geometry.cards[row].top, geometry.cards[row + 1].top);
      assert.ok(geometry.cards[row].left < geometry.cards[row + 1].left);
      assert.ok(geometry.panel.top >= Math.max(geometry.cards[row].bottom, geometry.cards[row + 1].bottom));
      if (geometry.cards[row + 2]) assert.ok(geometry.cards[row + 2].top >= geometry.panel.bottom);
    } else {
      assert.ok(geometry.panel.top >= geometry.cards[index].bottom);
      assert.ok(geometry.cards[index + 1].top >= geometry.panel.bottom);
    }
  }

  await checkRow(1440, 0);
  await checkRow(1440, 1);
  assert.equal(await headers.first().getByRole("button", { name: "Pin details" }).getAttribute("aria-expanded"), "false");
  const rightToggle = headers.nth(1).getByRole("button", { name: "Pin details" });
  await rightToggle.click();
  assert.equal(await library.locator(".content-card-details:visible").count(), 0);
  await rightToggle.press("Enter");
  const right = await openCardDetails(headers.nth(1));
  const pencil = headers.nth(1).getByRole("button", { name: "Edit content name" });
  const edit = right.getByRole("button", { name: "Edit name", exact: true });
  assert.equal(await edit.getAttribute("aria-controls"), await pencil.getAttribute("aria-controls"));
  await edit.click();
  const name = right.getByRole("textbox", { name: "Content name" });
  assert.equal(await name.evaluate((input) => input === document.activeElement), true);
  await right.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await edit.evaluate((button) => button === document.activeElement), true);
  await edit.press("Escape");
  assert.equal(await right.isVisible(), false);
  assert.equal(await rightToggle.evaluate((button) => button === document.activeElement), true);
  await checkRow(1440, 3);
  for (const width of [320, 375, 390, 430, 768, 1440]) await checkRow(width, 1);
  await page.setViewportSize({ width: 320, height: 650 });
  const viewContent = right.getByRole("link", { name: "View Content" });
  await viewContent.scrollIntoViewIfNeeded();
  await viewContent.press("Escape");
  assert.equal(await right.isVisible(), false);
  assert.equal(await rightToggle.evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    const viewport = document.getElementById("main-content").getBoundingClientRect();
    return button === document.activeElement && bounds.top >= viewport.top && bounds.bottom <= viewport.bottom;
  }), true);

  const envelope = await createEnvelope("Immutable archive request");
  await openAdvanced(page, "request-import-tools");
  await page.locator("#request-import-json").fill(JSON.stringify(envelope));
  await page.getByRole("button", { name: "Verify and import", exact: true }).click();
  await waitForText(page, "#request-import-message", "Signature verified. Request saved locally.");
  await closeSettings(page);
  await openMyRequests(page);
  assert.equal(await library.locator(".content-card-details:visible").count(), 0);
  const search = page.getByRole("searchbox", { name: "Search local requests" });
  const filter = page.getByRole("combobox", { name: "Filter local requests" });
  assert.equal(await search.evaluate((input) => input.closest(".integrated-search")?.contains(document.getElementById("request-filter"))), true);
  await search.fill(envelope.request.requester);
  await filter.selectOption("signed");
  const request = page.locator("#cid-list .content-card");
  await request.getByText("Signed and saved locally").waitFor();
  assert.equal(await request.getByRole("button", { name: "Edit content name" }).count(), 0);
  const requestPanel = await openCardDetails(request);
  assert.equal(await requestPanel.locator("code").textContent(), envelope.request.cid);
  await requestPanel.getByText("Signature verified", { exact: true }).waitFor();
  for (const width of [320, 375, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(await search.evaluate((input) => {
      const toolbar = input.closest(".integrated-search").getBoundingClientRect();
      const select = document.getElementById("request-filter").getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth + 1 &&
        input.getBoundingClientRect().right <= select.left && select.right <= toolbar.right;
    }), true);
  }
  const tool = requestPanel.getByRole("button", { name: "Request JSON tools" });
  assert.equal(await tool.isVisible(), false);
  await requestPanel.locator(".content-card-technical summary").click();
  await tool.click();
  await page.getByRole("button", { name: "Copy JSON", exact: true }).click();
  await waitForCopyConfirmation(page, "Request JSON copied");
  assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), envelope);
  await closeSettings(page);
  await openPersonalStorage(page);
  await openMyRequests(page);
  assert.equal(await search.inputValue(), envelope.request.requester);
  assert.equal(await filter.inputValue(), "signed");
  assert.equal(await request.getByRole("button", { name: "Request details" }).getAttribute("aria-expanded"), "false");
});

test("My Hive auto-loads one inventory, combines canonical pins, and keeps names, search and stale results safe", { timeout: 45_000 }, async (testContext) => {
  const alias = secondFixtureNode;
  const namedCid = cidIdentity(alias);
  const token = "d".repeat(64);
  const prior = [{ cid, nodeId: fixtureNode, label: "Legacy label", title: "Recorded archive", bytes: "20", confirmedAt: Date.now() }];
  const delayed = Promise.withResolvers();
  const release = Promise.withResolvers();
  testContext.after(release.resolve);
  let node = fixtureNode;
  let mode = "ready";
  const calls = [];
  const { page } = await fixture(testContext, { verified: true, clock: true, companion: async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
    const reply = (json, status = 200) => route.fulfill({ status, json, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/health") return reply({ service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION, pinInventory: "explicit" });
    if (url.pathname === "/pair") return reply({ token });
    assert.equal((await request.allHeaders()).authorization, "Bearer " + token);
    if (url.pathname === "/node") return reply({ state: "kubo-connected", nodeId: node, version: "0.36.0" });
    assert.equal(url.pathname, "/recursive-pins");
    assert.equal(url.searchParams.get("types"), "explicit");
    const requestedNode = node;
    calls.push(requestedNode);
    if (mode === "failed") return reply({ error: "Fixture inventory failed" }, 503);
    if (mode === "delayed") {
      delayed.resolve();
      await release.promise;
    }
    const pins = mode === "empty" ? [] : requestedNode === fixtureNode ? [
      { cid, type: "recursive", name: "Kubo archive" }, { cid: alias, type: "direct", name: "Local brochure" }
    ] : [{ cid: alias, type: "direct", name: "Alternate node brochure" }];
    return reply({ nodeId: requestedNode, revision: "revision-1", pins, total: pins.length, nextOffset: null });
  } });
  await page.evaluate(({ key, prior }) => localStorage.setItem(key, JSON.stringify({ version: 2, records: prior })),
    { key: PIN_CONTRIBUTIONS_KEY, prior });
  await openWorkspace(page, "My Hive");
  const library = page.locator("#pin-library-list");
  const counts = page.locator(".hive-dashboard strong");
  await waitForText(page, "#existing-pins-message", "Connect IPFS Desktop");
  assert.deepEqual(await counts.allTextContents(), ["—", "0", "0"]);
  assert.equal(await page.getByRole("button", { name: "Refresh local pins" }).isDisabled(), true);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("isolated inventory fixture phrase");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  await closeSettings(page);
  await waitForText(page, "#existing-pins-message", "2 direct and recursive pins");
  assert.deepEqual(await calls, [fixtureNode]);
  assert.deepEqual(await counts.allTextContents(), ["2", "0", "0"]);
  assert.equal(await library.locator(".content-card").count(), 2);
  assert.equal(await page.locator("#pin-history-count").textContent(), "1");
  assert.equal(await page.locator("#pin-history-size").textContent(), "20 bytes");
  const namedCard = library.locator(`[data-content-cid="${namedCid}"]`);
  assert.equal(await namedCard.locator(".content-card-short-cid").textContent(), namedCid.slice(0, 12) + "…" + namedCid.slice(-6));

  const search = page.getByRole("searchbox", { name: "Search pinned content" });
  const filter = page.getByRole("combobox", { name: "Filter pinned content" });
  await search.fill(alias);
  await filter.selectOption("contributions");
  assert.equal(await library.locator(".content-card").count(), 0);
  await page.locator("#pin-library-reset").press("Enter");
  assert.equal(await search.inputValue(), "");
  assert.equal(await filter.inputValue(), "all");
  assert.ok(await search.evaluate(field => document.activeElement === field));
  await search.fill(alias);
  await filter.selectOption("other");
  assert.equal(await library.locator(".content-card").count(), 1);
  await namedCard.getByRole("button", { name: "Edit content name" }).click();
  let namedDetails = await openCardDetails(namedCard);
  const input = namedDetails.getByLabel("Content name", { exact: true });
  await input.fill("New brochure");
  await openPersonalStorage(page);
  await openWorkspace(page, "My Hive");
  assert.equal(await search.inputValue(), alias);
  assert.equal(await filter.inputValue(), "other");
  assert.equal(await namedCard.getByRole("button", { name: "Pin details" }).getAttribute("aria-expanded"), "false");
  await namedCard.getByRole("button", { name: "Edit content name" }).click();
  assert.equal(await input.inputValue(), "New brochure");
  await input.evaluate((element) => {
    element.value = "x".repeat(81);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await namedDetails.getByRole("button", { name: "Save name" }).click();
  await namedDetails.getByText("Use up to 80 characters", { exact: false }).waitFor();
  await input.fill("New brochure");
  await namedDetails.getByRole("button", { name: "Save name" }).click();
  await namedCard.getByRole("heading", { name: "New brochure" }).waitFor();
  assert.equal(await input.isVisible(), false);

  const copy = namedCard.getByRole("button", { name: "Copy Content CID" });
  const originalIcon = await copy.locator("svg path").getAttribute("d");
  const originalWidth = (await copy.boundingBox()).width;
  await copy.press("Enter");
  await waitForCopyConfirmation(page, "CID copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), namedCid);
  await copy.locator("[data-copy-check]").waitFor();
  assert.equal((await copy.boundingBox()).width, originalWidth);
  await copy.press("Enter");
  await copy.locator("[data-copy-check]").waitFor();
  assert.equal(await copy.evaluate((el) => document.activeElement === el), true);
  await copy.locator("[data-copy-check]").waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await copy.locator("svg path").getAttribute("d"), originalIcon);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException("private clipboard fixture", "NotAllowedError"); };
  });
  await copy.click();
  await page.locator(".notification-overlay .toast, #toast-stack .toast").getByText("Clipboard access failed", { exact: false }).waitFor();
  assert.equal(await page.locator("#toast-stack .toast-success").getByText("CID copied", { exact: false }).count(), 0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Diagnostics", { exact: true }).click();
  await page.getByText("Clipboard failed", { exact: false }).waitFor();
  assert.equal(await page.locator("#diagnostics").getByText("private clipboard fixture", { exact: false }).count(), 0);
  await closeSettings(page);
  assert.deepEqual(calls, [fixtureNode]);

  mode = "failed";
  const refresh = page.getByRole("button", { name: "Refresh local pins" });
  await refresh.click();
  await waitForText(page, "#existing-pins-message", "Showing the last loaded page");
  assert.equal(await counts.first().textContent(), "—");
  assert.equal(await library.locator(".content-card").count(), 1);
  assert.equal(await namedDetails.getByText("Last seen in inventory · stale").count(), 1);
  mode = "delayed";
  await refresh.click();
  await waitForText(page, "#existing-pins-message", "Cooling down");
  await page.clock.fastForward(16_000);
  await refresh.click();
  await delayed.promise;
  assert.equal(await refresh.isDisabled(), true);
  assert.equal(await refresh.getAttribute("aria-busy"), "true");
  node = secondFixtureNode;
  mode = "ready";
  await page.locator("#companion-indicator").click();
  await page.locator("#companion-connection .peer-details summary").click();
  await page.locator("#check-companion-connection").click();
  await waitForText(page, "#frame-contributions", "0 confirmed");
  release.resolve();
  await closeSettings(page);
  await waitForText(page, "#existing-pins-message", "1 direct and recursive pins");
  await namedCard.getByRole("heading", { name: "New brochure" }).waitFor();
  assert.deepEqual(calls, [fixtureNode, fixtureNode, fixtureNode, secondFixtureNode]);
  await page.reload();
  await verifyMoop(page);
  await waitForText(page, "#existing-pins-message", "1 direct and recursive pins");
  await namedCard.getByRole("heading", { name: "New brochure" }).waitFor();
  await namedCard.getByRole("button", { name: "Edit content name" }).click();
  namedDetails = await openCardDetails(namedCard);
  await namedDetails.getByRole("button", { name: "Remove custom name" }).click();
  await namedCard.getByRole("heading", { name: "Alternate node brochure" }).waitFor();
  assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).records, PIN_CONTRIBUTIONS_KEY), prior);
  mode = "empty";
  await page.clock.fastForward(16_000);
  await refresh.click();
  await waitForText(page, "#existing-pins-message", "No direct and recursive pins found");
  assert.equal(await counts.first().textContent(), "0");
  assert.equal(await library.locator(".content-card").count(), 0);
});

test("unassigned contribution history preserves V10 storage math and reports capacity overage", { timeout: 30_000 }, async (testContext) => {
  let inventoryRevision = "fixture-a";
  let advertisesExplicit = false;
  const inventoryReads = [];
  const { page } = await fixture(testContext, { verified: true, companion: (route) => {
    const headers = {
      "access-control-allow-origin": new URL(siteUrl).origin,
      "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST"
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const responses = {
      "/health": { service: COMPANION_SERVICE, apiVersion: COMPANION_API_VERSION,
        ...(advertisesExplicit ? { pinInventory: "explicit" } : {}) },
      "/pair": { token: "d".repeat(64) },
      "/node": { state: "kubo-connected", version: "0.36.0", nodeId: fixtureNode }
    };
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/recursive-pins") {
      if (url.searchParams.get("types") === "explicit") {
        assert.equal(advertisesExplicit, true);
        return route.fulfill({ json: { nodeId: fixtureNode, revision: "explicit-revision", total: 2, nextOffset: null,
          pins: [{ cid: legacyCid, type: "recursive" }, { cid, type: "direct" }] }, headers });
      }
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
  await verifyMoop(page);
  await openPersonalStorage(page);
  for (const [id, value] of [["capacity-value", "250 MB"], ["remaining-storage-value", "243.35 MB"], ["storage-measured", "6.65 MB"]]) {
    assert.equal(await page.locator(`#${id}`).textContent(), value);
  }
  assert.equal(await page.locator("#storage-measured-bytes").textContent(), "6,650,023 bytes");
  await page.getByText("Planning details", { exact: true }).click();
  await waitForText(page, "#storage-history-source", "Older records · node unknown");
  assert.equal(await page.locator("#storage-overage").isHidden(), true);
  await page.locator("#storage-amount").selectOption("custom");
  await page.getByLabel("Custom contribution storage (MB)").fill("5");
  await waitForText(page, "#storage-overage", "1.65 MB above planned capacity");
  await waitForText(page, "#storage-plan-usage", "133%");
  assert.equal(await page.locator("#remaining-storage-value").textContent(), "0 MB");
  assert.equal(await page.locator("#storage-plan-ring").evaluate((ring) => ring.style.getPropertyValue("--plan-used")), "100%");
  await openWorkspace(page, "My Hive");
  await page.getByText("Current pin status unchecked.", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await page.locator("#pin-history-count").textContent(), "1");
  assert.equal(await page.locator("#pin-history-size").textContent(), "6.65 MB");
  assert.equal(await page.locator("#pin-library-list .cid-value").isVisible(), false);
  await page.locator("#pin-library-list").getByRole("button", { name: "Copy Content CID" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), legacyCid);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("IPFS Desktop connection phrase").fill("test-only phrase for history scope");
  await page.locator("#pair-local-companion").click();
  await waitForText(page, "#local-companion-connection", "IPFS Desktop connected");
  await page.keyboard.press("Escape");
  await waitForText(page, "#local-companion-summary", "IPFS Desktop connected");
  assert.equal(await page.locator("#pin-history-count").textContent(), "0");
  await page.locator("#companion-indicator").click();
  await page.locator("#companion-connection .peer-details summary").press("Enter");
  await waitForText(page, "#local-node-peer-id", fixtureNode);
  await waitForText(page, "#pin-inventory-capability", "Recursive only");
  await waitForText(page, "#older-contribution-summary", "1 recorded · 6.65 MB measured");
  await closeSettings(page);
  await waitForText(page, "#frame-contributions", "0 confirmed · 0 MB measured");
  await page.locator("#pin-history-scope").selectOption({ label: "Older records · node unknown" });
  await waitForText(page, "#pin-history-source", "Older records · node unknown");
  assert.equal(await page.locator("#pin-history-count").textContent(), "1");
  await page.getByText("Current pin status unchecked.", { exact: true }).waitFor({ state: "attached" });
  await waitForText(page, "#frame-contributions", "0 confirmed · 0 MB measured");
  assert.equal(await page.getByRole("button", { name: "Refresh local pins" }).isDisabled(), true);
  await page.locator("#pin-history-scope").selectOption(fixtureNode);
  const inventory = page.locator("#pin-library-list");
  await page.getByText("Inventory coverage", { exact: true }).click();
  await waitForText(page, "#pin-library-coverage", "local pins 1–1 of 2");
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [legacyCid]);
  await page.getByRole("button", { name: "Next page" }).click();
  await waitForText(page, "#pin-library-coverage", "local pins 2–2 of 2");
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [cid]);
  await page.getByRole("button", { name: "Previous page" }).click();
  await waitForText(page, "#pin-library-coverage", "local pins 1–1 of 2");
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [legacyCid]);
  inventoryRevision = "fixture-b";
  await page.getByRole("button", { name: "Next page" }).click();
  await page.waitForFunction(() => !document.querySelector("#more-existing-pins").disabled);
  assert.deepEqual(inventoryReads, ["0", "1", "0", "1", "0"]);
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [legacyCid]);
  advertisesExplicit = true;
  await page.locator("#companion-indicator").click();
  await page.locator("#companion-connection .peer-details summary").press("Enter");
  await page.locator("#check-companion-connection").click();
  await waitForText(page, "#pin-inventory-capability", "Direct and recursive pins advertised");
  await closeSettings(page);
  await waitForText(page, "#existing-pins-message", "2 direct and recursive pins");
  assert.equal(await page.locator("#pin-history-scope").inputValue(), fixtureNode);
  assert.deepEqual(await inventory.locator("code.cid-value").allTextContents(), [legacyCid, cid]);
  const direct = await openCardDetails(inventory.locator(".content-card").nth(1));
  await direct.getByText("Only starting block pinned", { exact: true }).waitFor();
});

test("offline operator preview keeps plan feedback current across changes and reload", async t => {
  const page = await openPreview(browser, "guest");
  t.after(() => page.context().close());
  const amount = page.locator("#storage-amount");
  const custom = page.locator("#custom-storage-amount");
  const save = page.locator("#save-preferences-button");
  const result = page.locator("#preferences-message");
  await page.locator("#storage-preview").click();
  await amount.selectOption("500");
  await save.click();
  assert.match(await result.innerText(), /saved in this browser/);
  await amount.selectOption("custom");
  assert.equal(await result.textContent(), "");
  assert.doesNotMatch(await page.locator("#toast-stack").innerText(), /Storage preferences saved/);
  await custom.fill("-1");
  await save.click();
  assert.match(await result.innerText(), /up to six decimal places/);
  await custom.fill("350.125");
  assert.equal(await result.textContent(), "");
  await save.click();
  assert.match(await result.innerText(), /saved in this browser/);
  await custom.fill("650");
  assert.equal(await result.textContent(), "");
  assert.doesNotMatch(await page.locator("#toast-stack").innerText(), /Storage preferences saved/);
  await page.reload();
  await page.locator("#storage-preview").click();
  assert.equal(await custom.inputValue(), "350.125");
  assert.ok(await page.locator("#storage-dashboard").isHidden());
});

/* START: Inert Windows opening preview */
test("opening contract rejects parameters, extra arguments and unverifiable handlers", () => {
  const value = "pinhive-connect:open";
  const trusted = { trustedPackage: true, handlerMatches: true, window: "closed" };
  for (const args of [null, [], value, [null], [value, ""], ["", value], ["OPEN"], [value.toUpperCase()],
    ...[" ", "/", "?", "?cid=test", "#", "#test", "\u0000", "\n", "\r", "\t", "%00", "%20", " \"",
      " --help", "&test", "|test", "../file"].map(tail => [value + tail]),
    [" " + value], ["pinhive-connect://open"], ["pinhive-connect:%6fpen"], ["pinhive-connect:оpen"]])
    assert.equal(modelOpening(args, trusted), "manual");
  for (const change of [{ handlerMatches: false }, { trustedPackage: false }, { window: "unknown" },
    { handlerMatches: 1 }, { trustedPackage: "true" }])
    assert.equal(modelOpening([value], { ...trusted, ...change }), "manual");
  for (const [window, outcome] of Object.entries({ closed: "welcome", open: "reveal", paired: "unchanged", review: "unchanged" }))
    assert.equal(modelOpening([value], Object.freeze({ ...trusted, window })), outcome);
});

test("opening preview uses one fixed gesture and never pairs, navigates or grants access", async t => {
  const page = await openPreview(browser, "guest", "opening");
  t.after(() => page.context().close());
  await page.waitForLoadState("networkidle");
  const errors = [];
  page.on("pageerror", e => errors.push(e.name));
  let changingHistory = false;
  page.on("request", request => {
    // Edge re-requests this intercepted icon after each history.replaceState.
    if (changingHistory && request.method() === "GET" && request.resourceType() === "other" &&
        request.url() === "https://preview.pinhive.invalid/images/pin_hive_logo_128.png") return;
    errors.push(request.resourceType());
  });
  const button = page.getByRole("button", { name: "Connect", exact: true });
  const status = page.locator("#opening-status");
  const url = page.url();
  const storage = () => page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
  const before = await storage();
  await page.evaluate(() => {
    const receiver = window.previewOpening;
    window.eventsSeen = [];
    window.previewOpening = value => { window.eventsSeen.push(value); return receiver(value); };
  });
  await button.evaluate(el => el.click());
  assert.match(await status.innerText(), /grants no access/);
  await button.press("Enter");
  await button.press("Space");
  assert.match(await status.innerText(), /Compare the address and code/);
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 840 });
    assert.ok(await button.evaluate(el => {
      const actions = el.parentElement, card = actions.parentElement, bounds = el.getBoundingClientRect();
      return bounds.height >= 44 && bounds.top - actions.previousElementSibling.getBoundingClientRect().bottom >= 6 &&
        actions.nextElementSibling.getBoundingClientRect().top - bounds.bottom >= 6 &&
        card.scrollWidth <= card.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1;
    }));
  }
  assert.deepEqual(await page.evaluate(() => window.eventsSeen), ["pinhive-connect:open"]);
  assert.equal(page.url(), url);
  assert.equal(await storage(), before);
  assert.equal(await page.locator("#setup-state").innerText(), "IPFS Desktop disconnected");
  assert.equal(await page.locator("a[href^='pinhive-connect:']").count(), 0);
  assert.equal(await page.evaluate(() => typeof window.ethereum), "undefined");
  assert.ok(await page.locator("#storage-dashboard").isHidden());
  assert.deepEqual(errors, []);
  // The public tab cannot infer installation or approval from focus or a timeout.
  changingHistory = true;
  await page.evaluate(() => {
    window.previewOpening = async value => { window.eventsSeen.push(value); throw Error("Unavailable"); };
    history.replaceState(null, "", "/?redirect=unexpected#storage/personal");
  });
  await page.waitForTimeout(1550);
  await button.click();
  assert.match(await status.innerText(), /Compare the address and code/);
  assert.deepEqual(await page.evaluate(() => window.eventsSeen), ["pinhive-connect:open"]);
  await page.evaluate(() => history.replaceState(null, "", "/#storage/personal"));
  await button.click();
  await waitForText(page, "#opening-status", "Open the trusted app from Start");
  assert.deepEqual(await page.evaluate(() => window.eventsSeen), ["pinhive-connect:open", "pinhive-connect:open"]);
  assert.equal(await storage(), before);
  assert.deepEqual(errors, []);
});
/* END: Inert Windows opening preview */

for (const mode of ["guest", "insufficient", "verified"]) {
  test("offline operator preview " + mode, async t => {
    const page = await openPreview(browser, mode);
    t.after(() => page.context().close());
    assert.equal(await page.locator(".preview-palettes, html[data-palette]").count(), 0);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    assert.equal(await page.locator("#storage-dashboard").isVisible(), mode === "verified");
    assert.equal(await page.locator("#moop-status-badge").textContent(),
      { guest: "No wallet", insufficient: "Insufficient balance", verified: "MOOP Verified" }[mode]);
    if (mode === "guest") assert.equal(await page.evaluate(() => !!window.ethereum), false);
    else await assert.rejects(page.evaluate(() => window.ethereum.request({ method: "eth_sendTransaction" })));

    // A wallet changes dashboard eligibility, never the public tab's node authority.
    await page.setViewportSize({ width: 320, height: 640 });
    const dashboard = page.locator("#storage-dashboard");
    assert.equal(await page.locator("#local-companion-summary").innerText(), "IPFS Desktop disconnected");
    for (let step = 1; step <= 5; step++) {
      assert.match(await page.locator("#setup-position").innerText(), new RegExp("Step " + step + " of 5"));
      await page.locator("#setup-next").click();
    }
    assert.match(await page.locator("#setup-summary").innerText(), /Node access\s+Not granted/);
    assert.doesNotMatch(await page.locator("#setup-explain").innerText(), /as a guest/);
    await page.locator("#setup-next").click();
    assert.ok(await page.locator("#save-preferences-button").isEnabled());
    assert.match(await page.locator("#accounting-intro").innerText(), /cannot measure/);
    assert.equal(await dashboard.evaluate(panel => panel.hidden && panel.inert), mode !== "verified");
    if (mode === "verified") {
      assert.match(await page.locator("#node-activity-status").innerText(), /unavailable/);
      await page.locator("#connect-wallet-button").click();
      await page.locator("#settings-wallet-button").click();
      await page.keyboard.press("Escape");
      assert.ok(await dashboard.evaluate(panel => panel.hidden && panel.inert));
      assert.ok(await page.locator("#save-preferences-button").isEnabled());
    }
  });
}

async function signedBrowser(t, { review, readings, refresh, operations, restricted = false, themes = false } = {}) {
  const { localEntries } = await import("../connect/website/package-local.mjs");
  const { integratedOrigin } = await import("../connect/website/bridge.mjs");
  const { linkedPage } = await import("../connect/tests/signed-session.mjs");
  const { provideFixture } = await import("../tools/preview-access.mjs");
  const { exampleSite } = await import("./viewer-sites.mjs");
  const { createHash } = await import("node:crypto");
  const { Readable } = await import("node:stream");
  const { root, car } = await exampleSite("PinHive");
  const expectedNode = createHash("sha256").update(secondFixtureNode).digest();
  const state = { tick: 0, now: Date.now(), calls: [], lease: { nodeHash: expectedNode.toString("hex") },
    consent: prompt => ["view-cache", "view-retrieve"].includes(prompt.operation) };
  function stream(cid) {
    assert.equal(cid, root.cid.toString());
    return Object.assign(Readable.from([Buffer.from(car)]), { statusCode: 200, complete: true, headers: {}, trailers: {} });
  }
  const options = { expectedNode, now: Date.now, monotonic: () => state.tick,
    preferences: { archiveBytes: car.length, encodedBytes: car.length, blocks: 100,
      verificationBytes: car.length * 3, milliseconds: 10000 },
    source: { epoch: () => 1, identity: () => ({ ID: secondFixtureNode, version: "0.43.1" }),
      openExport(cid) { state.calls.push("retrieve"); return stream(cid); },
      openLocalExport(cid) { state.calls.push("local"); return stream(cid); } },
    ethereum: { endpoint: "https://ethereum.invalid", async fetcher(_, { body }) {
      const { method, params } = JSON.parse(body);
      const result = method === "eth_chainId" ? "0x1" :
        "0x" + (params[0].data === "0x313ce567" ? 18n : 10n ** 18n).toString(16).padStart(64, "0");
      return Response.json({ jsonrpc: "2.0", id: 1, result });
    } } };
  if (operations) {
    const { retainedHost } = await import("../connect/tests/signed-session.mjs");
    const { openResourceReview } = await import("../connect/observer/history.mjs");
    const lifetime = new AbortController();
    t.after(() => lifetime.abort());
    state.cached = car;
    state.records = new Map();
    state.decisions = [];
    state.consent = prompt => {
      state.decisions.push(prompt.operation);
      return ["view-cache", "view-retrieve", "personal-review", "personal-recursive",
        "verify-record", "traffic-sample", "monitor-session"].includes(prompt.operation) && !state.deny;
    };
    options.source.directPins = () => Buffer.from('{"Keys":{}}');
    options.journal = { nodeHash: state.lease.nodeHash, version: "0.43.1", retained: true,
      scan: () => ({ records: state.records, head: "a".repeat(64) }) };
    retainedHost({ options, state, cid: root.cid.toString() });
    options.trafficReader = () => ({
      stats: { calls: 0, received: 0, sent: 0, active: 0 },
      read(key, signal, { requireScoped }) {
        signal.throwIfAborted();
        assert.ok(requireScoped && ["version", "identity", "traffic"].includes(key));
        this.stats.calls++;
        return { ID: secondFixtureNode, Version: "0.43.1", TotalIn: 3456, TotalOut: 123,
          RateIn: 0, RateOut: 0 };
      }
    });
    options.resources = await openResourceReview({ ...options, signal: lifetime.signal, create: true,
      settings: { enabled: true, budgetEnabled: true, budgetBytes: "10000", billingDay: 1, alerts: true },
      storage: (_, text) => ({ text, replace(value) { state.saved = JSON.parse(value).state; } }) });
  }
  const local = await linkedPage(t, { options, state, browser: true, review, readings, refresh }, restricted);
  const entries = await localEntries();
  const context = await browser.newContext({ offline: true, serviceWorkers: "block", acceptDownloads: false });
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== integratedOrigin || !entries.has(url.pathname) || url.search ||
        request.method() !== "GET" || request.frame().parentFrame()) return route.abort();
    const [contentType, body] = entries.get(url.pathname);
    const data = themes && url.pathname === "/css/style.css" ? themedStyles(body) : body;
    return route.fulfill({ contentType, body: data, headers: { ...productionHeaders, "Content-Security-Policy":
      productionHeaders["Content-Security-Policy"].replace(/connect-src [^;]+/, "connect-src 'none'") } });
  });
  async function tab({ mode = "verified", fault } = {}) {
    const page = await context.newPage();
    const errors = [], paths = [];
    const terminal = Promise.withResolvers();
    const stream = new AbortController();
    page.on("pageerror", error => errors.push(error.name + ": " + error.message));
    page.once("close", () => stream.abort());
    if (mode !== "guest") await provideFixture(page, mode, integratedOrigin);
    if (themes) await installThemePreview(page, integratedOrigin);
    const trusted = frame => {
      assert.equal(frame, page.mainFrame());
      assert.equal(new URL(frame.url()).origin, integratedOrigin);
    };
    await page.exposeBinding("interceptSigned", async ({ frame }, path, body) => {
      trusted(frame);
      paths.push(path);
      if (fault === "offline") throw Error("Unavailable fixture");
      const request = JSON.parse(body);
      if (path === "/status") state.status = request;
      const response = await local.post(path, request, {}, path === "/review" ? stream.signal : undefined, terminal.resolve);
      if (fault === "proof") response.signature = "0".repeat(128);
      return response;
    });
    await page.exposeBinding("endSigned", ({ frame }, cancel) => {
      trusted(frame);
      if (cancel) return stream.abort();
      return terminal.promise;
    });
    await page.addInitScript(() => {
      if (top !== self) return;
      window.fetch = async (url, init) => {
        const target = new URL(url);
        if (target.origin !== "http://127.0.0.1:49768" || init.method !== "POST" ||
            init.credentials !== "omit" || init.redirect !== "error" || init.cache !== "no-store") throw Error("Offline");
        const { code, value, signature } = await window.interceptSigned(target.pathname, init.body);
        let closed = false;
        const data = target.pathname === "/review" && code === 200 ? new ReadableStream({
          start(controller) {
            const encode = text => new TextEncoder().encode(text);
            controller.enqueue(encode(value));
            void window.endSigned(false).then(tail => {
              if (closed) return;
              if (tail) controller.enqueue(encode(tail));
              controller.close();
            });
          },
          cancel() { closed = true; return window.endSigned(true); }
        }) : value;
        return new Response(data, { status: code, headers: { "X-PinHive-Proof": signature } });
      };
    });
    return { page, errors, paths, visit: (fragment = local.fragment) => page.goto(integratedOrigin + "/" + fragment) };
  }
  return { root, state, local, integratedOrigin, tab };
}

/* START: Signed website access in offline Edge */
const shareReading = "D N " + Buffer.from(JSON.stringify({
  recursive: { records: 1, count: 1, cids: [cid] }, direct: { records: 0, count: 0, cids: [] },
  repository: { bytes: 850, target: 1000000000 }
})).toString("base64url");

async function checkDisconnected(page) {
  assert.equal(await page.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  assert.equal(await page.locator("#connect-trial-reading").textContent(), "");
  assert.equal(await page.locator("#connect-trial-inventory").textContent(), "");
  assert.equal(await page.locator("#connect-trial-expires-at").textContent(), "");
  assert.equal(await page.locator("#connect-trial-storage-readings").textContent(), "");
  assert.equal(await page.locator("[data-connect-action=viewer]:not([hidden])").count(), 0);
}

test("signed website access keeps public and unpaired tabs independent of wallet verification", async t => {
  const site = await openPreview(browser, "verified");
  t.after(() => site.context().close());
  await site.locator("#companion-indicator").click();
  await waitForText(site, '[data-settings-section="connection"]', "Your personal IPFS node");
  assert.equal(await site.locator("#status-icons .connect-icon").count(), 3);
  assert.equal(await site.locator("#settings-connection-mount").isVisible(), false);
  assert.equal(await site.locator("#desktop-state").innerText(), "Not connected");
  assert.ok(await site.locator("#desktop-guidance").isVisible());
  assert.match(await site.locator("#local-companion-connection").textContent(), /cannot access your IPFS node.*Connect to PinHive.*new.*tab/i);
  assert.equal(await site.locator("#connect-trial-icons,[data-connect-action]").count(), 0);
  assert.equal(await site.locator("#check-companion-connection").isVisible(), false);
  const { tab } = await signedBrowser(t);
  const { page, visit, paths, errors } = await tab();
  await visit("#storage/personal");
  await page.locator("#connect-trial-website").click();
  await waitForText(page, "#connect-trial-state", "Disconnected");
  await page.locator("#connect-trial-reconnect summary").click();
  await waitForText(page, "#connect-trial-reconnect", "Connect to PinHive");
  await page.keyboard.press("Escape");
  await page.locator("#connect-wallet-button").click();
  await page.locator("#verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  await checkDisconnected(page);
  assert.deepEqual(paths, []);
  assert.deepEqual(errors, []);
});

test("signed website access fails closed on unavailability, invalid proof, invalid link and expired launch", async t => {
  const { tab, local, state } = await signedBrowser(t);
  for (const [fault, message] of [["offline", "could not reach"], ["proof", "could not verify"],
    ["invalid", "no longer valid"], ["expired", "no longer valid"]]) {
    const { page, paths, errors, visit } = await tab({ fault });
    if (fault === "expired") state.tick += 120001;
    await visit(fault === "invalid" ? local.fragment.slice(0, -64) + "0".repeat(64) : local.fragment);
    await waitForText(page, "#connect-trial-status", message);
    assert.equal(page.url().includes("#connect="), false);
    await checkDisconnected(page);
    assert.deepEqual(paths, ["/discover"]);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("signed website access rejects a pending request and requires a fresh launch for recovery", { timeout: 25000 }, async t => {
  const decision = Promise.withResolvers(), requested = Promise.withResolvers();
  let attempts = 0;
  const { tab, local, integratedOrigin } = await signedBrowser(t, {
    review(code) {
      if (++attempts > 1) return "allow";
      requested.resolve(code);
      return decision.promise;
    }
  });
  const first = await tab();
  await first.visit();
  const status = first.page.locator("#connect-trial-status");
  await status.locator("strong").waitFor();
  const code = await requested.promise;
  assert.equal(await status.locator("strong").textContent(), code);
  assert.ok((await status.innerText()).includes(integratedOrigin));
  assert.match(await status.innerText(), /Approve only if both match/);
  assert.equal(first.page.url(), integratedOrigin + "/");
  await checkDisconnected(first.page);
  decision.resolve("reject");
  await waitForText(first.page, "#connect-trial-status", "declined or cancelled");
  await checkDisconnected(first.page);
  const retry = await tab();
  await retry.visit();
  await waitForText(retry.page, "#connect-trial-status", "no longer valid");
  await local.relaunch();
  const next = await tab();
  await next.visit();
  await waitForText(next.page, "#connect-trial-reading", "Node identity verified");
  await next.page.locator("#connect-trial-disconnect").click();
  await waitForText(next.page, "#connect-trial-status", "Disconnected.");
  await checkDisconnected(next.page);
  assert.equal(attempts, 2);
  assert.deepEqual([...first.errors, ...retry.errors, ...next.errors], []);
});

async function checkApprovedPopovers(page, paths) {
  const before = paths.slice();
  for (const [key, state, action] of [
    ["drive", "Detected at last check", "Check node status"],
    ["identity", "Verified at last check", "Verify node again"],
    ["website", "Authorized", "Refresh readings"]
  ]) {
    const icon = page.locator("#connect-trial-" + key);
    await icon.press("Enter");
    await page.locator("#connect-trial-panel:popover-open").waitFor();
    assert.equal(await page.locator("#connect-trial-state").innerText(), state);
    assert.equal(await page.locator("#connect-trial-refresh:visible").innerText(), action);
    assert.equal(await page.locator("#connect-trial-disconnect").isVisible(), key === "website");
    assert.equal(await page.locator("#connect-trial-reconnect").isVisible(), false);
    if (key === "drive" && process.env.PINHIVE_UI_REVIEW === "1") {
      const { mkdir, writeFile } = await import("node:fs/promises");
      const output = new URL("test-results/header/", new URL("../", import.meta.url));
      await mkdir(output, {recursive:true});
      await writeFile(new URL("approved-fixture-" + page.viewportSize().width + ".png", output),
        await page.screenshot({animations:"disabled"}));
    }
    await page.keyboard.press("Escape");
    assert.equal(await icon.evaluate(el => el === document.activeElement), true);
  }
  assert.deepEqual(paths, before);
}

test("signed website access admits one racing tab and revokes the old session without another request", { timeout: 25000 }, async t => {
  const decision = Promise.withResolvers(), prompted = Promise.withResolvers();
  let prompts = 0;
  const { tab, state, local } = await signedBrowser(t, {
    readings: shareReading, review() { prompts++; prompted.resolve(); return decision.promise; }
  });
  const tabs = [await tab(), await tab()];
  await Promise.all(tabs.map(x => x.visit()));
  await Promise.all(tabs.map(x => waitForText(x.page, "#connect-trial-status", /Compare |no longer valid/)));
  await prompted.promise;
  const winner = tabs.find(x => x.paths.includes("/review"));
  assert.ok(winner);
  const other = tabs.find(x => x !== winner);
  await checkDisconnected(other.page);
  assert.equal(prompts, 1);
  decision.resolve("allow");
  const { page, paths } = winner;
  await waitForText(page, "#connect-trial-reading", "Node identity verified");
  assert.equal(await page.locator(".connect-icon[data-confirmed=true]").count(), 3);
  assert.deepEqual(await page.locator(".connect-icon").evaluateAll(items => items.map(item =>
    getComputedStyle(item).color)), Array(3).fill("rgb(168, 229, 120)"));
  assert.match(await page.locator("#local-companion-summary").textContent(), /IPFS Desktop\s+connected/);
  await page.keyboard.press("Escape");
  await page.locator("#my-hive-tab").click();
  assert.deepEqual(await page.locator("#my-pins-tab strong:visible").allTextContents(), ["1"]);
  assert.equal(await page.locator("#hive-welcome").isVisible(), true);
  await checkApprovedPopovers(page, paths);
  await page.locator("#connect-trial-website").click();
  await page.waitForSelector("[data-connect-action=viewer]:not([hidden])", { state: "attached" });
  assert.ok((await page.locator("#connect-trial-inventory").textContent()).includes(cid));
  assert.equal(await page.locator("#storage-dashboard").evaluate(el => el.open), false);
  assert.equal(await page.locator("#connect-trial-storage-readings").textContent(), "");
  await page.keyboard.press("Escape");
  await page.locator("#pin-tab").click();
  await page.locator("#cid-input").fill(cid);
  await page.getByRole("button", { name: "Inspect cached content" }).click();
  await page.locator("#moop-dialog").waitFor();
  assert.deepEqual(paths, ["/discover", "/challenge", "/review", "/status"]);
  await page.keyboard.press("Escape");
  await page.locator("#connect-wallet-button").click();
  await page.locator("#verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  await page.keyboard.press("Escape");
  assert.match(await page.locator("#connect-trial-storage-readings").textContent(), /transfer readings/);
  await checkDisconnected(other.page);
  const old = state.status;
  assert.equal((await local.post("/status", old)).code, 409);
  const invalid = { ...old, number: old.number + 1 };
  for (const origin of ["https://pinhive.xyz", "https://example.invalid", "null", "http://localhost:49770"]) {
    assert.equal((await local.post("/status", invalid, { origin })).code, 403);
    assert.equal((await local.post("/operation", { ...invalid, command: { action: "cache", root: cid } }, { origin })).code, 403);
  }
  assert.equal((await local.post("/status", invalid)).code, 401);
  assert.equal((await local.post("/status", invalid, { host: "localhost:49768" })).code, 403);
  await page.locator("#connect-trial-website").click();
  const before = paths.length;
  await local.worker.dispatch("revoke");
  await waitForText(page, "#connect-trial-status", "ended in PinHive Connect");
  await checkDisconnected(page);
  assert.equal(paths.length, before);
  assert.equal((await local.post("/status", old)).code, 401);
  assert.deepEqual(state.calls, []);
  assert.equal(prompts, 1);
  await local.relaunch();
  const replacement = await tab({ mode: "insufficient" });
  await replacement.visit();
  await waitForText(replacement.page, "#connect-trial-reading", "Node identity verified");
  await replacement.page.keyboard.press("Escape");
  await replacement.page.locator("#connect-wallet-button").click();
  await waitForText(replacement.page, "#moop-status-badge", "Insufficient balance");
  await replacement.page.keyboard.press("Escape");
  assert.equal(await replacement.page.locator("#connect-trial-storage-readings").textContent(), "");
  assert.equal((await local.post("/status", old)).code, 401);
  assert.equal(prompts, 2);
  await checkDisconnected(page);
  assert.deepEqual(replacement.errors, []);
  assert.deepEqual(tabs.flatMap(x => x.errors), []);
});

test("signed website access expires pending and approved grants on the owner clock", async t => {
  for (const pending of [true, false]) {
    const { tab, local, state } = await signedBrowser(t, { restricted: true, review() {
      if (pending) state.tick += 120001;
      return "allow";
    } });
    const { page, errors, visit } = await tab({ mode: "guest" });
    await visit();
    if (!pending) {
      await waitForText(page, "#connect-trial-reading", "Node identity verified");
      assert.equal(await page.locator("[data-connect-action=viewer]:not([hidden])").count(), 0);
      state.tick += 28800001;
    }
    await waitForText(page, "#connect-trial-status", pending ? "Approval expired" : "eight-hour limit");
    await checkDisconnected(page);
    if (!pending) assert.equal((await local.post("/status", state.status)).code, 401);
    assert.deepEqual(errors, []);
  }
});
test("signed website access scrubs late links without letting a reload claim them", async t => {
  const { tab } = await signedBrowser(t);
  const { page, paths, errors, visit } = await tab();
  await visit("#storage/personal");
  await page.locator("#connect-trial-website").waitFor();
  await visit();
  await waitForText(page, "#connect-trial-status", "new tab");
  assert.equal(page.url().includes("#connect="), false, "Launch link remained in the tab address");
  await page.reload();
  await page.locator("#connect-trial-website").waitFor();
  await checkDisconnected(page);
  assert.deepEqual(paths, []);
  assert.deepEqual(errors, []);
});

test("signed website access explains a malformed launch without requesting access", async t => {
  const { tab } = await signedBrowser(t);
  const { page, paths, errors, visit } = await tab();
  await visit("#connect=incomplete");
  assert.equal(page.url().includes("#connect="), false);
  assert.match(await page.locator("#connect-trial-status").textContent(), /invalid|incomplete/i);
  assert.equal(await page.locator("#connect-trial-status").isVisible(), true);
  await checkDisconnected(page);
  assert.deepEqual(paths, []);
  assert.deepEqual(errors, []);
});

test("signed website access clears readings after stream loss, node change and reload", async t => {
  const { tab, state, local } = await signedBrowser(t, { readings: shareReading });
  for (const reason of ["node", "stream", "reload"]) {
    if (reason === "stream") await local.relaunch();
    const { page, errors, visit, paths } = await tab();
    await page.setViewportSize({width:390,height:844});
    await visit();
    await waitForText(page, "#connect-trial-reading", "Node identity verified");
    const prior = state.status;
    assert.equal(await page.locator("#desktop-state").textContent(), "Connected");
    await page.keyboard.press("Escape");
    await page.locator("#my-hive-tab").click();
    if (reason === "node") await checkApprovedPopovers(page, paths);
    assert.deepEqual(await page.locator("#my-pins-tab strong:visible").allTextContents(), ["1"]);
    assert.ok(await page.evaluate(() => document.querySelector("#my-pins-tab").scrollWidth <=
      document.querySelector("#my-pins-tab").clientWidth + 1));
    await page.locator("#connect-trial-website").click();
    assert.equal(await page.evaluate(([token, id]) => {
      const storage = JSON.stringify([localStorage, sessionStorage, document.cookie, document.body.textContent, location.href]);
      return storage.includes(token) || storage.includes(id);
    }, [local.fragment.slice(-64), prior.id]), false);
    if (reason === "reload") {
      await page.reload();
      await page.locator("#connect-trial-website").click();
      await waitForText(page, "#connect-trial-status", "Guest browsing");
    } else if (reason === "node") {
      await local.worker.dispatch("revoke node-changed");
      await waitForText(page, "#connect-trial-status", "changed or stopped");
    } else {
      await local.relaunch();
      await waitForText(page, "#connect-trial-status", "ended unexpectedly");
    }
    await checkDisconnected(page);
    assert.equal(await page.locator("#desktop-state").textContent(), "Not connected");
    assert.equal((await local.post("/status", prior)).code, 401);
    assert.equal(await page.locator("#connect-trial-pins-count").isVisible(), false);
    assert.equal(await page.locator(".connect-icon[data-confirmed=true]").count(), 0);
    assert.deepEqual(errors, []);
  }
});

/* END: Signed website access in offline Edge */

/* START: Isolated theme and mobile review */
test("theme preview follows the operator window and keeps the tagline on every palette", async t => {
  const page = await openPreview(browser, "verified", "viewer", true, { interactive: true });
  t.after(() => page.context().close());
  assert.equal(page.viewportSize(), null);
  for (const name of themeNames) {
    await page.getByRole("radio", { name }).click();
    assert.equal(await page.locator(".brand-tagline").textContent(), "Explore & preserve IPFS content");
  }
  await page.locator("#explore-tab").click();
  await page.locator("#community-feeds").waitFor();
});

const themeWidths = [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920];
const themeNames = ["Quantum Hive", "Cyber Forest", "Digital Network", "Bloom Hive"];
const swatch = (page, index) => page.getByRole("radio", { name: themeNames[index], exact: true });
const themeSize = width => ({ width, height: width < 620 ? 844 : 980 });

async function minimumThemeContrast(page) {
  return page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const light = key => {
      const color = style.getPropertyValue("--" + key).trim();
      if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error("Unexpected preview color");
      const [r,g,b] = color.slice(1).match(/../g).map(x => parseInt(x,16)/255)
        .map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4);
      return .2126*r + .7152*g + .0722*b;
    };
    const contrast = (left,right) => {
      const a = light(left), b = light(right);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    };
    const selected = style.getPropertyValue("--lemon") ? [contrast("lemon","text")] : [];
    return Math.min(...selected, ...["surface","surface-raised","background"].flatMap(bg =>
      ["text","muted","info","accent","danger","traffic-out","warning"].map(k=>contrast(k,bg))),
      contrast(style.getPropertyValue("--action") ? "action" : "accent","accent-text"),contrast("shine","accent-text"));
  });
}

async function measureTheme(page, label, findings) {
  const issues = await page.evaluate(() => {
    const issues = [];
    const frame = document.querySelector(".app-frame").getBoundingClientRect();
    if (Math.abs(frame.left + frame.right - document.documentElement.clientWidth) > 2) issues.push("centering");
    const wallet = document.querySelector("#connect-wallet-button");
    if (wallet?.checkVisibility() && ![".wallet-icon", "#wallet-button-label"].some(selector =>
      wallet.querySelector(selector)?.getBoundingClientRect().width > 1)) issues.push("blank wallet control");
    const group = document.querySelector(".connect-icons")?.getBoundingClientRect();
    const header = document.querySelector(".app-header").getBoundingClientRect();
    if (group && Math.abs(group.right + group.left - header.left - header.right) > 1) issues.push("status centering");
    const controls = [...document.querySelectorAll(".brand,.connect-icons,.preview-palettes,.app-header-actions")]
      .map(el => el.getBoundingClientRect()).filter(box => box.width && box.height);
    for (const [index, box] of controls.entries()) {
      for (const other of controls.slice(index+1)) {
        if (box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom)
          issues.push("header controls overlap");
      }
    }
    for (const el of document.querySelectorAll("html,body,.app-frame,.site-scroll-area,.workspace,.app-header,.app-tabs,.preview-palettes,.preview-palettes button,dialog[open],.setup-card,.node-activity,.static-viewer")) {
      if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        issues.push((el.id || el.className || el.tagName) + " overflow " + (el.scrollWidth - el.clientWidth));
    }
    const modal = document.querySelector("dialog[open]") || document;
    for (const el of modal.querySelectorAll("button,a[href],input,textarea,summary,select,[role=button]")) {
      if (el.closest("[hidden], [inert], .sr-only") || el.matches(".skip-link") || !el.checkVisibility({visibilityProperty:true})) continue;
      const area = el.labels?.[0]?.contains(el) ? el.labels[0] : el;
      const box = area.getBoundingClientRect();
      if (!box.width || !box.height || box.width >= 43.99 && box.height >= 43.99) continue;
      issues.push((el.id || el.className || el.tagName + "." + el.parentElement.id) + " " + Math.round(box.width) + "x" + Math.round(box.height));
    }
    return [...new Set(issues)];
  });
  for (const issue of issues) findings.add(label + " " + issue);
}

test("theme preview leads with the CID field and keeps offline limits beside connection status", {timeout:60000}, async t => {
  const page = await openPreview(browser, "verified", "viewer", true);
  t.after(() => page.context().close());
  assert.equal(await page.getByRole("heading", {level:1, name:"Explore & preserve IPFS content"}).count(), 1);
  assert.equal(await page.locator("#pin-entry-intro, .preview-lattice").count(), 0);
  assert.match(await page.locator(".app-status #preview-source").textContent(), /No live retrieval or personal file access/);
  const findings = new Set();
  for (const size of [...themeWidths.map(themeSize), {width:320,height:568}, {width:844,height:390}, {width:1366,height:768}]) {
    await page.setViewportSize(size);
    for (const [i, name] of themeNames.entries()) {
      await swatch(page,i).click();
      const result = await page.evaluate(() => {
        const main = document.querySelector("main");
        window.scrollTo(0,0);
        main.scrollTop = 0;
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const notice = box("#preview-source"), field = box("#cid-input"), status = box(".app-status");
        const brand = box(".brand-name"), tagline = box(".brand-tagline");
        const nav = box(".app-tabs"), area = box("main");
        const visibleEnd = Math.min(innerHeight, area.bottom, nav.top > area.top ? nav.top : Infinity);
        return {
          tagline:tagline.top >= brand.bottom && tagline.height >= 10 && tagline.bottom <= status.top &&
            Math.abs(brand.left - tagline.left) < 1,
          notice:notice.height > 0 && notice.top >= status.top && notice.bottom <= status.bottom &&
            notice.bottom <= field.top && [box(".connection-indicator"),box(".storage-indicator")].every(
              control => control.bottom <= notice.top || control.right <= notice.left || control.left >= notice.right),
          compact:field.top >= area.top && field.top - area.top < 40,
          viewer:box("#pin-viewer-heading").bottom <= visibleEnd + 1
        };
      });
      assert.deepEqual(result, {tagline:true,notice:true,compact:true,viewer:true},
        name + " " + size.width + "x" + size.height + " " + JSON.stringify(result));
      await measureTheme(page,name + " " + size.width,findings);
    }
  }
  assert.deepEqual([...findings], []);
});

test("embedded Pin header keeps the tagline clear of Connect controls without preview styling", async t => {
  const { tab } = await signedBrowser(t);
  const { page, visit, paths, errors } = await tab();
  await visit("#pin");
  assert.equal(await page.locator("#preview-source,.preview-palettes").count(), 0);
  for (const width of [...themeWidths, 619, 620]) {
    await page.setViewportSize(themeSize(width));
    const fits = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const title = box(".brand-name"), tagline = box(".brand-tagline");
      const icons = box(".connect-icons"), actions = box(".app-header-actions");
      const header = box(".app-header");
      const separated = innerWidth <= 429
        ? Math.max(tagline.bottom, actions.bottom) <= icons.top && Math.max(title.right, tagline.right) <= actions.left &&
          icons.bottom <= box(".app-status").top
        : Math.max(title.right, tagline.right) <= icons.left && icons.right <= actions.left;
      return title.bottom <= tagline.top && tagline.bottom <= box(".app-status").top &&
        separated && Math.abs(icons.left + icons.right - header.left - header.right) <= 1 &&
        actions.right <= innerWidth && box("#cid-input").top - box("main").top < 40;
    });
    assert.ok(fits, "Embedded interface at " + width);
  }
  assert.deepEqual([paths,errors],[[],[]]);
});

test("theme preview checks wallet geometry and Downloads from the unpaired Connect tab", {timeout:90000}, async t => {
  const { tab } = await signedBrowser(t, { themes: true });
  const { page, visit, paths, errors } = await tab();
  await visit("#storage/personal");
  const at = id => page.locator("#" + id);
  const origin = page.url();
  const issues = new Set();
  const official = "https://github.com/ipfs/ipfs-desktop/releases";
  const links = page.locator("#setup-intro a[target], #app-settings .desktop-install");
  assert.equal(await links.count(), 3);
  for (const link of await links.all()) {
    assert.equal(await link.getAttribute("href"), official);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
    assert.match(await link.getAttribute("aria-label"), /new tab/);
    assert.equal(await link.locator("svg[aria-hidden=true]").count(), 1);
  }
  assert.equal(await at("setup-intro").textContent(),
    "IPFS Desktop runs your node. PinHive Connect securely connects it to PinHive. You can follow this guide without either app.");
  for (const width of [320, 375, 390, 430, 768, 1366]) {
    await page.setViewportSize(themeSize(width));
    for (let i=0; i<themeNames.length; i++) {
      await swatch(page,i).click();
      await at("setup-connect-download").press("Enter");
      const heading = page.locator("#settings-downloads[open] > summary");
      assert.ok(await heading.evaluate(el => el === document.activeElement && el.matches(":focus-visible") &&
        getComputedStyle(el).outlineStyle !== "none" && el.getBoundingClientRect().top >= 0));
      assert.equal(page.url(), origin);
      assert.ok(await at("download-connect").isDisabled());
      assert.equal(await at("settings-downloads").locator("a:not(.desktop-install),input,form").count(),0);
      const cards = at("settings-downloads").locator(".download-entry");
      assert.deepEqual(await cards.locator("h3").allTextContents(), ["IPFS Desktop", "PinHive Connect"]);
      assert.deepEqual(await cards.locator(".download-action").allTextContents(), ["Download", "Download"]);
      assert.ok(await cards.evaluateAll(entries => entries.every(card => {
        const box = selector => card.querySelector(selector).getBoundingClientRect();
        const name = box("h3"), version = box(".download-version"), action = box(".download-action");
        return card.scrollWidth <= card.clientWidth && name.bottom <= version.top &&
          action.left >= name.right && action.top < version.bottom && action.height >= 44;
      })), `Downloads layout at ${width}px`);
      await page.keyboard.press("Tab");
      assert.ok(await page.locator("#settings-downloads .desktop-install").evaluate(el => el === document.activeElement));
      await page.locator("#settings-downloads .help-topic summary").press("Enter");
      await measureTheme(page, "download details", issues);
      await page.keyboard.press("Escape");
      assert.ok(await at("setup-connect-download").evaluate(el=>el===document.activeElement));
      await at("connect-wallet-button").click();
      await at("verify-access").waitFor();
      const layout = await at("wallet-dropdown").evaluate(el => {
        const buttons = [...el.querySelectorAll(".wallet-verification-actions .button")];
        const boxes = buttons.map(b=>b.getBoundingClientRect());
        const [verify,token,wallet] = boxes;
        return {
          within: el.scrollWidth <= el.clientWidth + 1 && boxes.every(b => b.height >= 44 && b.width >= 44),
          aligned: verify.x===token.x && Math.abs(token.width-wallet.width)<1 && Math.abs(wallet.right-verify.right)<1 &&
            boxes.every(b=>Math.abs(b.height-verify.height)<1) && el.querySelector("#settings-wallet-button").hidden,
          columns: token.y === wallet.y ? 2 : 1,
          typography: new Set(buttons.map(b=>getComputedStyle(b).fontSize)).size
        };
      });
      assert.deepEqual(layout, {within:true, aligned:true, columns:width<360?1:2, typography:1}, width+" "+themeNames[i]);
      await page.keyboard.press("Tab");
      assert.ok(await at("wallet-provider-select").evaluate(el=>el===document.activeElement));
      await page.keyboard.press("Tab");
      assert.ok(await at("copy-wallet-address").evaluate(el=>el.matches(":focus-visible")));
      await page.keyboard.press("Tab");
      assert.ok(await at("verify-access").evaluate(b=>b.matches(":focus-visible.button-primary")));
      await page.keyboard.press("Escape");
    }
  }
  await at("connect-wallet-button").click();
  await at("verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  assert.ok(await at("verify-access").isHidden());
  assert.ok(await at("settings-wallet-button").evaluate(el =>
    el.getBoundingClientRect().height >= 44 && el.getBoundingClientRect().top > document.getElementById("wallet-etherscan").getBoundingClientRect().bottom));
  await at("settings-wallet-button").click();
  assert.ok(await at("settings-wallet-button").isHidden());
  assert.ok(await at("copy-wallet-address").isHidden());
  const notice = page.locator("#toast-stack .toast").filter({ hasText: "Wallet disconnected in this tab" });
  assert.ok(await notice.isVisible());
  await at("verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  assert.ok(await notice.isHidden());
  await checkDisconnected(page);
  assert.deepEqual([paths,errors,[...issues]],[[],[],[]]);
});

test("theme preview preserves the active route, draft and scroll with keyboard and reload", async t => {
  const page = await openPreview(browser, "verified", "viewer", true);
  t.after(() => page.context().close());
  assert.deepEqual(page.viewportSize(), {width: 1280, height: 720});
  await page.setViewportSize({ width: 375, height: 745 });
  const field = page.locator("#cid-input");
  const long = "ipfs://" + cid + "/" + "file".repeat(170);
  await field.fill(long);
  const route = page.url();
  const offset = await page.locator("main").evaluate(el => { el.scrollTop = 110; return el.scrollTop; });
  assert.ok(offset > 0);
  await swatch(page, 0).press("ArrowRight");
  assert.equal(await swatch(page, 1).getAttribute("aria-checked"), "true");
  assert.ok(await swatch(page, 1).evaluate(b => b.matches(":focus-visible") && getComputedStyle(b).outlineStyle !== "none"));
  await swatch(page, 1).press("End");
  assert.equal(await field.inputValue(), long);
  assert.equal(await page.locator("main").evaluate(el => el.scrollTop), offset);
  assert.equal(page.url(), route);
  assert.equal(await page.locator("#moop-status-badge").textContent(), "MOOP Verified");
  assert.equal(await page.evaluate(() => localStorage.getItem("pinhive.preview.palette")), "Bloom Hive");
  await page.locator("#explore-tab").click();
  await page.reload();
  assert.equal(await swatch(page, 3).getAttribute("aria-checked"), "true");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "light");
  assert.match(await page.locator("#preview-source").textContent(), /Offline preview/);
  await page.evaluate(() => localStorage.setItem("pinhive.preview.palette", "unknown"));
  await page.reload();
  assert.equal(await swatch(page, 0).getAttribute("aria-checked"), "true");
  await page.locator("#pin-tab").click();
  await page.setViewportSize({width:390,height:375});
  await field.fill(long);
  await field.scrollIntoViewIfNeeded();
  assert.ok(await field.evaluate(el => el.matches(":focus") && el.getBoundingClientRect().top >= 0 &&
    el.getBoundingClientRect().bottom <= document.querySelector(".app-tabs").getBoundingClientRect().top));
});

test("theme preview shows named swatches on hover and distinguishes selection from keyboard focus", async t => {
  const page = await openPreview(browser, "guest", undefined, true);
  t.after(() => page.context().close());
  for (const [i, name] of themeNames.entries()) {
    const button = swatch(page, i);
    const label = button.locator("span");
    await button.hover();
    assert.equal(await label.innerText(), name);
    assert.ok(await label.isVisible());
    assert.equal(await label.evaluate(el => getComputedStyle(el).pointerEvents), "none");
    await button.click();
    assert.equal(await page.locator('.preview-palettes [aria-checked="true"]').count(), 1);
    assert.ok(await button.evaluate(el => {
      const chip = getComputedStyle(el, "::before");
      return chip.borderRadius === "50%" && chip.outlineStyle === "solid" &&
        el.clientWidth >= 44 && el.clientHeight >= 44 && parseFloat(chip.width) < el.clientWidth;
    }));
    await button.press("Escape");
    assert.ok(await label.isHidden());
  }
});

test("theme preview measures public workspaces, opening, settings, help and installation", { timeout: 180000 }, async t => {
  const page = await openPreview(browser, "guest", "opening", true);
  t.after(() => page.context().close());
  await page.reload();
  assert.match(await page.locator("#opening-status").textContent(), /grants no access/);
  const errors = new Set();
  page.on("pageerror", e => errors.add(e.name));
  page.on("request", request => {
    if (new URL(request.url()).origin !== "https://preview.pinhive.invalid") errors.add("external request");
  });
  await page.evaluate(() => {
    window.themeViolations = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.themeViolations.push([event.effectiveDirective, event.blockedURI, event.sourceFile]);
    });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const contrast = [];
  for (const width of themeWidths) {
    await page.setViewportSize(themeSize(width));
    for (let i = 0; i < themeNames.length; i++) {
      await swatch(page, i).click();
      assert.equal(await page.locator("html").getAttribute("data-palette"), String(i));
      assert.ok(await swatch(page,i).evaluate(el=>getComputedStyle(el).transitionDuration === "0s"));
      const ratio = await minimumThemeContrast(page);
      assert.ok(ratio >= 4.5);
      if (width === themeWidths[0]) contrast.push(ratio.toFixed(2));
      await swatch(page,i).press("ArrowRight");
      await swatch(page,(i+1)%themeNames.length).press("ArrowLeft");
      assert.ok(await swatch(page,i).evaluate(el=>el.matches(":focus-visible") && el.getAttribute("aria-checked")==="true"));
      for (const tab of ["pin","explore","my-hive","my-requests","my-publications","my-pins","storage","storage-community","storage-personal"]) {
        await page.locator("#" + tab + "-tab").click();
        assert.equal(await page.locator("#" + tab + "-tab").getAttribute("aria-selected"),"true");
        await measureTheme(page, tab, errors);
      }
      const route = page.url();
      await page.locator("#setup-intro a[target]").click();
      assert.equal(page.url(), route);
      await page.locator("#setup-connect-download").click();
      assert.equal(page.url(), route);
      assert.ok(await page.locator("#settings-downloads[open] #download-connect").isDisabled());
      await measureTheme(page, "installation", errors);
      await page.locator("#settings-downloads .desktop-install").click();
      assert.equal(page.url(), route);
      await page.locator('[data-settings-section="connection"] > summary').press("Enter");
      assert.ok(await page.locator("#settings-downloads").evaluate(el => !el.open));
      await measureTheme(page, "IPFS settings", errors);
      await page.locator('[data-settings-section="connection"] .desktop-install').click();
      await page.locator('[data-settings-section="connection"] [data-open-settings="downloads"]').press("Enter");
      assert.ok(await page.locator("#settings-downloads[open] > summary").evaluate(el => el === document.activeElement));
      assert.equal(page.url(), route);
      await page.locator('[data-settings-section="connection"] > summary').press("Enter");
      await page.getByRole("button", {name:"Connection troubleshooting"}).press("Enter");
      assert.ok(await page.locator("#guide-troubleshoot").evaluate(el=>el.open && el.contains(document.activeElement)));
      await page.keyboard.press("Escape");
      await page.locator("#settings-button").click();
      await page.locator("#app-settings").waitFor();
      await measureTheme(page, "settings", errors);
      await page.locator("#help-guides summary").first().click();
      await page.locator("#guide-start > summary").click();
      await measureTheme(page, "help", errors);
      await page.locator('#guide-start [data-open-settings="downloads"]').press("Enter");
      assert.ok(await page.locator("#settings-downloads[open] > summary").evaluate(el => el === document.activeElement));
      assert.ok(await page.locator("#download-connect").isDisabled());
      assert.equal(page.url(), route);
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#app-settings").isVisible(), false);
    }
  }
  console.log("minimum token contrast", contrast);
  // Explore's configured IPNS lookups must be refused before any network request.
  const expected = ["https://ipfs.io", "https://gateway.pinata.cloud"]
    .map(origin => origin + "/ipns/" + FOUNDING_PUBLICATION_SOURCE.name);
  for (const [directive, uri, source] of await page.evaluate(() => window.themeViolations)) {
    assert.equal(directive, "connect-src");
    assert.equal(source, "https://preview.pinhive.invalid/js/gateway.js");
    assert.ok(expected.includes(uri));
  }
  assert.deepEqual([...errors], []);
});

test("theme preview signed dashboard and preservation feedback remain separate from theme choice", {timeout:90000}, async t => {
  const { page, state, root, errors } = await approvedDashboard(t, { themes: true });
  const issues = new Set();
  for (const width of themeWidths) {
    await page.setViewportSize(themeSize(width));
    for (let i=0; i<themeNames.length; i++) {
      await swatch(page,i).click();
      await measureTheme(page,"dashboard",issues);
    }
  }
  assert.equal(state.writes,0);
  assert.deepEqual(state.decisions,[]);
  await page.setViewportSize({width:375,height:844});
  await page.locator("#pin-tab").click();
  await page.locator("#cid-input").fill(root.cid.toString());
  await page.locator("[data-connect-action=cache]").click();
  await waitForText(page,".static-viewer","Read from the node cache");
  const inspect = async label => {
    for (const width of themeWidths) {
      await page.setViewportSize(themeSize(width));
      for (let i=0;i<themeNames.length;i++) {
        await swatch(page,i).click();
        await measureTheme(page,label,issues);
      }
    }
  };
  await inspect("viewer");
  await page.getByText("Close viewer",{exact:true}).click();
  await page.locator("[data-connect-action=personal]").click();
  await waitForText(page,"[data-connect-result]","Recursive pin and content verified");
  await inspect("receipt");
  assert.match(await page.locator("[data-connect-result]").first().textContent(), /Recursive pin and content verified/);
  assert.equal(state.writes,1);
  assert.deepEqual(state.decisions,["view-cache","personal-review","personal-recursive"]);
  assert.deepEqual(errors,[]);
  assert.deepEqual([...issues],[]);
});

test("theme preview unifies folder, file and website controls across portrait and landscape", {timeout:120000}, async t => {
  const page = await openPreview(browser,"verified","directory",true);
  t.after(() => page.context().close());
  await page.emulateMedia({ reducedMotion:"reduce" });
  const viewer = page.locator(".static-viewer");
  const press = name => viewer.getByRole("button", {name,exact:true}).click();
  const findings = new Set();
  const sizes = [...themeWidths.map(themeSize), {width:568,height:320}, {width:844,height:390}];
  const check = async state => {
    for (const size of sizes) {
      await page.setViewportSize(size);
      for (const [i,theme] of themeNames.entries()) {
        await swatch(page,i).click();
        const label = [state,theme,size.width].join(" ");
        await measureTheme(page,label,findings);
        const geometry = await viewer.evaluate(panel => {
          const rect = selector => panel.querySelector(selector).getBoundingClientRect();
          const area = rect(".viewer-content"), details = rect(".viewer-details");
          const below = details.top >= area.bottom && Math.abs(details.width-area.width)<1;
          const side = details.left >= area.right;
          const facts = [...panel.querySelectorAll(".viewer-facts > div")].map(el => el.getBoundingClientRect());
          if (facts.length !== 4 || facts[0].top !== facts[1].top || facts[2].top !== facts[3].top ||
              facts[2].top < facts[0].bottom || facts[0].left !== facts[2].left) return false;
          return (panel.clientWidth < 608 ? below : side) &&
            [...panel.querySelectorAll(".viewer-content,.viewer-toolbar,.viewer-nav,.viewer-details,.viewer-facts,.viewer-name")]
              .every(el => el.scrollWidth <= el.clientWidth + 1);
        });
        if (!geometry) findings.add(label + " viewer geometry");
      }
    }
  };
  await press("Info");
  await viewer.locator("details[open]").waitFor();
  await press("Grid");
  await check("folder");
  await press("File · README.txt");
  await viewer.locator("pre").waitFor();
  await check("file");
  await press("Back");
  await press("Preview index.html");
  await viewer.locator("iframe").waitFor();
  await check("site");
  assert.deepEqual([...findings],[]);
});

test("theme preview never enters a rendered site or changes a wallet decision", async t => {
  const limited = await openPreview(browser, "insufficient", undefined, true);
  t.after(() => limited.context().close());
  const page = await openPreview(browser, "verified", "PinHive", true);
  t.after(() => page.context().close());
  const frame = page.locator(".static-viewer iframe");
  const issues = new Set();
  for (let i = 0; i < themeNames.length; i++) {
    await limited.setViewportSize(themeSize(320));
    await swatch(limited, i).click();
    assert.equal(await limited.locator("#moop-status-badge").textContent(), "Insufficient balance");
    assert.ok(await limited.locator("#storage-dashboard").isHidden());
    await measureTheme(limited, "insufficient", issues);
    await page.setViewportSize(themeSize([320, 390, 768, 375][i]));
    await swatch(page, i).click();
    await measureTheme(page, "static site", issues);
    assert.ok(await frame.evaluate(el => el.getBoundingClientRect().height >= innerHeight * .55));
    await page.locator(".static-viewer").evaluate(el => el.scrollIntoView({block: "start"}));
    assert.ok(await page.evaluate(() => {
      const nav = document.querySelector(".app-tabs").getBoundingClientRect();
      return document.querySelector(".app-header").getBoundingClientRect().top >= 0 &&
        (innerWidth >= 760 || Math.abs(nav.bottom - innerHeight) <= 1);
    }));
    assert.equal(await frame.getAttribute("sandbox"), "");
    assert.equal(await frame.contentFrame().locator("html[data-palette], .preview-palettes").count(), 0);
    assert.ok(await frame.evaluate(el => el.contentDocument === null));
    assert.match(await page.locator("#preview-source").textContent(), /Synthetic PinHive/);
  }
  assert.deepEqual([...issues], []);
});

test("theme preview keeps short screens, focus and the MOOP permission dialog usable", {timeout:60000}, async t => {
  const page = await openPreview(browser,"guest",undefined,true);
  t.after(() => page.context().close());
  const issues = new Set();
  for (const [width,height] of [[320,568],[390,340],[740,360],[844,390],[1024,768]]) {
    await page.setViewportSize({width,height});
    for (let i=0;i<themeNames.length;i++) {
      await swatch(page,i).click();
      await page.locator("#pin-tab").click();
      const input = page.locator("#cid-input");
      await input.fill(cid);
      await input.scrollIntoViewIfNeeded();
      await measureTheme(page,"compact",issues);
      await page.locator("#inspect-offline-cid").click();
      const dialog = page.locator("#moop-dialog");
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(d => d.matches(":modal") && d.contains(document.activeElement) &&
        d.getBoundingClientRect().top >= 0 && d.getBoundingClientRect().bottom <= innerHeight));
      await measureTheme(page,"dialog",issues);
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      assert.ok(await page.locator("#inspect-offline-cid").evaluate(el=>el===document.activeElement));
    }
  }
  assert.deepEqual([...issues],[]);
});
/* END: Isolated theme and mobile review */

/* START: Integrated readings and preservation with synthetic owner decisions */
async function approvedDashboard(t, settings = {}) {
  const setup = await signedBrowser(t, { operations: true, readings: shareReading, ...settings });
  const { page, visit, errors, paths } = await setup.tab();
  await visit();
  await waitForText(page, "#connect-trial-reading", "Node identity verified");
  await page.keyboard.press("Escape");
  await verifyMoop(page);
  const dashboard = page.locator("#storage-dashboard");
  if (!await dashboard.evaluate(el => el.open)) await dashboard.locator("summary").click();
  await page.locator("#node-bytes").waitFor();
  return { ...setup, page, errors, paths };
}

test("integrated dashboard refresh separates measured traffic, missing readings and planning", async t => {
  const sample = (bytes, incoming, outgoing) => "S A " + Buffer.from(JSON.stringify({
    recursive: { records: 3, count: 2, cids: null }, direct: { records: 1, count: 1, cids: null },
    repository: { bytes, target: 1000000 }
  })).toString("base64url") + " " + (Date.now() - 1000) + " 60000 " + incoming + " " + outgoing;
  let checks = 0;
  const { page, state, local, errors } = await approvedDashboard(t, {
    readings: sample(250000, 60000, 30000), refresh: () => ++checks === 1 ? sample(510000, 0, 0) : null
  });
  const value = key => page.locator("#node-" + key).textContent();
  assert.equal(await value("repository-share"), "25%");
  assert.equal(await value("bandwidth-share"), "66.7%");
  assert.equal(await value("recursive"), "3");
  assert.equal(await value("unique-recursive"), "2");
  assert.equal(await value("total-in"), "60 kB");
  assert.equal(await value("total-out"), "30 kB");
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
      [...document.querySelectorAll("main,#storage-dashboard,#node-activity")].every(el =>
        el.scrollWidth <= el.clientWidth + 1)), true, "Dashboard overflow at " + width);
  }
  const refresh = page.locator("#connect-trial-compact-refresh");
  await refresh.press("Enter");
  await waitForText(page, "#node-repository-share", "51%");
  assert.equal(await value("total-in"), "0 bytes");
  assert.equal(await value("bandwidth-share"), "—");
  await refresh.click();
  await page.waitForFunction(() => document.getElementById("connect-trial-status").textContent.includes("Wait 30"));
  assert.equal(checks, 1);
  state.tick += 30001;
  await refresh.click();
  await page.waitForFunction(() => document.getElementById("node-bytes").dataset.state === "stale");
  assert.equal(checks, 2);
  assert.match(await value("activity-status"), /Historical/);
  await local.worker.dispatch("revoke");
  await page.waitForFunction(() => document.getElementById("node-bytes").textContent === "—");
  await checkDisconnected(page);
  assert.deepEqual(errors, []);
});

test("integrated dashboard distinguishes small overages and nonzero outgoing traffic from exactly 100 percent", async t => {
  const readings = "S A " + Buffer.from(JSON.stringify({
    recursive: { records: 0, count: 0, cids: null }, direct: { records: 0, count: 0, cids: null },
    repository: { bytes: 1000001, target: 1000000 }
  })).toString("base64url") + " " + (Date.now() - 1000) + " 60000 999999 1";
  const { page } = await approvedDashboard(t, { readings });
  assert.deepEqual(await page.locator("#node-repository-share,#node-bandwidth-share").allTextContents(),
    [">100%", "<100%"]);
});

test("integrated dashboard runs approved traffic and monitoring without treating samples as PinHive spend", async t => {
  const { page, state, local, errors } = await approvedDashboard(t);
  const click = key => page.locator("[data-connect-action=" + key + "]").click();
  await click("traffic");
  await waitForText(page, "#storage-dashboard", "Overall IPFS totals");
  await waitForText(page, "#storage-dashboard", "3.46 kB");
  assert.match(await page.locator("#connect-trial-brief").textContent(), /^1 pin record ·/);
  await waitForText(page, "#storage-dashboard", "123 bytes");
  assert.equal(state.saved, undefined);
  await click("monitor");
  await waitForText(page, "#storage-dashboard", "Overall IPFS activity");
  await waitForText(page, "#storage-dashboard", "PinHive accounts for its own operations separately");
  assert.equal(state.saved.revision, 1);
  await click("stop");
  await page.locator("[data-connect-action=traffic]").waitFor();
  assert.deepEqual(state.decisions, ["traffic-sample", "monitor-session"]);
  await local.worker.dispatch("revoke");
  await page.waitForFunction(() => document.getElementById("connect-trial-website").dataset.confirmed === "false");
  await checkDisconnected(page);
  assert.deepEqual(errors, []);
});

test("integrated dashboard requires a deliberate root for preservation of a nested link", async t => {
  const { page, state, root, errors } = await approvedDashboard(t);
  await page.locator("#pin-tab").click();
  await page.locator("#cid-input").fill("ipfs://" + root.cid + "/guide/index.html");
  const pin = page.locator("[data-connect-action=personal]");
  await pin.click();
  await page.waitForFunction(() => !document.querySelector("[data-connect-action=personal]").disabled);
  await page.locator("#use-root-cid").waitFor();
  await page.locator("[data-connect-action=verify]").click();
  assert.deepEqual(state.decisions, []);
  assert.equal(state.writes, 0);
  await page.locator("#use-root-cid").click();
  assert.equal(await page.locator("#cid-input").inputValue(), root.cid.toString());
  assert.deepEqual(state.decisions, []);
  await pin.click();
  await waitForText(page, "[data-connect-result]", "Recursive pin and content verified");
  await page.locator("#connect-trial-website").click();
  await page.locator("#connect-trial-disconnect").click();
  await waitForText(page, "#connect-trial-status", "Disconnected.");
  assert.equal(await page.locator("[data-connect-result]:visible").count(), 0);
  assert.deepEqual(errors, []);
});

test("integrated dashboard carries approved retrieval through preservation, duplicate refusal and readback", async t => {
  const { page, state, root, errors, local } = await approvedDashboard(t);
  await page.locator("#pin-tab").click();
  const field = page.locator("#cid-input");
  await field.fill(root.cid.toString());
  const button = action => page.locator("[data-connect-action=" + action + "]");
  await button("cache").click();
  await waitForText(page, ".static-viewer", "Read from the node cache");
  await page.locator(".static-viewer").getByRole("button", {name:"Preserve", exact:true}).click();
  await waitForText(page, "#pin-cid-message", "No pin or request");
  assert.deepEqual(state.decisions, ["view-cache"]);
  assert.equal(state.writes, 0);
  assert.equal(await field.inputValue(), root.cid.toString());
  assert.ok(await button("personal").evaluate(el => el === document.activeElement));
  await button("personal").click();
  await page.waitForFunction(() => !document.querySelector("[data-connect-action=personal]").disabled);
  assert.deepEqual(state.decisions, ["view-cache", "personal-review", "personal-recursive"]);
  assert.equal(state.writes, 1);
  const status = page.locator("span:has(> [data-connect-action=personal]) + [data-connect-result]");
  assert.match(await status.textContent(), /Recursive pin and content verified/);
  await button("personal").click();
  await page.waitForFunction(() => !document.querySelector("[data-connect-action=personal]").disabled);
  assert.equal(state.writes, 1);
  assert.doesNotMatch(await status.textContent(), /Recursive pin and content verified/);
  await button("verify").click();
  await page.waitForFunction(() => !document.querySelector("[data-connect-action=verify]").disabled);
  assert.match(await status.textContent(), /Recursive pin and content verified/);
  await field.fill(cid);
  assert.equal(await status.textContent(), "");
  await local.worker.dispatch("revoke");
  await page.waitForFunction(() => document.getElementById("connect-trial-website").dataset.confirmed === "false");
  await checkDisconnected(page);
  assert.deepEqual(errors, []);
});

test("integrated dashboard withholds success after a declined pin or failed capacity check", async t => {
  for (const failure of ["declined", "full"]) {
    const { page, state, root, errors } = await approvedDashboard(t);
    const allow = state.consent;
    state.full = failure === "full";
    state.consent = prompt => allow(prompt) && !(failure === "declined" && prompt.requiresWrite);
    await page.locator("#pin-tab").click();
    await page.locator("#cid-input").fill(root.cid.toString());
    await page.locator("[data-connect-action=personal]").click();
    await page.waitForFunction(() => !document.querySelector("[data-connect-action=personal]").disabled);
    const outcome = await page.locator("span:has(> [data-connect-action=personal]) + [data-connect-result]").textContent();
    assert.match(outcome, /Pin unconfirmed|No new pin confirmed|allowance is full/);
    assert.doesNotMatch(outcome, /Recursive pin and content verified/);
    if (failure === "declined") {
      assert.deepEqual(state.decisions, ["personal-review", "personal-recursive"]);
      assert.equal(state.calls.filter(call => call === "retrieve").length, 1);
    }
    assert.equal(state.writes, 0);
    assert.equal(state.records.size, 0);
    assert.deepEqual(errors, []);
  }
});

test("integrated dashboard reports an interrupted receipt without retry or credit across reconnection", async t => {
  const { page, state, root, tab, local, errors } = await approvedDashboard(t);
  state.lostReceipt = true;
  const openPin = async p => {
    await p.locator("#pin-tab").click();
    await p.locator("#cid-input").fill(root.cid.toString());
  };
  await openPin(page);
  await page.locator("[data-connect-action=personal]").click();
  await waitForText(page, "[data-connect-result]", "Unresolved operation");
  assert.equal(state.writes, 1);
  assert.equal(state.records.get(root.cid.toString()).unresolved, true);
  await local.worker.dispatch("revoke");
  await page.waitForFunction(() => document.getElementById("connect-trial-website").dataset.confirmed === "false");
  assert.equal(await page.locator("[data-connect-result]:visible").count(), 0);
  await local.relaunch();
  const next = await tab();
  await next.visit();
  await waitForText(next.page, "#connect-trial-reading", "Node identity verified");
  await next.page.keyboard.press("Escape");
  await verifyMoop(next.page);
  await openPin(next.page);
  await next.page.locator("[data-connect-action=verify]").click();
  await waitForText(next.page, "[data-connect-result]", "No new credit or retry");
  assert.equal(state.writes, 1);
  assert.equal(state.calls.filter(call => call === "retrieve").length, 1);
  assert.deepEqual([...errors, ...next.errors], []);
});
/* END: Integrated readings and preservation with synthetic owner decisions */

test("Inspect CID distinguishes signed observation from retrieval authority", async t => {
  const { tab, state } = await signedBrowser(t, { restricted: true });
  const { page, visit } = await tab();
  await visit();
  await waitForText(page, "#connect-trial-reading", "Node identity verified");
  await page.keyboard.press("Escape");
  await page.locator("#pin-tab").click();
  await page.locator(".viewer-guide").getByRole("button", { name: "Connect", exact: true }).click();
  await waitForText(page, ".viewer-guide h3", "Retrieval unavailable");
  assert.equal(await page.locator(".viewer-guide").getByRole("button").count(), 0);
  assert.ok(await page.locator('[data-connect-action="viewer"]').isHidden());
  assert.deepEqual(state.calls, []);
});

test("Inspect CID cancels during recheck, recovers from refused retrieval and drops revoked access", async t => {
  const { tab, local, root, state } = await signedBrowser(t);
  const { page, visit, errors } = await tab();
  await visit();
  await waitForText(page, "#connect-trial-reading", "Node identity verified");
  await page.keyboard.press("Escape");
  await page.locator("#pin-tab").click();
  await page.locator(".viewer-guide").getByRole("button", { name: "Connect", exact: true }).click();
  await waitForText(page, ".viewer-guide h3", "Ready to explore");
  await page.locator("#cid-input").fill(root.cid.toString());
  const retrieve = page.getByRole("button", { name: "Retrieve Content" });
  await page.evaluate(() => {
    const rpc = window.previewRequest;
    window.previewRequest = async args => {
      window.previewRequest = rpc;
      await new Promise(resolve => { window.resumeCheck = resolve; });
      return rpc(args);
    };
  });
  await retrieve.click();
  await waitForText(page, ".static-viewer h3", "Retrieving content");
  await page.waitForFunction(() => Boolean(window.resumeCheck));
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await waitForText(page, "#offline-cid-status", "Inspection cancelled");
  await page.evaluate(() => window.resumeCheck());
  assert.deepEqual(state.calls, []);
  state.consent = () => false;
  await retrieve.click();
  await waitForText(page, "#offline-cid-status", "Content unavailable");
  assert.deepEqual(state.calls, ["consent"]);
  assert.ok(await retrieve.isVisible());
  await local.worker.dispatch("revoke");
  await waitForText(page, ".viewer-guide h3", "Connect your node");
  assert.ok(await retrieve.isHidden());
  assert.deepEqual(errors, []);
});

test("embedded operations use browser signatures and independent CAR checks through the private worker", async t => {
  const { root, state, local, integratedOrigin, tab } = await signedBrowser(t);
  const { page, errors } = await tab();
  try {
    await page.goto(integratedOrigin + "/" + local.fragment);
    await page.waitForSelector("[data-connect-action=viewer]:not([hidden])", { state: "attached" });
    await page.keyboard.press("Escape");
    await page.locator("#connect-wallet-button").click();
    await page.locator("#verify-access").click();
    await waitForText(page, "#moop-status-badge", "MOOP Verified");
    await page.keyboard.press("Escape");
    await page.locator("#pin-tab").click();
    await page.locator("#cid-input").fill("ipfs://" + root.cid + "/%2e%2e");
    await page.getByRole("button", { name: "Retrieve Content" }).click();
    await waitForText(page, "#offline-cid-status", "Check the CID and file path");
    assert.deepEqual(state.calls, []);
    const nested = "ipfs://" + root.cid + "/guide/index.html";
    await page.locator("#cid-input").fill(nested);
    await page.locator("#cid-input").press("Enter");
    assert.equal(await page.locator("#cid-input").inputValue(), nested);
    assert.ok(await page.locator('[data-connect-action="cache"]').evaluate(el => el === document.activeElement));
    assert.deepEqual(state.calls, []);
    await page.locator("#preview-entered-cid").click();
    assert.equal(await page.locator("#cid-input").inputValue(), nested);
    assert.ok(await page.locator('[data-connect-action="cache"]').evaluate(el => el === document.activeElement));
    assert.deepEqual(state.calls, []);
    await page.locator("#cid-input").fill(root.cid.toString());
    await page.getByRole("button", { name: "Inspect cached content" }).click();
    await waitForText(page, ".static-viewer", "Read from the node cache. Pin status unverified.");
    assert.deepEqual(state.calls, ["consent", "local"]);
    await page.getByRole("button", { name: "Close viewer" }).click();
    await page.getByRole("button", { name: "Retrieve Content" }).click();
    await page.getByText("Folder · guide").waitFor();
    await waitForText(page, ".static-viewer", "Retrieved through Connect and checked against the node cache.");
    assert.deepEqual(state.calls, ["consent", "local", "consent", "retrieve", "local"]);
    assert.deepEqual(errors, []);
    await page.getByRole("button", { name: "Preview index.html" }).click();
    assert.equal(await page.locator(".static-viewer iframe").getAttribute("sandbox"), "");
    await page.frameLocator(".static-viewer iframe").getByText("Community preservation").waitFor();
    assert.deepEqual(state.calls, ["consent", "local", "consent", "retrieve", "local"]);
    await page.locator("#cid-input").fill(cid);
    assert.equal(await page.locator(".static-viewer").count(), 0);
    // Playwright's serviceWorkers: "block" init script probes navigator.serviceWorker
    // even in opaque frames. Edge may reject just that probe when the frame loads.
    if (errors.length) assert.deepEqual(errors, [
      "SecurityError: Failed to read the 'serviceWorker' property from 'Navigator': " +
      "Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag."
    ]);
  } catch (error) {
    t.diagnostic(JSON.stringify({ errors, calls: state.calls, status: await page.locator(
      "#offline-cid-status,#connect-trial-status,#connect-trial-reading").allTextContents() }));
    throw error;
  }
});

/* START: Synthetic offline static viewer */
test("static viewer formats binary units without losing exact byte counts", async t => {
  const { page } = await fixture(t, { verified: true });
  const child = await block(Buffer.alloc(1536, 65));
  const root = await viewerParent([["report.txt", child]]);
  await page.locator("#cid-input").fill(root.cid.toString());
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".viewer-import input").setInputFiles({
    name: "sizes.car", mimeType: "application/octet-stream", buffer: viewerArchive(root, child)
  });
  const size = page.locator(".viewer-bytes");
  await size.waitFor();
  assert.match(await size.innerText(), /1[.,]5 KiB/);
  await page.getByRole("button", { name: "File · report.txt" }).click();
  await page.locator(".static-viewer pre").waitFor();
  await page.getByRole("button", { name: "Info", exact: true }).click();
  assert.match(await page.locator(".viewer-facts").innerText(), /1[.,]5 KiB \(1\D?536 bytes\)/);
});

test("static viewer saves exact multipart bytes and selects only the inspected child for review", async t => {
  const { page, mock } = await fixture(t, { verified:true });
  const part = await block("This is plain text.\r\n");
  const file = await viewerParent([["",part],["",part]], false);
  const root = await viewerParent([["invoice.html",file]]);
  const field = page.locator("#cid-input");
  await field.fill(root.cid.toString());
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".viewer-import input").setInputFiles({
    name:"example.car", mimeType:"application/octet-stream", buffer:viewerArchive(root,file,part)
  });
  const viewer = page.locator(".static-viewer");
  const click = name => viewer.getByRole("button",{name,exact:true}).click();
  await viewer.locator(".static-directory").waitFor();
  assert.equal(await viewer.locator("#viewer-save").count(),0);
  await click("File · invoice.html");
  await viewer.locator("pre").waitFor();
  assert.equal(await viewer.locator("iframe").count(),0);
  await click("Info");
  await click("Copy CID");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), file.cid.toString());
  assert.equal(await viewer.locator(".viewer-identity").textContent().then(s => s.includes(file.cid.toString())),false);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  await click("Copy CID");
  await waitForText(page, ".viewer-identity code", file.cid.toString());
  const [download] = await Promise.all([page.waitForEvent("download"), click("Save file")]);
  assert.equal(download.suggestedFilename(),"pinhive-" + file.cid + ".bin");
  assert.deepEqual(await readFile(await download.path()), Buffer.concat([part.bytes,part.bytes]));
  await download.delete();
  await click("Preserve");
  await viewer.waitFor({state:"detached"});
  assert.equal(await field.inputValue(),file.cid.toString());
  assert.match(await page.locator("#pin-cid-message").textContent(), /No pin or request/);
  assert.equal(mock.signatures,0);
});

test("static viewer saves inert unsupported data only after fresh eligibility and an explicit gesture", async t => {
  const { page, mock } = await fixture(t, { verified:true });
  const item = await block([0,255,3,4]);
  await page.locator("#cid-input").fill(item.cid.toString());
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".viewer-import select").selectOption("block");
  await page.locator(".viewer-import input").setInputFiles({
    name:"misleading.png",mimeType:"image/png",buffer:item.bytes
  });
  await waitForText(page,".static-viewer","Preview unavailable");
  const save = page.locator("#viewer-save");
  const downloads = [];
  page.on("download", event => downloads.push(event.suggestedFilename()));
  await save.evaluate(b => b.click());
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  assert.deepEqual(await readFile(await download.path()),item.bytes);
  await download.delete();
  mock.balance = unit - 1n;
  await save.click();
  await page.locator(".static-viewer").waitFor({state:"detached"});
  assert.deepEqual(downloads,["pinhive-" + item.cid + ".bin"]);
});

test("static viewer bounds history to the open archive and renders thumbnails only on demand", async t => {
  const page = await openPreview(browser,"verified","directory",true);
  t.after(() => page.context().close());
  const viewer = page.locator(".static-viewer");
  const control = name => viewer.getByRole("button",{name,exact:true});
  const traffic = [];
  page.on("request", req => traffic.push(req.resourceType()));
  await control("Grid").click();
  await control("Folder · assets").click();
  await viewer.locator(".viewer-grid").waitFor();
  assert.equal(await viewer.locator("canvas").count(),0);
  await control("Thumbnails").click();
  await viewer.locator(".static-directory canvas").waitFor();
  assert.equal(await viewer.locator("canvas").count(),1);
  await control("Back").click();
  await control("Folder · guide").waitFor();
  await control("Forward").click();
  await control("File · icon.png").waitFor();
  assert.equal(await viewer.locator("canvas").count(),0);
  await control("Root folder").click();
  await control("File · README.txt").click();
  await viewer.locator("pre").waitFor();
  assert.ok(await control("Forward").isDisabled());
  await control("Save file").click();
  await waitForText(page,".viewer-message","Saving files is disabled");
  assert.deepEqual(traffic,[]);
});

test("static viewer serializes thumbnail and foreground decoding and drops cancelled waits", async t => {
  const page = await openPreview(browser, "verified", "directory", true);
  t.after(() => page.context().close());
  const viewer = page.locator(".static-viewer");
  const press = name => viewer.getByRole("button", { name, exact: true }).click();
  await press("Folder · assets");
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.calls = 0;
    window.createImageBitmap = async (...args) => {
      if (++window.calls % 2) await new Promise(resolve => { window.finishThumbnail = resolve; });
      return decode(...args);
    };
  });
  for (const expected of [1, 3]) {
    await press("Thumbnails");
    await page.waitForFunction(n => window.calls === n, expected);
    await press("File · icon.png");
    await waitForText(page, "#offline-cid-status", "Preparing the verified preview");
    assert.equal(await page.evaluate(() => window.calls), expected);
    if (expected === 3) await press("Cancel inspection");
    await page.evaluate(() => window.finishThumbnail());
    if (expected === 1) {
      await viewer.getByRole("img", { name: "icon.png" }).waitFor();
      assert.equal(await page.evaluate(() => window.calls), 2);
      await press("Back");
    }
  }
  await waitForText(page, "#offline-cid-status", "Inspection cancelled");
  assert.equal(await viewer.count(), 0);
  assert.equal(await page.evaluate(() => window.calls), 3);
});

test("static viewer supports keyboard navigation and narrow layouts through nested previews", async t => {
  const page = await openPreview(browser, "verified", "directory");
  t.after(() => page.context().close());
  const viewer = page.locator(".static-viewer");
  const press = (name, key = "Enter") => viewer.getByRole("button", { name, exact: true }).press(key);
  async function fits() {
    for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 720 });
      assert.equal(await viewer.evaluate(panel => document.documentElement.scrollWidth <= innerWidth + 1 &&
        panel.scrollWidth <= panel.clientWidth + 1 && panel.getBoundingClientRect().right <= innerWidth + 1),
      true, "Viewer overflow at " + width);
    }
  }
  await fits();
  await page.setViewportSize({ width: 320, height: 640 });
  await press("Folder · guide", "Space");
  await waitForText(page, ".static-viewer h4", "/guide");
  assert.equal(await viewer.locator("h4").evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Back");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Up one level");
  await press("Preview index.html");
  await viewer.locator("iframe").waitFor();
  await fits();
  await press("View source");
  await waitForText(page, ".static-viewer pre", "Getting started");
  await fits();
  await press("Static preview", "Space");
  await viewer.locator("iframe").waitFor();
  await press("Up one level");
  await viewer.getByRole("button", { name: "Preview index.html" }).waitFor();
  await press("Up one level");
  await press("File · README.txt");
  await waitForText(page, ".static-viewer pre", "Synthetic site for PinHive");
  assert.equal(await page.locator(".static-viewer pre").evaluate(el => getComputedStyle(el).maxHeight), "none");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "inspect-offline-cid");
  await waitForText(page, "#preview-source", "Only the address");
  assert.equal(await page.title(), "PinHive offline preview · verified");
});

test("static viewer rejects truncated data, retries CIDv0 paths and keeps unsupported bytes inert", async t => {
  const { page } = await fixture(t, { verified: true });
  const { root, car } = await website();
  const downloads = [];
  page.on("download", event => downloads.push(event.suggestedFilename()));
  const field = page.locator("#cid-input");
  await field.fill("ipfs://" + root.cid.toV0() + "/site/picture.png");
  const inspect = async buffer => {
    await page.locator("#inspect-offline-cid").click();
    await page.locator(".static-viewer input").setInputFiles({
      name: "sample.car", mimeType: "application/octet-stream", buffer
    });
  };
  await inspect(car.subarray(0, -1));
  await waitForText(page, "#offline-cid-status", "Cannot verify this content");
  await inspect(car);
  await waitForText(page, ".static-viewer h4", "/site/picture.png");
  await waitForText(page, ".static-viewer", "File verified in memory. Pin status unverified.");
  await page.getByRole("img", { name: "picture.png" }).waitFor();
  await page.getByRole("button", { name: "Root folder" }).click();
  await waitForText(page, ".static-viewer h4", "Root");
  const binary = await block([0, 255, 3, 4]);
  await field.fill(binary.cid.toString());
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".static-viewer select").selectOption("block");
  await page.locator(".static-viewer input").setInputFiles({
    name: "binary.html", mimeType: "text/html", buffer: binary.bytes
  });
  await waitForText(page, ".static-viewer", "Preview unavailable");
  assert.equal(await page.locator(".static-viewer :is(a,iframe,object,embed,canvas,pre,[download])").count(), 0);
  assert.deepEqual(downloads, []);
});

test("static viewer ignores a late read across rapid CID replacements", async t => {
  const { page } = await fixture(t, { verified: true });
  const old = await block("Earlier request"), latest = await block("New request");
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsArrayBuffer;
    FileReader.prototype.readAsArrayBuffer = function (file) {
      FileReader.prototype.readAsArrayBuffer = read;
      window.finishOld = () => new Promise(resolve => {
        this.addEventListener("loadend", () => resolve(), { once: true });
        read.call(this, file);
      });
    };
  });
  const load = async sample => {
    await page.locator("#cid-input").fill(sample.cid.toString());
    await page.locator("#inspect-offline-cid").click();
    await page.locator(".static-viewer select").selectOption("block");
    await page.locator(".static-viewer input").setInputFiles({
      name: "example.txt", mimeType: "text/plain", buffer: sample.bytes
    });
  };
  await load(old);
  await page.waitForFunction(() => typeof window.finishOld === "function");
  await waitForText(page, "#offline-cid-status", "Reading the selected file");
  await page.locator(".static-viewer [aria-busy=true]").waitFor({ state: "attached" });
  await page.locator("#cid-input").fill(cid);
  await load(latest);
  await waitForText(page, ".static-viewer pre", "New request");
  await page.evaluate(() => window.finishOld());
  assert.equal(await page.locator(".static-viewer pre").textContent(), "New request");
  assert.equal(await page.locator("#offline-cid-status").textContent(), "");
});

test("offline operator preview opens the verified CID directory before rendering", async t => {
  const page = await openPreview(browser, "verified", "directory");
  t.after(() => page.context().close());
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(await page.locator(".static-viewer iframe").count(), 0);
  await page.getByText("Folder · guide").click();
  await page.getByRole("button", { name: "Up one level" }).click();
  await page.getByText("Folder · guide").waitFor();
  await page.getByRole("button", { name: "Preview index.html" }).waitFor();
  await waitForText(page, "#preview-source", "Synthetic PinHive");
  await page.locator("#cid-input").fill(cid);
  assert.equal(await page.locator(".static-viewer").count(), 0);
  assert.equal(await page.title(), "PinHive offline preview · verified");
  await waitForText(page, "#preview-source", "Only the address");
});

test("offline operator preview accepts manual CID replacement and scoped plain text paste", async t => {
  const page = await openPreview(browser, "verified", "viewer");
  t.after(() => page.context().close());
  const field = page.locator("#cid-input");
  assert.equal(await field.inputValue(), "");
  assert.equal(await field.evaluate(el => el === document.activeElement), true);
  const icon = page.locator("#cid-validation-icon");
  assert.ok(await icon.isHidden());
  await field.pressSequentially("Qm");
  assert.ok(await icon.isHidden());
  assert.ok(await page.locator("#preview-entered-cid").isDisabled());
  await field.pressSequentially(fixtureNode.slice(2));
  assert.match(await icon.getAttribute("title"), /Valid CIDv0 address.*unverified/);
  assert.equal(await page.locator("#cid-validation-status").textContent(), await field.getAttribute("title"));
  await field.press("Enter");
  assert.equal(await field.inputValue(), fixtureNode);
  assert.equal(await field.getAttribute("aria-invalid"), null);
  // Synthetic clipboard events exercise policy. insertText supplies the browser edit
  // because untrusted events have no default OS clipboard action.
  const paste = async (text, type = "text/plain") => field.evaluate((input, { text, type }) => {
    input.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData(type, text);
    return input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, { text, type });
  assert.equal(await paste("x".repeat(4097)), false);
  assert.equal(await paste("<b>text</b>", "text/html"), false);
  for (const value of ["ipfs://" + cid, "https://example.invalid/ipfs/" + cid, "bad input"]) {
    assert.equal(await paste(value), true);
    await page.keyboard.insertText(value);
    assert.equal(await field.getAttribute("data-validation"), value === "bad input" ? "invalid" : "valid");
    await field.press("Enter");
    assert.equal(await field.inputValue(), value === "bad input" ? value : cid);
    assert.equal(await field.getAttribute("aria-invalid"), value === "bad input" ? "true" : null);
  }
  const { root } = await website();
  const unsupported = await block("sample", 0x71);
  for (const value of ["ipns://example.invalid", "https://user@example.invalid/ipfs/" + cid,
    unsupported.cid.toString(), "ipfs://" + cid + "/file",
    ...["%2e%2e", "%2F", "%", "/file", "%00"].map(part => "ipfs://" + root.cid + "/site/" + part)]) {
    await field.fill(value);
    await page.locator("#inspect-offline-cid").click();
    await waitForText(page, "#offline-cid-status", "Check the CID and file path");
    assert.equal(await page.locator(".static-viewer").count(), 0);
  }
  await field.fill("ipfs://" + root.cid + "/site/index.html");
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".static-viewer input").waitFor();
  assert.equal(await page.locator(".static-viewer input").isDisabled(), true);
  await waitForText(page, ".static-viewer", "Personal file selection is disabled.");
  await field.fill(fixtureNode);
  assert.equal(await page.locator(".static-viewer").count(), 0);
  await page.locator("#clear-preview-cid").press("Enter");
  assert.equal(await field.getAttribute("data-validation"), null);
  assert.ok(await icon.isHidden());
  assert.equal(await page.locator("#cid-validation-status").textContent(), "");
  assert.ok(await field.evaluate(el => el === document.activeElement));
  assert.equal(await page.evaluate(() => navigator.onLine), false);
});

for (const example of ["MOOP", "PinHive"]) {
  test("static viewer opens the synthetic website and nested guide for " + example, async t => {
    const page = await openPreview(browser, "verified", example);
    t.after(() => page.context().close());
    const inner = page.frameLocator(".static-viewer iframe");
    assert.equal(await inner.locator("script,form,link,iframe,img,[href],[src],meta[http-equiv=refresh]").count(), 0);
    assert.equal(await inner.locator("body").evaluate(() => typeof window.ethereum), "undefined");
    await waitForText(page, ".static-viewer h3", "Synthetic " + example);
    if (example === "PinHive") await inner.getByText("Community preservation").waitFor();
    else {
      await waitForText(page, ".static-viewer", "may require JavaScript");
      await inner.getByText("This example needs JavaScript.").waitFor();
    }
    await page.getByRole("button", { name: "View source", exact: true }).click();
    await waitForText(page, ".static-viewer pre", "script.invalid");
    await page.getByRole("button", { name: "Up one level" }).click();
    await page.getByText("Folder · guide").click();
    await page.getByText("Preview index.html").click();
    await inner.getByText("Getting started").waitFor();
    await page.getByText("Root folder").click();
    await page.getByText("Folder · assets").click();
    await page.getByText("File · app.js").click();
    await waitForText(page, ".static-viewer pre", "eth_requestAccounts");
    if (example === "MOOP") await page.locator("#clear-preview-cid").click();
    else await page.locator("#my-hive-tab").click();
    await page.locator(".static-viewer").waitFor({ state: "detached" });
    assert.equal(await page.title(), "PinHive offline preview · verified");
  });
}

test("static viewer reports a mismatched archive and returns focus to retry", async t => {
  const { page } = await fixture(t, { verified: true });
  const { car } = await website();
  await page.locator("#cid-input").fill(cid);
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".static-viewer input").setInputFiles({
    name: "different.car", mimeType: "application/octet-stream", buffer: car
  });
  await waitForText(page, "#offline-cid-status", "Cannot verify this content");
  assert.equal(await page.evaluate(() => document.activeElement.id), "inspect-offline-cid");
  assert.equal(await page.locator(".static-viewer").count(), 0);
});

async function selectArchive(page) {
  const { root, car } = await website();
  await page.locator("#cid-input").fill(root.cid.toString());
  await page.locator("#inspect-offline-cid").click();
  await page.locator(".static-viewer input").setInputFiles({
    name: "example.car", mimeType: "application/octet-stream", buffer: car
  });
  await page.getByRole("button", { name: "Folder · site" }).click();
}

test("Inspect CID keeps long addresses, validation, keyboard focus and generated actions distinct", { timeout: 90000 }, async t => {
  const page = await openPreview(browser, "verified", "viewer", true);
  t.after(() => page.context().close());
  const input = page.locator("#cid-input");
  const { root } = await website();
  const target = "ipfs://" + root.cid + "/" + "long-path/".repeat(7) + "file.txt";
  const issues = new Set();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await waitForText(page, ".preview-examples h3", "Offline content inspection");
  for (const size of [...themeWidths.map(themeSize), {width:568,height:320}, {width:844,height:390}]) {
    await page.setViewportSize(size);
    for (const [i, name] of themeNames.entries()) {
      await swatch(page,i).click();
      const label = name + " " + size.width;
      for (const value of [target, "invalid input"]) {
        await input.fill(value);
        await input.press("End");
        const result = await input.evaluate(el => {
          const icon = document.getElementById("cid-validation-icon");
          const box = icon.getBoundingClientRect();
          const style = getComputedStyle(el);
          const light = color => {
            const [r,g,b] = color.match(/\d+/g).map(x => Number(x)/255)
              .map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4);
            return .2126*r + .7152*g + .0722*b;
          };
          const a = light(style.backgroundColor), b = light(getComputedStyle(icon).color);
          return {
            contrast: (Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5,
            border: style.borderColor === getComputedStyle(icon).color,
            distinct: box.width >= 18 && box.left >= el.getBoundingClientRect().right - parseFloat(style.paddingRight) &&
              box.right <= document.getElementById("clear-preview-cid").getBoundingClientRect().left,
            focus: el.matches(":focus-visible") && parseFloat(style.outlineWidth) >= 2,
            state: el.dataset.validation
          };
        });
        assert.deepEqual(result, {contrast:true,border:true,distinct:true,focus:true,state:value===target?"valid":"invalid"},
          label + " " + JSON.stringify(result));
        await measureTheme(page,label,issues);
      }
    }
  }
  assert.deepEqual([...issues], []);
});

test("Inspect CID keeps personal files disabled and focus usable in the offline preview", { timeout: 60000 }, async t => {
  const page = await openPreview(browser, "verified", undefined, true);
  t.after(() => page.context().close());
  await openWorkspace(page, "Pin");
  await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
  const requests = [];
  page.on("request", r => requests.push(r.resourceType()));
  const input = page.locator("#cid-input");
  await input.fill(cid);
  await input.press("Enter");
  await waitForText(page, "#pin-cid-message", "Personal file selection is disabled.");
  assert.ok(await page.locator(".viewer-import input").isDisabled());
  await page.locator("#pin-viewer-heading").click();
  await page.locator("#preview-entered-cid").click();
  await waitForText(page, "#pin-cid-message", "Personal file selection is disabled.");
  assert.doesNotMatch(await page.locator("#pin-cid-message").textContent(), /Choose a local archive/);
  assert.ok(await page.getByRole("button", { name: "Close viewer" }).evaluate(el => el === document.activeElement));
  assert.ok(await page.locator(".viewer-import select").isDisabled());
  assert.ok(await page.locator(".viewer-import input").isDisabled());
  const findings = new Set();
  for (const size of [...themeWidths.map(themeSize), { width: 568, height: 320 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size);
    for (const [i, name] of themeNames.entries()) {
      await swatch(page, i).click();
      await measureTheme(page, name + " " + size.width, findings);
      assert.ok(await page.locator(".viewer-import").isVisible());
      assert.equal(await input.inputValue(), cid);
    }
  }
  assert.deepEqual([...findings], []);
  assert.deepEqual(requests, []);
});

test("Inspect CID opens local selection for a verified visitor without fetching or broadening scope", async t => {
  const { tab, state } = await signedBrowser(t);
  const { page, visit, paths, errors } = await tab();
  await visit("#pin");
  await page.locator("#connect-wallet-button").click();
  await page.locator("#verify-access").click();
  await waitForText(page, "#moop-status-badge", "MOOP Verified");
  await page.keyboard.press("Escape");
  const { root, car } = await website();
  const target = "ipfs://" + root.cid + "/site/picture.png";
  const input = page.locator("#cid-input");
  await input.fill(target);
  await page.locator("#preview-entered-cid").press("Enter");
  await waitForText(page, "#pin-cid-message", "Choose a local archive");
  assert.ok(await page.locator(".viewer-import select").evaluate(el => el === document.activeElement));
  const file = page.locator(".viewer-import input");
  assert.ok(await file.isEnabled());
  await file.setInputFiles({ name: "generated.car", mimeType: "application/octet-stream", buffer: car });
  await page.getByRole("img", { name: "picture.png" }).waitFor();
  await waitForText(page, ".static-viewer h4", "/site/picture.png");
  await waitForText(page, ".static-viewer", "Pin status unverified.");
  assert.equal(await input.inputValue(), target);
  assert.deepEqual(paths, []);
  assert.deepEqual(state.calls, []);
  assert.deepEqual(errors, []);
});

test("static viewer respects guest, insufficient and wallet-free boundaries", async t => {
  for (const mode of ["guest", "insufficient"]) {
    const page = await openPreview(browser, mode);
    t.after(() => page.context().close());
    await openWorkspace(page, "Pin");
    await page.locator("#cid-input").fill(cid);
    await page.locator("#preview-entered-cid").click();
    assert.equal(await page.locator("#pin-cid-message").textContent(), "");
    assert.ok(await page.locator(".viewer-guide button:focus").isVisible());
    assert.equal(await page.locator(".static-viewer, #moop-dialog[open]").count(), 0);
    await page.locator("#inspect-offline-cid").click();
    await page.locator("#moop-dialog").waitFor();
    assert.equal(await page.locator(".static-viewer").count(), 0);
  }
  assert.equal(production.has("js/viewer.js"), false);
  assert.equal(production.get("js/script.js").includes("initializeViewer"), false);
});

test("static viewer isolates HTML, source and image previews under restrictive headers", async t => {
  const page = await openPreview(browser, "verified");
  t.after(() => page.context().close());
  const requests = [];
  await openWorkspace(page, "Pin");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
  page.on("request", request => {
    if (request.frame() === page.mainFrame() && request.resourceType() === "image" &&
        request.url() === "https://preview.pinhive.invalid/images/pin_hive_logo_128.png") return;
    requests.push(request.url());
  });
  await selectArchive(page);
  await page.getByText("File · index.html").click();
  const frame = page.locator(".static-viewer iframe");
  await frame.waitFor();
  assert.equal(await frame.getAttribute("sandbox"), "");
  assert.equal(await frame.evaluate(node => node.contentDocument), null);
  const inner = page.frameLocator(".static-viewer iframe");
  await inner.locator("h1 em").waitFor();
  assert.deepEqual(await inner.locator("body").evaluate(() => {
    const denied = read => {
      try { read(); return false; } catch (error) { return error.name === "SecurityError"; }
    };
    return [typeof window.ethereum, denied(() => parent.document), denied(() => parent.ethereum),
      denied(() => localStorage.length), denied(() => sessionStorage.length), denied(() => document.cookie)];
  }), ["undefined", true, true, true, true, true]);
  assert.equal(await inner.locator("script,iframe,a,img,form,input,style,[style],[src],[href]").count(), 0);
  await waitForText(page, ".static-viewer", "may require JavaScript");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 321 &&
    document.querySelector("main").scrollWidth <= 321));
  await page.getByRole("button", { name: "View source", exact: true }).click();
  await waitForText(page, ".static-viewer pre", "<script>");
  await page.getByRole("button", { name: "Up one level" }).click();
  await page.getByText("File · picture.png").click();
  await page.locator(".static-viewer canvas").waitFor();
  await page.getByRole("button", { name: "Up one level" }).click();
  await page.getByText("File · index.html").waitFor();
  await page.getByRole("button", { name: "Up one level" }).click();
  await page.getByText("Folder · site").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#inspect-offline-cid").waitFor();
  assert.deepEqual(requests, []);
});

test("static viewer checks JPEG dimensions before rendering a synthetic baseline image", async t => {
  const { page } = await fixture(t, { verified: true });
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 3;
    canvas.getContext("2d").fillRect(0, 0, 4, 3);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const bytes = Buffer.from(data, "base64");
  const marker = bytes.indexOf(Buffer.from([255, 192]));
  assert.ok(marker > 0);
  for (const width of [4, 65535]) {
    bytes.writeUInt16BE(width, marker + 7);
    const item = await block(bytes);
    await page.locator("#cid-input").fill(item.cid.toString());
    await page.locator("#inspect-offline-cid").click();
    await page.locator(".static-viewer select").selectOption("block");
    await page.locator(".static-viewer input").setInputFiles({
      name: "wrong.txt", mimeType: "text/plain", buffer: item.bytes
    });
    if (width === 4) {
      await page.locator(".static-viewer h4").waitFor();
      assert.match(await page.locator(".static-viewer").textContent(), /4 × 3/);
      assert.equal(await page.locator(".static-viewer canvas").count(), 1);
    } else {
      await waitForText(page, ".static-viewer", "Preview unavailable");
      assert.equal(await page.locator(".static-viewer canvas").count(), 0);
    }
    await page.getByText("Close viewer").click();
  }
});

test("static viewer cancels interrupted reads and renders raw text without interpreting SVG", async t => {
  const { page } = await fixture(t, { verified: true });
  const sample = await block('<svg onload="alert(1)"></svg>');
  await page.locator("#cid-input").fill(sample.cid.toString());
  const load = async () => {
    await page.locator("#inspect-offline-cid").click();
    await page.locator(".static-viewer select").selectOption("block");
    await page.locator(".static-viewer input").setInputFiles({
      name: "anything.png", mimeType: "image/png", buffer: sample.bytes
    });
  };
  await load();
  await waitForText(page, ".static-viewer pre", "<svg");
  assert.equal(await page.locator(".viewer-crumbs [aria-current]").innerText(), "Root file");
  assert.ok(await page.getByRole("button", { name: "Up one level" }).isDisabled());
  assert.equal(await page.locator(".static-viewer svg").count(), 0);
  await page.getByText("Close viewer").click();
  await page.evaluate(() => {
    const { readAsArrayBuffer, abort } = FileReader.prototype;
    FileReader.prototype.readAsArrayBuffer = () => { window.readStarted = true; };
    FileReader.prototype.abort = function () {
      Object.assign(FileReader.prototype, { readAsArrayBuffer, abort });
      window.readStopped = true;
      this.dispatchEvent(new Event("loadend"));
    };
  });
  await load();
  await page.waitForFunction(() => window.readStarted);
  await page.getByText("Cancel inspection").click();
  await waitForText(page, "#offline-cid-status", "Inspection cancelled");
  assert.equal(await page.evaluate(() => window.readStopped), true);
  assert.equal(await page.locator(".static-viewer").count(), 0);
  await load();
  await waitForText(page, ".static-viewer pre", "<svg");
  assert.equal(await page.locator("#offline-cid-status").textContent(), "");
});

for (const change of ["expiry", "silent switch", "balance"]) {
  test("static viewer clears verified content on " + change, async t => {
    const { page, mock } = await fixture(t, { verified: true, clock: true });
    await selectArchive(page);
    await page.getByText("File · index.html").waitFor();
    if (change === "expiry") await page.clock.fastForward(28_800_000);
    else {
      if (change === "silent switch") mock.account = secondAccount;
      else mock.balance = unit - 1n;
      await page.getByText("File · index.html").click();
    }
    await page.locator(".static-viewer").waitFor({ state: "detached" });
    assert.equal(mock.signatures, 0);
  });
}
/* END: Synthetic offline static viewer */

test("protected health discards results after eligibility changes during a probe", { timeout: 20000 }, async t => {
  const pending = Promise.withResolvers();
  const observed = Promise.withResolvers();
  t.after(() => pending.resolve());
  const { page, mock } = await fixture(t, { verified: true, gatewayProbe: async route => {
    observed.resolve();
    await pending.promise;
    return route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" } }).catch(() => {});
  } });
  await page.locator("#cid-input").fill(cid);
  await page.locator("#open-cid-health").click();
  await observed.promise;
  mock.balance = unit - 1n;
  pending.resolve();
  await page.waitForFunction(() => document.querySelector("#moop-status-badge").textContent === "Insufficient balance");
  assert.equal(await page.locator("#cid-health-result").textContent(), "");
  assert.equal(await page.locator("#toast-stack").getByText(/gateways responded successfully/).count(), 0);
});

test("validating a CID stays free and silent balance loss stops active probes", async t => {
  let probes = 0;
  const { page, mock } = await fixture(t, { verified: true,
    gatewayProbe(route) { probes++; return route.abort(); } });
  const input = page.locator("#cid-input");
  mock.balance = unit - 1n;
  await input.fill(cid);
  await input.press("Enter");
  await waitForText(page, "#pin-cid-message", "No content was fetched");
  assert.equal(probes, 0);
  await page.locator("#open-cid-health").click();
  await page.waitForFunction(() => document.querySelector("#moop-status-badge").textContent === "Insufficient balance");
  assert.equal(probes, 0);
  assert.ok(await page.locator("#storage-dashboard").isHidden());
  assert.equal(mock.proofs, 1);
});

for (const change of ["expiry", "balance", "RPC failure", "silent switch"]) {
  test("pending signature cannot survive " + change, { timeout: 25000 }, async t => {
    const { page, mock } = await fixture(t, { clock: true, verified: true });
    await review(page, "Review interrupted");
    const pending = Promise.withResolvers();
    t.after(() => pending.resolve());
    mock.waitForSignature = pending.promise;
    mock.signatureStarted = Promise.withResolvers();
    const sign = page.locator("#sign-request-button");
    const initial = await page.evaluate(key => localStorage.getItem(key), APP_CONFIG.requestStorageKey);
    await sign.click();
    await waitForText(page, "#cid-form-message", "Approve the typed pin request");
    await mock.signatureStarted.promise;
    assert.equal(mock.signatures, 1);
    if (change === "expiry") await page.clock.fastForward(28_800_000);
    if (change === "balance") mock.balance = unit - 1n;
    if (change === "RPC failure") mock.failBalance = true;
    if (change === "silent switch") mock.account = secondAccount;
    pending.resolve();
    await page.waitForFunction(() => document.querySelector("#sign-request-button").getAttribute("aria-busy") === "false");
    assert.ok(await page.locator("#request-review").isHidden());
    assert.ok(await page.locator("#request-saved").isHidden());
    assert.ok(await page.locator("#storage-dashboard").isHidden());
    assert.equal(await page.evaluate(key => localStorage.getItem(key), APP_CONFIG.requestStorageKey), initial);
    assert.equal(mock.proofs, 1);
    assert.equal(mock.signatures, 1);
  });
}

test("a quota error leaves the verified signature available to export or save without prompting again", { timeout: 30_000 }, async (testContext) => {
  const { page, mock } = await fixture(testContext, { verified: true });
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
  assert.equal(await page.locator("#cid-list .content-card").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Export signed JSON" }).isVisible(), false);
  await page.locator("#request-recovery").press("Enter");
  await page.getByRole("button", { name: "Export signed JSON" }).waitFor();
  await closeSettings(page);
  await page.evaluate(() => { window.mockBlockRequestWrite = false; });
  await page.getByRole("button", { name: "Retry local save" }).click();
  await waitForText(page, "#cid-form-message", "Signature verified and request saved locally");
  assert.equal(mock.signatures, 1);
  assert.equal(mock.proofs, 1);
});

test("the app frame resets Pin and can resume a request review after navigation", { timeout: 45_000 }, async (testContext) => {
  const longTitle = "A".repeat(80);
  const longCid = CID.createV1(0x55, digest.create(0, new Uint8Array(200).fill(42))).toString();
  const { page } = await fixture(testContext, {
    verified: true,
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
  await openCardDetails(page.locator("#cid-list .content-card"));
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
          mainWidth: main.clientWidth, mainScroll: main.scrollWidth, frameWidth: frame.width,
          offCenter: Math.abs(frame.left + frame.right - innerWidth), pageY: window.scrollY };
      });
      assert.equal(layout.width, width);
      assert.ok(layout.scroll <= width + 1, `horizontal overflow at ${width}px (${layout.scroll}px)`);
      assert.ok(layout.mainScroll <= layout.mainWidth + 1, `workspace overflow at ${width}px`);
      assert.equal(layout.frameWidth, width < 760 ? width : Math.min(width - 38, 900));
      assert.ok(layout.offCenter <= 1);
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
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  assert.equal(await page.locator("#pin-viewer-disclosure").getAttribute("open"), "");
  assert.equal(await page.locator("#main-content").evaluate((node) => node.scrollTop), 0);
  await page.getByRole("button", { name: "Request Pin to Hive", exact: true }).click();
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
  assert.equal(await page.locator("#cid-input").inputValue(), "");
  assert.equal(await page.locator('link[rel="icon"]').getAttribute("href"), "images/pin_hive_logo_128.png");
});
