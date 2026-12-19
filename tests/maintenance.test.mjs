import { test } from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { primary, releaseContents } from "../tools/release.mjs";
import { APP_VERSION } from "../js/config.js";
import { fileURLToPath } from "node:url";
import { previewFiles, previewRequest } from "../tools/live.mjs";
import { inventory } from "../tools/website.mjs";
import { verifyGitSnapshot } from "../tools/pages.mjs";

test("website projection binds names and bytes independent of traversal order", () => {
  const files = new Map([["CNAME",Buffer.from("pinhive.xyz")],[".nojekyll",Buffer.alloc(0)]]);
  const original = inventory(files);
  assert.deepEqual(inventory(new Map([...files].reverse())),original);
  verifyGitSnapshot(original.snapshot,files,"sha1");
  for (const changed of [new Map(files).set("CNAME",Buffer.from("other.invalid")),
    new Map(files).set("extra",Buffer.alloc(0))]) {
    assert.notEqual(inventory(changed).tree,original.tree);
    assert.throws(() => verifyGitSnapshot(original.snapshot,changed,"sha1"));
  }
});

test("optional simulation removes provider discovery and private routes", async () => {
  const server = await readFile(new URL("../tools/live.mjs",import.meta.url),"utf8");
  assert.doesNotMatch(server,/writeFile|writePreview|mkdir|\.git\//);
  assert.ok(server.includes('server.listen(5501,"127.0.0.1")'));
  const files = await previewFiles(undefined, { simulateWallet: true });
  assert.match(files.get("index.html").toString(),/connect-src 'self';/);
  assert.doesNotMatch(files.get("js/wallet.js").toString(),/eip6963:requestProvider|window\.ethereum/);
  for (const name of files.keys()) assert.doesNotMatch(name,/^(\.git|release|tools|connect|node_modules|test-results)|\.cjs$|\.msix$/);
  assert.match(files.get("live.js").toString(),/self !== top/);
  assert.match(files.get("revision.txt").toString(),/^[0-9a-f]{64}$/);
});

test("the local simulation stays out of the wallet-enabled website", async () => {
  const files = await releaseContents(fileURLToPath(new URL("../", import.meta.url)), APP_VERSION, primary);
  const live = await previewFiles();
  assert.deepEqual(live.get("js/wallet.js"), files.get("js/wallet.js"));
  assert.ok(!live.has("js/preview-signer.js"));
  assert.doesNotMatch(live.get("index.html").toString(), /Simulated wallet|Wallet · Simulation/);
  assert.match(live.get("index.html").toString(), /connect-src 'self';/);
  assert.ok(!files.has("js/preview-signer.js"));
  assert.doesNotMatch(files.get("js/wallet.js").toString(), /preview-signer|Simulated wallet/);
  assert.match(files.get("js/wallet.js").toString(), /eip6963:requestProvider/);
  assert.doesNotMatch(files.get("index.html").toString(), /Simulated wallet|Wallet · Simulation/);
});

function responseFor(files,url,options={}) {
  const host = "127.0.0.1:5501";
  return previewRequest(files,{url,method:"GET",headers:{host},headersDistinct:{host:[host]},...options},{
    writeHead(status,headers) { return {end:body => ({status,headers,body})}; }
  });
}

test("preview rejects foreign hosts, private paths, duplicate hosts and writes", async () => {
  const files = await previewFiles();
  assert.equal(responseFor(files,"/").status,200);
  for (const name of files.keys()) assert.equal(responseFor(files,"/"+name).status,200);
  for (const name of ["/.git/config","/../index.html","/tools/live.mjs","/connect/build.ps1","/%2e%2e/.git/HEAD"])
    assert.equal(responseFor(files,name).status,404);
  for (const headers of [{host:"bad.invalid"},{host:"127.0.0.1:5501",origin:"https://bad.invalid"},
    {host:"127.0.0.1:5501","sec-fetch-site":"cross-site"}])
    assert.equal(responseFor(files,"/",{headers}).status,403);
  assert.equal(responseFor(files,"/",{headersDistinct:{host:["one","two"]}}).status,403);
  assert.equal(responseFor(files,"/",{method:"POST"}).status,405);
});

if (process.env.PINHIVE_PREVIEW_ONLY === "1") for (const simulateWallet of [false, true]) {
test(simulateWallet ? "Edge simulated wallet stays isolated through navigation and reload" :
  "Edge Live Server discovers a third-party wallet and reload never repeats prompts", async t => {
  const { chromium } = await import("playwright-core");
  const files = await previewFiles(undefined, { simulateWallet });
  const browser = await chromium.launch({ channel:"msedge", chromiumSandbox:true, args:[
    "--disable-background-networking","--disable-component-update","--disable-sync","--disable-extensions","--host-resolver-rules=MAP * ~NOTFOUND"
  ] });
  t.after(() => browser.close());
  const context = await browser.newContext({offline:true,serviceWorkers:"block"});
  const origin = "http://127.0.0.1:5501";
  const unexpected = [], faults = [];
  let changed = false;
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url()), name = url.pathname.slice(1) || "index.html";
    if (url.origin !== origin || request.method() !== "GET" || !files.has(name)) {
      unexpected.push(name);
      return route.abort();
    }
    const update = changed && name === "revision.txt";
    if (update) changed = false;
    const response = responseFor(files,url.pathname);
    return route.fulfill({...response,body:update ? "a".repeat(64) : response.body,
      headers:{...response.headers,"Content-Length":String(response.body.length)}});
  });
  if (simulateWallet) await context.addInitScript(() => {
    window.probes = 0;
    Object.defineProperty(window,"ethereum",{get(){ window.probes++; }});
    addEventListener("eip6963:requestProvider",() => window.probes++);
  });
  const page = await context.newPage();
  const methods = [];
  if (!simulateWallet) {
    const { Wallet } = await import("ethers");
    const { accessDomain, accessTypes } = await import("../js/wallet.js");
    const { MOOP_CONFIG } = await import("../js/config.js");
    const signer = Wallet.createRandom();
    let connected = false;
    await page.exposeFunction("requestFixture", async ({ method, params }) => {
      if (method === "eth_requestAccounts") {
        methods.push(method);
        connected = true;
      }
      if (method === "eth_accounts" || method === "eth_requestAccounts") return connected ? [signer.address] : [];
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_call") {
        if (params[0].to.toLowerCase() !== MOOP_CONFIG.tokenAddress) return "0x";
        const value = params[0].data === "0x313ce567" ? 18n : 10n ** 18n;
        return "0x" + value.toString(16).padStart(64, "0");
      }
      assert.equal(method, "eth_signTypedData_v4");
      methods.push(method);
      const { message } = JSON.parse(params[1]);
      assert.equal(message.origin, origin);
      return signer.signTypedData(accessDomain, accessTypes, message);
    });
    await page.addInitScript(() => {
      const provider = { request: args => window.requestFixture(args), on() {} };
      addEventListener("eip6963:requestProvider", () => dispatchEvent(new CustomEvent("eip6963:announceProvider", {
        detail: { provider, info: { name: "Independent Wallet", rdns: "invalid.independent" } }
      })));
    });
  }
  page.setDefaultTimeout(7000);
  page.on("pageerror", e => faults.push(e.message));
  await page.goto(origin);
  await page.waitForFunction(() => document.querySelector("#app-version")?.textContent.startsWith("v0."));
  assert.equal(await page.title(),"Local UI preview · PinHive");
  assert.ok(await page.locator("#download-connect").isDisabled());
  for (const width of [1280,320,375]) {
    await page.setViewportSize({width,height:800});
    await page.locator("#pin-tab").click();
    assert.ok(await page.locator("#pin-workspace").isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && !window.probes),true);
  }
  const prompts = [];
  let decline = true;
  page.on("dialog", async dialog => {
    prompts.push(dialog.message());
    if (decline) await dialog.dismiss();
    else await dialog.accept();
  });
  const viewer = page.locator(".viewer-guide");
  const verify = viewer.getByRole("button", { name: "Connect", exact: true });
  const header = page.locator("#connect-wallet-button");
  const menu = page.locator("#wallet-dropdown");
  await page.locator("#cid-input").fill("ipfs://bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm");
  const entered = await page.locator("#cid-input").inputValue();
  await header.click();
  await menu.getByRole("heading", { name: simulateWallet ? "Wallet · Simulation" : "Wallet", exact: true }).waitFor();
  await menu.getByRole("button", { name: "Connect", exact: true }).waitFor();
  assert.ok(await menu.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(prompts.length, 0);
  await page.keyboard.press("Escape");
  assert.deepEqual(methods, []);
  if (simulateWallet) {
    await verify.click();
    await viewer.getByText(/Connection declined/).waitFor();
    assert.equal(prompts.length, 1);
  }
  decline = false;
  await verify.click();
  await viewer.getByText("Offline inspection available").waitFor();
  assert.equal(await viewer.getByRole("button").count(), 0);
  assert.equal(await page.locator("#cid-input").inputValue(), entered);
  await header.click();
  await menu.locator("#moop-status-badge").filter({ hasText: "MOOP Verified" }).waitFor();
  assert.match(await menu.locator("#moop-token-balance").innerText(), /^1 MOOP$/);
  assert.equal(await menu.getByText("MOOP Verified", { exact: true }).count(), 1);
  assert.doesNotMatch(await menu.innerText(), /Check MOOP balance|Verification lasts up to/);
  if (simulateWallet) {
    assert.equal(prompts.length, 3);
    assert.match(prompts[1], /Simulated wallet.*Connect/s);
    assert.match(prompts[2], /Simulated wallet.*Sign the MOOP Access message/s);
  } else assert.deepEqual(methods, ["eth_requestAccounts", "eth_signTypedData_v4"]);
  await menu.getByRole("button", { name: "Disconnect wallet" }).click();
  await page.setViewportSize({width:1280,height:800});
  await menu.getByRole("button", { name: "Connect", exact: true }).click();
  await menu.locator("#moop-status-badge").filter({ hasText: "MOOP Verified" }).waitFor();
  if (simulateWallet) {
    assert.equal(prompts.length, 4);
    assert.match(prompts[3], /Sign the MOOP Access message/);
    assert.equal(await page.evaluate(() => window.probes), 0);
  } else assert.deepEqual(methods, ["eth_requestAccounts", "eth_signTypedData_v4", "eth_signTypedData_v4"]);
  changed = true;
  await page.waitForEvent("load");
  assert.ok(!changed);
  await verify.waitFor();
  assert.equal(prompts.length, simulateWallet ? 4 : 0);
  if (simulateWallet) assert.equal(await page.evaluate(() => window.probes),0);
  else assert.equal(methods.length, 3);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(faults,[]);
});
}
