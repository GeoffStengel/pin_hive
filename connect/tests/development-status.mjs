import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import { integratedOrigin, clientPath, developmentClient } from "../website/development.mjs";
import { openLocalSite } from "../website/site.mjs";
import { localEntries } from "../website/package-local.mjs";

test("opt-in development PinHive serves the status UI at its exact origin and removes legacy loopback access", { timeout: 7000 }, async t => {
  process.env.PINHIVE_DEV_PORT = "49770";
  process.env.PINHIVE_DEV_CONNECT_STATUS = "1";
  process.env.PINHIVE_FOUNDING_HIVE = "0";
  delete process.env.PINHIVE_DEV_AUDIT_SOURCE;
  delete process.env.PINHIVE_DEV_AUDIT_LOCAL_GATEWAY;
  const { server, origin } = await import("../../tools/dev.mjs");
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  });
  assert.equal(origin, integratedOrigin);
  const response = await fetch(origin + "/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  const html = await response.text();
  assert.ok(html.indexOf('<script src="/connect-status.js">') < html.indexOf('<script src="js/script.js"'));
  assert.match(html, /id="connect-trial-website"/);
  assert.doesNotMatch(html, /id="connect-trial-connect"/);
  assert.match(html, /connect-src 'self' http:\/\/127\.0\.0\.1:49768 /);
  assert.doesNotMatch(html, /http:\/\/127\.0\.0\.1:8787/);
  assert.equal((await fetch(origin + "/index.html")).status, 404);
  assert.equal((await fetch(origin + "/?other")).status, 404);
  assert.equal((await fetch(origin + "/api/v0/id")).status, 404);
  assert.equal((await fetch(origin + "/api/hive", { method: "POST" })).status, 405);
  const clientResponse = await fetch(origin + clientPath);
  assert.equal(clientResponse.status, 200);
  const source = await clientResponse.text();
  assert.match(source, /const mode = "verified-local";/);
  assert.match(source, /const site = "http:\/\/127\.0\.0\.1:49770";/);
  const launch = "#connect=04" + "a".repeat(128) + "." + "b".repeat(64);
  const location = { origin, pathname: "/", search: "", hash: launch };
  const window = {};
  const listeners = new Map();
  new Script(source).runInNewContext({
    location, self: window, top: window, TextEncoder,
    history: { replaceState: (_, __, path) => { assert.equal(path, "/"); location.hash = ""; } },
    document: { readyState: "loading", addEventListener: (event, callback) => {
      assert.equal(listeners.has(event), false);
      assert.equal(typeof callback, "function");
      listeners.set(event, callback);
    } },
    addEventListener: () => {},
    fetch: () => assert.fail("The PinHive page must not contact the bridge before initialization")
  });
  assert.equal(location.hash, "");
  assert.deepEqual([...listeners.keys()].sort(), ["DOMContentLoaded", "pinhive:access-change", "visibilitychange"]);
  assert.equal(listeners.get("pinhive:access-change").name, "paintReadings");
});

test("an opener, frame or existing service worker cannot initialize a native launch", async () => {
  const source = await developmentClient();
  for (const risk of ["opener", "frame", "controller"]) {
    const self = { opener: risk === "opener" ? {} : null,
      navigator: { serviceWorker: { controller: risk === "controller" ? {} : null } } };
    const location = { origin: integratedOrigin, pathname: "/", search: "",
      hash: "#connect=04" + "a".repeat(128) + "." + "b".repeat(64) };
    new Script(source).runInNewContext({ location, self, top: risk === "frame" ? {} : self,
      history: { replaceState() { location.hash = ""; } }, TextEncoder,
      fetch: () => assert.fail("Unexpected bridge request"), addEventListener: () => assert.fail("Unexpected listener") });
    assert.equal(location.hash, "");
  }
});

