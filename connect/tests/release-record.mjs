import { test } from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, createHash, createHmac, generateKeyPairSync, sign, timingSafeEqual } from "node:crypto";
import { compareInspection, compareInstalledState, compareUnsignedBuilds, compareDownloadChannels,
  reviewPayloadInputs, verifyReleaseRecord, verifyInstallerFile, reviewDownloadPanel,
  bindInstallerCheck, signedInspectionInputs, prepareReleaseRecord, prepareWebsiteMetadata, verifyWebsiteInstaller, operationalManifest,
  signingInputPins, prepareDownloadIntegration, previewDownloadIntegration, releasePublicKey, releaseRoot,
  verifyPinHiveDownload, compareApplicationFolders } from "../packaging/release-record.mjs";
import { readFile, readdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { block, parent } from "../../tests/viewer-fixture.mjs";

test("application comparisons refuse aliases, incomplete trees and unrelated files before packaging", async t => {
  const left = await mkdtemp(join(tmpdir(),"pinhive-layout-"));
  const right = await mkdtemp(join(tmpdir(),"pinhive-layout-"));
  t.after(async () => {
    for (const folder of [left,right]) await rm(folder,{recursive:true,force:true});
  });
  await assert.rejects(compareApplicationFolders(left,left),/Untrusted release/);
  await assert.rejects(compareApplicationFolders(left,right),/Untrusted release/);
  await writeFile(join(left,"unrelated.txt"),"Not a package");
  await assert.rejects(compareApplicationFolders(left,right),/Untrusted release/);
  await assert.rejects(compareApplicationFolders("relative",right),/Untrusted release/);
});

test("release input pins agree on the retained runtime and original project license", async () => {
  const source = path => readFile(new URL("../../" + path, import.meta.url), "utf8");
  const builder = await source("connect/build.ps1");
  const inspector = await source("connect/packaging/private-msix.ps1");
  // A/B share the master source, never Git metadata or a second checkout.
  assert.match(inspector,/\[ValidateSet\('A','B'\)\]\[string\]\$ComparedBuild/);
  assert.ok(inspector.includes("!$SigningInput -or $VerifyOnly -or $ComparedBuild -cnotin @('A','B')"));
  assert.ok(inspector.includes(".build/qualified/$Version/$ComparedBuild/$buildId"));
  assert.ok(inspector.includes(".build/$labVersion/$ComparedBuild/$buildId"));
  assert.ok(builder.includes("Join-Path $buildRoot 'qualified'"));
  assert.ok(builder.includes("foreach ($part in @($assemblyVersion,$ComparedBuild))"));
  assert.ok(builder.includes("Operational pass directory is not empty."));
  assert.ok(builder.includes("$OperationalCandidate -and $ComparedBuild -cnotin @('A','B')"));
  assert.doesNotMatch(inspector,/\.git\/|Stage\d+-disposable/);
  assert.ok(inspector.includes("$sdk = Join-Path $connect '.build/sdk/bin/10.0.26100.0/x64'"));
  assert.ok(inspector.includes("$art = Join-Path $connect '.build'"));
  const scope = inspector.indexOf("if ($wanted.Count -ne 9)");
  assert.ok(scope > 0 && scope < inspector.indexOf("& $proof -Distribution"));
  assert.ok(inspector.includes("$relative -cnotin $wanted -or $item.LinkType"));
  const inputs = [
    ["runtime/node.exe", "0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73"],
    ["notices/Node-LICENSE.txt", "CBC91DBA25C546898544155E1C0FCE897F00E3F1DF0AFC795B8DA891D38F92D9"]
  ];
  for (const [path, expected] of inputs) {
    assert.ok(builder.includes(expected) && inspector.includes("'" + path + "' = '" + expected + "'"), path);
  }
  assert.ok(builder.includes("'runtime/node.exe' = $runtimeHash"));
  assert.ok(builder.includes("$runtimeHash = '" + inputs[0][1] + "'"));
  const license = await source("LICENSE");
  assert.match(license, /^MIT License\r?\n\r?\nCopyright \(c\) 2026 Geoff Stengel\r?\n/);
  const pin = sha(license).toUpperCase();
  assert.ok(builder.includes("'notices/PinHive-LICENSE.txt' = '" + pin + "'"));
  assert.ok(inspector.includes("$licensePin = '" + pin + "'"));
});

test("private installer rehearsal pins its restricted description and locks unsigned reinspection", async () => {
  const source = await readFile(new URL("../packaging/private-msix.ps1", import.meta.url), "utf8");
  assert.match(source, /Private node checks only\. Content operations disabled\./);
  assert.doesNotMatch(source, /Private retrieval and pin acceptance/);
  const check = source.split("if ($VerifyOnly) {")[1].split("if ($InspectSigned) {")[0];
  const lock = check.indexOf("[IO.File]::OpenRead($VerifyOnly)");
  const probe = check.indexOf("Test-LabArchive $VerifyOnly -TamperProbe");
  const hash = "Assert-Hash $VerifyOnly $containerHash";
  assert.ok(lock > 0 && lock < check.indexOf(hash) && check.indexOf(hash) < probe);
  assert.ok(probe < check.lastIndexOf(hash) && check.lastIndexOf(hash) < check.indexOf("$locked.Dispose()"));
  assert.match(source, /\$receipt\['installAuthorized'\] = \$false/);
  assert.match(source, /\$PrepareReview -and \$buildId -ceq '114522d8e74855a7'/);
  const held = source.slice(source.indexOf("$normalizerLock ="));
  assert.ok(held.indexOf("Assert-Hash $normalizer") > 0 &&
    held.indexOf("Assert-Hash $normalizer") < held.indexOf("& $node $normalizer") &&
    held.indexOf("& $node $normalizer") < held.indexOf("$normalizerLock.Dispose()"));
  const packageChecks = held.slice(held.indexOf("$packageLock ="), held.indexOf("$packageLock.Dispose()"));
  assert.match(packageChecks, /OpenRead\(\$package\)[\s\S]*Assert-Hash \$package[\s\S]*Test-LabArchive \$package -TamperProbe[\s\S]*& \$sign verify[\s\S]*Assert-Hash \$package[\s\S]*\$verifiedLength = \$packageLock.Length/);
});

test("distribution attribution covers every locked production package and exact installed license", async () => {
  const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");
  const { packages } = JSON.parse(await read("package-lock.json"));
  const attribution = (await read("connect/packaging/ATTRIBUTION.txt")).replaceAll("\r\n", "\n");
  const inspector = await read("connect/packaging/private-msix.ps1");
  const notices = [];
  for (const [path, metadata] of Object.entries(packages)) {
    if (!path || metadata.dev) continue;
    assert.match(path, /^node_modules\/(?:@[a-z0-9-]+\/)?[a-z0-9-]+$/);
    const folder = new URL("../../" + path + "/", import.meta.url);
    const name = path.slice("node_modules/".length);
    const installed = JSON.parse(await read(path + "/package.json"));
    assert.equal(installed.name, name);
    assert.equal(installed.version, metadata.version);
    const matches = (await readdir(folder)).filter(file => /^licen[sc]e(?:\.|$)/i.test(file));
    assert.equal(matches.length, 1);
    notices.push(name + " " + metadata.version + "\n\n" + await read(path + "/" + matches[0]));
    assert.ok(attribution.split("\n").some(line => line.replace(/ +/g, " ") ===
      [name, metadata.version, metadata.license].join(" ")), name);
  }
  assert.equal(notices.length, 10);
  const vendor = await read("js/vendor/LICENSES.txt");
  const upstream = await read("node_modules/multiformats/src/vendor/base-x.js");
  const nested = upstream.split(/\r?\n/).slice(2, 6).map(line => line.slice(3));
  assert.deepEqual(nested.slice(0, 2), ["Copyright (c) 2018 base-x contributors",
    "Copyright (c) 2014-2018 The Bitcoin Core developers (base58.cpp)"]);
  const permission = (await read("LICENSE")).replaceAll("\r\n", "\n").split("\n").slice(4).join("\n");
  notices.push(["base-x (vendored in multiformats)", "", ...nested, "", permission].join("\n"));
  // Compare the full legal text, then independently enforce the exact raw packaging pins below.
  assert.equal(vendor.replaceAll("\r\n", "\n"), notices.join("\n\n---\n\n").replaceAll("\r\n", "\n"));
  const builder = await read("connect/build.ps1");
  assert.ok(builder.includes(sha(vendor).toUpperCase()));
  for (const content of [vendor, attribution]) assert.ok(inspector.includes(sha(content).toUpperCase()));
});

function recoveryVector(journal = "", traffic = "", node = "a".repeat(64), seed = 0) {
  // Independent reference for a future Windows cross-check. Public synthetic
  // inputs only. Never use deterministic IVs or test material for real exports.
  const key = Buffer.from(Array.from({ length: 32 }, (_, i) => seed + i));
  const iv = Buffer.from(Array.from({ length: 16 }, (_, i) => 32 + i));
  const derive = purpose => createHmac("sha256", key).update("PinHive recovery v1 " + purpose).digest();
  const header = Buffer.concat([Buffer.from("PHR1"), derive("node " + node)]);
  const length = Buffer.alloc(4);
  length.writeInt32LE(Buffer.byteLength(journal));
  const plain = Buffer.concat([length, Buffer.from(journal), Buffer.from(traffic)]);
  const mac = bytes => createHmac("sha256", derive("authenticate")).update(bytes).digest();
  const cipher = createCipheriv("aes-256-cbc", derive("encrypt"), iv);
  const body = Buffer.concat([header, iv, cipher.update(plain), cipher.final()]);
  const packet = Buffer.concat([body, mac(body)]);
  const read = data => {
    if (data.length !== packet.length || !timingSafeEqual(mac(data.subarray(0, -32)), data.subarray(-32)) ||
        !data.subarray(0, 36).equals(header)) throw Error("Invalid envelope");
    const decrypt = createDecipheriv("aes-256-cbc", derive("encrypt"), data.subarray(36, 52));
    return Buffer.concat([decrypt.update(data.subarray(52, -32)), decrypt.final()]);
  };
  return { packet, read, plain };
}

test("offline recovery interoperability vector authenticates every byte before decrypting", () => {
  const { packet, read, plain } = recoveryVector();
  assert.equal(sha(packet), "c171afc924241e5962fb0ff9cdffccbd506eeb55a6a0164402cd39d1ae5c87a1");
  assert.deepEqual(read(packet), plain);
  assert.throws(() => read(packet.subarray(1)), /Invalid envelope/);
  assert.throws(() => read(Buffer.concat([packet, packet])), /Invalid envelope/);
  for (let i = 0; i < packet.length; i++) {
    const changed = Buffer.from(packet);
    changed[i] ^= 1;
    assert.throws(() => read(changed), /Invalid envelope/);
  }
});

test("nonempty reference envelope binds both streams, key and node independently", () => {
  const journal = '{"pending":"example"}\n', traffic = '{"revision":7}';
  const { packet, read } = recoveryVector(journal, traffic);
  const decoded = read(packet);
  const split = decoded.readInt32LE() + 4;
  assert.equal(decoded.subarray(4, split).toString(), journal);
  assert.equal(decoded.subarray(split).toString(), traffic);
  assert.throws(() => recoveryVector(journal, traffic, "b".repeat(64)).read(packet), /Invalid envelope/);
  assert.throws(() => recoveryVector(journal, traffic, undefined, 1).read(packet), /Invalid envelope/);
  const swapped = recoveryVector(traffic, journal).packet;
  swapped.copy(packet, 52, 52, -32 + swapped.length);
  assert.throws(() => read(packet), /Invalid envelope/);
});

test("encrypted recovery carries the transfer hold separately from optional node samples", () => {
  const pending = "PH1|32|1024|16578|0|8388608|" + "1".repeat(64) + "|0\n";
  const observation = JSON.stringify({ version: 1, node: "a".repeat(64), policy: {}, state: { incoming: "9000000000" } });
  for (const sample of ["", observation]) {
    const { packet, read } = recoveryVector("", pending + sample);
    assert.equal(read(packet).subarray(4).toString(), pending + sample);
    const changed = recoveryVector("", pending.replace("8388608", "1000000") + sample).packet;
    changed.copy(packet, 52, 52, changed.length - 32);
    assert.throws(() => read(packet), /Invalid envelope/);
  }
});

test("private package pins the exact compatibility matrix, recovery implementation and operational route set", async () => {
  const read = path => readFile(new URL("../" + path, import.meta.url));
  const { inspectSources, windowsPlan } = await import("../../tools/release-evidence.mjs");
  const { rows } = await inspectSources();
  const plan = await windowsPlan(rows);
  for (const path of ["tools/release.mjs", "connect/website/package-local.mjs",
    "connect/native/Launcher.cs", "connect/pinning/car.mjs"]) {
    const changed = rows.map(row => row.path === path ? { ...row, sha256: "0".repeat(64) } : row);
    await assert.rejects(windowsPlan(changed), /Unreviewed Connect source inputs/, path);
  }
  assert.equal(plan.assembly, "0.9.41.58");
  assert.equal(plan.executionAuthorized,false);
  assert.equal(plan.productionApproved,false);
  assert.equal(plan.windowsX64.ownerLocalExportQualified, true);
  assert.equal(plan.windowsX64.cacheGrantEnforcesOffline, false);
  assert.equal(plan.windowsX64.ownerImportQualified, true);
  assert.equal(plan.windowsX64.recursivePinRespectsOffline, false);
  assert.equal(plan.windowsX64.operationalQualified, true);
  assert.equal(plan.operational.qualifiedForLiveUse, false);
  assert.equal(plan.runtimeProvenance, "authenticated-zip-member-recheck-required");
  assert.equal(plan.native.length, 15);
  assert.equal(plan.assets.length, 49);
  assert.equal(plan.operational.inputs.length, 34);
  const build = (await read("build.ps1")).toString();
  assert.ok(build.indexOf("$sourceHash -cne") < build.indexOf("& $tools "));
  assert.ok(build.includes("$loaded[0].Location -ne $file"));
  assert.ok(build.includes("Fresh private output required"));
  assert.equal(build.match(/& \$runtimePath /g)?.length, 1);
  assert.ok(build.includes("'--permission' '--allow-fs-read=.' '--no-addons' '--no-global-search-paths' " +
    "'connect/website/package-local.mjs' $operational.assetDigest"));
  assert.equal(build.match(/\$assets = Get-VerifiedWebsiteAssets/g)?.length, 2);
  assert.doesNotMatch(build, /Start-Process|Invoke-Expression|& .*PinHiveConnect\.exe/i);
  const inspector = (await read("packaging/private-msix.ps1")).toString();
  for (const input of ["kubo-compatibility.json", "packaging/operational.json",
    "native/OperationalAccess.cs", "native/StorageBinding.cs",
    "native/OperationalHost.cs", "native/WebsiteConnection.cs", "native/PrivateStorage.cs",
    "observer/windows-host.mjs", "observer/operations.mjs", "observer/review.mjs"])
    assert.ok(build.includes(sha(await read(input)).toUpperCase()));
  assert.ok(inspector.includes("$labVersion = $Version"));
  assert.ok(inspector.includes(sha(await read("packaging/normalize.mjs")).toUpperCase()));
  for (const script of [build, inspector]) {
    assert.ok(script.includes("$env:NODE_OPTIONS") && script.includes("$runtimeLock.Dispose()"));
    assert.ok(script.includes(sha(await read("packaging/verify-runtime.ps1")).toUpperCase()));
    const veto = script.indexOf("& $proof -Distribution $RuntimeDistribution");
    assert.ok(veto > 0 && veto < script.indexOf(script === build ? "& $tools " : "& $node "));
  }
});

/* START: Ephemeral test keys and synthetic bytes only. No release credentials. */
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const sha = value => createHash("sha256").update(value).digest("hex");
const source = Buffer.from("synthetic package data");
const now = 1800000000000;
const root = sha(publicKey.export({ type: "spki", format: "der" }));
const trust = { root, identity: "Example.Connect", publisher: "CN=Fixture", repository: "example/fixture", withdrawn: new Set() };
const floor = { version: "1.0.0.9", sequence: 10 };
const valid = { product: "PinHive Connect", channel: "stable", architecture: "x64", identity: trust.identity,
  publisher: trust.publisher, version: "1.0.0.10", sequence: 11, issued: now - 1000, expires: now + 1000,
  bytes: source.length, sha256: sha(source),
  url: "https://github.com/example/fixture/releases/download/connect-v1.0.0.10/PinHive-Connect-1.0.0.10-win-x64.msix",
  mirror: null };

function check(changes = {}, options = {}, serialize = JSON.stringify) {
  const record = Buffer.from(serialize({ ...valid, ...changes }));
  return verifyReleaseRecord({ publicKey, record, signature: sign(null, record, privateKey), trust, floor,
    now, source: [source], ...options });
}
async function stagingFixture() {
  const read = path => readFile(new URL("../../" + path, import.meta.url));
  const runtime = "0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73";
  const rows = [["runtime/node.exe", runtime],
    ["notices/Node-LICENSE.txt", "cbc91dba25c546898544155e1c0fce897f00e3f1df0afc795b8da891d38f92d9"],
    ["notices/PinHive-LICENSE.txt", sha(await read("LICENSE"))],
    ["notices/ATTRIBUTION.txt", sha(await read("connect/packaging/ATTRIBUTION.txt"))],
    ["notices/Vendor-LICENSES.txt", "6d24eeb4feec1d676bc65bb8ec1acb7368ee5b8dd9db516f592b36df90b72a1d"]];
  for (const name of ["AppxManifest.xml", "PinHiveConnect.exe", "observer.cjs", "website.cjs",
    "Assets/Square44x44Logo.png", "Assets/StoreLogo.png", "Assets/Square150x150Logo.png"]) {
    rows.push([name, sha("synthetic-" + name)]);
  }
  const text = "879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53  node-v26.15.0-win-x64.zip\n" +
    "833569f1bb586ea2e7547383f02b5f1fc3fb70fd9204399c40625603c3794588  win-x64/node.exe\n";
  return { rows, runtime, text };
}
test("staging inventory requires all four notices and distinct signed ZIP and standalone entries", async () => {
  const installer = await readFile(new URL("../packaging/private-msix.ps1", import.meta.url), "utf8");
  const { rows, runtime, text } = await stagingFixture();
  for (const [, hash] of rows.slice(0, 5)) assert.ok(installer.includes(hash.toUpperCase()));
  const review = (entries = rows, list = text, digest = sha(list)) =>
    reviewPayloadInputs(entries, Buffer.from(list), digest);
  const result = review();
  assert.equal(result.state, "staging-comparison-only");
  assert.equal(result.files, 12);
  const candidate = [...rows, ["operations.cjs", sha("synthetic operations")]];
  const current = entries => reviewPayloadInputs(entries, Buffer.from(text), sha(text), "connect41");
  assert.throws(() => current(rows));
  assert.throws(() => review(candidate));
  assert.throws(() => current([...candidate, candidate.at(-1)]));
  assert.equal(current(candidate).files, 13);
  assert.notEqual(current(candidate).payloadSha256, result.payloadSha256);
  assert.equal(result.installAuthorized, false);
  assert.equal(result.upstreamSignatureChecked, false);
  const expected = rows.toSorted(([left], [right]) => left < right ? -1 : left === right ? 0 : 1)
    .map(([path, hash]) => hash + "  " + path + "\n").join("");
  assert.equal(result.payloadSha256, sha(expected));
  assert.deepEqual(review(rows.toReversed()), result);
  for (const [path] of rows.slice(0, 5)) {
    assert.throws(() => review(rows.map(row => row[0] === path ? [path, sha("different")] : row)), /Untrusted/);
  }
  for (const entries of [rows.slice(1), [...rows, rows[0]], [...rows.slice(1), rows[1]],
    [...rows.slice(1), ["runtime/Node.exe", runtime]]]) assert.throws(() => review(entries), /Untrusted/);
  for (const list of [text + "\n", text + text, text + text.toUpperCase(), text.replace("x64", "arm64"),
    text.split("\n")[0] + "\n", text.split("\n")[1] + "\n", text.replace(/^[a-f0-9]+/, runtime),
    text.replace(/\n[a-f0-9]+/, "\n" + runtime), text.replace("win-x64", "../win-x64"), text.trim()]) {
    assert.throws(() => review(rows, list), /Untrusted/);
  }
  assert.throws(() => review(rows, text, sha("other")), /Untrusted/);
});

test("private .49 inventory requires its own exact notice and never mixes staging profiles", async () => {
  const { rows, text } = await stagingFixture();
  rows.push(["operations.cjs", sha("synthetic operations")]);
  const stage = (entries, layout = "private49") => reviewPayloadInputs(entries, Buffer.from(text), sha(text), layout);
  const historical = stage(rows, "connect41");
  const notice = sha(await readFile(new URL("../../js/vendor/LICENSES.txt", import.meta.url)));
  const inputs = rows.map(([name, hash]) => [name, name === "notices/Vendor-LICENSES.txt" ? notice : hash]);
  const privateReview = stage(inputs);
  assert.equal(privateReview.files, 13);
  assert.equal(privateReview.installAuthorized, false);
  assert.throws(() => stage(inputs.slice(0, -1)));
  assert.throws(() => stage(inputs.map(([name, hash]) => [name, name === "notices/Vendor-LICENSES.txt" ? sha("wrong") : hash])));
  const unsigned = staging => ({ staging, bytes: Buffer.from(source) });
  assert.throws(() => compareUnsignedBuilds(unsigned(historical), unsigned(privateReview)));
  assert.equal(compareUnsignedBuilds(unsigned(privateReview), unsigned(stage(inputs))).signingAuthorized, false);
});

test("unsigned comparison needs distinct inputs, equal staging and independent byte ranges", async () => {
  const { rows, text } = await stagingFixture();
  const build = (inputs = rows) => ({ staging: reviewPayloadInputs(inputs, Buffer.from(text), sha(text)),
    bytes: Buffer.from(source) });
  const first = build(), second = build(rows.toReversed());
  const result = compareUnsignedBuilds(first, second);
  assert.equal(result.sha256, sha(source));
  assert.equal(result.signingAuthorized, false);
  assert.equal(result.independentBuildsVerified, false);
  for (const other of [{ ...second, staging: first.staging }, { ...second, staging: { ...second.staging } },
    { ...second, bytes: first.bytes.subarray() }, { ...second, bytes: Buffer.alloc(source.length) },
    build(rows.map(([name, hash]) => [name, name === "website.cjs" ? sha("changed") : hash]))]) {
    assert.throws(() => compareUnsignedBuilds(first, other), /Untrusted/);
  }
});

test("valid record only qualifies metadata and exact bytes", async () => {
  const result = await check({}, { source: [source.subarray(0, 3), source.subarray(3)] });
  assert.equal(result.state, "metadata-and-bytes-only");
  assert.equal(result.requiresWindowsVerification, true);
  assert.ok(Object.isFrozen(result));
  for (const field of ["identity", "publisher", "architecture", "version", "sequence", "sha256", "bytes", "expires"]) {
    assert.equal(result[field], valid[field]);
  }
});
test("saved installer check pins exact public key, filename, bytes and floor without wallet access", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pinhive-release-test-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const path = join(dir, valid.url.split("/").at(-1));
  const record = Buffer.from(JSON.stringify(valid));
  const options = { record, signature:sign(null, record, privateKey), publicKey, trust, floor, now, clock:()=>now };
  // Inert text only. Never create a package or invoke the OS installer.
  await writeFile(path, source, {flag:"wx"});
  assert.equal((await verifyInstallerFile(path, options)).requiresWindowsVerification, true);
  await assert.rejects(verifyInstallerFile(path, {...options, floor:{version:valid.version, sequence:valid.sequence}}));
  const other = generateKeyPairSync("ed25519");
  const inconsistent = {type:"public", asymmetricKeyType:"ed25519", key:other.publicKey,
    export:options=>publicKey.export(options)};
  await assert.rejects(verifyInstallerFile(path, {...options, publicKey:inconsistent,
    signature:sign(null, record, other.privateKey)}));
  const wrong = join(dir, "renamed.txt");
  await writeFile(wrong, source);
  await assert.rejects(verifyInstallerFile(wrong, options));
  await writeFile(path, Buffer.alloc(source.length));
  await assert.rejects(verifyInstallerFile(path, {...options, source:[source]}));
});

