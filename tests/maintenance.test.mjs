import { test } from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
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

test("local public UI preview confines entry, removed discovery and private routes", async () => {
  const server = await readFile(new URL("../tools/live.mjs",import.meta.url),"utf8");
  assert.doesNotMatch(server,/writeFile|writePreview|mkdir|\.git\//);
  assert.ok(server.includes('server.listen(5501,"127.0.0.1")'));
  const files = await previewFiles();
  assert.match(files.get("index.html").toString(),/connect-src 'self';/);
  assert.doesNotMatch(files.get("js/wallet.js").toString(),/eip6963:requestProvider|window\.ethereum/);
  for (const name of files.keys()) assert.doesNotMatch(name,/^(\.git|release|tools|connect|node_modules|test-results)|\.cjs$|\.msix$/);
  assert.match(files.get("live.js").toString(),/self !== top/);
  assert.match(files.get("revision.txt").toString(),/^[0-9a-f]{64}$/);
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

if (process.env.PINHIVE_PREVIEW_ONLY === "1") test("Edge local UI, mobile navigation, reload and no provider access", async t => {
  const { chromium } = await import("playwright-core");
  const files = await previewFiles();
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
  await context.addInitScript(() => {
    window.probes = 0;
    Object.defineProperty(window,"ethereum",{get(){ window.probes++; }});
    addEventListener("eip6963:requestProvider",() => window.probes++);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on("pageerror", e => faults.push(e.message));
  await page.goto(origin);
  await page.waitForFunction(() => document.querySelector("#app-version")?.textContent.startsWith("v0."));
  assert.equal(await page.title(),"Local UI preview · PinHive");
  assert.ok(await page.locator("#download-connect").isDisabled());
  for (const width of [1280,375]) {
    await page.setViewportSize({width,height:800});
    await page.locator("#pin-tab").click();
    assert.ok(await page.locator("#pin-workspace").isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && !window.probes),true);
  }
  changed = true;
  await page.waitForEvent("load");
  assert.ok(!changed);
  assert.equal(await page.evaluate(() => window.probes),0);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(faults,[]);
});
