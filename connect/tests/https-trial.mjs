import assert from "node:assert/strict";
import { test } from "node:test";
import { Script } from "node:vm";
import { httpsOrigin, httpsTrialAssets, httpsTrialHeaders, trialHostPlan, trialManifest, trialPath, verifyHttpsTrial } from "../website/https-trial.mjs";
import { createHash } from "node:crypto";

test("offline hosting review binds exact origin, response policy and all trial bytes", async () => {
  const first = await trialManifest();
  assert.deepEqual(first, await trialManifest());
  assert.equal(first.origin, "https://pinhive.xyz");
  assert.equal(first.headers, httpsTrialHeaders);
  const assets = await httpsTrialAssets();
  assert.equal(first.assets.length, 4);
  for (const { path, mime, length, sha256 } of first.assets) {
    const [type, bytes] = assets.get(path);
    assert.equal(type, mime);
    assert.equal(bytes.length, length);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
  }
});

test("offline host plan maps only four files and protects 404s without an upstream", async () => {
  const plan = await trialHostPlan();
  const assets = await httpsTrialAssets();
  assert.equal(plan.reviewedManifest, (await trialManifest()).sha256);
  assert.deepEqual(plan.exact.map(route => route.file), ["entry.html", "status.js", "compact.css", "logo.png"]);
  assert.deepEqual(plan.methods, ["GET", "HEAD"]);
  assert.equal(plan.transformations || plan.upstreamFallback || plan.directoryIndex, false);
  const serve = async (url, { method }) => {
    const { origin, pathname } = new URL(url);
    assert.ok(plan.methods.includes(method));
    if (origin === "http://pinhive.xyz" && pathname === plan.http.exact) {
      return new Response(null, { status: plan.http.status, headers: { Location: plan.http.location } });
    }
    assert.equal(origin, plan.origin);
    assert.ok(pathname.startsWith(plan.otherwise.prefix));
    const route = plan.exact.find(item => item.path === pathname);
    const headers = new Headers(plan.headersOnAllHttpsResponses);
    if (!route) return new Response(null, { status: plan.otherwise.status, headers });
    const bytes = assets.get(route.path)[1];
    assert.equal(createHash("sha256").update(bytes).digest("hex"), route.sha256);
    headers.set("Content-Type", route.mime);
    headers.set("Content-Length", String(route.length));
    return new Response(method === "HEAD" ? null : bytes, { status: route.status, headers });
  };
  assert.deepEqual(await verifyHttpsTrial(serve, plan.reviewedManifest), { assets: 4, requests: 17 });
  assert.equal((await serve(plan.origin + trialPath + "entry.html", { method: "GET" })).status, 404);
});

async function fixture(overrides = {}) {
  const assets = await httpsTrialAssets();
  const calls = [];
  async function request(target, options) {
    calls.push([target, options.method]);
    assert.equal(options.redirect, "manual");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers["Accept-Encoding"], "identity");
    assert.ok(options.signal);
    const url = new URL(target);
    if (url.protocol === "http:") {
      assert.equal(target, "http://pinhive.xyz" + trialPath);
      assert.equal(options.method, "HEAD");
      return new Response(null, { status: 301, headers: { Location: overrides.redirect ?? httpsOrigin + trialPath } });
    }
    assert.equal(url.origin, httpsOrigin);
    const headers = new Headers(httpsTrialHeaders);
    const asset = assets.get(url.pathname);
    if (!asset) return new Response(null, { status: overrides.missing ?? 404, headers });
    headers.set("Content-Type", overrides.mime ?? asset[0] + (asset[0] === "image/png" ? "" : "; charset=utf-8"));
    if (overrides.noCsp) headers.delete("Content-Security-Policy");
    if (overrides.header) headers.set(...overrides.header);
    if (overrides.permissions) headers.set("Permissions-Policy", overrides.permissions);
    const body = options.method === "HEAD" ? null : overrides.body ?? asset[1];
    return new Response(body, { status: 200, headers });
  }
  return { assets, calls, request };
}

test("the hosted candidate stays under the requested path with no production-site assets", async () => {
  const { assets } = await fixture();
  assert.deepEqual([...assets.keys()], [trialPath, trialPath + "status.js", trialPath + "compact.css", trialPath + "logo.png"]);
  const html = assets.get(trialPath)[1].toString("utf8");
  assert.deepEqual([...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]),
    ["./compact.css", "./status.js", "./logo.png"]);
  const js = assets.get(trialPath + "status.js")[1].toString("utf8");
  assert.match(js, /const site = "https:\/\/pinhive\.xyz";/);
  assert.match(js, /const pagePath = "\/connect-trial\/";/);
  assert.match(js, /const api = "http:\/\/127\.0\.0\.1:49768";/);
  assert.doesNotThrow(() => new Script(js));
});