async function operationalFixture(pins = trust, version = valid.version) {
  const { rows, text } = await stagingFixture();
  rows.push(["operations.cjs", sha("synthetic operations")]);
  rows[4][1] = sha(await readFile(new URL("../../js/vendor/LICENSES.txt", import.meta.url)));
  const inspector = await readFile(new URL("../packaging/private-msix.ps1", import.meta.url), "utf8");
  for (const row of rows) {
    if (row[0].startsWith("Assets/")) row[1] = inspector.split("'" + row[0] + "' = '")[1].slice(0,64).toLowerCase();
    if (row[0] === "AppxManifest.xml") row[1] = sha(operationalManifest({...pins, operationalVersion:version}));
  }
  const staging = reviewPayloadInputs(rows, Buffer.from(text), sha(text), "operational-v1");
  return { rows, text, staging, operationalVersion: version, packageSha256: valid.sha256 };
}

test("the proposed 0.9.39 operational record requires matching inspection and rejects both private builds", async () => {
  const previous = { version:"0.9.37.40", sequence:1 };
  const metadata = version => ({version, url:valid.url.replaceAll(valid.version, version)});
  for (const version of ["0.9.37.49", "0.9.38.49"])
    await assert.rejects(check(metadata(version), { floor:previous }));
  const version = "0.9.39.50";
  let tick = now;
  const record = await check(metadata(version), { floor:previous, clock:() => tick++ });
  assert.ok(record.checkedAt > now && record.checkedAt <= tick);
  const { staging, text } = await operationalFixture(trust, version);
  const policy = { ...trust, operationalVersion:version, packageSha256:valid.sha256,
    signerSha256:sha("fixture"), manifestSha256:staging.manifestSha256, payloadSha256:staging.payloadSha256,
    projectLicenseSha256:staging.projectLicenseSha256, reviewedSumsSha256:sha(text) };
  const report = { ...record, ...policy, stage:"signature-manifest-payload-only", installAuthorized:false };
  assert.equal(signingInputPins(staging, policy).Version, version);
  assert.throws(() => compareInspection(record, report, policy, previous, now, staging));
  assert.ok(compareInspection(record, report, policy, previous, tick, staging));
  assert.throws(() => compareInspection(record, {...report, version:"0.9.38.49"}, policy, previous, tick, staging));
  assert.throws(() => compareInspection(record, report, {...policy, operationalVersion:"0.9.39.51"}, previous, tick, staging));
});