test("local server isolates every response and refuses an occupied port", async t => {
  const entries = new Map([["/", ["text/html", "local"]]]);
  const site = await openLocalSite(entries, 0, true);
  t.after(() => site.close());
  await assert.rejects(openLocalSite(entries, Number(new URL(site.origin).port), true), { code: "EADDRINUSE" });
  for (const [path, headers, status] of [["/", {}, 200], ["/.env", {}, 404],
    ["/", { Origin: "https://pinhive.xyz" }, 403], ["/", { "Sec-Fetch-Dest": "iframe" }, 403],
    ["/", { "Sec-Fetch-Site": "cross-site" }, 403], ["/", { "Sec-Fetch-Site": "same-site" }, 403]]) {
    const res = await fetch(site.origin + path, { headers });
    assert.equal(res.status, status);
    const policy = res.headers.get("Content-Security-Policy");
    for (const directive of ["default-src 'none'", "form-action 'none'", "frame-ancestors 'none'",
      "worker-src 'none'", "script-src 'self'", "object-src 'none'", "base-uri 'none'"]) {
      assert.ok(policy.split("; ").includes(directive));
    }
    assert.doesNotMatch(policy, /:8787|:5001|unsafe-inline|unsafe-eval/);
    assert.equal(res.headers.get("Cross-Origin-Opener-Policy"), "same-origin");
    assert.equal(res.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(await res.text(), status === 200 ? "local" : "");
  }
});

if (process.env.PINHIVE_CONNECT_TEST_BUILD) {
  const { version } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  async function packagedEntries() {
    const worker = await readFile(join(process.env.PINHIVE_CONNECT_TEST_BUILD, "website.cjs"), "utf8");
    const archive = /^const PINHIVE_LOCAL_SITE = "([A-Za-z0-9+/=]+)";/.exec(worker);
    assert.ok(archive);
    const entries = new Map(JSON.parse(gunzipSync(Buffer.from(archive[1], "base64"), { maxOutputLength: 3_000_000 }))
      .map(([route, mime, encoded]) => [route, [mime, Buffer.from(encoded, "base64")]]));
    const expected = await localEntries();
    assert.equal(entries.size, 49);
    assert.deepEqual([...entries.keys()].sort(), [...expected.keys()].sort());
    for (const [route, [mime, bytes]] of expected) {
      assert.equal(entries.get(route)[0], mime);
      assert.ok(bytes.equals(entries.get(route)[1]), route);
    }
    assert.deepEqual(entries.get("/LICENSE")[1], await readFile(new URL("../../LICENSE", import.meta.url)));
    return entries;
  }

  async function exerciseEdge(t, entries, controllerChange) {
    const { chromium } = await import("playwright-core");
    const { bridgePort, openStatusBridge } = await import("../website/bridge.mjs");
    const site = await openLocalSite(entries, Number(new URL(integratedOrigin).port), true);
    t.after(() => site.close());
    const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(6000);
    const pending = Promise.withResolvers();
    const peerId = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
    const nodeHash = createHash("sha256").update(peerId).digest("hex");
    const bridge = await openStatusBridge({ site: site.origin, port: bridgePort, version,
      peerId, nodeHash, buildVersion: version + ".58",
      snapshot: { observedAt: Date.now() - 100, remainingMs: 89900, kuboVersion: "0.43.1" },
      report(state) { if (state.state === "approval") pending.resolve(state); } });
    t.after(() => bridge.close());
    const paths = [];
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === bridge.api) paths.push(url.pathname);
      return [site.origin, bridge.api].includes(url.origin) ? route.continue() : route.abort();
    });
    await page.goto(site.origin + "/");
    await page.locator("#app-version").filter({ hasText: version }).waitFor({ state: "attached" });
    assert.deepEqual(paths, []);
    await page.goto("about:blank");
    await page.goto(site.origin + "/#connect=" + bridge.point + "." + bridge.launch);
    const code = page.locator("#connect-trial-status .connect-code");
    await code.waitFor({ state: "visible" });
    const peer = page.locator('[data-settings-section="connection"] #desktop-peer-id');
    assert.equal(await peer.textContent(), "");
    const decision = await pending.promise;
    assert.equal(page.url(), site.origin + "/");
    assert.equal(await code.textContent(), decision.code);
    await page.waitForTimeout(1050);
    const status = page.waitForResponse(response => response.url() === bridge.api + "/status");
    bridge.decide("allow", decision.id);
    assert.equal((await status).status(), 200);
    await peer.filter({ hasText: peerId }).waitFor({ state: "attached" });
    assert.equal(await page.locator("#desktop-peer").evaluate(el => el.hidden), false);
    assert.ok((await page.locator("#connect-trial-reading").textContent()).includes(version + ".58"));
    if (controllerChange) {
      // Simulate a browser lifecycle signal without registering a worker.
      await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event("controllerchange")));
      await page.locator("#connect-trial-status").filter({ hasText: "Connect again from the desktop app." }).waitFor();
      assert.equal(await page.locator("#connect-trial-expires-at").textContent(), "");
      assert.equal(await page.locator("#connect-trial-reading").textContent(), "");
    } else {
      bridge.decide("revoke");
      await page.locator("#connect-trial-status").filter({ hasText: "ended in PinHive Connect" }).waitFor();
    }
    assert.equal(await peer.textContent(), "");
    assert.equal(await page.locator("#desktop-peer").evaluate(el => el.hidden), true);
    assert.deepEqual(paths, ["/discover", "/challenge", "/review", "/status"]);
  }
  const edge = { skip: process.env.PINHIVE_TEST_EDGE !== "1", timeout: 30000 };
  test("Edge uses the unmodified packaged page for guest browsing, signed discovery and revocation", edge,
    async t => exerciseEdge(t, await packagedEntries(), false));
  test("Edge clears the current local grant on browser controller change", edge, async t => {
    const entries = await packagedEntries();
    assert.deepEqual(entries.get(clientPath)[1], await developmentClient());
    assert.deepEqual(entries.get("/js/vendor/LICENSES.txt")[1],
      await readFile(join(process.env.PINHIVE_CONNECT_TEST_BUILD, "notices/Vendor-LICENSES.txt")));
    await exerciseEdge(t, entries, true);
  });

  test("Edge reviews a signed local draft without a companion request, publication or receipt", edge, async t => {
    const { chromium } = await import("playwright-core");
    const { checkpointBytes, checkpointCid } = await import("../../js/founding-checkpoint.js");
    const site = await openLocalSite(await packagedEntries(), Number(new URL(integratedOrigin).port), true);
    t.after(() => site.close());
    const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(6000);
    let outbound = 0;
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === site.origin && route.request().method() === "GET") return route.continue();
      if (url.hostname === "127.0.0.1" || url.hostname === "localhost") outbound++;
      return route.abort();
    });
    await page.goto(site.origin + "/");
    await page.evaluate(async text => {
      const { createFeedStore } = await import("./js/community-store.js");
      await createFeedStore().save(text, { kind: "local" });
    }, new TextDecoder().decode(checkpointBytes));
    await page.reload();
    await page.locator("#my-hive-tab").click();
    await page.locator('[data-hive="publications"]').click();
    const list = page.locator("#my-publication-list");
    await list.getByRole("button", { name: "Publication details" }).click();
    await list.getByRole("button", { name: "Review publication" }).click();
    const dialog = page.locator("#feed-publication-dialog");
    await dialog.waitFor({ state: "visible" });
    assert.equal(await dialog.locator("#feed-publication-cid").textContent(), checkpointCid);
    assert.match(await dialog.locator("#feed-publication-records").textContent(), /Publisher signature verified/);
    assert.equal(await dialog.locator("#confirm-feed-publication").isDisabled(), true);
    await dialog.getByRole("button", { name: "Done" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(outbound, 0);
    assert.doesNotMatch(await list.textContent(), /Published to IPFS|Saved local verification receipt/);
  });

  test("the packaged worker carries the actual PinHive site and serves it without a second development server", { timeout: 7000 }, async t => {
    const entries = await packagedEntries();
    const site = await openLocalSite(entries, 0, true);
    t.after(() => site.close());
    const response = await fetch(site.origin + "/");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    const html = await response.text();
    assert.match(html, /id="connect-trial-website"/);
    assert.doesNotMatch(html, /id="connect-trial-connect"/);
    assert.match(html, /id="storage-tab"/);
    assert.match(html, /id="settings-button"/);
    assert.doesNotMatch(html, /http:\/\/127\.0\.0\.1:8787/);
    assert.equal((await fetch(site.origin + "/js/script.js")).status, 200);
    assert.equal((await fetch(site.origin + "/api/v0/id")).status, 404);
    assert.equal((await fetch(site.origin + "/api/v0/pin/add", { method: "POST" })).status, 405);
    assert.equal((await fetch(site.origin + "/.env")).status, 404);
  });
}
