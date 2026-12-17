import { createHash, createPublicKey, verify } from "node:crypto";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { CID } from "multiformats/cid";

/* START: Offline release metadata. No network or installation. */
// Owner-approved Ed25519 SubjectPublicKeyInfo. Never learn a trust anchor
// from the release, the website, a wallet or the Windows signing certificate.
export const releaseRoot = "1d94f742f5961b08618006c1d2e76f12083ea96a60b98ad13b848f5324e8e37a";
export function releasePublicKey() {
  const der = Buffer.from("MCowBQYDK2VwAyEAKZz7P09hMxu13SBLN+WNVyq6caeXrc/8u+c1uXkqv9w=", "base64");
  const key = createPublicKey({key:der,format:"der",type:"spki"});
  requireValid(key.asymmetricKeyType === "ed25519" && createHash("sha256").update(
    key.export({type:"spki",format:"der"})).digest("hex") === releaseRoot);
  return key;
}
const fields = ["product", "channel", "architecture", "identity", "publisher", "version", "sequence",
  "issued", "expires", "bytes", "sha256", "url", "mirror"];
const maximum = 128 * 1024 * 1024;
// A serialized summary must never substitute for verification of the signed
// record and exact package bytes in this review process.
const verifiedReports = new WeakSet();
const reviewedChannels = new WeakMap();
const publicProofs = new WeakMap();
const stagingReports = new WeakMap();
const inspectionReviews = new WeakMap();

// A source may stall before delivering its next chunk. Bound the wait
// independently of chunk arrival and request closure without waiting for
// an uncooperative iterator. The transport still needs its own abort wiring.
async function* releaseChunks(source, signal, remaining) {
  const iterator = source[Symbol.asyncIterator]?.() ?? source[Symbol.iterator]();
  let finished = false, rejectRead;
  const stop = () => rejectRead?.(Error("Release transfer stopped"));
  // A long metadata lifetime exceeds the timer's signed 32-bit range.
  // Cap the transfer itself at two minutes, as for the HTTPS transport.
  const timer = setTimeout(stop, Math.min(120000, remaining));
  signal?.addEventListener("abort", stop, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const item = await new Promise((resolve, reject) => {
        rejectRead = reject;
        Promise.resolve(iterator.next()).then(resolve, reject);
      });
      if (item.done) {
        finished = true;
        return;
      }
      yield item.value;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    if (!finished) {
      source.destroy?.();
      void Promise.resolve(iterator.return?.()).catch(() => {});
    }
  }
}

function requireValid(condition) {
  if (!condition) throw Error("Untrusted release");
}

/* START: Independent staging inventory, supplied by the trusted review host */
const requiredInputs = Object.freeze({
  "runtime/node.exe": "0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73",
  "notices/Node-LICENSE.txt": "cbc91dba25c546898544155e1c0fce897f00e3f1df0afc795b8da891d38f92d9",
  "notices/PinHive-LICENSE.txt": "2bda8cd6128f8c491a11ba8192e5820814036d5c491806362976e2421c957ac2",
  "notices/Vendor-LICENSES.txt": "6d24eeb4feec1d676bc65bb8ec1acb7368ee5b8dd9db516f592b36df90b72a1d",
  "notices/ATTRIBUTION.txt": "546a8726c4d254a62367ed806de76a3152082642c6b44da5fcf7282a547e841a"
});
// LF notices for the current dependency set. Keep private and signed reports distinct.
const currentInputs = Object.freeze({ ...requiredInputs,
  "notices/Vendor-LICENSES.txt": "c9348e2b10f2119bbe89876cc08cb0cab0488a229bba36a2e761a14d6ed6399d"
});
const operationalInputs = Object.freeze({ ...currentInputs,
  "Assets/StoreLogo.png": "8c0273404b2aa35fd92aab9119699f1af1cc7a5b29312206765cd39a003ac26e",
  "Assets/Square44x44Logo.png": "03b7888934927cdc05e0e9caa934f892944ac3342952d52569e8b552e785de22",
  "Assets/Square150x150Logo.png": "20439eab8f7dcfbc0b5817cccdd2d4829d4da0345a97c57eabe74043bb1dc3c3"
});
const privateLaunchers = new Set([
  // Superseded before signing. Its modal could remain visible after expiry.
  "100a3a153be98b4097a1b31c586eb040e3578dd24ac5ab0c50b12307cdfa11a1",
  "a77b9a55e0479de5016bdcee5ee10b1e1b8243c0859bee63d71a36513d57ad13",
  "1b65fefcce80a908cfbc67611b51b4bdab428175bf729f94637924dcf857a5dd",
  "29e7283778e10b6c03d8af3cb104fb732ec5cf45c48b7efab9e4ece5c1dda255",
  "8eae6aff678035db625762c517b8a97dd6a0244da779b49f0420abd37787c168",
  "c65c4b2b764f2364845863288a9d9e9e90d06bdc5fbabe3badf5aa63002905d8",
  "114522d8e74855a72407689e5a45ca9a65acf769eea9f5a3ec805bd2cdf01f11",
  "42c8a0e6fb43d62b3d9ac342fdf165ffcff05ea7ec635cd3857e243083e22309"
]);
export function requireReleaseLauncher(digest) {
  requireValid(typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest) && !privateLaunchers.has(digest));
}
const legacyPayload = [...Object.keys(requiredInputs), "AppxManifest.xml", "PinHiveConnect.exe",
  "observer.cjs", "website.cjs", "Assets/StoreLogo.png", "Assets/Square44x44Logo.png",
  "Assets/Square150x150Logo.png"].sort();

