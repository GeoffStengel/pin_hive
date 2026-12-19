import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { cidIdentity } from "../../js/cid.js";

const browserOrigin = "http://127.0.0.1:49770";
const localOrigins = new Set([browserOrigin, "http://127.0.0.1:49768"]);

function localOnly(page) {
  return page.route("**/*", route => localOrigins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
}

async function assertClearedDashboard(page, status = "guest") {
  // The native status grant alone must never populate the MOOP dashboard.
  assert.equal(await page.locator("#storage-dashboard").evaluate(el => el.hidden && el.inert && !el.open), true);
  assert.equal(await page.locator("#storage-preview").evaluate(el => el.hidden), false);
  const values = await page.locator("#node-activity > .node-readings > div:not(.capacity-panel) > dd").allTextContents();
  assert.deepEqual(values, Array(10).fill("—"));
  for (const type of ["repository", "bandwidth"]) {
    assert.equal(await page.locator("#node-" + type + "-share").textContent(), "—");
    assert.equal(await page.locator("#node-" + type + "-ring").evaluate(el => parseFloat(el.style.getPropertyValue("--ratio") || "0")), 0);
  }
  assert.equal(await page.locator("#connect-trial-storage-readings").textContent(), "");
  const summary = await page.locator("#node-activity-status").textContent();
  if (status === "guest") assert.doesNotMatch(summary, /Kubo 0\.|Checked/);
  else assert.match(summary, status === "fresh" ? /^Checked .*Kubo 0\.43\.1$/ : /^Historical · Checked .*Kubo 0\.43\.1$/);
}

// A completed synthetic observation precedes the IPC launch. Windows clocks
// in two Node processes can straddle a millisecond boundary in reverse order.
// Debit the age from both wall and monotonic freshness. Keep the explicit
// future-clock, expiry and version rejection probes below.
const sampleAge = 100;
async function packagedWebsite(t, age = sampleAge, peerId) {
  const dir = resolve(process.env.PINHIVE_CONNECT_TEST_BUILD);
  const source = await readFile(new URL("../native/Bundles.cs", import.meta.url), "utf8");
  const file = peerId ? "operations.cjs" : "website.cjs";
  const seal = source.split("const string SealWorker =")[1].split("const string Bootstrap =")[0];
  const boot = peerId ? source.split("const string OperationalBootstrap =")[1].split("const string WebsiteBootstrap =")[0] :
    source.split("const string WebsiteBootstrap =")[1].split("#endif")[0];
  const script = [...boot.replace("SealWorker +", seal).matchAll(/"([^"]*)"/g)].map(match => match[1]).join("");
  const flags = source.match(/const string Flags = "([^"]+)"/)[1].replace("observer.cjs", file).split(" ");
  const digest = createHash("sha256").update(await readFile(join(dir, file))).digest("hex").toUpperCase();
  const { version } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  const child = spawn(join(dir, "runtime", "node.exe"), [...flags, "--eval", script, file, version, digest], {
    cwd: dir, env: { SystemRoot: process.env.SystemRoot }, windowsHide: true, stdio: ["pipe", "pipe", "ignore"]
  });
  child.stdin.on("error", () => {});
  const closed = once(child, "close");
  t.after(async () => {
    child.stdin.end();
    const deadline = setTimeout(() => child.kill(), 1500);
    try { await closed; } finally { clearTimeout(deadline); }
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const channel = randomBytes(32).toString("hex");
  let sent = 0, received = 0;
  child.stdin.write(`HELLO ${channel} STATIC\n`);
  const decide = command => child.stdin.write(`${channel}|${++sent}|${command}\n`);
  async function frame(type) {
    const result = await lines.next();
    assert.equal(result.done, false, "website worker closed before " + type);
    const [id, sequence, state, ...values] = result.value.split("|");
    assert.equal(id === channel, true, "wrong private IPC channel");
    assert.equal(sequence, String(++received));
    assert.equal(state, type, state === "unavailable" ? "Worker could not start the bridge: " + values[0] : "Unexpected private worker state");
    return values;
  }
  await frame("site");
  async function begin(checkAge = sampleAge) {
    if (peerId) decide("owner " + createHash("sha256").update(peerId).digest("hex") + " 1700000000 read local hold");
    decide(`launch ${Date.now() - checkAge} ${90000 - checkAge} 0.43.1` + (peerId ? " " + peerId + " " + version + ".58" : ""));
    const [point, token] = await frame("ready");
    return `${browserOrigin}/#connect=${point}.${token}`;
  }
  return {
    url: await begin(age),
    pid: child.pid,
    frame,
    decide, begin, stop: () => child.stdin.end(), interrupt: () => child.kill(),
    closed
  };
}

test("packaged operational worker shows only the approved Peer ID in IPFS Desktop settings", { timeout: 30000 }, async t => {
  const peerId = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const worker = await packagedWebsite(t, sampleAge, peerId);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  await localOnly(page);
  await page.goto(worker.url);
  const [decision] = await worker.frame("approval");
  const row = page.locator('[data-settings-section="connection"] #desktop-peer-id');
  assert.equal(await row.textContent(), "");
  await new Promise(resolve => setTimeout(resolve, 1050));
  worker.decide("allow " + decision);
  await worker.frame("connected");
  await row.filter({ hasText: peerId }).waitFor({ state: "attached" });
  await page.locator("#settings-button").click();
  await row.waitFor();
  assert.equal(await row.textContent(), peerId);
  assert.equal(await page.locator("#app-settings").evaluate(el => el.scrollWidth <= el.clientWidth), true);
  worker.decide("revoke");
  await row.waitFor({ state: "hidden" });
  assert.equal(await row.textContent(), "");
});

test("the installed browser completes the packaged website authorization and revocation with a fixture", { timeout: 20000 }, async t => {
  const worker = await packagedWebsite(t);
  const executablePath = process.env.PINHIVE_BROWSER;
  const browser = await chromium.launch({ chromiumSandbox: true, ...(executablePath ? { executablePath } : { channel: "msedge" }) });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const indicatorColors = () => page.evaluate(() => ["drive", "identity", "website"].map(name =>
    getComputedStyle(document.getElementById("connect-trial-" + name)).color));
  const green = "rgb(168, 229, 120)", seafoam = "rgb(121, 189, 184)", gray = "rgb(130, 153, 156)";
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async value => { window.copiedPinFixture = value; } } });
  });
  await page.clock.install();
  await localOnly(page);
  const evidence = [];
  const requests = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.port === "49768" && request.method() === "POST") requests.push(url.pathname);
  });
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.port === "49768") evidence.push(`${response.request().method()} ${url.pathname} ${response.status()}`);
  });
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    if (url.port === "49768") evidence.push(`${url.pathname} ${request.failure()?.errorText}`);
  });
  page.on("console", message => {
    const text = message.text();
    if (message.type() === "error" && /content security policy/i.test(text)) evidence.push("Browser CSP blocked a request");
  });
  // An already-open guest preview must not inherit another tab's grant.
  const otherTab = await context.newPage();
  await localOnly(otherTab);
  await otherTab.goto(browserOrigin + "/#storage/personal");
  await otherTab.locator("#setup-skip").click();
  await otherTab.locator("#storage-preview").click();
  await assertClearedDashboard(otherTab);
  await page.bringToFront();
  await page.goto(worker.url);
  assert.equal(page.url(), browserOrigin + "/");
  assert.equal(await page.locator("#connect-trial-connect").count(), 0);
  try {
    await page.locator("#connect-trial-status").filter({ hasText: /compare .*code/i }).waitFor({ timeout: 6000 });
  } catch {
    const status = await page.locator("#connect-trial-status").textContent();
    throw Error(`Browser authorization did not reach approval. ${status} [${evidence.join(", ")}]`);
  }
  const [decision, code] = await worker.frame("approval");
  assert.ok((await page.locator("#connect-trial-status").textContent()).includes(code));
  for (const icon of ["drive", "identity", "website", "website"]) await page.locator("#connect-trial-" + icon).click();
  assert.deepEqual(requests, ["/discover", "/challenge", "/review"]);
  assert.equal(await page.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  // This approval is the test fixture's private pipe. It does not operate a native UI.
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1000));
  const cid = cidIdentity("QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy");
  const metadata = { recursive: { records: 2, count: 1, cids: [cid] }, direct: { records: 0, count: 0, cids: [] },
    repository: { bytes: 850, target: 1_000_000_000 } };
  const payload = Buffer.from(JSON.stringify(metadata)).toString("base64url");
  const sample = `${Date.now() - 1000} 60000 1024 0`;
  worker.decide(`allow ${decision} D A ${payload} ${sample}`);
  await worker.frame("connected");
  worker.decide(`refresh ${Date.now() - 120_000} 90000 0.43.1`);
  if (process.env.PINHIVE_CONNECT_MEASURE === "1") {
    const sizes = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `(Get-Process -Id ${worker.pid}).PrivateMemorySize64; (Get-Process -Id ${worker.pid}).WorkingSet64`],
    { encoding: "utf8", windowsHide: true, timeout: 4000 }).trim().split(/\s+/);
    t.diagnostic("Connected website worker bytes (private / working set): " + sizes.join(" / "));
  }
  await page.getByText(/Node identity verified at/).waitFor({ timeout: 5000 });
  await page.locator("#personal-access").waitFor({ timeout: 3000 });
  await assertClearedDashboard(page, "fresh");
  assert.match(await page.locator("#connect-trial-reading").textContent(), /Kubo 0\.43\.1/);
  for (const name of ["drive", "identity", "website"]) {
    assert.equal(await page.locator("#connect-trial-" + name).getAttribute("data-confirmed"), "true");
  }
  assert.equal(await page.locator("#companion-indicator").getAttribute("data-state"), "connected");
  assert.deepEqual(await indicatorColors(), [green, green, green]);
  await assertClearedDashboard(otherTab);
  assert.equal(await otherTab.locator("#setup-state").innerText(), "Awaiting authorization");
  assert.equal(await otherTab.locator("#resource-protection").isVisible(), true);
  assert.equal(await otherTab.locator("#node-activity").isVisible(), false);
  assert.equal(await otherTab.getByText(cid, { exact: true }).count(), 0);
  await otherTab.locator("#setup-access").click();
  await otherTab.getByText(/Guest browsing/).waitFor();
  assert.equal(await otherTab.locator("#connect-trial-connect").count(), 0);
  assert.equal(await otherTab.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  await otherTab.goto("about:blank");
  await otherTab.goto(worker.url);
  await otherTab.getByText(/one-time link is no longer valid/i).waitFor();
  assert.equal(await otherTab.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  await otherTab.close();
  const expiration = page.locator("#connect-trial-expires-at");
  const expiresAt = await expiration.getAttribute("datetime");
  assert.ok(Date.parse(expiresAt) > Date.now() + 7 * 60 * 60_000);
  await page.locator("#connect-trial-drive").click();
  assert.equal(await page.locator("#connect-trial-refresh").textContent(), "Check node status");
  const refreshed = page.waitForResponse("http://127.0.0.1:49768/refresh");
  await page.locator("#connect-trial-refresh").click();
  const [check] = await worker.frame("read-request");
  worker.decide(`refresh ${Date.now() - sampleAge} ${90000 - sampleAge} 0.43.1`);
  worker.decide(`reading ${check} D A ${payload} ${sample}`);
  assert.equal((await refreshed).status(), 200);
  assert.deepEqual(requests, ["/discover", "/challenge", "/review", "/status", "/refresh"]);
  await page.keyboard.press("Escape");
  await page.locator("#my-hive-tab").click();
  await page.locator("#connect-trial-pins-count").waitFor();
  assert.equal(await page.locator("#connect-trial-pins-count").textContent(), "2");
  await page.getByText("Recursive pins · 2 records", { exact: true }).waitFor();
  await page.getByText("1 unique root", { exact: true }).waitFor();
  await page.getByText("Direct pins · 0 records", { exact: true }).waitFor();
  await page.getByLabel("Find a CID").fill("no-match");
  await page.getByText("No matching shared CIDs.", { exact: true }).waitFor();
  await page.getByLabel("Find a CID").fill("QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy");
  await page.locator(".connect-inventory-row summary").waitFor();
  assert.deepEqual(requests, ["/discover", "/challenge", "/review", "/status", "/refresh"]);
  await page.getByLabel("Find a CID").fill(cid.slice(-8));
  await page.getByLabel("Pin type").selectOption("direct");
  await page.getByText("No matching shared CIDs.", { exact: true }).waitFor();
  await page.getByLabel("Pin type").selectOption("recursive");
  await page.locator(".connect-inventory-row summary").click();
  await page.locator("#connect-trial-inventory").getByText(cid, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Copy CID", exact: true }).click();
  assert.equal(await page.evaluate(() => window.copiedPinFixture), cid);
  assert.match(await page.locator("#connect-trial-compact-status").textContent(), /2 recursive · 0 direct · 850 bytes/);
  await page.locator("#storage-tab").click();
  await page.locator("#storage-personal-tab").click();
  await page.locator("#personal-access").waitFor();
  await assertClearedDashboard(page, "fresh");
  assert.equal(await page.locator("#planned-contribution").textContent(), "250 MB");
  assert.equal(await page.locator("#storage-measured").textContent(), "—");
  assert.equal(await page.locator(".guest-setup:not([hidden])").count(), 0);
  assert.equal(await page.locator("#node-walkthrough").evaluate(el => el.hidden), true);
  assert.equal(await page.locator("#node-rate-out").textContent(), "—");
  const statusHeight = () => page.locator(".app-status").evaluate(bar => bar.offsetHeight);
  const freshHeight = await statusHeight();
  await page.clock.fastForward(91_000);
  assert.equal(await statusHeight(), freshHeight);
  await assertClearedDashboard(page, "historical");
  assert.match(await page.locator("#connect-trial-compact-status").textContent(), /Historical · 2 recursive/);
  assert.equal(await expiration.getAttribute("datetime"), expiresAt);
  assert.equal(await page.locator("#connect-trial-drive").getAttribute("data-freshness"), "historical");
  assert.deepEqual(await indicatorColors(), [seafoam, seafoam, green]);
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 740 });
  assert.equal(await statusHeight(), freshHeight);
  assert.ok(await page.locator("#connect-trial-brief").isVisible());
  assert.equal(await page.locator(".app-status").evaluate(bar => bar.scrollWidth <= bar.clientWidth + 1), true);
  await page.setViewportSize(viewport);
  assert.equal(await page.locator("#connect-trial-website").getAttribute("data-confirmed"), "true");
  await page.locator("#storage-community-tab").click();
  await page.locator("#refresh-community-publication").click();
  await page.locator("#community-refresh-status").filter({ hasText: /last verified Founding Hive publication/ }).waitFor({ timeout: 5000 });
  assert.equal(await expiration.getAttribute("datetime"), expiresAt);
  assert.deepEqual(await indicatorColors(), [seafoam, seafoam, green]);
  await page.locator("#storage-personal-tab").click();
  await assertClearedDashboard(page, "historical");
  assert.equal(requests.length, 5);
  await page.locator("#my-hive-tab").click();
  assert.equal(await page.locator("#connect-trial-pins-count").textContent(), "2");
  await page.getByLabel("Find a CID").fill("no-match");
  await page.getByText("No matching shared CIDs.", { exact: true }).waitFor();
  await page.getByLabel("Find a CID").fill(cid.slice(-8));
  await page.locator(".connect-inventory-row summary").click();
  await page.evaluate(() => { window.copiedPinFixture = null; });
  await page.getByRole("button", { name: "Copy CID", exact: true }).click();
  assert.equal(await page.evaluate(() => window.copiedPinFixture), cid);
  assert.equal(await page.evaluate(value => [localStorage, sessionStorage].some(storage =>
    JSON.stringify(storage).includes(value)), cid), false, "Private inventory must stay out of browser storage");
  await page.locator("#connect-trial-identity").click();
  assert.equal(await page.locator("#connect-trial-refresh").textContent(), "Verify node again");
  const workspace = page.url();
  assert.equal(await page.locator("a #connect-trial-compact-refresh").count(), 0);
  for (const selector of ["#connect-trial-refresh", "#connect-trial-compact-refresh"]) {
    const response = page.waitForResponse("http://127.0.0.1:49768/refresh");
    await page.locator(selector).click();
    assert.equal((await response).status(), 429);
    await page.locator(selector + ":enabled").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(page.url(), workspace);
  }
  await page.locator("#toast-stack .toast-warning").getByText("Warning. Wait 30 seconds between node checks.", { exact: true }).waitFor();
  worker.decide("revoke node-changed");
  await worker.frame("ended");
  await page.locator("#connect-trial-website").click();
  await page.getByText(/IPFS Desktop changed or stopped/).waitFor({ timeout: 5000 });
  const reports = await page.evaluate(async () => (await import("/js/logger.js")).diagnosticReports());
  assert.ok(reports.some(report => report.operation === "website-session" && report.code === "connect-node-changed"));
  assert.equal(JSON.stringify(reports).includes(cid), false);
  assert.equal(await page.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  assert.equal(await page.locator("#companion-indicator").getAttribute("data-state"), "disconnected");
  assert.deepEqual(await indicatorColors(), [gray, gray, gray]);
  assert.equal(await page.getByText(cid, { exact: true }).count(), 0);
  assert.equal(await page.locator("#connect-trial-inventory-search").inputValue(), "");
  assert.equal(await page.locator("#connect-trial-inventory-type").inputValue(), "");
  assert.equal(await page.locator("#connect-trial-compact-status").textContent(), "");
  assert.equal(await page.locator("#node-activity").getByText("850 bytes", { exact: true }).count(), 0);
  await assertClearedDashboard(page);
  assert.equal(await page.locator("#storage-dashboard").evaluate(el => el.open), false);
  assert.equal(await page.locator("#setup-reconnect").evaluate(el => el.hidden), false);
  await page.keyboard.press("Escape");
  await page.locator("#storage-tab").click();
  await page.locator("#storage-personal-tab").click();
  await page.locator("#storage-preview").click();
  await assertClearedDashboard(page);
  await page.locator("#connect-trial-identity").click();
  assert.match(await page.locator("#connect-trial-detail").textContent(), /Check the node ID in PinHive Connect Settings/);
  await page.reload();
  assert.equal((await page.request.head(browserOrigin+"/")).status(), 200);
  await page.locator("#connect-trial-website").click();
  await page.getByText(/Guest browsing/).waitFor();
  const reopened = await context.newPage();
  await localOnly(reopened);
  await reopened.goto(await worker.begin());
  await reopened.locator("#connect-trial-status").filter({ hasText: /compare .*code/i }).waitFor();
  const [secondDecision] = await worker.frame("approval");
  worker.decide("reject " + secondDecision);
  await worker.frame("ended");
  await reopened.getByText(/declined or cancelled/i).waitFor();
  assert.equal(await reopened.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
});

test("packaged worker returns bounded snapshot diagnostics and can accept a new launch", { timeout: 10000 }, async t => {
  const worker = await packagedWebsite(t);
  for (const [offset, version, reason] of [[60000, "0.43.1", "snapshot-clock"],
    [-100000, "0.43.1", "snapshot-expired"], [0, "0.43.2", "snapshot-version"]]) {
    worker.decide(`launch ${Date.now() + offset} 90000 ${version}`);
    assert.deepEqual(await worker.frame("unavailable"), [reason]);
  }
  assert.ok((await worker.begin()).startsWith(browserOrigin + "/#connect="));
});

test("an expired node check is reported while the website remains reachable", { timeout: 15000 }, async t => {
  const worker = await packagedWebsite(t, 87000);
  const waitFrom = Date.now();
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await localOnly(page);
  await new Promise(resolveDelay => setTimeout(resolveDelay, Math.max(0, 3100 - (Date.now() - waitFrom))));
  await page.goto(worker.url);
  await page.getByText(/node check expired/i).waitFor();
  assert.equal((await page.request.head(browserOrigin + "/")).status(), 200);
});

test("cancelling a pending request or reloading a connected document leaves the local site usable", { timeout: 20000 }, async t => {
  const worker = await packagedWebsite(t);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await localOnly(page);
  await page.goto(worker.url);
  await worker.frame("approval");
  worker.decide("revoke");
  await worker.frame("ended");
  await page.getByText(/declined or cancelled/i).waitFor();
  await page.goto("about:blank");
  await page.goto(await worker.begin());
  const [decision] = await worker.frame("approval");
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1000));
  const zero = { recursive: { records: 0, count: 0, cids: null }, direct: { records: 0, count: 0, cids: null },
    repository: { bytes: 0, target: 0 } };
  worker.decide(`allow ${decision} S N ${Buffer.from(JSON.stringify(zero)).toString("base64url")}`);
  await worker.frame("connected");
  await page.getByText(/Node identity verified at/).waitFor();
  assert.equal(await page.locator("#connect-trial-pins-count").textContent(), "0");
  await assertClearedDashboard(page, "fresh");
  assert.equal(await page.locator("#node-total-in").textContent(), "—");
  assert.equal(await page.locator("#connect-trial-inventory-controls").isVisible(), false);
  await page.reload();
  await worker.frame("ended");
  await page.locator("#connect-trial-website").click();
  await page.getByText(/Guest browsing/).waitFor();
  assert.equal(await page.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  assert.equal((await page.request.head(browserOrigin + "/")).status(), 200);
});

