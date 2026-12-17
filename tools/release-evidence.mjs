import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoPrivateReleasePaths, primaryFiles, readPublicFile, verifyRelease, verifyReleaseSource, viewerFiles } from "./release.mjs";
import { loadReviewSite, staticSite } from "./pages.mjs";
import { localEntries } from "../connect/website/package-local.mjs";

/* START: Pinned local release review inventory */
const root = fileURLToPath(new URL("../", import.meta.url));
export const version = "0.9.40";
// The website advances independently. No Windows revision is approved by this bump.
export const assembly = "0.9.38.49";
const profile = "wallet-enabled";
export const reviewLabel = profile + "-v" + version + "-website-development";
const catalog = "tools/release-source.txt";
// Source review inventory only. The same 190 base paths include the renamed manual scanner and its tests.
const originalCatalog = "81ac64f97e9e30d09c0d32e37991b810dfa7355b964f2a5907ad4219a48dc7ab";
const pagesCatalog = "c24835b9f6e01e7486d9c361abd26b98544922662ff5eefd896dabf9800e8dc4";
const rehearsalCatalog = "650b407364701b6e170440b479c2ff9ee1cbee39d8fb2ef373ce48537e36a46f";
const catalogPin = "0df63786d21657b600374e42b5a9f1a58141b64549855666ac70fe742a44b2be";
const digest = data => createHash("sha256").update(data).digest("hex");
const text = data => new TextDecoder("utf8", { fatal: true }).decode(data).replaceAll("\r\n", "\n");
const json = value => JSON.stringify(value, null, 2) + "\n";
function requireEvidence(condition, reason) {
  if (!condition) throw Error(reason);
}

export function reviewCatalog(bytes) {
  const list = text(bytes);
  requireEvidence(digest(list) === catalogPin, "Source catalog needs independent review");
  const paths = list.trimEnd().split("\n");
  assertNoPrivateReleasePaths(paths);
  const rehearsal = list.replace("tools/pages-distribution.mjs\n", "");
  requireEvidence(digest(rehearsal) === rehearsalCatalog, "Unexpected rehearsal source catalog");
  const pages = rehearsal.replace("tools/wallet-rehearsal.mjs\n", "");
  requireEvidence(digest(pages) === pagesCatalog, "Unexpected Pages source catalog");
  const prior = pages.replace("tools/pages-start.js\ntools/pages-static.mjs\n", "");
  requireEvidence(digest(prior) === originalCatalog && paths.length === 194 && paths.every((path, i) =>
    /^[a-zA-Z0-9._/-]+$/.test(path) && (!i || paths[i - 1] < path) &&
    path.split("/").every(name => name && name !== "." && name !== "..")) &&
    new Set(paths.map(path => path.toLowerCase())).size === paths.length, "Invalid review paths");
  return paths;
}

