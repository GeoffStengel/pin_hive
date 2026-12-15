import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dependencyEvidence, reviewCatalog, reviewLabel, riskCategories, packetFiles, windowsPlan } from "../tools/release-evidence.mjs";
import { APP_VERSION } from "../js/config.js";
import { assertNoPrivateReleasePaths, fallback, primary, releaseContents } from "../tools/release.mjs";
import { fileURLToPath } from "node:url";
import { exampleSite } from "./viewer-sites.mjs";
import { inspectViewerBytes } from "../js/viewer-archive.js";
import { staticDocument } from "../js/viewer-static.js";
import { sourceReview } from "../tools/source-review.mjs";

/* START: Local release and review fixtures */
test("distribution dependency notices and lock records match independently of Windows packaging", async () => {
  const packages = await dependencyEvidence();
  assert.equal(packages.filter(item => !item.development).length, 10);
});

test("distribution preview profiles contain no flagged paths or credential patterns", async () => {
  for (const profile of [primary, fallback]) {
    const files = await releaseContents(fileURLToPath(new URL("../", import.meta.url)), APP_VERSION, profile);
    assertNoPrivateReleasePaths([...files.keys()]);
    for (const [name, bytes] of files) {
      assert.deepEqual(riskCategories(bytes.toString("utf8")), [], profile + " " + name);
      assert.doesNotMatch(bytes.toString("utf8"), /pinhive-connect:|previewOpening|modelOpening|preview-palettes|pinhive\.preview\.palette|Quantum Hive|Cyber Forest|Digital Network/i);
    }
  }
});

test("distribution source review binds each archived path to the pinned inventory", async () => {
  assert.equal(reviewLabel, "wallet-enabled-v0.9.37-connect49-development");
  const catalog = reviewCatalog(await readFile(new URL("../tools/release-source.txt", import.meta.url)));
  const { archive, files, sums } = await sourceReview();
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  assert.equal(archive.readUInt16LE(archive.length - 12), files);
  assert.deepEqual(sums.trim().split("\n").map(line => line.slice(66)), catalog);
  assert.ok(catalog.includes("tools/preview.sh") && catalog.includes("js/wallet.js") && catalog.includes("js/viewer.js"));
});
test("distribution catalog rejects additions, substitutions and noncanonical paths", async () => {
  const original = await readFile(new URL("../tools/release-source.txt", import.meta.url), "utf8");
  const list = reviewCatalog(Buffer.from(original));
  assert.equal(list.length, new Set(list).size);
  for (const extra of ["/ignored", "../escape", "unauthorized.mjs"])
    assert.throws(() => reviewCatalog(Buffer.from(original + extra)));
  assert.throws(() => reviewCatalog(Buffer.from(original.replace("index.html", "Index.html"))));
});

test("distribution scan reports only categories for synthetic private material", () => {
  const example = "test".repeat(12);
  const samples = [
    ["embeddedSecret", "operatorToken = '" + example + "'"],
    ["providerToken", "ghp_" + example], ["privateKey", "-----BEGIN " + "PRIVATE KEY-----"],
    ["credentialURL", "https://" + example + ":test@invalid.invalid/"],
    ["bearer", "Bearer " + example], ["localProfile", "C:/Users/" + example + "/tmp"]
  ];
  for (const [category, data] of samples) assert.deepEqual(riskCategories(data), [category]);
  assert.deepEqual(riskCategories("No credentials here."), []);
});

test("distribution packet matches exact website, recovery inventory, notices and historical holds", async () => {
  const packet = await packetFiles();
  const site = JSON.parse(packet.get("website.json"));
  const windows = JSON.parse(packet.get("windows-history.json"));
  const plan = JSON.parse(packet.get("windows-plan.json"));
  assert.equal(plan.assembly, site.version + ".49");
  assert.equal(plan.built, false);
  assert.equal(plan.productionWrites, false);
  assert.equal(plan.retrievalRoute, false);
  assert.equal(plan.operational.packaged, false);
  assert.equal(plan.operational.qualifiedForLiveUse, false);
  const { verifiedAssets } = await import("../connect/observer/operations.mjs");
  const { localEntries } = await import("../connect/website/package-local.mjs");
  const entries = await localEntries();
  const approved = verifiedAssets(entries, plan.operational.assetDigest);
  entries.get("/js/connect-actions.js")[1][0] ^= 1;
  assert.notDeepEqual(entries.get("/js/connect-actions.js"), approved.get("/js/connect-actions.js"));
  assert.throws(() => verifiedAssets(entries, plan.operational.assetDigest), /Unapproved/);
  assert.ok(plan.operational.includedInPlan);
  assert.equal(plan.operational.activation, "private-acceptance-only");
  assert.equal(plan.operational.inputs.length, 34);
  assert.equal(plan.native.length, 15);
  assert.ok(plan.operational.inputs.some(row => row.path === "connect/pinning/coordinator.mjs"));
  assert.equal(plan.operational.entry, "connect/observer/windows-worker.mjs");
  assert.ok(!plan.operational.dependencies.includes("node:fs"));
  assert.ok(!plan.source.some(row => row.path === plan.operational.entry));
  assert.ok(plan.assets.some(row => row.route === "/connect-status.js"));
  await assert.rejects(windowsPlan(plan.source.filter(row => row.path !== "connect/native/Launcher.cs")),
    /Missing native source/);
  assert.equal(site.bytes, 964155);
  assert.equal(site.profile, "wallet-enabled");
  assert.equal(site.rollback.profile, "restricted-wallet-free");
  assert.equal(site.pages.length, 49);
  const manifest = JSON.parse(await readFile(new URL("../release/pinhive-wallet-enabled-v0.9.37/manifest.json", import.meta.url)));
  assert.deepEqual(packet.get("site.sha256").trim().split("\n").sort(),
    manifest.files.map(file => file.sha256 + "  " + file.path).sort());
  assert.equal(site.rollback.pages.length, 46);
  assert.equal(site.productionApproved, false);
  assert.equal(windows.gateA.files.length, 8);
  assert.equal(windows.currentWindowsCandidate, null);
  assert.equal(windows.distributionAuthorized, false);
  assert.equal(windows.gateBPassed, false);
  assert.equal(JSON.parse(packet.get("dependencies.json")).filter(item => !item.development).length, 10);
  const sums = packet.get("SHA256SUMS.txt").trim().split("\n");
  assert.equal(sums.length, packet.size - 1);
  for (const row of sums) {
    const [hash, path] = row.split("  ");
    assert.equal(createHash("sha256").update(packet.get(path)).digest("hex"), hash);
  }
});

test("distribution website examples verify nested static files without activating links or scripts", async () => {
  for (const name of ["PinHive", "MOOP"]) {
    const { root, car } = await exampleSite(name);
    const open = async path => {
      const data = await inspectViewerBytes("ipfs://" + root.cid + path, car, new AbortController().signal);
      try { return Buffer.from(data.path.at(-1).read()).toString(); }
      finally { data.dispose(); }
    };
    const home = staticDocument(await open("/index.html"));
    assert.equal(home.active, true);
    assert.doesNotMatch(home.html, /https?:|<script|<img|<link|<form|<input|href=|src=/i);
    assert.match(await open("/assets/app.js"), /eth_requestAccounts/);
    assert.match(await open("/guide/index.html"), /Getting started/);
  }
});
/* END: Local release and review fixtures */
