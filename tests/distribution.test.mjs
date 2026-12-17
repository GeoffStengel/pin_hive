import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dependencyEvidence, reviewCatalog, reviewLabel, riskCategories, packetFiles, windowsPlan } from "../tools/release-evidence.mjs";
import { APP_VERSION } from "../js/config.js";
import { assertNoPrivateReleasePaths, fallback, primary, primaryFiles, releaseContents } from "../tools/release.mjs";
import { fileURLToPath } from "node:url";
import { exampleSite } from "./viewer-sites.mjs";
import { inspectViewerBytes } from "../js/viewer-archive.js";
import { staticDocument } from "../js/viewer-static.js";
import { sourceReview } from "../tools/source-review.mjs";

/* START: Local release and review fixtures */
test("clean Windows and Linux checkouts bind LF release sources and leave the logo binary", async t => {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  try { await readFile(new URL("../.gitattributes", import.meta.url)); }
  catch (error) {
    if (error.code === "ENOENT" && !process.env.PINHIVE_PREVIEW_ONLY) return t.skip("Checkout metadata required");
    throw error;
  }
  const build = await readFile(new URL("../connect/build.ps1", import.meta.url), "utf8");
  const policy = JSON.parse(await readFile(new URL("../connect/packaging/operational.json", import.meta.url)));
  const graph = key => [...build.split("$" + key + " = @(")[1].split(")")[0].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const logo = "images/pin_hive_logo_128.png";
  const paths = new Set([...primaryFiles, ...policy.sources, ...graph("observerSources"), ...graph("websiteSources"),
    ...graph("nativeSources").map(n => "connect/native/" + n), "connect/native/OperationalHost.cs",
    "connect/native/WebsiteConnection.cs", "connect/native/PrivateStorage.cs", "connect/native/StorageBinding.cs",
    "connect/native/OperationalAccess.cs", "package.json", "package-lock.json", "tools/release.mjs",
    "tools/pages.mjs", "tools/pages-distribution.mjs", "tools/publication-check.mjs",
    "connect/build.ps1", "connect/packaging/private-msix.ps1", "connect/packaging/normalize.mjs",
    "connect/packaging/operational.json", "connect/packaging/verify-runtime.ps1", "connect/packaging/ATTRIBUTION.txt",
    "connect/website/package-local.mjs", "connect/website/development.mjs", "connect/website/connect-actions.js",
    "connect/website/status.css", "js/public-pinning.js", "js/vendor/verification.js"]);
  const git = (args, input) => execFileSync("git", ["--no-optional-locks", ...args], { cwd, input, encoding: "utf8" });
  const attrs = git(["check-attr", "-z", "--stdin", "text", "eol"], [...paths].join("\0") + "\0").split("\0");
  for (const path of paths) {
    assert.deepEqual(attrs.splice(0, 6), [path, "text", path === logo ? "unset" : "set", path, "eol",
      path === logo ? "unspecified" : "lf"]);
  }
  for (const path of ["connect/website/bridge.mjs", "connect/packaging/normalize.mjs", "js/vendor/LICENSES.txt"]) {
    const lf = (await readFile(new URL("../" + path, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
    const hash = (auto, input) => git(["-c", "core.autocrlf=" + auto, "hash-object", "--path=" + path, "--stdin"], input);
    assert.equal(hash("true", lf.replaceAll("\n", "\r\n")), hash("false", lf));
  }
});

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
      assert.doesNotMatch(bytes.toString("utf8"), /pinhive-connect:|previewOpening|modelOpening|preview-source|preview-palettes|pinhive\.preview\.palette|Quantum Hive|Cyber Forest|Digital Network|Daylight Hive|Bloom Hive|#(?:f9f871|c0fdfb|ff6f91)\b/i);
    }
  }
});

test("all website inventories separate official Desktop releases from help and keep the Windows candidate unavailable", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const { localEntries } = await import("../connect/website/package-local.mjs");
  const policy = JSON.parse(await readFile(new URL("../connect/packaging/operational.json", import.meta.url)));
  assert.equal(policy.production, false);
  for (const profile of [primary, fallback, "embedded"]) {
    const html = (profile === "embedded" ? (await localEntries()).get("/")[1] :
      (await releaseContents(root, APP_VERSION, profile)).get("index.html")).toString("utf8");
    const downloads = html.split('id="settings-downloads"')[1].split("</section>\n    </details>")[0];
    for (const [, ids] of html.matchAll(/aria-labelledby="([^"]+)"/g)) {
      for (const id of ids.split(/\s+/)) assert.equal(html.split('id="' + id + '"').length, 2, profile + " " + id);
    }
    assert.equal(html.split('id="download-connect"').length, 2);
    assert.equal(policy.assembly, "0.9.38.49");
    assert.ok(downloads.includes("Windows 11 x64 · Private test build " + policy.assembly));
    assert.match(downloads, /Installer size pending verification/);
    assert.match(downloads, /<button type="button"[^>]*id="download-connect"[^>]* disabled>Download for Windows · Unavailable/);
    assert.deepEqual([...downloads.matchAll(/href="([^"]+)"/g)].map(match => match[1]),
      ["https://github.com/ipfs/ipfs-desktop/releases"]);
    // The setup action inside the local-only section is excluded by both public profiles.
    assert.equal(html.includes('id="setup-desktop-link"'), profile === "embedded");
    assert.equal(html.split('href="https://github.com/ipfs/ipfs-desktop/releases"').length - 1,
      profile === "embedded" ? 5 : 4);
    assert.equal(html.split('href="https://docs.ipfs.tech/install/ipfs-desktop/#windows"').length - 1, 1);
    assert.ok(!html.includes('href="https://docs.ipfs.tech/install/ipfs-desktop/"'));
    assert.doesNotMatch(downloads, /\.msix|\.exe|onclick|<form|\sdownload=/i);
    assert.ok(html.includes('id="setup-connect-download" href="#settings-downloads"'));
    assert.ok(html.includes('data-open-settings="downloads">PinHive Connect availability'));
  }
});