test("guest pages, keyboard access and mobile indicators use the actual packaged PinHive interface", { timeout: 18000 }, async t => {
  const worker = await packagedWebsite(t);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const desktop = await browser.newPage({ viewport: { width: 900, height: 840 } });
  await localOnly(desktop);
  const response = await desktop.goto(browserOrigin + "/");
  assert.equal(response.status(), 200);
  assert.match(await desktop.locator("#pin-preview-empty").textContent(), /Viewing files requires MOOP Access/);
  assert.equal(await desktop.locator("#cid-input").getAttribute("placeholder"), "Example: ipfs://bafy…");
  assert.equal(await desktop.locator("#cid-input").inputValue(), "");
  await desktop.locator("#connect-trial-drive").press("Enter");
  assert.equal(await desktop.locator("#connect-trial-panel").evaluate(panel => panel.matches(":popover-open")), true);
  assert.equal(await desktop.locator("#connect-trial-drive").getAttribute("aria-expanded"), "true");
  assert.equal(await desktop.locator("#connect-trial-detail").textContent(), "Start IPFS Desktop, then open PinHive Connect.");
  assert.equal(await desktop.locator("#connect-trial-connect").isVisible(), false);
  await desktop.keyboard.press("Escape");
  assert.equal(await desktop.evaluate(() => document.activeElement.id), "connect-trial-drive");
  assert.equal(await desktop.locator("#preview-entered-cid").textContent(), "Inspect CID");
  await desktop.locator("#cid-input").fill("bafkreidycgro5yeylomleqkt3b7ybsnoyfbrncw443i3s2f3muodcay4mq");
  await desktop.locator("#cid-input").press("Enter");
  assert.equal(await desktop.locator("#cid-input").getAttribute("data-validation"), "valid");
  assert.equal(await desktop.locator("#pin-viewer-disclosure").evaluate(el => el.open), true);
  assert.equal(await desktop.locator("#pin-preview-empty button:focus").innerText(), "Connect Wallet");
  assert.equal(await desktop.locator("#moop-dialog").isVisible(), false);
  const guestViews = [["#pin-tab", "#cid-input"], ["#explore-tab", "#hive-overview"],
    ["#my-hive-tab", "#connect-trial-inventory-summary"], ["#storage-tab", "#community-storage"],
    ["#storage-personal-tab", "#node-walkthrough"]];
  for (const [tab, guide] of guestViews) {
    await desktop.locator(tab).click();
    await desktop.locator(guide).waitFor();
    if (tab === "#explore-tab") assert.ok(await desktop.locator(".guest-legend").isVisible());
    if (tab === "#my-hive-tab") {
      const setup = desktop.locator(".guest-setup:visible");
      await setup.locator("summary").press("Enter");
      assert.match(await setup.innerText(), /no wallet needed/);
      assert.match(await setup.innerText(), /Reject any mismatch/);
      assert.equal(await desktop.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
    }
  }
  const advance = desktop.locator("#setup-next");
  const download = desktop.locator("#setup-intro a[target]");
  assert.equal(await download.getAttribute("href"), "https://github.com/ipfs/ipfs-desktop/releases");
  assert.equal(await download.getAttribute("target"), "_blank");
  assert.equal(await download.getAttribute("rel"), "noopener noreferrer");
  const availability = desktop.locator("#setup-connect-download");
  for (const control of [download, availability]) {
    assert.ok(await control.getAttribute("title"));
    assert.match(await control.getAttribute("aria-label"), /download/i);
  }
  assert.equal(await download.locator("svg[aria-hidden=true]").count(), 1);
  assert.equal(await availability.getAttribute("href"), "#settings-downloads");
  const current = desktop.url();
  await availability.press("Enter");
  assert.ok(await desktop.locator("#settings-downloads[open] #download-connect").isDisabled());
  assert.equal(desktop.url(), current);
  await desktop.keyboard.press("Escape");
  assert.ok(await availability.evaluate(el => el === document.activeElement));
  await advance.click();
  await advance.click();
  const back = desktop.locator("#setup-back");
  const box = await back.boundingBox();
  for (const expected of ["Open IPFS Desktop", "Connect my node"]) {
    await desktop.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await desktop.locator("#setup-title").innerText(), expected);
  }
  assert.equal(await desktop.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  await assertClearedDashboard(desktop);
  assert.ok(await desktop.locator("#node-activity").isHidden());
  await desktop.locator("#storage-preview").press("Enter");
  assert.ok(await desktop.locator("#resource-protection").isVisible());
  await assertClearedDashboard(desktop);
  await desktop.locator("#storage-preview").press("Space");
  assert.ok(await desktop.locator("#node-activity").isHidden());
  for (const [i, title] of ["Connect my node", "Open IPFS Desktop", "Open PinHive Connect",
    "Verify your node", "Compare the codes"].entries()) {
    assert.equal(await desktop.locator("#setup-title").innerText(), title);
    assert.equal(await desktop.locator(".setup-progress .done").count(), i);
    if (i === 1 || i === 2) {
      await desktop.locator("#setup-install summary").press("Enter");
      assert.equal(await desktop.locator("#setup-desktop-link").isVisible(), i === 1);
    }
    if (i === 1) assert.equal(await advance.innerText(), "Continue");
    if (i < 4) await advance.press("Enter");
  }
  const check = desktop.getByRole("button", { name: "Check connection", exact: true });
  assert.match(await desktop.locator("#setup-summary").innerText(), /Unconfirmed here[\s\S]*Not granted/);
  await check.press("Enter");
  assert.equal(await desktop.locator("#connect-trial-state").innerText(), "Disconnected");
  await desktop.keyboard.press("Escape");
  assert.equal(await desktop.evaluate(() => document.activeElement.id), "setup-access");
  assert.equal(await desktop.locator(".setup-progress .current").count(), 1);
  assert.equal(await desktop.locator("#setup-state").innerText(), "Awaiting authorization");
  assert.equal(await desktop.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  for (const step of [4, 3, 2, 1]) {
    await back.press("Enter");
    assert.ok((await desktop.locator("#setup-position").innerText()).startsWith("Step " + step + " of 5"));
  }
  assert.ok(await back.isHidden());
  await desktop.locator("#setup-skip").press("Enter");
  assert.ok(await desktop.locator("#node-activity").isHidden());
  await desktop.locator("#storage-preview").click();
  assert.equal(await desktop.locator("#node-activity").isVisible(), false);
  assert.match(await desktop.locator("#storage-preview").textContent(), /Contribution plan/);
  await assertClearedDashboard(desktop);
  assert.equal(await desktop.locator("#node-live-history").isVisible(), false);
  assert.equal(await desktop.locator("#resource-protection").isVisible(), true);
  assert.equal(await desktop.locator("#bandwidth-settings").isVisible(), false);
  assert.equal(await desktop.locator(".connect-icons").evaluate(el => getComputedStyle(el).borderWidth), "0px");
  await desktop.reload();
  assert.ok(desktop.url().endsWith("/#storage/personal"));
  assert.equal(await desktop.locator("#setup-title").innerText(), "Connect my node");
  assert.ok(await desktop.locator("#node-activity").isHidden());
  assert.equal(await desktop.locator("#storage-personal-tab").getAttribute("aria-selected"), "true");
  const warnings = await desktop.evaluate(async () =>
    (await import("/js/logger.js")).diagnosticReports().map(report => report.code));
  t.diagnostic("Isolated guest discovery diagnostics: " + (warnings.join(", ") || "none"));
  assert.ok(!warnings.includes("companion-unavailable") && !warnings.includes("service-unavailable"), warnings.join(", "));
  const mobile = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });
  await localOnly(mobile);
  await mobile.goto(browserOrigin + "/");
  await mobile.locator("#connect-trial-identity").tap();
  assert.equal(await mobile.locator("#connect-trial-panel").evaluate(panel => panel.matches(":popover-open")), true);
  assert.equal(await mobile.locator("#connect-trial-heading").textContent(), "Node identity");
  assert.equal(await mobile.locator("#connect-trial-detail").textContent(), "Verify your public Peer ID in PinHive Connect before connecting.");
  assert.equal(await mobile.locator("#connect-trial-connect").isVisible(), false);
  async function headerFits() {
    return mobile.locator(".app-header").evaluate(header => {
      const rect = header.getBoundingClientRect();
      const box = selector => header.querySelector(selector).getBoundingClientRect();
      const parts = [".brand-name", ".brand-tagline", ".connect-icons", ".app-header-actions"].map(box);
      const [name, tagline, icons, actions] = parts;
      const brandEnd = Math.max(name.right, tagline.right);
      // The approved phone layout moves the indicators onto their own row.
      return parts.every(part => part.left >= rect.left && part.right <= rect.right) &&
        name.bottom <= tagline.top && Math.abs(icons.left + icons.right - rect.left - rect.right) <= 1 &&
        (innerWidth <= 429 ? brandEnd <= actions.left && Math.max(tagline.bottom, actions.bottom) <= icons.top &&
          icons.bottom <= box(".app-status").top : brandEnd <= icons.left && icons.right <= actions.left);
    });
  }
  for (const width of [320, 375, 390, 429, 430, 480, 481, 539, 540, 619, 620, 768, 1024, 1440]) {
    await mobile.setViewportSize({ width, height: 720 });
    assert.equal(await headerFits(), true, `Header overlaps at ${width}px`);
  }
  const frame = () => mobile.evaluate(() => [
    scrollY, document.querySelector(".app-frame").scrollTop,
    // In the phone layout the footer scrolls with the content. Tabs form the fixed bottom row.
    ...[".app-header", ".site-scroll-area", innerWidth < 760 ? ".app-tabs" : ".app-footer"].map(selector => {
      const { top, height } = document.querySelector(selector).getBoundingClientRect();
      return [top, height];
    })
  ]);
  for (const [width, height] of [[320, 568], [375, 700], [900, 840]]) {
    await mobile.setViewportSize({ width, height });
    await mobile.goto(browserOrigin + "/#storage/personal");
    await mobile.locator("#setup-next").waitFor();
    const initial = await frame();
    for (let i = 0; i < 4; i++) {
      await mobile.locator("#setup-next").tap();
      assert.deepEqual(await frame(), initial);
    }
    await mobile.locator("#storage-preview").tap();
    await mobile.locator("#storage-preferences-heading").evaluate(el => el.scrollIntoView({ block: "start" }));
    assert.ok(await mobile.locator(".site-scroll-area").evaluate(el => el.scrollTop > 0));
    assert.deepEqual(await frame(), initial);
    await assertClearedDashboard(mobile);
    await mobile.locator("#storage-preview").tap();
    assert.deepEqual(await frame(), initial);
    await mobile.reload();
  }
  void worker;
});

