import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { APP_VERSION } from "../js/config.js";
import { assertNoPrivateReleasePaths, buildRelease, fallback, primary, viewerFiles, guestSource, productionHeaders, publicFiles, releaseContents, sizeDevelopmentIndex, verifyRelease, previewHandler } from "../tools/release.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const currentLogo = "images/pin_hive_logo_128.png";
const originalLogo = "images/pin_hive_logo_transparent_BKGD.png";

test("release safety flags private artifact paths without printing filenames and accepts public templates and fixtures", () => {
  assert.doesNotThrow(() => assertNoPrivateReleasePaths([...publicFiles, ".env.template", ".env.example.gpg",
    "examples/.env.sample.age", "pinhive_env.example.sh.gpg", "tests/fixtures/mock-wallet.json",
    "js/bandwidth-history.js", "docs/LOCAL_COMPANION.md"]));
  const canary = "synthetic-secret-in-filename";
  const suspicious = [".env.local", "nested/.pinhive/ledger.json", "credentials/account.json", "keys/identity",
    "nested/.ssh/id_ed25519", "nested/.aws/credentials", "recovery/key.txt", "private-config.json",
    "diagnostic-exports/record.json", "pinhive-backup-older.tar.gz", "pinhive_env.sh.gpg", canary + ".pem"];
  assert.throws(() => assertNoPrivateReleasePaths(suspicious), (error) =>
    error.message === "Release safety check found 12 suspicious private artifact path(s)." && !error.message.includes(canary));
});

test("release safety rejects IPFS profiles and repository backups at any depth", () => {
  for (const name of [".ipfs/config", "copy/.IPFS/keystore/key", "IPFS Desktop/config.json",
    "copy/PinHive-Backups/repo/config", "nested/.ipfs"]) {
    assert.throws(() => assertNoPrivateReleasePaths([name]), /1 suspicious private artifact/);
  }
  assert.throws(() => assertNoPrivateReleasePaths(["config"], "copy/.ipfs/"), /1 suspicious private artifact/);
});