// The caller must authenticate the exact v26.15.0 checksum file independently
// before supplying its digest. Never obtain staging hashes from the MSIX.
export function reviewPayloadInputs(rows, sums, reviewedSumsSha256, layout = "legacy") {
  requireValid(["legacy", "connect41", "private49", "operational-v1"].includes(layout));
  const pins = layout === "operational-v1" ? operationalInputs : layout === "private49" ? currentInputs : requiredInputs;
  const payloadNames = layout === "legacy" ? legacyPayload : [...legacyPayload, "operations.cjs"].sort();
  requireValid(Buffer.isBuffer(sums) && sums.length > 0 && sums.length <= 65536 &&
    createHash("sha256").update(sums).digest("hex") === reviewedSumsSha256);
  const lines = sums.toString("latin1").split("\n");
  requireValid(lines.pop() === "" && lines.length <= 512);
  // gpgv's exact cleartext for the reviewed v26.15.0 document ends in
  // two LF bytes. Authenticate before consuming its single terminal blank.
  if (reviewedSumsSha256 === "3d6f22489e6bcd8d822bc957c6944136d0f345b7c22efa8c9f02757267360f0a")
    requireValid(lines.pop() === "");
  const names = new Set();
  let standalone, archive;
  for (const line of lines) {
    const match = /^([0-9a-f]{64})  ([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*)$/.exec(line);
    requireValid(match && !names.has(match[2].toLowerCase()) &&
      match[2].split("/").every(part => !part.endsWith(".")));
    names.add(match[2].toLowerCase());
    if (match[2] === "win-x64/node.exe") standalone = match[1];
    if (match[2] === "node-v26.15.0-win-x64.zip") archive = match[1];
  }
  // The installed runtime is the pinned ZIP member. The loose executable is a different artifact.
  requireValid(archive === "879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53" &&
    standalone === "833569f1bb586ea2e7547383f02b5f1fc3fb70fd9204399c40625603c3794588");
  requireValid(Array.isArray(rows) && rows.length === payloadNames.length);
  const inputs = new Map();
  for (const row of rows) {
    requireValid(Array.isArray(row) && row.length === 2);
    const [path, hash] = row;
    requireValid(payloadNames.includes(path) && !inputs.has(path) &&
      typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash) &&
      (!Object.hasOwn(pins, path) || pins[path] === hash));
    inputs.set(path, hash);
  }
  if (layout === "operational-v1") requireValid(!privateLaunchers.has(inputs.get("PinHiveConnect.exe")));
  const payload = createHash("sha256");
  for (const path of payloadNames) payload.update(inputs.get(path) + "  " + path + "\n");
  const report = Object.freeze({ state: "staging-comparison-only", files: inputs.size, layout,
    payloadSha256: payload.digest("hex"), manifestSha256: inputs.get("AppxManifest.xml"),
    projectLicenseSha256: inputs.get("notices/PinHive-LICENSE.txt"), reviewedSumsSha256,
    upstreamSignatureChecked: false, installAuthorized: false });
  stagingReports.set(report, inputs);
  return report;
}
// Compare two separately captured input inventories and normalized unsigned
// outputs. The host must establish build independence and inspect each MSIX.
export function compareUnsignedBuilds(first, second) {
  requireValid(first.staging !== second.staging && stagingReports.has(first.staging) &&
    stagingReports.has(second.staging) && first.staging.layout === second.staging.layout &&
    first.staging.payloadSha256 === second.staging.payloadSha256 &&
    first.staging.reviewedSumsSha256 === second.staging.reviewedSumsSha256);
  const left = first.bytes, right = second.bytes;
  requireValid(Buffer.isBuffer(left) && Buffer.isBuffer(right) && left.length > 0 &&
    left.length <= maximum && left.length === right.length &&
    (left.buffer !== right.buffer || left.byteOffset + left.length <= right.byteOffset ||
      right.byteOffset + right.length <= left.byteOffset) && left.equals(right));
  return Object.freeze({ state: "matching-unsigned-bytes-only", bytes: left.length,
    sha256: createHash("sha256").update(left).digest("hex"), payloadSha256: first.staging.payloadSha256,
    installAuthorized: false, signingAuthorized: false, independentBuildsVerified: false });
}
/* END: Independent staging inventory */

function versionNumber(text) {
  requireValid(typeof text === "string" && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){3}$/.test(text));
  return text.split(".").reduce((total, part) => {
    requireValid(+part <= 65535);
    return total * 65536n + BigInt(part);
  }, 0n);
}

// Neither private .49 folder is a signed release. Reject them before reading
// package bytes, even if someone signs a record with an old update floor.
const privateVersions = new Set(["0.9.37.49", "0.9.38.49"]);

function checkPublisher(identity, publisher) {
  requireValid(typeof identity === "string" && /^[A-Za-z0-9.-]{3,50}$/.test(identity) && !/lab/i.test(identity) &&
    typeof publisher === "string" && /^CN=[^\r\n]+$/.test(publisher) && publisher.length <= 8192 &&
    !/placeholder|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufffe\uffff]/i.test(publisher) &&
    Buffer.from(publisher).toString() === publisher);
}

// In-memory input for the future signed x64 package. This does not write an
// installer, register a handler or grant Windows trust. Review the exact XML.
export function operationalManifest({identity, publisher, operationalVersion:version}) {
  checkPublisher(identity, publisher);
  requireValid(versionNumber(version) > versionNumber("0.9.38.49"));
  const escaped = publisher.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return Buffer.from(`<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
 xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
 xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
 IgnorableNamespaces="uap rescap">
 <Identity Name="${identity}" Publisher="${escaped}" Version="${version}" ProcessorArchitecture="x64" />
 <Properties>
  <DisplayName>PinHive Connect</DisplayName>
  <PublisherDisplayName>${escaped}</PublisherDisplayName>
  <Logo>Assets\\StoreLogo.png</Logo>
 </Properties>
 <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.22631.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
 <Resources><Resource Language="en-US" /></Resources>
 <Applications>
  <Application Id="Connect" Executable="PinHiveConnect.exe" EntryPoint="Windows.FullTrustApplication">
   <uap:VisualElements DisplayName="PinHive Connect" Description="Connect to your local IPFS node. Install IPFS Desktop separately."
    BackgroundColor="#112023" Square150x150Logo="Assets\\Square150x150Logo.png" Square44x44Logo="Assets\\Square44x44Logo.png" />
  </Application>
 </Applications>
 <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>`);
}

function checkOperationalInputs(staging, policy) {
  requireValid(stagingReports.has(staging) && staging.layout === "operational-v1" && staging.files === 13 &&
    staging.reviewedSumsSha256 === policy.reviewedSumsSha256 &&
    createHash("sha256").update(operationalManifest(policy)).digest("hex") === staging.manifestSha256 &&
    ["manifestSha256", "payloadSha256", "projectLicenseSha256"].every(k => staging[k] === policy[k]));
}