test("loss of the connection service during launch gives actionable recovery", { timeout: 15000 }, async t => {
  const worker = await packagedWebsite(t);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await localOnly(page);
  await page.route("http://127.0.0.1:49768/discover", route => route.abort("connectionrefused"));
  await page.goto(worker.url);
  await page.getByText(/could not reach the connection service/i).waitFor({ timeout: 6000 });
  await page.waitForFunction(() => {
    const reports = JSON.parse(sessionStorage.getItem("pinhive-diagnostic-reports-v1") ?? "[]");
    return reports.some(({ component, operation, stage, code, reason }) => component === "pinhive-connect" &&
      operation === "authorize-website" && stage === "transport" && code === "connect-service-unreachable" &&
      reason === "network-error");
  }, null, { timeout: 4000 });
});

test("desktop exit clears an authorized browser without another request", { timeout: 15000 }, async t => {
  const worker = await packagedWebsite(t);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await localOnly(page);
  await page.goto(worker.url);
  const [decision] = await worker.frame("approval");
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1000));
  const metadata = { recursive: { records: 1, count: 1, cids: null }, direct: { records: 0, count: 0, cids: null },
    repository: { bytes: 850, target: 1_000_000_000 } };
  worker.decide(`allow ${decision} S N ${Buffer.from(JSON.stringify(metadata)).toString("base64url")}`);
  await worker.frame("connected");
  await page.getByText(/Node identity verified at/).waitFor();
  worker.stop();
  await worker.closed;
  await page.getByText(/PinHive Connect was closed/).waitFor();
  assert.equal(await page.locator("#connect-trial-website").getAttribute("data-confirmed"), "false");
  await assertClearedDashboard(page);
});