// Only categories and counts leave this check. A match must be investigated
// locally. Do not emit context, candidate values or file contents.
export function riskCategories(input) {
  const pem = /-----BEGIN[ \t]+(?:(?:OPENSSH|RSA|EC|ENCRYPTED|DSA)[ \t]+)?PRIVATE[ \t]+KEY-----/i;
  const rules = {
    privateKey: pem,
    providerToken: /\b(?:gh[pousr]_[A-Za-z0-9]{32,}|github_pat_[a-zA-Z0-9_]{60,}|AKIA[A-Z0-9]{16})\b/,
    embeddedSecret: /\b(?:privateKey|secretAccessKey|apiKey|mnemonic|recoveryPhrase|operatorToken)\s*[:=]\s*["'][a-zA-Z0-9+/_ =.-]{20,}["']/i,
    credentialURL: /https?:\/\/[^\s/"'<>]{1,128}:[^\s/"'<>]{1,128}@/i,
    bearer: /\bBearer\s+[A-Za-z0-9._-]{32,}/i,
    localProfile: /\b[A-Za-z]:[\\/]Users[\\/](?!Public[\\/]|Default[\\/])[a-z0-9_.-]+[\\/]/i
  };
  return Object.entries(rules).filter(([, pattern]) => pattern.test(input)).map(([name]) => name);
}

function checksums(rows) {
  return rows.map(({ path, sha256 }) => sha256 + "  " + path + "\n").join("");
}

// Only the known diagnostics fixture has a deliberately invalid test URL.
// Keep the raw match visible in inventory counts for independent review.
export function reviewedSourceText(path, source) {
  return path === "tests/diagnostics.test.mjs" ? source.split("\n").filter(line =>
    digest(line.trim()) !== "766b177da2f4bc4f853a611e5d4fd07bac8d84b109ad1e17b3416b9544a1525c").join("\n") : source;
}

export async function inspectSources() {
  const paths = reviewCatalog(await readPublicFile(root, catalog));
  const counts = {}, rows = [], findings = [];
  const checked = new Set(paths);
  for (const path of paths) {
    const bytes = await readPublicFile(root, path);
    if (!path.endsWith(".png")) {
      const source = text(bytes);
      for (const category of riskCategories(source)) counts[category] = (counts[category] ?? 0) + 1;
      if (riskCategories(reviewedSourceText(path, source)).length) findings.push(path);
      if (/\.(?:m?js|cjs)$/.test(path) && !path.startsWith("js/vendor/")) {
        for (const [, relative] of source.matchAll(/(?:^|\n)import\s+(?:[^;"']{1,800}\s+from\s+)?["'](\.{1,2}\/[^"']+)["']/g)) {
          const target = join(dirname(path), relative).replaceAll("\\", "/");
          requireEvidence(checked.has(target), "Missing static source dependency in " + path);
        }
      }
    }
    rows.push({ path, bytes: bytes.length, sha256: digest(bytes) });
  }
  return { rows, counts, findings, catalogPin };
}

export async function dependencyEvidence() {
  const pkg = JSON.parse(await readPublicFile(root, "package.json"));
  const lock = JSON.parse(await readPublicFile(root, "package-lock.json"));
  const notices = text(await readPublicFile(root, "js/vendor/LICENSES.txt"));
  const attribution = text(await readPublicFile(root, "connect/packaging/ATTRIBUTION.txt"));
  requireEvidence(pkg.version === version && lock.version === version && lock.packages[""].version === version &&
    lock.lockfileVersion === 3 &&
    ["dependencies", "devDependencies"].every(group =>
      JSON.stringify(lock.packages[""][group]) === JSON.stringify(pkg[group])), "Package lock mismatch");
  const packages = [];
  for (const [path, item] of Object.entries(lock.packages)) {
    if (!path) continue;
    const name = path.slice("node_modules/".length);
    requireEvidence(/^node_modules\/(?:@[a-z0-9-]+\/)?[a-z0-9-]+$/.test(path) &&
      item.resolved.startsWith("https://registry.npmjs.org/" + name + "/-/") &&
      /^sha512-[a-zA-Z0-9+/]{86}==$/.test(item.integrity), "Unexpected lock record");
    if (!item.dev) {
      requireEvidence(notices.includes(name + " " + item.version) && attribution.includes(name + " " + item.version),
        "Missing production notice");
      const installed = JSON.parse(await readPublicFile(root, path + "/package.json"));
      requireEvidence(installed.name === name && installed.version === item.version, "Installed dependency differs");
    }
    packages.push({ name, version: item.version, development: Boolean(item.dev),
      license: item.license ?? null, integrity: item.integrity });
  }
  requireEvidence(packages.filter(p => !p.development).length === 10, "Runtime inventory changed");
  return packages;
}
/* END: Pinned local release review inventory */

/* START: Historical Windows evidence. Never run, copy or sign the payload. */
const retained = [
  ["PinHiveConnect.exe", "67307f9192097c410c4fd7da634f0c1d1a6d62855377025be05fd97453026eaf"],
  ["observer.cjs", "d268b20d1c59bbde946c7c7657631c07f2ab8dbf103ed5909db3c6ba4da74d78"],
  ["website.cjs", "a958bb249b64c86ddbb0a4f3b6238f872e2d4473788afa5bab6a6d8d46dca9c9"],
  ["runtime/node.exe", "0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73"],
  ["notices/Node-LICENSE.txt", "cbc91dba25c546898544155e1c0fce897f00e3f1df0afc795b8da891d38f92d9"],
  ["notices/PinHive-LICENSE.txt", "2bda8cd6128f8c491a11ba8192e5820814036d5c491806362976e2421c957ac2"],
  ["notices/Vendor-LICENSES.txt", "6d24eeb4feec1d676bc65bb8ec1acb7368ee5b8dd9db516f592b36df90b72a1d"],
  ["notices/ATTRIBUTION.txt", "546a8726c4d254a62367ed806de76a3152082642c6b44da5fcf7282a547e841a"]
];
async function directory(path) {
  requireEvidence((await lstat(path)).isDirectory(), "Invalid review directory");
}
async function measure(folder, name, pin) {
  let path = root;
  for (const part of ["connect", ".build", folder, ...name.split("/").slice(0, -1)]) {
    path = join(path, part);
    await directory(path);
  }
  const file = join(root, "connect", ".build", folder, name);
  const stat = await lstat(file);
  requireEvidence(stat.isFile() && stat.nlink === 1 && stat.size <= 128 * 1024 * 1024, "Invalid historical input");
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const block of createReadStream(file)) {
    bytes += block.length;
    requireEvidence(bytes <= stat.size, "Historical size changed");
    hash.update(block);
  }
  requireEvidence(bytes === stat.size && hash.digest("hex") === pin, "Historical checksum mismatch for " + name);
  return { path: name, bytes, sha256: pin };
}
export async function historicalWindows() {
  const rows = [];
  for (const [path, pin] of retained) rows.push(await measure("67307f9192097c41", path, pin));
  requireEvidence(rows.reduce((sum, row) => sum + row.bytes, 0) === 101271731, "Gate A length mismatch");
  const rehearsal = await measure("msix-434da8e0dd304e16932c4deb84095f61",
    "PinHive-Connect-0.9.32.40-private-unsigned-x64.msix",
    "de948d23d2a8b50a730f58ddf30c493c73ecaed22f7afd195ed8f9104c44d564");
  return { historicalOnly: true, gateA: { build: "67307f9192097c41", files: rows },
    separateUnsignedRehearsal: rehearsal, upstreamSignatureCheckedByThisRun: false,
    runtimeEvidence: "previously-authenticated-zip-member", currentWindowsCandidate: null,
    gateBPassed: false, productionSigned: false, distributionAuthorized: false };
}
/* END: Historical Windows evidence. Never run, copy or sign the payload. */

/* START: Reproducible private review packet */
const reviewedManifests = new Map([
  ["0.9.37", "9ae18e8e4b11259a3d619de1ed6bd8207f858933d7cfc7e9bb475a5a625e073b"]
]);
const previousPin = "bcd4f12a37f23eb3fc835326b87b835bc2bfc5fcfe0c900f6042c8fc854abe3e";
const output = join(root, "release", "review-" + reviewLabel);
export async function websiteEvidence() {
  const manifestPin = reviewedManifests.get(version);
  requireEvidence(manifestPin, "No reviewed website manifest for this version");
  const folder = join(root, "release", "pinhive-" + profile + "-v" + version);
  await directory(join(root, "release"));
  const record = await verifyRelease(folder, version, profile);
  await verifyReleaseSource(root, record);
  const restricted = { target: "recovery", profile: "restricted-wallet-free", retained: true };
  const pages = await loadReviewSite(root, version, manifestPin, { target: "production", profile });
  const fallback = await loadReviewSite(root, "0.9.35", previousPin, { ...restricted, rollback: true });
  requireEvidence(pages.size === 49 && fallback.size === 46 && viewerFiles.every(path => pages.has(path) && !fallback.has(path)),
    "Unexpected Pages inventory");
  for (const [path, data] of pages) {
    if (!path.endsWith(".png")) {
      const source = text(data);
      requireEvidence(!riskCategories(source).length &&
        !/127\.0\.0\.1:4976[89]|127\.0\.0\.1:49770|https?:\/\/localhost|\.msix["'?]/i.test(source),
        "Review public bytes before proceeding");
    }
  }
  const rows = files => [...files].map(([path, buffer]) => ({ path, bytes: buffer.length, sha256: digest(buffer) }));
  return { version, profile, target: record.target, files: record.files.length,
    bytes: record.files.reduce((sum, file) => sum + file.bytes, 0), manifestSha256: manifestPin,
    headers: record.responseHeaders, pages: rows(pages), rollback: { version: "0.9.35", profile: restricted.profile, target: "recovery", retainedOnly: true,
      manifestSha256: previousPin, pages: rows(fallback) }, productionApproved: false };
}

// Direct Pages releases have their own exact manifests. The earlier
// multi-file manifest and rollback checker above must continue to reject them.
async function directWebEvidence() {
  requireEvidence(version === "0.9.40", "Check the archived Pages evidence version");
  const rows = files => [...files].map(([path,buffer]) => ({path,bytes:buffer.length,sha256:digest(buffer)}));
  const pages = rows(await staticSite(root,"current"));
  const prior = rows(await staticSite(root,"rollback"));
  const manifest = await readPublicFile(root,"release/pinhive-wallet-enabled-v0.9.40-pages-candidate/manifest.json");
  requireEvidence(digest(manifest) === "bb64f7b87f37fa096d2529019c3d3ed2ec23a5e0ca8e1e8d1500cc7bc3d152f7" &&
    pages.length === 10 && prior.length === 10, "Direct release inventory");
  return { version,profile,pages,manifestSha256:digest(manifest),files:8,
    bytes:pages.reduce((n,row)=>n+row.bytes,0)-Buffer.byteLength("pinhive.xyz"),
    rollback:{version:"0.9.39",profile,pages:prior},productionApproved:false };
}

// Mirror the declared WinForms and worker graph without invoking the compiler,
// Windows SDK, package inspector, native launcher or a local web server.
// Enumerate the private static imports independently of the two Windows
// bundles. This inventory cannot enable a worker or attest a built binary.
async function operationalInputs(rows) {
  const entry = "connect/observer/windows-worker.mjs";
  const files = new Set([entry]);
  const dependencies = new Set();
  const inventory = new Map(rows.map(row => [row.path, row]));
  for (const path of files) {
    requireEvidence(inventory.has(path), "Missing private host input");
    if (!/\.m?js$/.test(path) || path.startsWith("js/vendor/")) continue;
    const source = text(await readPublicFile(root, path));
    for (const [, specifier] of source.matchAll(/(?:^|\n)(?:import|export)\s+(?:[^;"']{1,800}\s+from\s+)?["']([^"']+)["']/g)) {
      if (specifier.startsWith(".")) files.add(join(dirname(path), specifier).replaceAll("\\", "/"));
      else dependencies.add(specifier);
    }
  }
  for (const input of ["website/controller", "website/bridge", "observer/desktop-operations", "observer/review",
      "observer/windows-host", "pinning/coordinator", "pinning/records", "pinning/operation-review", "pinning/car"]) {
    requireEvidence(files.has("connect/" + input + ".mjs"), "Incomplete operation graph");
  }
  const path = "connect/packaging/operational.json";
  const policy = JSON.parse(await readPublicFile(root, path));
  requireEvidence(policy.entry === entry && policy.output === "operations.cjs" && policy.production === false &&
    policy.assembly === assembly && JSON.stringify(policy.sources) === JSON.stringify([...files].sort()) &&
    JSON.stringify(policy.builtins) === JSON.stringify([...dependencies].sort()) &&
    ![...files].some(name => /disposable|fixture|tests\/|native\.ps1|pinning\/(?:archive|intent|journal)\.mjs/.test(name)) &&
    [...dependencies].every(name => /^node:(?:http|crypto|events|zlib|stream|timers\/promises)$/.test(name)),
    "Unexpected operational package graph");
  return { entry, includedInPlan: true, activation: "private-acceptance-only", output: policy.output,
    assetDigest: policy.assetDigest, qualifiedForLiveUse: false, dependencies: [...dependencies].sort(),
    inputs: [...files].sort().map(path => inventory.get(path)) };
}

async function inspectWindowsInputs(rows) {
  const build = text(await readPublicFile(root, "connect/build.ps1"));
  const graph = name => {
    const block = build.split("$" + name + " = @(")[1]?.split(")")[0];
    requireEvidence(block && /^[a-zA-Z0-9_./,'\s-]+$/.test(block), "Review native input declaration");
    return Array.from(block.matchAll(/'([^']+)'/g), m => m[1]);
  };
  const native = [...graph("nativeSources"), "WebsiteConnection.cs", "OperationalHost.cs", "OperationalAccess.cs",
    "PrivateStorage.cs", "StorageBinding.cs"].map(name => "connect/native/" + name);
  const observer = graph("observerSources"), website = graph("websiteSources");
  requireEvidence(build.includes("$nativeSources += 'WebsiteConnection.cs'") &&
    native.length === 15 && native.every(name => build.includes("'" + name.split("/").at(-1) + "'")) && observer.length === 8 && website.length === 14 &&
    website.includes("connect/website/controller.mjs") &&
    ![...observer, ...website].some(file => /pinning\/|history\.mjs|operations\.mjs/.test(file)),
    "Reassess native authority");
  const inputs = new Set([...native, ...observer, ...website, ...primaryFiles,
    "connect/packaging/operational.json", "connect/packaging/private-msix.ps1", "connect/packaging/normalize.mjs",
    "connect/packaging/verify-runtime.ps1",
    "connect/build.ps1", "connect/website/development.mjs", "connect/website/package-local.mjs",
    "connect/website/status.css", "connect/website/connect-actions.js", "connect/packaging/ATTRIBUTION.txt", "tools/release.mjs",
    "package.json", "package-lock.json"]);
  const source = rows.filter(row => inputs.has(row.path));
  requireEvidence(source.length === inputs.size && new Set(source.map(row => row.path)).size === inputs.size,
    "Missing native source");
  const entries = await localEntries();
  const assets = [...entries].map(([route, [mime, bytes]]) => {
    if (route.endsWith(".js")) {
      for (const [, specifier] of text(bytes).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
        const target = new URL(specifier, "https://local.invalid" + route).pathname;
        requireEvidence(entries.has(target), "Missing local module in " + route);
      }
    }
    return { route, mime, bytes: bytes.length, sha256: digest(bytes) };
  });
  requireEvidence(assets.length === 49 && entries.has("/connect-status.js") && entries.has("/js/connect-actions.js") &&
    !entries.has("/js/public-pinning.js") && source.find(row => row.path === "js/local-pinning.js").sha256 ===
    digest(entries.get("/js/local-pinning.js")[1]), "Wrong local interface");
  const matrix = await readPublicFile(root, "connect/kubo-compatibility.json");
  const { versions: policy, windowsX64 } = JSON.parse(matrix);
  requireEvidence(build.includes(digest(matrix).toUpperCase()) && windowsX64.kubo === "0.43.1" &&
    windowsX64.desktop === "0.50.1" && windowsX64.operationalQualified === false &&
    windowsX64.ownerImportQualified === false && windowsX64.cacheGrantEnforcesOffline === false &&
    windowsX64.recursivePinRespectsOffline === false &&
    windowsX64.ownerLocalExportQualified === false &&
    build.includes("OwnerLocalExportQualified =") && build.includes("OwnerImportQualified =") &&
    /^[a-f0-9]{64}$/.test(windowsX64.sha256), "Unreviewed Desktop binding");
  requireEvidence(Object.values(policy).every(p => p.terminalRead === false && p.terminalWrite === false) &&
    Object.keys(policy).filter(v => policy[v].connectRead || policy[v].connectInventory).join() === "0.43.1" &&
    policy["0.43.1"].connectRead === true && policy["0.43.1"].connectInventory === true,
    "Reassess Kubo qualification");
  const operational = await operationalInputs(rows);
  // Independently reproduce the Windows ordinal path + raw SHA-256 commitment.
  const reviewed = new Set([...native, ...observer, ...website, ...operational.inputs.map(row => row.path),
    "connect/website/development.mjs", "connect/website/package-local.mjs", "tools/release.mjs",
    "package.json", "package-lock.json"]);
  const inventory = new Map(rows.map(row => [row.path, row.sha256]));
  const sourceHash = digest([...reviewed].sort().map(path =>
    path + " " + inventory.get(path).toUpperCase()).join("\n")).toUpperCase();
  requireEvidence(reviewed.size === 60, "Reassess Windows input graph");
  return { build, native, observer, website, operational, assets, source, sourceHash, policy, windowsX64,
    paths:[...reviewed].sort() };
}

// Report only. This is intentionally separate from windowsPlan and cannot
// approve, modify, compile or sign a candidate. Never trust supplied rows.
export async function windowsSourceReview() {
  const { rows, findings } = await inspectSources();
  requireEvidence(!findings.length, "Review source findings before computing inputs");
  const { assets, operational, sourceHash, paths, build } = await inspectWindowsInputs(rows);
  const inputs = rows.filter(row => paths.includes(row.path));
  // Derive the complete folder-build inventory from master, including the
  // website assets, notices and build driver outside the worker graph.
  const required = new Set([...paths, ...primaryFiles, "connect/build.ps1",
    "connect/packaging/operational.json", "connect/packaging/verify-runtime.ps1",
    "connect/packaging/ATTRIBUTION.txt","connect/website/status.css","connect/website/connect-actions.js"]);
  const folderInputs = rows.filter(row => required.has(row.path));
  requireEvidence(folderInputs.length === required.size, "Missing folder build inputs");
  const packaging = ["private-msix.ps1","release-record.mjs","normalize.mjs"].map(name => {
    const row = rows.find(item => item.path === "connect/packaging/" + name);
    requireEvidence(row, "Missing packaging input");
    return row;
  });
  const assetDigest = digest(JSON.stringify(assets));
  return { websiteVersion:version, approvedPrivateAssembly:assembly, sourceHash, assetDigest,
    folderInputs, inputList:digest(checksums(folderInputs)), packaging,
    inputs, assetCount:assets.length, workerInputs:operational.inputs.length,
    matchesSourcePin:build.includes("$sourceHash -cne '" + sourceHash + "'"),
    matchesAssetPin:build.includes("$operational.assetDigest = '" + assetDigest + "'"),
    buildAuthorized:false, productionApproved:false };
}

// Compute the proposed bytes without writing an enabled policy or granting a
// build. The matrix is itself an input of both worker graphs. Hash its exact
// proposed bytes before deriving the policy, never reuse the read-only hash.
export async function operationalProposal({providersQualified} = {}) {
  requireEvidence(typeof providersQualified === "boolean", "Choose the provider scope explicitly");
  const review = await windowsSourceReview();
  const matrixFile = "connect/kubo-compatibility.json";
  const previous = await readPublicFile(root, matrixFile);
  const matrix = JSON.parse(previous);
  requireEvidence(digest(previous) === review.inputs.find(row => row.path === matrixFile).sha256 &&
    matrix.versions["0.43.1"].qualification === "read-only-pilot", "Recheck Desktop policy");
  const proposed = text(previous).replace('"read-only-pilot"', '"verified-car-v1"')
    .replace(/"(operationalQualified|ownerImportQualified|ownerLocalExportQualified)": false/g, '"$1": true');
  const activated = JSON.parse(proposed);
  requireEvidence(["operationalQualified","ownerImportQualified","ownerLocalExportQualified"]
    .every(flag => activated.windowsX64[flag] === true) &&
    activated.versions["0.43.1"].qualification === "verified-car-v1", "Unexpected Desktop declaration");
  const matrixDigest = digest(proposed).toUpperCase();
  const sourceHash = digest(review.inputs.map(({path,sha256}) =>
    path + " " + (path === matrixFile ? matrixDigest : sha256.toUpperCase())).join("\n")).toUpperCase();
  const assembly = version + (providersQualified ? ".51" : ".50");
  const definition = JSON.parse(await readPublicFile(root,"connect/packaging/operational.json"));
  const policyDigest = digest(json({...definition, assembly, assetDigest:review.assetDigest, sourceHash,
    providersQualified})).toUpperCase();
  const commitment = digest(["PinHive.Operational.v1",policyDigest,matrixDigest].join("\n")).toUpperCase();
  return Object.freeze({assembly, providersQualified, sourceHash, matrixDigest, policyDigest, commitment,
    assetDigest:review.assetDigest, buildAuthorized:false, productionApproved:false});
}

export async function windowsPlan(rows) {
  const { build, native, observer, website, operational, assets, source, sourceHash, policy, windowsX64 } =
    await inspectWindowsInputs(rows);
  requireEvidence(build.includes("$sourceHash -cne '" + sourceHash + "'"),
    "Unreviewed Connect source inputs");
  const candidate = version + ".52";
  requireEvidence(build.includes("$operational.assembly = '" + candidate + "'") &&
    build.includes("[switch]$DevelopmentCandidate") && build.includes("ExecutionAuthorized = $false") &&
    build.includes("Private development candidate"), "Separate website and Connect checkpoints");
  const assetDigest = digest(JSON.stringify(assets));
  requireEvidence(build.includes("$operational.assetDigest = '" + assetDigest + "'"), "Recheck embedded asset digest");
  const policyRow = source.find(row => row.path === "connect/packaging/operational.json");
  for (const name of ["native/OperationalAccess.cs", "native/StorageBinding.cs",
    "native/OperationalHost.cs", "native/WebsiteConnection.cs", "native/PrivateStorage.cs",
    "observer/windows-host.mjs", "observer/operations.mjs", "observer/review.mjs"]) {
    const row = rows.find(item => item.path === "connect/" + name);
    requireEvidence(row && build.includes("'" + name + "') '" + row.sha256.toUpperCase() + "'"),
      "Unreviewed operational or storage policy");
  }
  const verifier = source.find(row => row.path === "connect/packaging/verify-runtime.ps1");
  const msix = text(await readPublicFile(root, "connect/packaging/private-msix.ps1"));
  requireEvidence([build, msix].every(script => script.includes(verifier.sha256.toUpperCase()) &&
    script.includes("& $proof -Distribution $RuntimeDistribution")) &&
    msix.includes("$labVersion = '" + candidate + "'"), "Missing runtime evidence check");
  requireEvidence(build.includes(policyRow.sha256.toUpperCase()) && build.includes("Build-OperationalWorker") &&
    build.includes("[switch]$OperationalAcceptance,") && build.includes("ProductionApproved = $false"),
    "Unpinned operational build inputs");
  return { assembly:candidate, profile:"development", executionAuthorized:false, productionApproved:false,
    operational:{...operational,assetDigest,activation:"private-development-consent"},
    productionWrites: false, retrievalRoute: "native-consent", native, observer, website, source, assets, policy, windowsX64,
    runtimeProvenance: "authenticated-zip-member-recheck-required" };
}

export async function packetFiles() {
  const sources = await inspectSources();
  const website = await directWebEvidence();
  const packages = await dependencyEvidence();
  const windows = await historicalWindows();
  const files = new Map([
    ["windows-plan.json", json(await windowsPlan(sources.rows))],
    ["website.json", json(website)], ["site.sha256", checksums(website.pages.filter(
      row => row.path !== "CNAME" && row.path !== ".nojekyll"))],
    ["pages.sha256", checksums(website.pages)], ["restricted-wallet-free.sha256", checksums(website.rollback.pages)],
    ["windows-history.json", json(windows)], ["dependencies.json", json(packages)],
    ["source.sha256", checksums(sources.rows)], ["source-review.json", json({
      files: sources.rows.length, bytes: sources.rows.reduce((sum, item) => sum + item.bytes, 0),
      profile, catalogPin, flaggedFileCounts: sources.counts, historicalGitChecked: false, publicationApproved: false
    })]
  ]);
  for (const path of ["docs/LAUNCH.md", "LICENSE", "js/vendor/LICENSES.txt", "connect/packaging/ATTRIBUTION.txt"]) {
    const bytes = await readPublicFile(root, path);
    requireEvidence(sources.rows.find(item => item.path === path)?.sha256 === digest(bytes), "Source changed during review");
    files.set(path.split("/").at(-1), bytes);
  }
  const sums = checksums([...files].map(([path, data]) => ({ path, sha256: digest(data) })));
  files.set("SHA256SUMS.txt", sums);
  return files;
}

async function run(command) {
  if (command === "windows-inputs") {
    const {folderInputs,inputList,sourceHash,assetDigest,packaging} = await windowsSourceReview();
    console.log(json({inputCount:folderInputs.length,inputList,sourceHash,assetDigest,packaging,
      buildAuthorized:false,productionApproved:false}));
    return;
  }
  requireEvidence(["check", "prepare", "verify"].includes(command), "Select check, prepare or verify");
  const files = await packetFiles();
  if (command === "prepare") {
    // An interrupted directory creation may leave an empty folder. Never
    // resume a partial packet, follow a link or replace even a single file.
    try { await mkdir(output); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      await directory(output);
      requireEvidence((await readdir(output)).length === 0, "Preserve the existing review packet");
    }
    for (const [path, data] of files) await writeFile(join(output, path), data, { flag: "wx" });
  }
  if (command !== "check") {
    await directory(output);
    requireEvidence((await readdir(output)).length === files.size, "Review packet inventory changed");
    for (const [path, data] of files) requireEvidence((await readPublicFile(output, path)).equals(Buffer.from(data)),
      "Review evidence changed. Preserve the previous packet and compare sources.");
  }
  console.log(json({ command, packetFiles: files.size, reviewSha256: digest(files.get("SHA256SUMS.txt")),
    ...JSON.parse(files.get("source-review.json")), releaseApproved: false }));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await run(process.argv.length === 3 && process.argv[2]); }
  catch (error) {
    console.error(error.code ? "Evidence unavailable (" + error.code + ")" : error.message);
    process.exitCode = 1;
  }
}
/* END: Reproducible private review packet */