test("the hosted page removes launch material and stays inert outside its exact entry point", async () => {
  const { assets } = await fixture();
  const script = new Script(assets.get(trialPath + "status.js")[1].toString("utf8"));
  for (const [origin, pathname, search, active] of [
    [httpsOrigin, trialPath, "", true],
    [httpsOrigin, trialPath, "?extra=1", false],
    [httpsOrigin, trialPath + "index.html", "", false],
    ["https://other.invalid", trialPath, "", false]
  ]) {
    const fragment = "#connect=04" + "a".repeat(128) + "." + "b".repeat(64);
    const identity = {};
    const location = { origin, pathname, search, hash: fragment };
    const elements = new Map();
    const handlers = [];
    let replaced;
    script.runInNewContext({
      location, top: identity, self: identity, TextEncoder,
      history: { replaceState: (_, __, path) => { replaced = path; location.search = location.hash = ""; } },
      document: { querySelectorAll: () => [], addEventListener(type, callback) {
        assert.equal(typeof callback, "function");
        handlers.push(["document", type, callback.name]);
      }, getElementById: id => {
        if (id === "connect-trial-icons") return null;
        if (!elements.has(id)) elements.set(id, { addEventListener: type => handlers.push([id, type]) });
        return elements.get(id);
      } },
      addEventListener: () => {},
      fetch: () => assert.fail("The page must wait for deliberate action")
    });
    assert.equal(replaced, pathname);
    assert.equal(location.hash, "");
    assert.deepEqual(handlers.filter(([id]) => id === "document"),
      active ? [["document", "pinhive:access-change", "paintReadings"]] : []);
    assert.equal(handlers.some(([id, type]) => id === "connect-trial-connect" && type === "click"), active);
  }
});

test("offline Edge refuses unsigned discovery and verifies the signed comparison and denial", {
  skip: process.env.PINHIVE_TEST_EDGE !== "1", timeout: 30000
}, async t => {
  const { chromium } = await import("playwright-core");
  const { createECDH, randomBytes } = await import("node:crypto");
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true, args: [
    "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND"
  ] });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, serviceWorkers: "block" });
  page.setDefaultTimeout(6000);
  const assets = await httpsTrialAssets();
  const attempted = [];
  // Every request is fulfilled or denied locally. Never forward a launch
  // fragment, contact the public host or reach an actual loopback listener.
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const asset = assets.get(url.pathname);
    if (request.method() === "GET" && url.origin === httpsOrigin && !url.search && asset) {
      return route.fulfill({ headers: httpsTrialHeaders, contentType: asset[0], body: asset[1] });
    }
    attempted.push(url.pathname);
    if (url.href !== "http://127.0.0.1:49768/discover" || request.method() !== "POST") return route.abort();
    return route.fulfill({ headers: { "Access-Control-Allow-Origin": httpsOrigin },
      json: { service: "PinHive Connect", protocol: "pinhive-status-1", mode: "synthetic",
        nonce: request.postDataJSON().nonce } });
  });
  const key = createECDH("prime256v1").generateKeys("hex");
  const address = httpsOrigin + trialPath;
  await page.goto(address + "#connect=" + key + "." + randomBytes(32).toString("hex"));
  assert.equal(page.url(), address);
  assert.deepEqual(attempted, []);
  await page.locator("#connect-trial-connect").click();
  await page.locator("#connect-trial-status").filter({ hasText: "could not verify" }).waitFor();
  assert.deepEqual(attempted, ["/discover"]);
  assert.ok(await page.locator("#connect-trial-disconnect").isHidden());

  // A fresh offline launch with an ephemeral signer. No real grant, public
  // origin registration, external navigation or native listener.
  const { generateKeyPairSync, sign } = await import("node:crypto");
  const { pageKey, proofMatches } = await import("../website/bridge.mjs");
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const point = publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("hex");
  const hash = input => createHash("sha256").update(input).digest("hex");
  const instance = hash(point), launch = randomBytes(32).toString("hex"), challenge = randomBytes(32).toString("hex");
  const api = "http://127.0.0.1:49768", protocol = "pinhive-status-1";
  let pagePoint;
  await page.route(api + "/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const data = request.postDataJSON();
    attempted.push(path);
    assert.equal(request.method(), "POST");
    assert.equal(request.headers().origin, httpsOrigin);
    let status = 200, result;
    if (path === "/discover") {
      assert.equal(data.launch, launch);
      result = { service: "PinHive Connect", protocol, mode: "synthetic", nonce: data.nonce };
    } else if (path === "/challenge") {
      assert.equal(data.launch, launch);
      assert.equal(data.instance, instance);
      pagePoint = data.page;
      result = { nonce: challenge };
    } else {
      assert.equal(path, "/review");
      const message = JSON.stringify([protocol, httpsOrigin, api, instance, "connect", pagePoint, "", 0, challenge]);
      assert.equal(data.nonce, challenge);
      assert.ok(proofMatches(pageKey(pagePoint), message, data.proof));
      assert.equal(await page.locator(".connect-code").textContent(), hash(message).slice(0, 8).toUpperCase());
      status = 403;
      result = {};
    }
    const body = JSON.stringify(result);
    const transcript = JSON.stringify([protocol, httpsOrigin, api, instance, path, request.postData(), status, body]);
    const signature = sign("sha256", Buffer.from(transcript), { key: privateKey, dsaEncoding: "ieee-p1363" });
    return route.fulfill({ status, body, headers: { "Access-Control-Allow-Origin": httpsOrigin,
      "Access-Control-Expose-Headers": "X-PinHive-Proof", "X-PinHive-Proof": signature.toString("hex") } });
  });
  await page.goto("about:blank");
  await page.goto(address + "#connect=" + point + "." + launch);
  assert.equal(page.url(), address);
  await page.locator("#connect-trial-connect").click();
  await page.locator("#connect-trial-status").filter({ hasText: "declined or cancelled" }).waitFor();
  assert.deepEqual(attempted, ["/discover", "/discover", "/challenge", "/review"]);
  assert.ok(await page.locator("#connect-trial-disconnect").isHidden());
});