async function downloadFixture(time = now) {
  const repo = "GeoffStengel/pin_hive";
  const publisher = "CN=Fixture & <offline>";
  const url = valid.url.replace(trust.repository, repo);
  const pins = {...trust, repository:repo, publisher};
  const record = await check({url, publisher, issued:time-1000, expires:time+60000}, {trust:pins, now:time, clock:()=>time});
  const { staging, text, operationalVersion, packageSha256 } = await operationalFixture(pins);
  const policy = {...pins, operationalVersion, packageSha256, signerSha256:sha("fixture"), manifestSha256:staging.manifestSha256,
    payloadSha256:staging.payloadSha256, projectLicenseSha256:staging.projectLicenseSha256, reviewedSumsSha256:sha(text)};
  const report = {...record, ...policy, stage:"signature-manifest-payload-only", installAuthorized:false};
  const review = compareInspection(record, report, policy, floor, time, staging);
  const {location, bytes} = prepareWebsiteMetadata(review, policy, floor, time);
  const copies = [{location:url, bytes:Buffer.from(source)}, {location, bytes}];
  const html = await readFile(new URL("../../index.html", import.meta.url),"utf8");
  return {html, review, copies, policy, url, staging, record, report};
}

test("non-lab manifest binds the publisher, immutable tiles and exact worker inventory", async () => {
  const pins = {...trust, operationalVersion:valid.version, publisher:'CN=Example & "Co" <offline>'};
  const xml = operationalManifest(pins).toString();
  assert.ok(xml.includes('Publisher="CN=Example &amp; &quot;Co&quot; &lt;offline&gt;"'));
  assert.ok(xml.includes('Executable="PinHiveConnect.exe"'));
  assert.doesNotMatch(xml, /Placeholder|Lab|Protocol|StartupTask|Extension|Arguments=/i);
  for (const change of [{identity:"Test.Lab"}, {publisher:"CN=Placeholder"}, {publisher:"CN=test\n"},
    {operationalVersion:"0.9.38.49"}, {identity:'Test" />'}]) assert.throws(() => operationalManifest({...pins,...change}));
  const {rows, text} = await operationalFixture(pins);
  const inspector = (await readFile(new URL("../packaging/private-msix.ps1", import.meta.url), "utf8")).replaceAll("\r\n","\n");
  const template = inspector.split('$manifest = @"\n')[1].split('\n"@')[0];
  const derived = template.replace("$labVersion", valid.version).replace("PinHive.Connect.Stage40.Lab", pins.identity)
    .replaceAll("PinHive Connect (Private Lab)", "PinHive Connect")
    .replace("Read-only local node status.", "Connect to your local IPFS node.")
    .replaceAll(/(?:CN=)?PinHive Connect Experimental Placeholder/g, 'CN=Example &amp; &quot;Co&quot; &lt;offline&gt;');
  assert.equal(xml, derived);
  assert.ok(inspector.indexOf("throw 'Wrong operational release inputs'") < inspector.indexOf("& $make pack"));
  const replaced = (name, hash) => rows.map(row => row[0] === name ? [name,hash] : row);
  const review = entries => reviewPayloadInputs(entries, Buffer.from(text), sha(text), "operational-v1");
  assert.throws(() => review(replaced("Assets/StoreLogo.png", sha("different"))));
  for (const hash of ["114522d8e74855a72407689e5a45ca9a65acf769eea9f5a3ec805bd2cdf01f11",
    "29e7283778e10b6c03d8af3cb104fb732ec5cf45c48b7efab9e4ece5c1dda255",
    "8eae6aff678035db625762c517b8a97dd6a0244da779b49f0420abd37787c168",
    "c65c4b2b764f2364845863288a9d9e9e90d06bdc5fbabe3badf5aa63002905d8",
    "42c8a0e6fb43d62b3d9ac342fdf165ffcff05ea7ec635cd3857e243083e22309"])
    assert.throws(() => review(replaced("PinHiveConnect.exe", hash)));
});