// Bind the real manifest and four application pins before packaging. The
// operator independently approves these inputs and supplies the runtime path.
// No target path, execution switch or signing permission comes from metadata.
export function signingInputPins(staging, policy) {
  checkOperationalInputs(staging, policy);
  const inputs = stagingReports.get(staging);
  return Object.freeze({ Identity:policy.identity, Publisher:policy.publisher, Version:policy.operationalVersion,
    ManifestSha256:staging.manifestSha256, PayloadSha256:staging.payloadSha256,
    CandidateLauncherSha256:inputs.get("PinHiveConnect.exe"), CandidateObserverSha256:inputs.get("observer.cjs"),
    CandidateWebsiteSha256:inputs.get("website.cjs"), CandidateOperationsSha256:inputs.get("operations.cjs") });
}

// Trust and the last accepted floor must come from independent protected state.
// Metadata acceptance is separate from OS package signature and identity checks.
export async function verifyReleaseRecord({ record, signature, publicKey, trust, floor, now, source, clock = Date.now, signal }) {
  signal?.throwIfAborted();
  const started = clock();
  requireValid(Buffer.isBuffer(record) && record.length > 0 && record.length <= 4096 &&
    Buffer.isBuffer(signature) && signature.length === 64 && publicKey?.type === "public" &&
    publicKey.asymmetricKeyType === "ed25519");
  // Pin and verify the very same public bytes. Never let a caller control
  // separate key representations for the fingerprint and the signature.
  const der = Buffer.from(publicKey.export({ type: "spki", format: "der" }));
  const anchor = createPublicKey({ key: der, type: "spki", format: "der" });
  const fingerprint = createHash("sha256").update(der).digest("hex");
  requireValid(anchor.asymmetricKeyType === "ed25519" && anchor.export({ type:"spki", format:"der" }).equals(der) &&
    trust.root === fingerprint && verify(null, record, anchor, signature));
  const proof = Object.freeze({ spki:der.toString("base64"), record:record.toString("base64"),
    signature:signature.toString("base64"), recordSha256:createHash("sha256").update(record).digest("hex") });
  const data = validateRecord(record, trust, floor, now);
  const repository = trust.repository;
  return verifyPackageBytes({ data, trust, floor, source, clock, signal, started, now,
    fingerprint, repository, proof });
}
function advances(record, floor) {
  return versionNumber(record.version) > versionNumber(floor.version) ||
    (record.version === floor.version && floor.sequence > 0 && record.sha256 === floor.sha256);
}
function validateRecord(record, trust, floor, now) {
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(record));
  requireValid(data && Object.keys(data).length === fields.length &&
    fields.every(key => Object.hasOwn(data, key)) && Buffer.from(JSON.stringify(data, fields)).equals(record));
  checkPublisher(trust.identity, trust.publisher);
  requireValid(data.product === "PinHive Connect" && data.channel === "stable" && data.architecture === "x64" &&
    data.identity === trust.identity && data.publisher === trust.publisher);
  requireValid([data.sequence, data.issued, data.expires, data.bytes, floor.sequence, now].every(Number.isSafeInteger) &&
    floor.sequence >= 0 && data.sequence > floor.sequence && !privateVersions.has(data.version) &&
    advances(data, floor) &&
    data.issued > 0 && data.issued <= now && now < data.expires && data.expires - data.issued <= 180 * 86400000);
  requireValid(data.bytes > 0 && data.bytes <= maximum && typeof data.sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(data.sha256) && trust.withdrawn instanceof Set && !trust.withdrawn.has(data.sha256));
  requireValid(typeof trust.repository === "string" && /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(trust.repository) &&
    !trust.repository.includes("\n"));
  const asset = "PinHive-Connect-" + data.version + "-win-x64.msix";
  const repository = trust.repository;
  requireValid(data.url === "https://github.com/" + repository + "/releases/download/connect-v" + data.version + "/" + asset);
  if (data.mirror !== null) {
    requireValid(typeof data.mirror === "string" && data.mirror.length <= 100);
    const cid = CID.parse(data.mirror);
    requireValid(cid.version === 1 && cid.code === 0x70 && cid.multihash.code === 0x12 &&
      cid.multihash.size === 32 && cid.toString() === data.mirror);
  }
  return data;
}

async function verifyPackageBytes({ data, trust, floor, source, clock, signal, started, now,
  fingerprint, repository, proof }) {
  // Stop consuming a stream as soon as an expiry or withdrawal is observed.
  // The caller must also pass the signal to the underlying byte source.
  // This candidate is reviewed for exactly one installed state. On any
  // transition, restart from trusted local state before considering it again.
  const baseSequence = floor.sequence, baseVersion = floor.version;
  let previous = 0;
  function checkTransfer() {
    signal?.throwIfAborted();
    const elapsed = clock() - started;
    requireValid(Number.isSafeInteger(elapsed) && elapsed >= previous && now + elapsed < data.expires &&
      floor.sequence === baseSequence && floor.version === baseVersion &&
      trust.root === fingerprint && trust.repository === repository && trust.identity === data.identity &&
      trust.publisher === data.publisher && trust.withdrawn instanceof Set && !trust.withdrawn.has(data.sha256));
    previous = elapsed;
  }
  const hash = createHash("sha256");
  let received = 0;
  for await (const chunk of releaseChunks(source, signal, data.expires - now)) {
    checkTransfer();
    requireValid(chunk instanceof Uint8Array && chunk.length > 0 && chunk.length <= data.bytes - received);
    received += chunk.length;
    hash.update(chunk);
  }
  checkTransfer();
  requireValid(Number.isSafeInteger(floor.sequence) && floor.sequence >= 0 && data.sequence > floor.sequence &&
    advances(data, floor) &&
    received === data.bytes && hash.digest("hex") === data.sha256);
  const report = Object.freeze({ identity: data.identity, publisher: data.publisher, architecture: data.architecture,
    version: data.version, sequence: data.sequence, sha256: data.sha256, bytes: data.bytes, expires: data.expires,
    checkedAt: now + previous, root: fingerprint, repository, baseSequence, baseVersion,
    state: "metadata-and-bytes-only", requiresWindowsVerification: true });
  verifiedReports.add(report);
  publicProofs.set(report, proof);
  reviewedChannels.set(report, Object.freeze({ github: data.url, mirror: data.mirror,
    metadata: "https://pinhive.xyz/downloads/connect-v" + data.version + "/" + proof.recordSha256 + ".json" }));
  return report;
}
// Compare evidence from trusted invocations in one review. Serialized reports
// alone cannot establish signature validity or authorize installation.
const identityFields = ["identity", "publisher", "architecture", "version", "sha256", "bytes", "expires"];
const pinFields = ["signerSha256", "manifestSha256", "payloadSha256", "projectLicenseSha256"];
function evidenceValues(data, keys) {
  requireValid(data && Object.getPrototypeOf(data) === Object.prototype);
  const values = {};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(data, key);
    requireValid(field?.enumerable && Object.hasOwn(field, "value"));
    values[key] = field.value;
  }
  return Object.freeze(values);
}
function checkPolicy(record, staging, policy, floor, now) {
  // Require independent staging evidence from the same review process. A
  // matching downloaded report cannot stand in for the checked input list.
  requireValid(stagingReports.has(staging) && staging.reviewedSumsSha256 === policy.reviewedSumsSha256);
  const version = versionNumber(record.version);
  if (version > versionNumber("0.9.38.49")) {
    checkOperationalInputs(staging, policy);
    requireValid(policy.operationalVersion === record.version && policy.packageSha256 === record.sha256);
  } else {
    requireValid(version < versionNumber("0.9.37.49") &&
      staging.layout === (version >= versionNumber("0.9.37.41") ? "connect41" : "legacy"));
  }
  for (const key of ["manifestSha256", "payloadSha256", "projectLicenseSha256"])
    requireValid(staging[key] === policy[key]);
  requireValid(verifiedReports.has(record) && record.state === "metadata-and-bytes-only" && record.requiresWindowsVerification === true &&
    record.architecture === "x64" && record.identity === policy.identity && record.publisher === policy.publisher);
  for (const key of pinFields) {
    requireValid(typeof policy[key] === "string" && /^[0-9a-f]{64}$/.test(policy[key]));
  }
  requireValid(policy.root === record.root && policy.repository === record.repository &&
    Number.isSafeInteger(now) && now >= record.checkedAt && now < record.expires &&
    policy.withdrawn instanceof Set && !policy.withdrawn.has(record.sha256) &&
    floor.sequence === record.baseSequence && floor.version === record.baseVersion &&
    Number.isSafeInteger(floor.sequence) && floor.sequence >= 0 && record.sequence > floor.sequence &&
    advances(record, floor));
}