test("a missing or stale review digest stops before any request", async () => {
  const { request, calls } = await fixture();
  for (const digest of [undefined, "", "0".repeat(64), (await trialManifest()).sha256.toUpperCase()]) {
    await assert.rejects(verifyHttpsTrial(request, digest), /review digest/);
  }
  assert.equal(calls.length, 0);
});

test("host qualification verifies exact bytes, protected errors and MIME using a bounded request set", async () => {
  const { request, calls } = await fixture();
  assert.deepEqual(await verifyHttpsTrial(request, (await trialManifest()).sha256), { assets: 4, requests: 17 });
  assert.equal(calls.length, 17);
  assert.equal(new Set(calls.map(call => call.join(" "))).size, 17);
});

test("cancelling an HTTPS review stops a stalled body and all following requests", async () => {
  const digest = (await trialManifest()).sha256;
  const control = new AbortController();
  let cancelled = false;
  const { request, calls } = await fixture({ body: new ReadableStream({
    pull() { if (calls.length) control.abort(); },
    cancel() { cancelled = true; }
  }, { highWaterMark: 0 }) });
  await assert.rejects(verifyHttpsTrial(request, digest, control.signal), { name: "AbortError" });
  assert.equal(cancelled, true);
  assert.equal(calls.length, 3);
  await assert.rejects(verifyHttpsTrial(request, digest, control.signal), { name: "AbortError" });
  assert.equal(calls.length, 3);
});

test("host qualification stops on an incorrect redirect, policy, MIME, bytes or fallback page", async () => {
  const digest = (await trialManifest()).sha256;
  for (const [overrides, message, calls] of [
    [{ redirect: httpsOrigin + "/" }, /exact HTTPS URL/, 1],
    [{ noCsp: true }, /Content-Security-Policy/, 2],
    [{ permissions: "local-network-access=()" }, /Permissions-Policy/, 2],
    [{ mime: "text/plain" }, /MIME type/, 2],
    [{ mime: "text/html; charset=utf-16" }, /MIME type/, 2],
    [{ header: ["Content-Length", "999999999"] }, /trial transfer/, 2],
    [{ header: ["Content-Range", "bytes 0-9/100"] }, /trial transfer/, 2],
    [{ header: ["Content-Encoding", "gzip"] }, /trial transfer/, 2],
    [{ header: ["Refresh", "0;url=/"] }, /side effects/, 2],
    [{ header: ["Link", "</other.js>; rel=preload"] }, /side effects/, 2],
    [{ header: ["Set-Cookie", "test=1"] }, /side effects/, 2],
    [{ header: ["Clear-Site-Data", '"storage"'] }, /side effects/, 2],
    [{ header: ["Service-Worker-Allowed", "/"] }, /side effects/, 2],
    ...["Location", "Alt-Svc", "Speculation-Rules", "Report-To", "Reporting-Endpoints",
      "NEL", "Accept-CH", "Critical-CH"].map(name => [{ header: [name, "unexpected"] }, /side effects/, 2]),
    [{ body: "replaced" }, /response bytes differ/, 3],
    [{ missing: 200 }, /closed trial route/, 10]
  ]) {
    const testHost = await fixture(overrides);
    await assert.rejects(() => verifyHttpsTrial(testHost.request, digest), message);
    assert.equal(testHost.calls.length, calls);
  }
});
