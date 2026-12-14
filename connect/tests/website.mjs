import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { APP_VERSION } from "../../js/config.js";
import { fileURLToPath } from "node:url";
import { buildRelease, fallback, filesForRelease, primary, releaseHandler, verifyRelease, viewerFiles } from "../../tools/release.mjs";
import { localEntries } from "../website/package-local.mjs";
import { bridgePort, integratedOrigin, openStatusBridge } from "../website/bridge.mjs";
import { clientPath } from "../website/development.mjs";

const release = fileURLToPath(new URL("../../release/pinhive-v0.9.31/", import.meta.url));

test("retained website verifies with the existing allowlist and loopback policy", async () => {
  const verified = await verifyRelease(release, "0.9.31");
  assert.deepEqual(verified.files.map(({ path }) => path), filesForRelease("0.9.31"));
  assert.equal(verified.files.length, 43);
  assert.ok(verified.files.every(({ path }) => !/^(?:connect|companion|tests)\//.test(path)));
  const html = await readFile(new URL("../../release/pinhive-v0.9.31/site/index.html", import.meta.url), "utf8");
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(policy);
  assert.doesNotMatch(policy, /127\.0\.0\.1|localhost|:5001/);
});

test("only the embedded local entry loads Connect and public origins cannot configure a bridge", async () => {
  const entries = await localEntries();
  const local = entries.get("/")[1].toString("utf8");
  const publicPage = await readFile(new URL("../../release/pinhive-wallet-enabled-v" + APP_VERSION +
    "/site/index.html", import.meta.url), "utf8");
  assert.match(publicPage, /id="verify-access"/);
  assert.match(local, /data-connect-status="local-read-v1"/);
  const client = entries.get(clientPath)[1].toString();
  assert.match(client, /const mode = "verified-local"/);
  assert.doesNotMatch(client, /const lifecycle = null|const site = "http:\/\/127.0.0.1:49769"/);
  assert.equal(integratedOrigin, "http://127.0.0.1:49770");
  assert.equal(bridgePort, 49768);
  assert.ok(entries.has(clientPath));
  assert.ok(entries.has("/js/connect-actions.js"));
  assert.match(entries.get("/js/script.js")[1].toString(), /native: connectActions\(/);
  assert.doesNotMatch(publicPage, /connect-actions|data-connect-action/);
  for (const file of viewerFiles) {
    assert.ok(entries.has("/" + file));
    assert.ok(!filesForRelease(APP_VERSION).includes(file));
  }
  assert.ok(local.indexOf(clientPath) >= 0 && local.indexOf(clientPath) < local.indexOf("js/script.js"));
  assert.ok(!publicPage.includes(clientPath));
  assert.doesNotMatch(publicPage, /data-connect-status|127\.0\.0\.1:4976[89]/);
  const policy = local.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.match(policy, /script-src 'self';/);
  assert.match(policy, /form-action 'none'/);
  assert.deepEqual(policy.match(/http:\/\/[^ ;]+/g), ["http://127.0.0.1:49768"]);
  assert.ok(![...entries.keys()].some(path => /^\/(api|connect|companion)\//.test(path)));
  for (const site of ["https://pinhive.xyz", "https://pinhive.xyz/connect-trial/", "https://example.github.io",
    "http://localhost:49770", "http://127.0.0.1:49771", integratedOrigin + "/", "null"]) {
    await assert.rejects(openStatusBridge({ site, version: "0.9.31", snapshot: {} }), /Unexpected trial configuration/);
  }
});

test("offline Edge public guest starts without Connect and embedded pages cannot initialize", {
  skip: process.env.PINHIVE_TEST_EDGE !== "1", timeout: 30000
}, async t => {
  const { chromium } = await import("playwright-core");
  const root = await mkdtemp(join(tmpdir(), "pinhive-guest-"));
  t.after(() => rm(root, { recursive: true }));
  const output = join(root, "candidate");
  await buildRelease({ version: APP_VERSION, output, profile: fallback });
  const handler = await releaseHandler(output, APP_VERSION, fallback);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true, args: [
    "--disable-extensions", "--disable-sync", "--disable-component-update",
    "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"
  ] });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, serviceWorkers: "block" });
  page.setDefaultTimeout(6500);
  const calls = [];
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === "https://frame.invalid") {
      return route.fulfill({ contentType: "text/html", body: '<iframe src="https://pinhive.xyz/"></iframe>' });
    }
    if (url.origin !== "https://pinhive.xyz" || url.pathname === clientPath) {
      calls.push(url.origin + url.pathname);
      return route.abort();
    }
    // Exercise fallback behavior with the public meta policy only.
    let status, contentType, body;
    await handler({ url: url.pathname, method: "GET" }, {
      writeHead(code, headers) { status = code; contentType = headers["Content-Type"]; return this; },
      end(bytes) { body = bytes; }
    });
    return route.fulfill({ status, contentType, body });
  });
  await page.goto("https://pinhive.xyz/");
  assert.equal(await page.locator("#app-version").textContent(), "v" + APP_VERSION);
  assert.equal(await page.locator("html").getAttribute("data-local-pin-interface"), "guest");
  assert.equal(await page.locator("#connect-trial-status").count(), 0);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("https://frame.invalid/");
  assert.equal(page.frames().length, 2);
  assert.equal(await page.frames()[1].locator("#app-version").count(), 0);
  assert.ok(errors.includes("Open PinHive in a separate tab."));
  assert.deepEqual(calls.filter(path => /127\.0\.0\.1|localhost|connect-status/.test(path)), []);
});

test("public release handler rejects native, lab and local RPC paths", async t => {
  const root = await mkdtemp(join(tmpdir(), "pinhive-handler-"));
  t.after(() => rm(root, { recursive: true }));
  const output = join(root, "restricted");
  await buildRelease({ version: APP_VERSION, output, profile: fallback });
  await assert.rejects(releaseHandler(output, APP_VERSION, primary), /synthetic preview/);
  const handler = await releaseHandler(output, APP_VERSION, fallback);
  for (const url of [
    "/connect/native/Launcher.cs", "/connect/observer/worker.mjs",
    "/connect/help/install.html", "/connect/.build/runtime/node.exe", "/connect/lab/broker.cjs",
    "/connect/website/https-trial.mjs", "/connect-trial/", "/connect-trial/status.js",
    "/connect-status.js", "/connect/website/development.mjs",
    "/companion/server.mjs", "/api/v0/id"
  ]) {
    let status;
    await handler({ url, method: "GET" }, {
      writeHead(code, headers) {
        status = code;
        assert.match(headers["Permissions-Policy"], /local-network-access=\(\)/);
        assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
        return this;
      },
      end(body) { assert.equal(body, undefined); }
    });
    assert.equal(status, 404, url);
  }
});