function matchInspection(record, inspection, policy, floor, now, staging) {
  checkPolicy(record, staging, policy, floor, now);
  requireValid(inspection.stage === "signature-manifest-payload-only" && inspection.installAuthorized === false);
  for (const key of identityFields) requireValid(record[key] === inspection[key]);
  for (const key of pinFields) requireValid(inspection[key] === policy[key]);
}

export function compareInspection(record, inspection, policy, floor, now, staging) {
  const captured = evidenceValues(inspection, [...identityFields, ...pinFields, "stage", "installAuthorized"]);
  matchInspection(record, captured, policy, floor, now, staging);
  const review = Object.freeze({ state: "consistent-rehearsal-only", installAuthorized: false });
  inspectionReviews.set(review, { record, captured, staging, now });
  return review;
}

/* START: Offline distribution channel reconciliation */
// The website carries just the verified, detached public proof. Its key is
// never a trust anchor. Only the separately reviewed site supplies the pins.
export function prepareWebsiteMetadata(review, policy, floor, now) {
  const before = inspectionReviews.get(review);
  requireValid(before && now >= before.now && before.staging.layout === "operational-v1");
  const { record, captured, staging } = before;
  matchInspection(record, captured, policy, floor, now, staging);
  const proof = publicProofs.get(record);
  const bytes = Buffer.from(JSON.stringify(proof) + "\n");
  requireValid(bytes.length <= 6144);
  const pins = Object.freeze({ version: record.version, sequence: record.sequence,
    identity: record.identity, publisher: record.publisher, root: record.root,
    recordSha256: proof.recordSha256, metadataSha256: createHash("sha256").update(bytes).digest("hex") });
  before.now = now;
  return Object.freeze({ location: reviewedChannels.get(record).metadata, bytes, pins });
}

// The caller supplies independently captured final bytes. No URL is fetched,
// no metadata is written and this cannot enable the download controls.
export function compareDownloadChannels(review, copies, policy, floor, now) {
  const before = inspectionReviews.get(review);
  requireValid(before && now >= before.now);
  const { record, captured, staging } = before;
  matchInspection(record, captured, policy, floor, now, staging);
  const channels = reviewedChannels.get(record);
  const website = prepareWebsiteMetadata(review, policy, floor, now);
  const expected = [channels.metadata, channels.github];
  if (channels.mirror) expected.push("ipfs://" + channels.mirror);
  requireValid(Array.isArray(copies) && copies.length === expected.length);
  const seen = new Set(), ranges = [];
  for (const copy of copies) {
    const { location, bytes } = evidenceValues(copy, ["location", "bytes"]);
    requireValid(expected.includes(location) && !seen.has(location) && Buffer.isBuffer(bytes) &&
      bytes.buffer instanceof ArrayBuffer);
    for (const prior of ranges) requireValid(prior.buffer !== bytes.buffer ||
      prior.byteOffset + prior.length <= bytes.byteOffset || bytes.byteOffset + bytes.length <= prior.byteOffset);
    if (location === channels.metadata) requireValid(website.bytes.equals(bytes));
    else requireValid(bytes.length === record.bytes && createHash("sha256").update(bytes).digest("hex") === record.sha256);
    seen.add(location);
    ranges.push(bytes);
  }
  matchInspection(record, captured, policy, floor, now, staging);
  // Preserve the latest observed time across repeat channel and installation checks.
  before.now = now;
  return Object.freeze({ ...channels, pins:website.pins, version: record.version, sha256: record.sha256, bytes: record.bytes,
    architecture: record.architecture, publisher: record.publisher, identity: record.identity,
    expires: record.expires, sequence: record.sequence,
    state: "channel-bytes-only", installAuthorized: false, distributionAuthorized: false });
}
/* END: Offline distribution channel reconciliation */