test("public walkthrough is guest-only and cannot replace the reviewed 0.9.34 adapter", async () => {
  const files = await releaseContents(project, APP_VERSION, fallback);
  const adapter = files.get("js/local-pinning.js").toString("utf8");
  assert.match(adapter, /initializeGuestGuide\(dashboard\)/);
  assert.match(adapter, /verified portable ZIP/);
  assert.doesNotMatch(adapter, /setup-access|setup-connect-download|\.exe\b|\.msix\b|window\.open|postMessage|fetch\s*\(|sessionStorage|localStorage/);
  assert.doesNotMatch(files.get("index.html").toString("utf8"), /id="node-walkthrough"|id="setup-access"/);
  assert.match(files.get("index.html").toString("utf8"), /id="storage-dashboard" hidden inert/);
  assert.doesNotMatch(files.get("index.html").toString("utf8"), /data-verify-access/);
  assert.doesNotMatch(files.get("js/wallet.js").toString("utf8"), /accessDomain|verifyAccess|eth_call/);
  await assert.rejects(releaseContents(project, "0.9.34", fallback), /Review the public guest adapter/);
});

test("the retained .37 walkthrough stays distinct from the current public preview", async t => {
  const current = await releaseContents(project, APP_VERSION, primary);
  assert.match(current.get("js/local-pinning.js").toString("utf8"), /No node access/);
  const retained = join(project, "release/pinhive-wallet-enabled-v0.9.37");
  try {
    await readFile(join(retained, "manifest.json"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const {archivedRelease} = await import("./archived-release.mjs");
    const past = await archivedRelease("0.9.37").catch(e => {
      if (e.code !== "ENOENT") throw e;
    });
    if (!past) return t.skip("Historical packet not retained in this checkout");
    assert.deepEqual(JSON.parse(past.headers),productionHeaders);
    assert.equal(JSON.parse(past.manifest).files.find(file => file.path === "js/local-pinning.js").sha256,
      "74704cc434cc9720534958b571325a860aef51361e46c88c2a904d43bcd1a2f2");
    return;
  }
  const record = await verifyRelease(retained, "0.9.37", primary);
  assert.equal(record.files.find(file => file.path === "js/local-pinning.js").sha256,
    "74704cc434cc9720534958b571325a860aef51361e46c88c2a904d43bcd1a2f2");
});

test("release profiles cannot relabel an older application version", async () => {
  for (const profile of [primary, fallback])
    await assert.rejects(releaseContents(project, "0.9.99", profile), /Release version differs/);
});

test("the installed and locked ethers dependency uses only the patched ws version", async () => {
  const require = createRequire(import.meta.url);
  const requireFromEthers = createRequire(require.resolve("ethers"));
  const installed = requireFromEthers("ws/package.json");
  const manifest = require("../package.json");
  const lock = require("../package-lock.json");
  assert.equal(installed.version, "8.23.0");
  assert.equal(manifest.overrides.ethers.ws, installed.version);
  assert.deepEqual(Object.entries(lock.packages)
    .filter(([path]) => path.endsWith("/ws")).map(([, dependency]) => dependency.version), ["8.23.0"]);
  assert.match(lock.packages["node_modules/ws"].integrity, /^sha512-/);
});

test("the release allowlist excludes private fixtures and produces identical public artifacts", async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-release-test-"));
  testContext.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "source");
  const first = join(directory, "first");
  const sentinel = "synthetic excluded release fixture";
  const excluded = [
    "pinhive_env.sh.gpg", "pinhive_env.sh", "temp_env.sh", ".env.local", ".gitignore",
    ".pinhive/ledger.json", ".pinhive/bandwidth-v1.json", ".pinhive/session.json", "backup/publisher.key",
    "docs/SECURITY.md", "js/development-configuration.js", "js/vendor/private-note.txt", "tests/private-fixture.json",
    "node_modules/local-only/index.js", "images/unused.png", originalLogo, "founding/service.mjs", "companion/server.mjs"
  ];
  for (const path of [...publicFiles, ...viewerFiles, guestSource, "js/vendor/verification.js", ...excluded]) {
    const target = join(source, path);
    await mkdir(dirname(target), { recursive: true });
    const bytes = excluded.includes(path) ? sentinel : await readFile(join(project, path));
    await writeFile(target, bytes);
  }
  const built = await buildRelease({ source, output: first, version: APP_VERSION, profile: fallback });
  assert.equal(built.profile, fallback);
  assert.equal(built.target, "recovery");
  await assert.rejects(verifyRelease(first, APP_VERSION, primary), /allowlist/);
  const packageMetadata = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
  const lockMetadata = JSON.parse(await readFile(join(project, "package-lock.json"), "utf8"));
  assert.equal(packageMetadata.version, APP_VERSION);
  assert.equal(lockMetadata.version, APP_VERSION);
  assert.equal(lockMetadata.packages[""].version, APP_VERSION);
  for (const path of ["index.html", "css/style.css", "js/logger.js", "js/vendor/LICENSES.txt"]) {
    const current = await readFile(join(source, path), "utf8");
    await writeFile(join(source, path), current.replace(/\r?\n/g, "\r\n"));
  }
  assert.deepEqual(await verifyRelease(first, APP_VERSION, fallback), built);
  const normalized = await releaseContents(source, APP_VERSION, fallback);
  for (const [path, bytes] of normalized) assert.deepEqual(bytes, await readFile(join(first, "site", path)));
  assert.deepEqual(built.files.map(({ path }) => path), publicFiles);
  assert.equal(built.stage, "read-only");
  assert.ok(built.files.reduce((bytes, file) => bytes + file.bytes, 0) < 1_000_000);
  const logo = await readFile(join(first, "site", currentLogo));
  assert.equal(logo.toString("ascii", 12, 16), "IHDR");
  assert.equal(logo.readUInt32BE(16), 128);
  assert.equal(logo.readUInt32BE(20), 128);
  assert.equal(logo[25], 6); // PNG truecolor with alpha.
  for (const path of built.files) {
    const bytes = await readFile(join(first, "site", path.path));
    assert.equal(bytes.includes(sentinel), false);
    assert.equal(bytes.length, path.bytes);
    assert.match(path.sha256, /^[0-9a-f]{64}$/);
  }
  const { ["Content-Security-Policy"]: policy } = productionHeaders;
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /form-action 'none'/);
  assert.doesNotMatch(policy, /127\.0\.0\.1|unsafe-inline|unsafe-eval/);
  const html = await readFile(join(first, "site", "index.html"), "utf8");
  assert.doesNotMatch(html, /local-companion-phrase|submit-local-pin|setup-access|127\.0\.0\.1|PinHiveConnect\.exe/);
  const guest = await readFile(join(first, "site", "js/local-pinning.js"), "utf8");
  assert.equal(guest, (await readFile(join(source, guestSource), "utf8")).replaceAll("\r\n", "\n"));
  assert.doesNotMatch(guest, /companionCall|fetch\(|sessionStorage/);
  assert.doesNotMatch(await readFile(join(first, "site", "js/companion-config.js"), "utf8"), /COMPANION_HOST|COMPANION_PORT/);
  const displayBytes = html.match(/data-release-bytes="(\d{16})"/)?.[1];
  assert.equal(Number(displayBytes), built.files.reduce((total, file) => total + file.bytes, 0));
  const developmentHtml = (await sizeDevelopmentIndex(source, APP_VERSION, await readFile(join(source, "index.html")))).toString("utf8");
  assert.ok(Number(developmentHtml.match(/data-release-bytes="(\d{16})"/)?.[1]) > Number(displayBytes));
  assert.match(developmentHtml, /connect-src 'self' http:\/\/127\.0\.0\.1:8787/);
  const documentPolicy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.equal(documentPolicy, policy.replace("; frame-ancestors 'none'", ""));
  assert.doesNotMatch(html, /connect-wallet-button|wallet-dropdown|sign-request-button|sign-feed-publisher/);
  const preview = await previewHandler(first, APP_VERSION);
  function request(url, method = "GET", host = "127.0.0.1:8034") {
    let status, headers, body;
    preview({ method, url, headers: { host } }, {
      writeHead(code, fields) { status = code; headers = fields; return this; },
      end(value) { body = value; }
    });
    assert.match(headers["Content-Security-Policy"], /connect-src 'none'; form-action 'none'; frame-ancestors 'none'/);
    assert.equal(headers["X-Frame-Options"], "DENY");
    assert.equal(headers["Cache-Control"], "no-store");
    return { status, headers, body };
  }
  assert.equal(request("/").body.toString(), html);
  assert.equal(request("/js/script.js", "HEAD").body, undefined);
  assert.equal(request("/", "GET", "example.invalid").status, 403);
  assert.equal(request("/", "POST").status, 405);
  for (const path of ["/api/hive", "/.env", "/manifest.json", "/../package.json", "/headers.json"]) {
    assert.equal(request(path).status, 404);
  }
  const script = join(source, "js/script.js");
  const full = await readFile(script, "utf8");
  await writeFile(script, full.replace("/* WALLET ONLY */", ""));
  await assert.rejects(releaseContents(source, APP_VERSION, fallback), /wallet boundary/);
  await writeFile(script, full + "\nwindow.ethereum.request({method:'eth_accounts'});");
  await assert.rejects(releaseContents(source, APP_VERSION, fallback), /Wallet capability/);
  await writeFile(script, full);
  const prior = join(directory, "prior");
  await writeFile(join(source, "index.html"), html.replaceAll(currentLogo, originalLogo).replace("128x128", "32x32"));
  await assert.rejects(buildRelease({ source, output: prior, version: "0.9.27", profile: primary }), /Historical/);
  await assert.rejects(releaseContents(source, APP_VERSION, fallback), /wallet boundaries/);
  await writeFile(join(source, "index.html"), await readFile(join(project, "index.html")));
  await assert.rejects(buildRelease({ source, output: first, version: APP_VERSION, profile: fallback }), { code: "EEXIST" });
  const privateOutput = join(first, "site", "js", "synthetic-secret-in-filename.key");
  await writeFile(privateOutput, sentinel);
  await assert.rejects(verifyRelease(first, APP_VERSION, fallback), { message: "Release safety check found 1 suspicious private artifact path(s)." });
  await rm(privateOutput);
  await writeFile(join(first, "site", "js", "private-fixture.js"), sentinel);
  await assert.rejects(verifyRelease(first, APP_VERSION, fallback), /allowlist/);
  await rm(join(first, "site", "js", "private-fixture.js"));
  await writeFile(join(first, "site", "js", "config.js"), sentinel);
  await assert.rejects(verifyRelease(first, APP_VERSION, fallback), /Release version differs/);
  await writeFile(join(first, "site", "js", "config.js"), 'export const APP_VERSION = "' + APP_VERSION + '";\n');
  await assert.rejects(verifyRelease(first, APP_VERSION, fallback), /manifest/);
});