test("unexpected stream loss clears a shared inventory and records only a transport warning", { timeout: 15000 }, async t => {
  const worker = await packagedWebsite(t);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await localOnly(page);
  await page.goto(worker.url);
  const [decision] = await worker.frame("approval");
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1000));
  const cid = cidIdentity("QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy");
  const metadata = { recursive: { records: 1, count: 1, cids: [cid] }, direct: { records: 0, count: 0, cids: [] },
    repository: { bytes: 850, target: 1_000_000_000 } };
  worker.decide(`allow ${decision} D N ${Buffer.from(JSON.stringify(metadata)).toString("base64url")}`);
  await worker.frame("connected");
  await page.getByText(/Node identity verified at/).waitFor();
  assert.equal(await page.locator(".connect-inventory-row").count(), 1);
  worker.interrupt();
  await worker.closed;
  await page.getByText(/connection to PinHive Connect ended unexpectedly/i).waitFor();
  assert.equal(await page.locator(".connect-inventory-row").count(), 0);
  await assertClearedDashboard(page);
  assert.equal(await page.locator("#connect-trial-pins-count").textContent(), "");
  const reports = await page.evaluate(async () => (await import("/js/logger.js")).diagnosticReports());
  assert.ok(reports.some(report => report.code === "connect-stream-closed"));
  assert.equal(JSON.stringify(reports).includes(cid), false);
});