/* START: Wallet-independent file verification and local Downloads rehearsal */
// For a manually saved versioned asset. The public key, trust policy and
// update floor MUST be supplied independently of the download. Never launch it.
async function readInstaller(path, consume) {
  const stat = await lstat(path, { bigint: true });
  requireValid(stat.isFile() && stat.nlink === 1n && stat.size > 0n && stat.size <= BigInt(maximum));
  const file = await open(path, "r");
  const same = other => other.isFile() && other.nlink === 1n &&
    ["dev","ino","size","ctimeNs","mtimeNs"].every(k => other[k] === stat[k]);
  try {
    requireValid(same(await file.stat({ bigint: true })));
    async function* chunks() {
      const buffer = Buffer.alloc(65536);
      for (;;) {
        const { bytesRead } = await file.read(buffer);
        if (!bytesRead) return;
        yield buffer.subarray(0, bytesRead);
      }
    }
    const result = await consume(chunks(), Number(stat.size));
    requireValid(same(await file.stat({ bigint: true })) && same(await lstat(path, { bigint: true })));
    return result;
  } finally { await file.close(); }
}

// Capture the actual folders, never a list taken from the package itself.
// The caller must still establish independent builds and approve the inventory.
// Match the authenticated .49 report format so retained evidence is comparable.
const appPaths = ["PinHiveConnect.exe", "observer.cjs", "website.cjs", "operations.cjs",
  "runtime/node.exe", "notices/Node-LICENSE.txt", "notices/Vendor-LICENSES.txt",
  "notices/PinHive-LICENSE.txt", "notices/ATTRIBUTION.txt"];
async function plainFolder(folder) {
  requireValid(isAbsolute(folder) && resolve(folder) === folder);
  for (let path = folder; ; path = dirname(path)) {
    requireValid((await lstat(path)).isDirectory());
    if (dirname(path) === path) break;
  }
  return realpath(folder);
}

async function inventoryFolder(folder, paths) {
  const names = (await readdir(folder)).sort();
  const expected = [...new Set(paths.map(p => p.split("/")[0]))].sort();
  requireValid(names.length === expected.length && names.every((n,i) => n === expected[i]));
  for (const name of names) {
    const children = paths.filter(p => p.startsWith(name + "/")).map(p => p.slice(name.length+1));
    if (children.length) {
      const dir = join(folder,name);
      requireValid((await lstat(dir)).isDirectory());
      await inventoryFolder(dir,children);
    }
  }
}

async function measure(path, budget, other) {
  return readInstaller(path, async (chunks, bytes) => {
    requireValid(bytes <= budget);
    async function consume(peer, length) {
      requireValid(bytes === length);
      const hash = createHash("sha256");
      let size = 0;
      for await (const chunk of chunks) {
        size += chunk.length;
        requireValid(size <= bytes);
        if (peer) {
          const next = await peer.next();
          requireValid(!next.done && chunk.equals(next.value));
        }
        hash.update(chunk);
      }
      requireValid(size === bytes && (!peer || (await peer.next()).done));
      return {bytes,sha256:hash.digest("hex")};
    }
    return other ? readInstaller(other, consume) : consume(null, bytes);
  });
}

export async function compareApplicationFolders(a,b) {
  const left = await plainFolder(a), right = await plainFolder(b);
  requireValid(left.toLowerCase() !== right.toLowerCase());
  const inspect = async () => {
    for (const folder of [left,right]) await inventoryFolder(folder,appPaths);
  };
  await inspect();
  const rows = [];
  const digest = createHash("sha256");
  let bytes = 0;
  for (const path of appPaths) {
    const item = await measure(join(left,path),maximum-bytes,join(right,path));
    if (Object.hasOwn(currentInputs,path)) requireValid(currentInputs[path] === item.sha256);
    rows.push(Object.freeze([path,item.sha256]));
    digest.update(item.sha256.toUpperCase() + " " + item.bytes + " " + path + "\n");
    bytes += item.bytes;
  }
  await inspect();
  return Object.freeze({rows:Object.freeze(rows),bytes,inventorySha256:digest.digest("hex"),
    independentBuildsVerified:false,signingAuthorized:false,installAuthorized:false});
}

export async function reviewSigningFolders({a,b,assets,sums,approvedInventorySha256,policy}) {
  const application = await compareApplicationFolders(a,b);
  requireValid(application.inventorySha256 === approvedInventorySha256 &&
    !privateLaunchers.has(application.rows.find(([name]) => name === "PinHiveConnect.exe")[1]) &&
    policy.reviewedSumsSha256 === "3d6f22489e6bcd8d822bc957c6944136d0f345b7c22efa8c9f02757267360f0a");
  const manifest = operationalManifest(policy);
  const rows = [...application.rows, ["AppxManifest.xml",createHash("sha256").update(manifest).digest("hex")]];
  const art = await plainFolder(assets);
  const paths = Object.keys(operationalInputs).filter(name => name.startsWith("Assets/"));
  await inventoryFolder(art,paths.map(name => name.slice(7)));
  let remaining = maximum - application.bytes - manifest.length;
  for (const name of paths) {
    const image = await measure(join(art,basename(name)),remaining);
    rows.push([name,image.sha256]);
    remaining -= image.bytes;
  }
  const staging = reviewPayloadInputs(rows,sums,policy.reviewedSumsSha256,"operational-v1");
  // Review and pin this payload independently before calling signingInputPins.
  return Object.freeze({application,staging,signingAuthorized:false,installAuthorized:false});
}

export async function verifyInstallerFile(path, options) {
  const result = await readInstaller(path, source => verifyReleaseRecord({ ...options, source }));
  requireValid(basename(path) === reviewedChannels.get(result).github.split("/").at(-1));
  return result;
}

// Consume a captured Pages response and a separately saved GitHub asset.
// Never import a verification key, policy, time or update floor from the site.
export async function verifyWebsiteInstaller(path, response, options) {
  const { location, bytes } = evidenceValues(response, ["location", "bytes"]);
  const { pins, trust, publicKey } = options;
  requireValid(Buffer.isBuffer(bytes) && bytes.buffer instanceof ArrayBuffer && bytes.length <= 6144 &&
    trust.repository === "GeoffStengel/pin_hive" && trust.root === pins.root &&
    trust.identity === pins.identity && trust.publisher === pins.publisher &&
    versionNumber(pins.version) > versionNumber("0.9.38.49") &&
    createHash("sha256").update(bytes).digest("hex") === pins.metadataSha256 &&
    location === "https://pinhive.xyz/downloads/connect-v" + pins.version + "/" + pins.recordSha256 + ".json");
  const packet = Buffer.from(bytes);
  const proof = JSON.parse(packet.toString("utf8"));
  requireValid(typeof proof?.record === "string" && proof.record.length <= 5464 &&
    typeof proof.signature === "string" && proof.signature.length === 88 &&
    typeof proof.spki === "string" && proof.spki.length === 60);
  const record = Buffer.from(proof.record, "base64"), signature = Buffer.from(proof.signature, "base64");
  requireValid(proof.recordSha256 === pins.recordSha256 &&
    createHash("sha256").update(record).digest("hex") === pins.recordSha256 &&
    publicKey.export({type:"spki", format:"der"}).toString("base64") === proof.spki);
  const verified = await verifyInstallerFile(path, { ...options, record, signature });
  requireValid(verified.version === pins.version && verified.sequence === pins.sequence &&
    reviewedChannels.get(verified).metadata === location &&
    packet.equals(Buffer.from(JSON.stringify(publicProofs.get(verified)) + "\n")));
  return verified;
}