test("embedded viewer keeps the explicit preservation review and excludes operator preview code", async () => {
  const { localEntries } = await import("../connect/website/package-local.mjs");
  const entries = await localEntries();
  const embedded = route => entries.get(route)[1].toString("utf8");
  assert.match(embedded("/js/script.js"), /initializeViewer\(\{ native: connectActions\(/);
  assert.match(embedded("/js/script.js"), /preparePreservation\(cid\)/);
  assert.match(embedded("/js/viewer.js"), /preparePreservation\(entry\.cid\)/);
  assert.match(embedded("/js/viewer.js"), /saveViewerBytes\(bytes, entry\.cid\)/);
  assert.match(embedded("/js/ui.js"), /application\/octet-stream/);
  for (const [, bytes] of entries.values()) {
    assert.doesNotMatch(bytes.toString("utf8"), /Saving files is disabled here|preview-palettes|pinhive\.preview\.palette|Bloom Hive/);
  }
});

test("distribution source review binds each archived path to the pinned inventory", async () => {
  assert.equal(reviewLabel, "wallet-enabled-v0.9.40-website-development");
  const catalog = reviewCatalog(await readFile(new URL("../tools/release-source.txt", import.meta.url)));
  const { archive, files, sums } = await sourceReview();
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  assert.equal(archive.readUInt16LE(archive.length - 12), files);
  assert.deepEqual(sums.trim().split("\n").map(line => line.slice(66)), catalog);
  for (const name of ["tests/publication-check.test.mjs", "tools/publication-check.mjs", "tools/qualify-offline.mjs"])
    assert.ok(catalog.includes(name));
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
  for (const header of ["DSA ", "EC ", "RSA ", "OPENSSH ", "ENCRYPTED ", ""])
    assert.ok(riskCategories("-----BEGIN " + header + "PRIVATE KEY-----").includes("privateKey"));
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

test("website development does not carry forward a historical manifest or advance Connect", async () => {
  const { assembly, websiteEvidence, version } = await import("../tools/release-evidence.mjs");
  assert.equal(version, APP_VERSION);
  assert.equal(assembly, "0.9.38.49");
  await assert.rejects(websiteEvidence(), /No reviewed website manifest for this version/);
});

test("Windows development review reports both commitments without authorizing a new package", async () => {
  const { windowsSourceReview } = await import("../tools/release-evidence.mjs");
  const review = await windowsSourceReview();
  assert.equal(review.websiteVersion, APP_VERSION);
  assert.equal(review.inputs.length, 60);
  assert.equal(review.workerInputs, 34);
  assert.equal(review.assetCount, 49);
  assert.equal(review.matchesSourcePin, true);
  assert.equal(review.matchesAssetPin, true);
  const hash = data => createHash("sha256").update(data).digest("hex");
  assert.equal(review.folderInputs.length,99);
  assert.equal(review.inputList,hash(review.folderInputs.map(row => row.sha256 + "  " + row.path + "\n").join("")));
  for (const path of ["connect/build.ps1","connect/packaging/operational.json","connect/website/connect-actions.js",
    "connect/packaging/verify-runtime.ps1",...primaryFiles]) assert.ok(review.folderInputs.some(row => row.path === path));
  assert.equal(review.packaging.length,3);
  assert.ok(review.packaging.every(row => !review.folderInputs.includes(row)));
  assert.equal(review.sourceHash, hash(review.inputs.map(row =>
    row.path + " " + row.sha256.toUpperCase()).join("\n")).toUpperCase());
  const { localEntries } = await import("../connect/website/package-local.mjs");
  const { verifiedAssets } = await import("../connect/observer/operations.mjs");
  assert.equal(verifiedAssets(await localEntries(), review.assetDigest).size, 49);
  assert.equal(review.buildAuthorized, false);
  assert.equal(review.productionApproved, false);
});

test("operational proposals bind separate contribution and full product policies without activating either", async () => {
  const {operationalProposal, windowsSourceReview} = await import("../tools/release-evidence.mjs");
  const read = path => readFile(new URL("../connect/" + path, import.meta.url), "utf8");
  const build = await read("build.ps1");
  assert.match(build, /\$candidateCommitment = ''/);
  assert.ok(build.indexOf("No reviewed operational candidate") < build.indexOf("& $proof"));
  assert.match(build, /\$desktop\.\$flag -ne \[bool\]\$OperationalCandidate/);
  assert.match(build, /if \(\$operational\.providersQualified\) \{\s+\$parse = [^\n]+REVIEWED_PROVIDERS/);
  assert.ok(build.includes("Contribution qualification only") && build.includes("Unreviewed operational graph"));
  const old = await windowsSourceReview();
  const hash = bytes => createHash("sha256").update(bytes).digest("hex").toUpperCase();
  const matrix = await read("kubo-compatibility.json");
  const next = matrix.replace("read-only-pilot","verified-car-v1").replace('"operationalQualified": false','"operationalQualified": true')
    .replace('"ownerImportQualified": false','"ownerImportQualified": true')
    .replace('"ownerLocalExportQualified": false','"ownerLocalExportQualified": true');
  const actual = JSON.parse(next).windowsX64;
  assert.equal(actual.recursivePinRespectsOffline || actual.cacheGrantEnforcesOffline, false);
  const plans = [];
  for (const providersQualified of [false,true]) {
    const plan = await operationalProposal({providersQualified});
    assert.equal(plan.matrixDigest, hash(next));
    assert.notEqual(plan.sourceHash, old.sourceHash);
    assert.equal(plan.sourceHash, hash(old.inputs.map(row => row.path + " " +
      (row.path === "connect/kubo-compatibility.json" ? hash(next) : row.sha256.toUpperCase())).join("\n")));
    assert.equal(plan.commitment,hash(["PinHive.Operational.v1",plan.policyDigest,hash(next)].join("\n")));
    assert.equal(plan.assembly,APP_VERSION + (providersQualified ? ".51" : ".50"));
    assert.equal(plan.buildAuthorized || plan.productionApproved, false);
    assert.equal(build.includes(plan.commitment),false);
    plans.push(plan);
  }
  assert.notEqual(plans[0].commitment,plans[1].commitment);
  await assert.rejects(operationalProposal({providersQualified:"false"}));
  assert.equal(await read("kubo-compatibility.json"),matrix);
});

test("distribution packet matches exact website, recovery inventory, notices and historical holds", async () => {
  const packet = await packetFiles();
  const site = JSON.parse(packet.get("website.json"));
  const windows = JSON.parse(packet.get("windows-history.json"));
  const plan = JSON.parse(packet.get("windows-plan.json"));
  assert.equal(plan.assembly, site.version + ".52");
  assert.equal(plan.executionAuthorized, false);
  assert.equal(plan.productionApproved, false);
  assert.equal(plan.productionWrites, false);
  assert.equal(plan.retrievalRoute, "native-consent");
  assert.equal(plan.profile, "development");
  assert.equal(plan.operational.qualifiedForLiveUse, false);
  const { verifiedAssets } = await import("../connect/observer/operations.mjs");
  const { localEntries } = await import("../connect/website/package-local.mjs");
  const entries = await localEntries();
  const approved = verifiedAssets(entries, plan.operational.assetDigest);
  entries.get("/js/connect-actions.js")[1][0] ^= 1;
  assert.notDeepEqual(entries.get("/js/connect-actions.js"), approved.get("/js/connect-actions.js"));
  assert.throws(() => verifiedAssets(entries, plan.operational.assetDigest), /Unapproved/);
  assert.ok(plan.operational.includedInPlan);
  assert.equal(plan.operational.activation, "private-development-consent");
  assert.equal(plan.operational.inputs.length, 34);
  assert.equal(plan.native.length, 15);
  assert.ok(plan.operational.inputs.some(row => row.path === "connect/pinning/coordinator.mjs"));
  assert.equal(plan.operational.entry, "connect/observer/windows-worker.mjs");
  assert.ok(!plan.operational.dependencies.includes("node:fs"));
  assert.ok(!plan.source.some(row => row.path === plan.operational.entry));
  assert.ok(plan.assets.some(row => row.route === "/connect-status.js"));
  await assert.rejects(windowsPlan(plan.source.filter(row => row.path !== "connect/native/Launcher.cs")),
    /Missing native source/);
  assert.equal(site.bytes, 796254);
  assert.equal(site.profile, "wallet-enabled");
  assert.equal(site.rollback.profile, "wallet-enabled");
  assert.equal(site.rollback.version,"0.9.39");
  assert.equal(site.pages.length, 10);
  const manifest = JSON.parse(await readFile(new URL("../release/pinhive-wallet-enabled-v0.9.40-pages-candidate/manifest.json", import.meta.url)));
  assert.deepEqual(packet.get("site.sha256").trim().split("\n").sort(),
    manifest.files.map(file => file.sha256 + "  " + file.path).sort());
  assert.equal(site.rollback.pages.length, 10);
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