test("final metadata binds the measured file, full worker layout and independent Windows inspection pins", async t => {
  const { policy, staging, url, report } = await downloadFixture();
  const params = signingInputPins(staging, policy);
  assert.ok(Object.isFrozen(params));
  assert.equal(params.CandidateOperationsSha256, sha("synthetic operations"));
  assert.equal(params.PayloadSha256, staging.payloadSha256);
  assert.throws(() => signingInputPins(staging, {...policy, publisher:"CN=Replacement"}));
  assert.throws(() => signingInputPins({...staging}, policy));
  const dir = await mkdtemp(join(tmpdir(), "pinhive-metadata-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const path = join(dir, url.split("/").at(-1));
  await writeFile(path, source);
  const options = { policy, staging, floor, now, issued:valid.issued, expires:valid.expires, sequence:valid.sequence };
  const record = await prepareReleaseRecord(path, options);
  assert.deepEqual(JSON.parse(record), { ...valid, publisher:policy.publisher, url });
  const verified = await verifyInstallerFile(path, { record, signature:sign(null, record, privateKey),
    publicKey, trust:policy, floor, now, clock:()=>now });
  const inputs = signedInspectionInputs(verified, staging, policy, floor, now);
  assert.ok(Object.isFrozen(inputs));
  assert.deepEqual(inputs, { PackageBytes:source.length, PackageSha256:sha(source), RecordExpiresMs:valid.expires,
    Identity:trust.identity, Publisher:policy.publisher, Version:valid.version, SignerSha256:policy.signerSha256,
    ManifestSha256:staging.manifestSha256, PayloadSha256:staging.payloadSha256, ProjectLicenseSha256:staging.projectLicenseSha256 });
  const { rows, text } = await operationalFixture(policy);
  const privateReport = reviewPayloadInputs(rows, Buffer.from(text), sha(text), "private49");
  assert.throws(() => reviewPayloadInputs(rows.slice(0,-1), Buffer.from(text), sha(text), "operational-v1"));
  assert.throws(() => signedInspectionInputs(verified, privateReport, policy, floor, now));
  assert.throws(() => signedInspectionInputs({...verified}, staging, policy, floor, now));
  assert.throws(() => signedInspectionInputs(verified, staging, policy, floor, valid.expires));
  for (const change of [{packageSha256:sha("other")}, {operationalVersion:"0.9.38.49"}, {operationalVersion:undefined},
    {withdrawn:new Set([valid.sha256])}, {signerSha256:null}]) {
    await assert.rejects(prepareReleaseRecord(path, {...options, policy:{...policy, ...change}}));
    assert.throws(() => signedInspectionInputs(verified, staging, {...policy, ...change}, floor, now));
  }
  assert.throws(() => compareInspection(verified, {...report, expires:valid.expires}, policy, floor, now, privateReport));
  await writeFile(path, Buffer.alloc(source.length));
  await assert.rejects(prepareReleaseRecord(path, options));
});

test("public proof and separately saved asset re-enter Windows inspection without trusting a website key", async t => {
  const {review, policy, copies, staging, url, report} = await downloadFixture();
  const dir = await mkdtemp(join(tmpdir(), "pinhive-public-record-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const path = join(dir, url.split("/").at(-1));
  await writeFile(path, source);
  const {pins} = prepareWebsiteMetadata(review, policy, floor, now);
  const response = copies[1];
  const options = { pins, publicKey, trust:policy, floor, now, clock:()=>now };
  assert.equal(sha(releasePublicKey().export({type:"spki",format:"der"})),releaseRoot);
  assert.equal(releaseRoot,"1d94f742f5961b08618006c1d2e76f12083ea96a60b98ad13b848f5324e8e37a");
  assert.throws(() => verifyPinHiveDownload(path,response,options));
  await assert.rejects(verifyPinHiveDownload(path,response,{...options,pins:{...pins,root:releaseRoot},
    trust:{...policy,root:releaseRoot}}));
  const verified = await verifyWebsiteInstaller(path, response, options);
  assert.equal(verified.requiresWindowsVerification, true);
  assert.equal(signedInspectionInputs(verified, staging, policy, floor, now).PackageSha256, sha(source));
  const fresh = compareInspection(verified, report, policy, floor, now, staging);
  assert.equal(compareDownloadChannels(fresh, copies, policy, floor, now).installAuthorized, false);
  for (const change of [{now:verified.expires}, {trust:{...policy,withdrawn:new Set([verified.sha256])}},
    {floor:{version:verified.version,sequence:verified.sequence}}, {pins:{...pins,sequence:pins.sequence+1}},
    {pins:{...pins,root:sha("other")}}])
    await assert.rejects(verifyWebsiteInstaller(path, response, {...options,...change}));
  await assert.rejects(verifyWebsiteInstaller(path, {...response,location:url}, options));
  const proof = JSON.parse(response.bytes);
  for (const edited of [{...proof,signature:Buffer.alloc(64).toString("base64")},
    {...proof,spki:"unknown"}, {...proof,unexpected:true}]) {
    const bytes = Buffer.from(JSON.stringify(edited) + "\n");
    await assert.rejects(verifyWebsiteInstaller(path, {...response,bytes},
      {...options,pins:{...pins,metadataSha256:sha(bytes)}}));
  }
  await writeFile(path, Buffer.alloc(source.length));
  await assert.rejects(verifyWebsiteInstaller(path, response, options));
});

test("download integration binds the real startup, released file, independent website proof and inert controls", async () => {
  const fixture = await downloadFixture();
  const entry = (await readFile(new URL("../../tools/pages-start.js",import.meta.url),"utf8")).replaceAll("\r\n","\n");
  const prepare = changes => previewDownloadIntegration({...fixture, entry, now, floor, ...changes});
  assert.throws(() => prepareDownloadIntegration({...fixture, entry, now, floor}));
  assert.throws(() => prepareDownloadIntegration({...fixture, entry, now, floor,
    policy:{...fixture.policy,root:releaseRoot}}));
  const result = prepare();
  assert.equal(result.publicationApproved, false);
  assert.equal(result.installAuthorized, false);
  assert.equal(result.github, fixture.url);
  assert.equal(result.installerSha256, valid.sha256);
  assert.equal(new URL(result.metadataPath, "https://pinhive.xyz/").href, fixture.copies[1].location);
  assert.deepEqual(result.metadata, fixture.copies[1].bytes);
  assert.ok(result.entry.includes(sha(result.metadata)) && result.entry.includes("async function bindInstallerCheck"));
  assert.match(result.entry, /initialized = true;\s+document.body.inert = false;\s+void bindInstallerCheck\(/);
  assert.match(result.html, /id="download-connect"[^>]+aria-disabled="true">Download for Windows/);
  assert.ok(!result.html.includes(fixture.url) && !result.html.includes("Private test build"));
  assert.throws(()=>prepare({entry:""}));
  assert.throws(()=>prepare({html:result.html}));
  assert.throws(()=>prepare({review:{...fixture.review}}));
  assert.throws(()=>prepare({copies:fixture.copies.slice(1)}));
  assert.throws(()=>prepare({now:result.expires}));
});

test("download panel requires verified site metadata and the exact GitHub installer", async () => {
  const {html, review, copies, policy, url} = await downloadFixture();
  const render = (data = copies, proof = review, time = now) => reviewDownloadPanel(html, proof, data, policy, floor, time);
  const result = render();
  assert.equal(result.publicationApproved, false);
  assert.equal(result.installAuthorized, false);
  assert.equal(result.url, url);
  assert.ok(result.panel.includes(valid.version) && result.panel.includes(source.length + " bytes") &&
    result.panel.replaceAll("<wbr>", "").includes(valid.sha256));
  assert.ok(result.panel.includes("&amp; &lt;offline&gt;") && !result.panel.includes("<offline>"));
  assert.ok(result.panel.includes('href="https://github.com/GeoffStengel/pin_hive/releases/tag/connect-v' + valid.version + '"'));
  assert.throws(()=>render(copies, {...review}));
  assert.throws(()=>render(copies.slice(1)));
  const [github, metadata] = copies;
  assert.equal(result.metadata, "https://pinhive.xyz/downloads/connect-v" + valid.version + "/" + result.pins.recordSha256 + ".json");
  assert.equal(sha(metadata.bytes), result.pins.metadataSha256);
  assert.equal(result.pins.root, root);
  assert.throws(()=>render([github, {...metadata, bytes:Buffer.from(source)}]));
  assert.throws(()=>render([github, {...metadata, location:metadata.location + "?v=2"}]));
  const proof = JSON.parse(metadata.bytes);
  for (const key of ["record","signature","spki","recordSha256"]) {
    const bytes = Buffer.from(JSON.stringify({...proof,[key]:"x"}) + "\n");
    assert.throws(()=>render([github, {...metadata, bytes}]));
  }
  assert.throws(()=>prepareWebsiteMetadata({...review}, policy, floor, now));
  assert.throws(()=>prepareWebsiteMetadata(review, {...policy,root:sha("foreign")}, floor, now));
  assert.throws(()=>prepareWebsiteMetadata(review, policy, {...floor,sequence:valid.sequence}, now));
  assert.throws(()=>prepareWebsiteMetadata(review, policy, floor, now + 60000));
  assert.throws(()=>render(copies, review, now + 60000));
  copies[0].bytes[0] ^= 1;
  assert.throws(()=>render());
});

if (process.env.PINHIVE_STATIC_REVIEW === "1") test("offline Edge follows the exact review link with synthetic intercepted content only", async t => {
  const {chromium} = await import("playwright-core");
  const time = Date.now();
  const {html, review, copies, policy, url} = await downloadFixture(time);
  const {panel, pins, metadata} = reviewDownloadPanel(html, review, copies, policy, floor, time);
  const entry = (await readFile(new URL("../../tools/pages-start.js",import.meta.url),"utf8")).replaceAll("\r\n","\n");
  const prepared = previewDownloadIntegration({html, entry, review, copies, policy, floor, now:time});
  const binding = prepared.entry.match(/^  void bindInstallerCheck\(.+\);$/m)[0] + "\n" +
    prepared.entry.slice(prepared.entry.lastIndexOf("async function bindInstallerCheck"));
  const controls = prepared.html.match(/<section class="download-entry" aria-labelledby="connect-download-name">[\s\S]*?<\/section>/)[0];
  const browser = await chromium.launch({channel:"msedge", chromiumSandbox:true, args:[
    "--disable-background-networking","--disable-component-update","--disable-sync","--disable-extensions",
    "--host-resolver-rules=MAP * ~NOTFOUND"]});
  t.after(()=>browser.close());
  const context = await browser.newContext({serviceWorkers:"block", offline:true, acceptDownloads:false});
  const seen = [], records = [];
  let reply;
  await context.route("**/*", async route => {
    const request = route.request();
    if (request.url() === "https://pinhive.xyz/index.html") return route.fulfill({contentType:"text/html",
      headers:{"Content-Security-Policy":"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'"},
      body:'<!doctype html><link rel="stylesheet" href="/style.css"><main>' + controls +
        '</main><script type="module" src="/binding.js"></script>'});
    if (request.url() === "https://pinhive.xyz/binding.js") return route.fulfill({contentType:"text/javascript", body:binding});
    if (request.url() === "https://pinhive.xyz/style.css") return route.fulfill({contentType:"text/css", body:css});
    if (request.url() === "https://pinhive.xyz/") return route.fulfill({contentType:"text/html", body:"<!doctype html>"});
    if (request.url() === metadata && request.method() === "GET") {
      records.push(request.headers().referer);
      return route.fulfill(reply);
    }
    if (request.url() !== url || request.method() !== "GET") return route.abort();
    seen.push([request.url(),request.headers().referer]);
    await route.fulfill({status:200, contentType:"text/plain", body:source});
  });
  const page = await context.newPage();
  const css = await readFile(new URL("../../css/style.css",import.meta.url),"utf8");
  await page.goto("https://pinhive.xyz/");
  const setup = async (change = {}, override = {}) => {
    reply = { contentType:"application/json", body:copies[1].bytes, ...change };
    await page.setContent('<!doctype html><style>' + css + '</style><main>' + panel + '</main>');
    await page.evaluate(bindInstallerCheck, {...pins, ...override});
  };
  const choose = async buffer => page.locator("#installer-file").setInputFiles({
    name:url.split("/").at(-1), mimeType:"application/octet-stream", buffer});
  const wait = async prefix => page.waitForFunction(value =>
    document.getElementById("installer-check").textContent.startsWith(value), prefix, {timeout:4000});
  const forged = Buffer.from(JSON.stringify({...JSON.parse(copies[1].bytes), signature:Buffer.alloc(64).toString("base64")}) + "\n");
  for (const args of [[{body:forged}, {metadataSha256:sha(forged)}], [{body:Buffer.alloc(6145)}],
    [{status:404}], [{contentType:"text/html"}], [{status:302,headers:{location:url}}],
    [{},{root:sha("other")}], [{},{sequence:pins.sequence+1}], [{},{publisher:"CN=Other"}]]) {
    await setup(...args);
    await wait("Unable");
    assert.equal(await page.locator("#download-connect").getAttribute("href"), null);
    assert.ok(await page.locator("#installer-file").isDisabled());
  }
  await setup();
  assert.deepEqual(records,Array(9).fill(undefined));
  assert.deepEqual(seen,[]);
  await page.evaluate(() => {
    const link = document.getElementById("download-connect");
    link.href = "https://example.invalid/swapped";
    link.click();
  });
  assert.equal(await page.locator("#download-connect").getAttribute("href"), null);
  await setup();
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event("controllerchange")));
  assert.equal(await page.locator("#download-connect").getAttribute("href"), null);
  await setup();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  assert.equal(await page.locator("#download-connect").getAttribute("href"), null);
  await setup();
  await page.evaluate(() => {
    const original = Date.now;
    Date.now = () => original() + 61000;
    document.getElementById("download-connect").click();
    Date.now = original;
  });
  assert.equal(await page.locator("#download-connect").getAttribute("href"), null);
  assert.equal(seen.length, 0);
  await setup();
  await choose(source);
  await wait("Publisher signature");
  await choose(Buffer.alloc(source.length));
  await wait("Unable");
  assert.equal(await page.evaluate(()=>window.ethereum === undefined),true);
  assert.equal(await page.getByRole("link",{name:"Review Windows download"}).getAttribute("href"),url);
  await page.goto("https://pinhive.xyz/index.html");
  const link = page.getByRole("link",{name:"Download for Windows"});
  await link.waitFor({timeout:5000});
  assert.equal(await link.getAttribute("href"),url);
  await choose(source);
  await wait("Publisher signature");
  for (const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  }
  const [response] = await Promise.all([page.waitForResponse(url), link.click()]);
  assert.equal(sha(await response.body()),valid.sha256);
  assert.deepEqual(seen,[[url,undefined]]);
});

test("manual update rehearsal binds both reports and rechecks rollback and withdrawal", async () => {
  const record = await check({}, { clock: () => now });
  const { rows, text, staging, operationalVersion, packageSha256 } = await operationalFixture();
  const policy = { ...trust, operationalVersion, packageSha256, signerSha256: sha("certificate"), manifestSha256: staging.manifestSha256,
    payloadSha256: staging.payloadSha256, projectLicenseSha256: rows[2][1], reviewedSumsSha256: sha(text) };
  const report = { ...record, stage: "signature-manifest-payload-only", installAuthorized: false,
    signerSha256: policy.signerSha256, manifestSha256: policy.manifestSha256, payloadSha256: policy.payloadSha256,
    projectLicenseSha256: policy.projectLicenseSha256 };
  const compare = (changes, minimum = floor, time = now, pins = policy) =>
    compareInspection(record, { ...report, ...changes }, pins, minimum, time, staging);
  assert.equal(compare({}).installAuthorized, false);
  const direct = prepareWebsiteMetadata(compare({}), policy, floor, now);
  const github = { location: valid.url, bytes: Buffer.from(source) };
  const channels = (copies, evidence = compare({}), timestamp = now, pins = policy) =>
    compareDownloadChannels(evidence, copies, pins, floor, timestamp);
  const listing = channels([direct, github]);
  for (const field of ["architecture", "publisher", "identity", "version", "bytes", "sha256", "expires", "sequence"])
    assert.equal(listing[field], record[field]);
  const visited = compare({});
  channels([direct, github], visited, now + 15);
  assert.throws(() => channels([direct, github], visited, now + 14));
  assert.equal(listing.github, github.location);
  assert.equal(listing.distributionAuthorized, false);
  assert.equal(listing.installAuthorized, false);
  assert.equal(listing.mirror, null);
  // Derive an offline UnixFS file CID for the same synthetic package bytes.
  const mirror = (await parent([["", await block(source)]], false)).cid.toString();
  const mirrored = await check({ mirror }, { clock: () => now });
  const reviewed = compareInspection(mirrored, report, policy, floor, now, staging);
  const replica = { location: "ipfs://" + mirror, bytes: Buffer.from(source) };
  const mirroredMetadata = prepareWebsiteMetadata(reviewed, policy, floor, now);
  assert.throws(() => channels([direct, github, replica], reviewed));
  assert.throws(() => channels([mirroredMetadata, github], reviewed));
  assert.throws(() => channels([mirroredMetadata, github, { ...replica, location: replica.location + "/file" }], reviewed));
  assert.equal(channels([mirroredMetadata, github, replica], reviewed).mirror, mirror);
  for (const copies of [[github], [github, github], [direct, { ...github, bytes: direct.bytes.subarray() }],
    [direct, { ...github, location: valid.url + "?redirect" }], [direct, { ...github, bytes: Buffer.alloc(source.length) }],
    [direct, github, { location: "ipfs://extra", bytes: Buffer.from(source) }]]) assert.throws(() => channels(copies));
  assert.throws(() => channels([direct, github], { ...compare({}) }));
  assert.throws(() => channels([direct, github], compare({}), valid.expires));
  assert.throws(() => channels([direct, github], compare({}), now, { ...policy, withdrawn: new Set([valid.sha256]) }));
  for (const evidence of [undefined, { ...staging }, Object.create(staging),
    reviewPayloadInputs(rows.map(([path, hash]) => [path, path === "website.cjs" ? sha("changed") : hash]),
      Buffer.from(text), sha(text), "operational-v1")]) {
    assert.throws(() => compareInspection(record, report, policy, floor, now, evidence));
  }
  assert.throws(() => compare({}, floor, now, { ...policy, reviewedSumsSha256: sha("another runtime list") }));
  assert.throws(() => compareInspection(record, Object.create(report), policy, floor, now, staging));
  assert.throws(() => compare({ stage: "signature-and-manifest-only" }));
  assert.throws(() => compare({ payloadSha256: sha("different runtime") }));
  assert.throws(() => compare({}, floor, now, { ...policy, payloadSha256: undefined }));
  for (const copy of [JSON.parse(JSON.stringify(record)), Object.freeze({ ...record }), Object.create(record)]) {
    assert.throws(() => compareInspection(copy, report, policy, floor, now, staging), /Untrusted release/);
  }
  for (const key of ["identity", "publisher", "architecture", "version", "bytes", "sha256", "expires",
    "stage", "signerSha256", "manifestSha256", "payloadSha256", "projectLicenseSha256", "installAuthorized"]) {
    assert.throws(() => compare({ [key]: null }));
  }
  assert.throws(() => compare({}, floor, valid.expires));
  assert.throws(() => compare({}, floor, now - 1));
  assert.throws(() => compare({}, floor, now, { ...policy, root: sha("replacement") }));
  assert.throws(() => compare({}, { ...floor, version: valid.version }));
  assert.throws(() => compare({}, { ...floor, sequence: valid.sequence }));
  assert.throws(() => compare({}, { ...floor, sequence: floor.sequence - 1 }));
  assert.throws(() => compare({}, { ...floor, version: "1.0.0.8" }));
  assert.throws(() => compare({}, floor, now, { ...policy, withdrawn: new Set([valid.sha256]) }));
  const inherited = { ...report };
  delete inherited.stage;
  Object.setPrototypeOf(inherited, { stage: report.stage });
  assert.throws(() => compareInspection(record, inherited, policy, floor, now, staging));
  const measured = { ...report, packageSha256: record.sha256, trustVerified: true, consentReset: true };
  const inspect = () => compare({}, floor, now + 10);
  const after = (review, fields = {}, pins = policy, time = now + 11, base = floor) =>
    compareInstalledState(review, { ...measured, ...fields }, pins, base, time);
  const review = inspect();
  assert.throws(() => after({ ...review }));
  const result = after(review);
  assert.deepEqual(result.proposedFloor, { sequence: valid.sequence, version: valid.version, sha256: valid.sha256 });
  assert.equal(result.commitAuthorized, false);
  assert.throws(() => after(review));
  for (const field of ["packageSha256", "identity", "publisher", "architecture", "version", "trustVerified",
    "signerSha256", "manifestSha256", "payloadSha256", "projectLicenseSha256", "consentReset"]) {
    const original = inspect();
    assert.throws(() => after(original, { [field]: null }));
    assert.throws(() => after(original));
  }
  assert.throws(() => after(inspect(), {}, policy, now + 9));
  assert.throws(() => after(inspect(), {}, policy, valid.expires));
  assert.throws(() => after(inspect(), {}, policy, now + 11, { ...floor, sequence: 9 }));
  assert.throws(() => after(inspect(), {}, { ...policy, signerSha256: sha("different signer") }));
  assert.throws(() => after(inspect(), {}, { ...policy, withdrawn: new Set([valid.sha256]) }));
});
test("forward rollback needs fresh bytes, signed version and sequence above the retained floor", async () => {
  const installed = await check();
  // Carry the high-water marks across removal of the installed package.
  const retained = { version: installed.version, sequence: installed.sequence };
  const pins = { ...trust, withdrawn: new Set([installed.sha256]) };
  const version = "1.0.0.11";
  const forward = { version, sequence: 12, url: valid.url.replaceAll(valid.version, version) };
  const rebuilt = Buffer.from("rebuilt known-good package");
  const candidate = { ...forward, sha256: sha(rebuilt), bytes: rebuilt.length };
  const options = { trust: pins, floor: retained, source: [rebuilt] };
  await assert.rejects(check({}, { floor: retained }));
  await assert.rejects(check(forward, { trust: pins, floor: retained }));
  await assert.rejects(check({ ...candidate, sequence: retained.sequence }, options));
  await assert.rejects(check({ ...candidate, url: valid.url }, options));
  const result = await check(candidate, options);
  assert.equal(result.baseVersion, installed.version);
  assert.equal(result.baseSequence, installed.sequence);
  assert.equal(result.requiresWindowsVerification, true);
  assert.equal(result.sha256, sha(rebuilt));
});
test("changed trust inputs cannot cross the Windows inspection boundary", async () => {
  for (const key of ["root", "repository", "identity", "publisher"]) {
    const policy = { ...trust };
    async function* transfer() {
      yield source;
      policy[key] = "changed";
    }
    await assert.rejects(check({}, { trust: policy, source: transfer() }));
  }
  for (const identity of ["Invalid Name", "a".repeat(51), "Connect.Lab"]) {
    await assert.rejects(check({ identity }, { trust: { ...trust, identity } }));
  }
});
test("installed state rollback stops package consumption even if candidate is still newer", async () => {
  for (const change of [{ sequence: floor.sequence - 1 }, { version: "1.0.0.8" }]) {
    const localFloor = { ...floor };
    let continued = false;
    async function* transfer() {
      yield source.subarray(0, 1);
      Object.assign(localFloor, change);
      yield source.subarray(1, 2);
      continued = true;
      yield source.subarray(2);
    }
    await assert.rejects(check({}, { floor: localFloor, source: transfer() }));
    assert.equal(continued, false);
  }
});
test("reject expiry, withdrawal and a newer installation during verification", async () => {
  for (const action of ["expire", "withdraw", "advance", "rewind"]) {
    const localTrust = { ...trust, withdrawn: new Set() }, localFloor = { ...floor };
    let at = now;
    async function* transfer() {
      yield source;
      if (action === "expire") at = valid.expires;
      if (action === "rewind") at--;
      if (action === "withdraw") localTrust.withdrawn.add(valid.sha256);
      if (action === "advance") Object.assign(localFloor, { sequence: valid.sequence, version: valid.version });
    }
    await assert.rejects(check({}, { clock: () => at, source: transfer(), trust: localTrust, floor: localFloor }));
  }
});
test("expired, withdrawn and cancelled streams stop before requesting more bytes", async () => {
  for (const mode of ["expiry", "withdrawal", "cancel", "rewind"]) {
    let at = now, closed = false, requestedMore = false;
    const cancel = new AbortController(), policy = { ...trust, withdrawn: new Set() };
    async function* transfer() {
      try {
        at += 20;
        yield source.subarray(0, 1);
        if (mode === "expiry") at = valid.expires;
        if (mode === "rewind") at--;
        if (mode === "withdrawal") policy.withdrawn.add(valid.sha256);
        if (mode === "cancel") cancel.abort();
        yield source.subarray(1, 2);
        requestedMore = true;
        yield source.subarray(2);
      } finally { closed = true; }
    }
    await assert.rejects(check({}, { clock: () => at, trust: policy, signal: cancel.signal, source: transfer() }));
    assert.equal(requestedMore, false);
    assert.equal(closed, true);
  }
});
test("a 180-day renewal permits delayed reads of only the same verified package", async () => {
  const renewal = { sequence:valid.sequence+1, expires:valid.issued+180*86400000 };
  const retained = { version:valid.version, sequence:valid.sequence, sha256:valid.sha256 };
  const delayed = async function* () {
    await new Promise(resolve=>setTimeout(resolve,20));
    yield source;
  };
  assert.equal((await check(renewal,{floor:retained,source:delayed()})).sequence, renewal.sequence);
  await assert.rejects(check(renewal,{floor:{...retained,sha256:sha("different")}}));
  await assert.rejects(check({...renewal,expires:renewal.expires+1},{floor:retained}));
});

test("a stalled package stops at cancellation or expiry even when iterator cleanup hangs", async () => {
  for (const cancel of [false, true]) {
    const controller = new AbortController();
    let requested = 0, closed = 0;
    const stalled = {
      [Symbol.asyncIterator]() { return this; },
      next() {
        requested++;
        if (cancel) queueMicrotask(() => controller.abort());
        return new Promise(() => {});
      },
      return() { closed++; return new Promise(() => {}); }
    };
    await assert.rejects(check({ expires: now + (cancel ? 1000 : 40) },
      { signal: controller.signal, source: stalled }), /transfer stopped/);
    assert.equal(requested, 1);
    assert.equal(closed, 1);
  }
});
test("reject untrusted keys, signature changes, altered bytes, truncation and overflow", async () => {
  for (const options of [{ signature: Buffer.alloc(64) }, { trust: { ...trust, root: "0".repeat(64) } },
    { source: [Buffer.alloc(source.length)] }, { source: [] }, { source: [source, source] },
    { trust: { ...trust, withdrawn: new Set([valid.sha256]) } }]) await assert.rejects(check({}, options));
});
test("reject stale, ambiguous, downgraded and substituted metadata even with a valid signature", async () => {
  for (const change of [{ issued: now + 1 }, { expires: now }, { expires: now + 181 * 86400000 },
    { version: floor.version }, { sequence: floor.sequence }, { version: "1.65536.0.1" }, { extra: true },
    { architecture: "arm64" }, { identity: "Other" }, { publisher: "CN=Other" }, { mirror: "ipfs://bad" },
    { url: valid.url.replace("example", "elsewhere") }]) await assert.rejects(check(change));
  await assert.rejects(check({}, {}, value => '{"sequence":1,' + JSON.stringify(value).slice(1)));
  await assert.rejects(check({}, { floor: { ...floor, version: "2.0.0.0" } }));
});
/* END: Ephemeral test keys and synthetic bytes only */