export function verifyPinHiveDownload(path, response, { pins, trust, floor, signal }) {
  requireValid(pins.root === releaseRoot && trust.root === releaseRoot);
  return verifyWebsiteInstaller(path, response, { pins, trust, floor, signal,
    publicKey:releasePublicKey(), now:Date.now() });
}

// The package hash is an independent measurement of the final timestamped MSIX.
// Prepare exact bytes for the offline signer. Never load a private key here.
export async function prepareReleaseRecord(path, { policy, staging, floor, sequence, issued, expires,
  mirror = null, now = Date.now() }) {
  const { identity, publisher, operationalVersion: version, repository, packageSha256 } = policy;
  const name = "PinHive-Connect-" + version + "-win-x64.msix";
  checkOperationalInputs(staging, policy);
  requireValid(repository === "GeoffStengel/pin_hive" && basename(path) === name &&
    ["root", "signerSha256", "packageSha256"].every(k => typeof policy[k] === "string" &&
      /^[a-f0-9]{64}$/.test(policy[k])));
  const bytes = await readInstaller(path, async (chunks, size) => {
    const hash = createHash("sha256");
    let count = 0;
    for await (const chunk of chunks) {
      count += chunk.length;
      requireValid(count <= size);
      hash.update(chunk);
    }
    requireValid(count === size && hash.digest("hex") === packageSha256);
    return size;
  });
  const url = "https://github.com/" + repository + "/releases/download/connect-v" + version + "/" + name;
  const record = Buffer.from(JSON.stringify({ product: "PinHive Connect", channel: "stable", architecture: "x64",
    identity, publisher, version, sequence, issued, expires, bytes, sha256: packageSha256, url, mirror }, fields));
  requireValid(record.length <= 4096);
  validateRecord(record, policy, floor, now);
  return record;
}

// Return named parameters for the trusted local PowerShell inspector. No shell
// command, process, signing, installation or release authority is provided.
export function signedInspectionInputs(record, staging, policy, floor, now) {
  requireValid(verifiedReports.has(record) && stagingReports.has(staging) &&
    staging.layout === "operational-v1" && record.repository === "GeoffStengel/pin_hive");
  const params = { PackageBytes: record.bytes, PackageSha256: record.sha256, RecordExpiresMs: record.expires,
    Identity: record.identity, Publisher: record.publisher, Version: record.version };
  for (const key of pinFields) params[key[0].toUpperCase() + key.slice(1)] = policy[key];
  checkPolicy(record, staging, policy, floor, now);
  return Object.freeze(params);
}

// Return only an offline review copy of the existing panel. No public
// builder imports this function. A listing or a saved report is insufficient.
export function reviewDownloadPanel(html, review, copies, policy, floor, now) {
  const item = compareDownloadChannels(review, copies, policy, floor, now);
  const before = inspectionReviews.get(review);
  requireValid(typeof html === "string" && before.staging.layout === "operational-v1" &&
    before.record.repository === "GeoffStengel/pin_hive");
  const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  const match = html.match(/<section class="download-entry" aria-labelledby="connect-download-name">[\s\S]*?<\/section>/g);
  requireValid(match?.length === 1 && html.split('id="download-connect"').length === 2);
  const section = match[0];
  const start = section.indexOf("<p>Windows 11 x64");
  const end = section.indexOf('<details class="help-topic">');
  requireValid(start > 0 && end > start && /<button [^>]*id="download-connect"[^>]* disabled>/.test(section.slice(start, end)));
  const wrapHash = hash => hash.match(/.{8}/g).join("<wbr>");
  const details = [
    '<p><strong>Offline download review only. Do not install.</strong></p>',
    '<p>Windows 11 x64 · PinHive Connect ' + item.version + ' · ' + item.bytes + ' bytes</p>',
    '<p id="connect-availability">Expected Windows publisher · ' + escape(item.publisher) + '</p>',
    '<p>Installer SHA-256 <code>' + wrapHash(item.sha256) + '</code></p>',
    '<p>Release key SHA-256 <code>' + wrapHash(before.record.root) + '</code></p>',
    '<p>Compare the signed release record with an independently trusted key. No wallet is needed.</p>',
    '<a class="guide-link" href="' + item.github.split("/download/")[0] + '/tag/connect-v' + item.version +
      '" rel="noopener noreferrer" referrerpolicy="no-referrer">Release notes for ' + item.version + '</a>',
    '<p>Check the saved file here, then compare the publisher shown by Windows before installing. Stop on a mismatch or warning.</p>',
    '<label>Check a saved installer locally <input id="installer-file" type="file" accept=".msix"></label>',
    '<p role="status" id="installer-check">No file checked. Nothing is uploaded.</p>',
    '<a class="button button-outline" id="download-connect" aria-describedby="connect-availability" ' +
      'rel="noopener noreferrer" referrerpolicy="no-referrer" aria-disabled="true">Review Windows download</a>'
  ].join("\n");
  const panel = section.slice(0, start) + details + "\n" + section.slice(end);
  return Object.freeze({ panel, url: item.github, bytes: item.bytes, sha256: item.sha256,
    pins: item.pins, metadata: item.metadata,
    state: "offline-review-only", installAuthorized: false, publicationApproved: false });
}

