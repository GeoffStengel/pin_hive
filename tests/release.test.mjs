import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { APP_VERSION } from "../js/config.js";
import { assertNoPrivateReleasePaths, buildRelease, productionHeaders, publicFiles, sizeDevelopmentIndex, verifyRelease } from "../tools/release.mjs";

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
  const second = join(directory, "second");
  const sentinel = "synthetic excluded release fixture";
  const excluded = [
    "pinhive_env.sh.gpg", "pinhive_env.sh", "temp_env.sh", ".env.local", ".git/config",
    ".pinhive/ledger.json", ".pinhive/bandwidth-v1.json", ".pinhive/session.json", "backup/publisher.key",
    "docs/SECURITY.md", "js/development-configuration.js", "js/vendor/private-note.txt", "tests/private-fixture.json",
    "node_modules/local-only/index.js", "images/unused.png", originalLogo, "founding/service.mjs", "companion/server.mjs"
  ];
  for (const path of [...publicFiles, ...excluded]) {
    const target = join(source, path);
    await mkdir(dirname(target), { recursive: true });
    const bytes = excluded.includes(path) ? sentinel : await readFile(join(project, path));
    await writeFile(target, bytes);
  }
  const built = await buildRelease({ source, output: first, version: APP_VERSION });
  const packageMetadata = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
  const lockMetadata = JSON.parse(await readFile(join(project, "package-lock.json"), "utf8"));
  assert.equal(packageMetadata.version, APP_VERSION);
  assert.equal(lockMetadata.version, APP_VERSION);
  assert.equal(lockMetadata.packages[""].version, APP_VERSION);
  for (const path of ["index.html", "css/style.css", "js/logger.js", "js/vendor/LICENSES.txt"]) {
    const current = await readFile(join(source, path), "utf8");
    await writeFile(join(source, path), current.replace(/\r?\n/g, "\r\n"));
  }
  await buildRelease({ source, output: second, version: APP_VERSION });
  assert.deepEqual(await verifyRelease(first, APP_VERSION), built);
  assert.deepEqual(await verifyRelease(second, APP_VERSION), built);
  assert.deepEqual(await readFile(join(first, "manifest.json")), await readFile(join(second, "manifest.json")));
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
  const displayBytes = html.match(/data-release-bytes="(\d{16})"/)?.[1];
  assert.equal(Number(displayBytes), built.files.reduce((total, file) => total + file.bytes, 0));
  const developmentHtml = (await sizeDevelopmentIndex(source, APP_VERSION, await readFile(join(source, "index.html")))).toString("utf8");
  assert.equal(developmentHtml.match(/data-release-bytes="(\d{16})"/)?.[1], displayBytes);
  assert.match(developmentHtml, /connect-src 'self' http:\/\/127\.0\.0\.1:8787/);
  const documentPolicy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.equal(documentPolicy, policy.replace("; frame-ancestors 'none'", ""));
  const prior = join(directory, "prior");
  await writeFile(join(source, originalLogo), await readFile(join(project, originalLogo)));
  await writeFile(join(source, "index.html"), html.replaceAll(currentLogo, originalLogo).replace("128x128", "32x32"));
  const previous = await buildRelease({ source, output: prior, version: "0.9.27" });
  assert.deepEqual(await verifyRelease(prior, "0.9.27"), previous);
  assert.ok(previous.files.some(({ path }) => path === originalLogo));
  await assert.rejects(verifyRelease(prior, APP_VERSION), /allowlist/);
  await assert.rejects(buildRelease({ source, output: first, version: APP_VERSION }), { code: "EEXIST" });
  const privateOutput = join(first, "site", "js", "synthetic-secret-in-filename.key");
  await writeFile(privateOutput, sentinel);
  await assert.rejects(verifyRelease(first, APP_VERSION), { message: "Release safety check found 1 suspicious private artifact path(s)." });
  await rm(privateOutput);
  await writeFile(join(first, "site", "js", "private-fixture.js"), sentinel);
  await assert.rejects(verifyRelease(first, APP_VERSION), /allowlist/);
  await writeFile(join(second, "site", "js", "config.js"), sentinel);
  await assert.rejects(verifyRelease(second, APP_VERSION), /manifest/);
});