test("absolute authorization expiry clears counts-only historical readings", { timeout: 15000 }, async t => {
  const worker = await packagedWebsite(t);
  const browser = await chromium.launch({ channel: "msedge", chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.clock.install();
  await localOnly(page);
  await page.goto(worker.url);
  const [decision] = await worker.frame("approval");
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1000));
  const metadata = { recursive: { records: 14, count: 12, cids: null }, direct: { records: 0, count: 0, cids: null },
    repository: { bytes: 850, target: 1_000_000_000 } };
  worker.decide(`allow ${decision} S N ${Buffer.from(JSON.stringify(metadata)).toString("base64url")}`);
  await worker.frame("connected");
  await page.getByText(/Node identity verified at/).waitFor();
  await page.clock.fastForward(91_000);
  assert.equal(await page.locator("#connect-trial-pins-count").textContent(), "14");
  await assertClearedDashboard(page, "historical");
  assert.match(await page.locator("#connect-trial-compact-status").textContent(), /Historical · 14 recursive/);
  assert.equal(await page.locator("#node-total-in").textContent(), "—");
  assert.equal(await page.locator(".connect-inventory-row").count(), 0);
  await page.clock.fastForward(8 * 60 * 60_000);
  await worker.frame("ended");
  assert.equal(await page.locator("#connect-trial-pins-count").textContent(), "");
  await assertClearedDashboard(page);
  assert.equal(await page.locator("#connect-trial-expires-at").getAttribute("datetime"), null);
});