// Browser-only, for the independently pinned release under review. Pass pins
// from the reviewed website, never from the downloaded metadata. Fetch only
// the pinned release API or same-origin record. Never run a package here.
export async function bindInstallerCheck({ version, sequence, identity, publisher, root, recordSha256, metadataSha256,
  format="msix", inventorySha256, archiveSha256, archiveBytes, releaseApi=false }) {
  const portable = format === "portable-zip-v1";
  const filename = "PinHive-Connect-" + version + (portable ? "-portable-win-x64.zip" : "-win-x64.msix");
  const input = document.getElementById("installer-file");
  const output = document.getElementById("installer-check");
  const link = document.getElementById("download-connect");
  const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    n => n.toString(16).padStart(2, "0")).join("");
  let generation = 0, expiry, data;
  const started = Date.now(), monotonic = performance.now();
  const trustedPage = () => self === top && isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    !navigator.serviceWorker?.controller && !document.documentElement.hasAttribute("data-release-paused") &&
    link.isConnected && input.isConnected && output.isConnected;
  const fresh = () => data && trustedPage() && started >= data.issued && Date.now() >= started && Date.now() < data.expires &&
    performance.now() - monotonic < data.expires - started;
  function clear() {
    ++generation;
    data = null;
    clearTimeout(expiry);
    link.removeAttribute("href");
    link.setAttribute("aria-disabled", "true");
    input.disabled = true;
    input.value = "";
    output.textContent = portable ? "Unable to verify the portable release. Do not open it." :
      "Unable to confirm this release. Reload before trying again. Do not install.";
  }
  clear();
  window.addEventListener("pagehide", clear, { once: true });
  navigator.serviceWorker?.addEventListener("controllerchange", clear, { once: true });
  const initial = generation;
  try {
    if (!trustedPage() || (!portable && format !== "msix") ||
        !/^[0-9]{1,5}(?:\.[0-9]{1,5}){3}$/.test(version) ||
        ![root, recordSha256, metadataSha256].every(pin => typeof pin === "string" && /^[0-9a-f]{64}$/.test(pin))) throw Error();
    if (releaseApi && !portable) throw Error();
    const url = releaseApi ? "https://api.github.com/repos/GeoffStengel/pin_hive/releases/tags/connect-v" + version :
      "https://pinhive.xyz/downloads/connect-v" + version + "/" + recordSha256 + ".json";
    const response = await fetch(url, { mode:releaseApi?"cors":"same-origin", credentials:"omit", redirect:"error",
      cache:"no-store", referrerPolicy:"no-referrer", signal:AbortSignal.timeout(8000) });
    if (response.status !== 200 || response.redirected || response.url !== url ||
        !/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(response.headers.get("content-type") ?? "") ||
        response.headers.has("content-range") || response.headers.has("content-disposition")) {
      void response.body?.cancel().catch(() => {});
      throw Error();
    }
    const reader = response.body.getReader();
    const raw = new Uint8Array(releaseApi ? 131072 : 6144);
    let used = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (initial !== generation || !value.length || value.length > raw.length - used) throw Error();
        raw.set(value, used);
        used += value.length;
      }
    } finally { void reader.cancel().catch(() => {}); }
    let bytes = raw.subarray(0, used);
    let githubAsset;
    if (releaseApi) {
      const release = JSON.parse(new TextDecoder("utf8",{fatal:true}).decode(bytes));
      const lines = release.body.split(/\r?\n/).filter(line=>line.startsWith("PinHive-Connect-Proof: "));
      const assets = release.assets.filter(asset=>asset.name===filename);
      if (release.tag_name!=="connect-v"+version || release.draft!==false || release.prerelease!==false ||
        lines.length!==1 || assets.length!==1 || assets[0].state!=="uploaded") throw Error();
      githubAsset=assets[0];
      bytes=decode(lines[0].slice("PinHive-Connect-Proof: ".length));
      if(bytes.length>6144)throw Error();
    }
    const exact = await digest(bytes) === metadataSha256;
    if (!exact && !releaseApi) throw Error();
    const proof = JSON.parse(new TextDecoder("utf8", { fatal:true }).decode(bytes));
    if ((exact && proof.recordSha256 !== recordSha256) || proof.record.length > 5464 ||
        proof.signature.length !== 88 || proof.spki.length !== 60) throw Error();
    const der = decode(proof.spki), record = decode(proof.record);
    if (await digest(der) !== root || await digest(record) !== proof.recordSha256) throw Error();
    const key = await crypto.subtle.importKey("spki", der, "Ed25519", false, ["verify"]);
    if (!await crypto.subtle.verify("Ed25519", key, decode(proof.signature), record) || initial !== generation) throw Error();
    data = JSON.parse(new TextDecoder("utf8", {fatal:true}).decode(record));
    if (portable ? data.format !== format || data.inventorySha256 !== inventorySha256 ||
        data.sha256 !== archiveSha256 || !/^[a-f0-9]{64}$/.test(inventorySha256) ||
        data.identity !== "PinHive.Connect.Portable" || data.publisher !== "PinHive" :
        Object.hasOwn(data,"format")) throw Error();
    if (!fresh() || !Number.isSafeInteger(data.expires) || !Number.isSafeInteger(data.issued) ||
      data.product !== "PinHive Connect" || data.channel !== "stable" || data.architecture !== "x64" ||
      data.identity !== identity || data.publisher !== publisher || data.version !== version ||
      !Number.isSafeInteger(data.sequence) || data.sequence < 1 || (exact ? data.sequence !== sequence : data.sequence <= sequence) ||
      !Number.isSafeInteger(data.bytes) || data.bytes < 1 || data.bytes > 128 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(data.sha256) || data.expires - data.issued > 180 * 86400000 ||
      typeof data.version !== "string" || !/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){3}$/.test(data.version) ||
      data.version.split(".").some(part => +part > 65535) ||
      data.version.split(".").reduce((n, part) => n * 65536n + BigInt(part), 0n) <= (9n << 32n) + (38n << 16n) + 49n ||
      data.url !== "https://github.com/GeoffStengel/pin_hive/releases/download/connect-v" + data.version +
        "/" + filename) throw Error();
    if (releaseApi) {
      if (githubAsset.browser_download_url!==data.url || githubAsset.size!==data.bytes || data.bytes!==archiveBytes ||
          (githubAsset.digest!=null && githubAsset.digest!=="sha256:"+archiveSha256)) throw Error();
      // Only canonical publisher records can move the local high-water mark.
      const fields=["product","channel","architecture","format","identity","publisher","version","sequence","issued",
        "expires","bytes","sha256","inventorySha256","revoked","url"];
      if (JSON.stringify(data,fields)!==new TextDecoder().decode(record) ||
        (Object.hasOwn(data,"revoked") && data.revoked!==true) ||
        JSON.stringify({spki:proof.spki,record:proof.record,signature:proof.signature,recordSha256:proof.recordSha256})+"\n"!==
          new TextDecoder().decode(bytes)) throw Error();
      const slot="pinhive.connect.stable";
      const previous=JSON.parse(localStorage.getItem(slot) || "null");
      const ordinal=v=>v.split(".").reduce((n,part)=>n*65536n+BigInt(part),0n);
      if (previous && (ordinal(previous.version)>ordinal(version) || previous.sequence>data.sequence ||
          (previous.sequence===data.sequence && previous.id!==proof.recordSha256) ||
          (previous.version===version && (previous.hash!==archiveSha256 || previous.revoked)))) throw Error();
      const saved=JSON.stringify({version,sequence:data.sequence,hash:archiveSha256,id:proof.recordSha256,revoked:!!data.revoked});
      localStorage.setItem(slot,saved);
      window.addEventListener("storage",event=>{if ((!event.key || event.key===slot) && event.newValue!==saved) clear();});
      if (localStorage.getItem(slot)!==saved || data.revoked) throw Error();
    }
    if(data.revoked || !fresh())throw Error();
    link.href = data.url;
    link.removeAttribute("aria-disabled");
    input.disabled = false;
    output.textContent = "No file checked. Nothing is uploaded.";
    function scheduleExpiry() {
      if(!fresh()) return clear();
      expiry=setTimeout(scheduleExpiry,Math.max(1,Math.min(86400000,data.expires-Date.now())));
    }
    scheduleExpiry();
  } catch { clear(); return; }
  const guard = event => {
    if (!fresh() || link.href !== data.url) { event.preventDefault(); clear(); }
  };
  for (const event of ["click", "auxclick", "contextmenu"]) link.addEventListener(event, guard);
  document.addEventListener("visibilitychange", () => { if (!fresh()) clear(); });
  input.addEventListener("change", async () => {
    const current = ++generation;
    output.textContent = "Checking file locally…";
    const file = input.files?.[0];
    try {
      if (!file || file.size < 1 || file.size > 128 * 1024 * 1024 ||
        !fresh() || file.name !== filename ||
        file.size !== data.bytes || current !== generation) throw Error();
      const expected = data.sha256;
      if (await digest(await file.arrayBuffer()) !== expected || !fresh() || link.href !== data.url) throw Error();
      if (generation === current) {
        output.textContent = portable ?
          "PinHive signature and ZIP match version " + data.version + ". Extract all files. Windows may show Unknown publisher. Stop on a detection or block." :
          "Publisher signature and file bytes match version " + data.version +
          ". Check the Windows signature separately.";
      }
    } catch {
      if (generation === current) output.textContent = portable ? "ZIP verification failed. Do not open it." :
        "Unable to verify this file. Do not install it.";
    }
  });
}

// Produce the three reviewed source inputs for a direct release. No executable,
// package host, deployment selector or signer is part of the browser bundle.
export function prepareDownloadIntegration(options) {
  releasePublicKey();
  requireValid(options.policy.root === releaseRoot);
  return previewDownloadIntegration(options);
}

// Kept separate so ephemeral keys can exercise the same browser code
// without ever being accepted as PinHive's release identity.
export function previewDownloadIntegration({html, entry, review, copies, policy, floor, now}) {
  const item = reviewDownloadPanel(html, review, copies, policy, floor, now);
  const proof = prepareWebsiteMetadata(review, policy, floor, now);
  const marker = '  initialized = true;\n  document.body.inert = false;';
  requireValid(typeof entry === "string" && entry.split(marker).length === 2 &&
    !entry.includes("bindInstallerCheck") && !html.includes('id="installer-file"'));
  const section = /<section class="download-entry" aria-labelledby="connect-download-name">[\s\S]*?<\/section>/;
  const panel = item.panel
    .replace("Offline download review only. Do not install.", "Verify your download before installing.")
    .replace("Review Windows download", "Download for Windows")
    .replace("When Connect is available, check the supported IPFS Desktop version here before installing.",
      "Use IPFS Desktop 0.50.1 with Kubo 0.43.1 on Windows 11 x64.")
    .replace('id="installer-file" type="file"', 'id="installer-file" disabled type="file"');
  requireValid(panel.includes("Download for Windows") && !panel.includes("Offline download review") &&
    !panel.includes("Unavailable") && !panel.includes('href="' + item.url + '"'));
  const call = "  void bindInstallerCheck(" + JSON.stringify(proof.pins) + ");";
  const code = bindInstallerCheck.toString().replaceAll("\r\n","\n");
  // Insert with callbacks. A publisher name can contain replacement tokens.
  return Object.freeze({ html: html.replace(section, () => panel),
    entry: entry.replace(marker, () => marker + "\n" + call) + "\n" + code + "\n",
    metadataPath: new URL(proof.location).pathname.slice(1), metadata:proof.bytes,
    github:item.url, installerSha256:item.sha256, expires:inspectionReviews.get(review).record.expires,
    publicationApproved:false, installAuthorized:false });
}
/* END: Wallet-independent file verification and local Downloads rehearsal */

// Read-only reconciliation. Consume this exact in-process review even on
// failure. The host supplies independently measured installed files and the
// protected pre-update floor. No persisted state or trust anchor is updated.
export function compareInstalledState(review, measured, policy, floor, now) {
  const before = inspectionReviews.get(review);
  requireValid(before && inspectionReviews.delete(review) && now >= before.now);
  const { record, captured, staging } = before;
  matchInspection(record, captured, policy, floor, now, staging);
  const keys = ["identity", "publisher", "architecture", "version", ...pinFields];
  const actual = evidenceValues(measured, [...keys, "packageSha256", "trustVerified", "consentReset"]);
  requireValid(actual.trustVerified === true && actual.consentReset === true &&
    actual.packageSha256 === record.sha256 && keys.every(key => actual[key] === captured[key]));
  return Object.freeze({ state: "installed-evidence-only",
    proposedFloor: Object.freeze({ version: record.version, sequence: record.sequence, sha256:record.sha256 }),
    installAuthorized: false, commitAuthorized: false, writeAuthorized: false });
}
/* END: Offline release metadata */