if(process.env.PINHIVE_IDLE_TEST==="1") test("signed idle readings survive the old deadline without extending authority", {timeout:125000}, async t=>{
  const worker=await packagedWebsite(t);
  const browser=await chromium.launch({channel:"msedge",chromiumSandbox:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await localOnly(page);
  const routes=[];
  page.on("request",req=>{if(req.method()==="POST") routes.push(new URL(req.url()).pathname);});
  await page.goto(worker.url);
  const [decision]=await worker.frame("approval");
  await new Promise(done=>setTimeout(done,1100));
  const payload=Buffer.from(JSON.stringify({recursive:{records:1,count:1,cids:null},direct:{records:0,count:0,cids:null},
    repository:{bytes:850,target:1000000000}})).toString("base64url");
  worker.decide("allow "+decision+" S N "+payload);
  await worker.frame("connected");
  await page.getByText(/Node identity verified at/).waitFor();
  const began=Date.now();
  for(let i=0;i<3;i++){
    const [token]=await worker.frame("read-request");
    const response=page.waitForResponse("http://127.0.0.1:49768/refresh");
    worker.decide("refresh "+(Date.now()-sampleAge)+" "+(90000-sampleAge)+" 0.43.1");
    worker.decide("reading "+token+" S N "+payload);
    assert.equal((await response).status(),200);
  }
  assert.ok(Date.now()-began>90000);
  assert.deepEqual(routes,["/discover","/challenge","/review","/status","/refresh","/refresh","/refresh"]);
  await page.getByText(/Node identity verified at/).waitFor();
  worker.decide("revoke node-changed");
  await worker.frame("ended");
  await page.waitForFunction(()=>document.querySelector("#connect-trial-website").dataset.confirmed==="false");
  await assertClearedDashboard(page);
});
