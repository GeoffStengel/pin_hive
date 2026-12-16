import { createHash, verify } from "node:crypto";
import { CID } from "multiformats/cid";

/* START: Offline release metadata rehearsal. No embedded issuer, network or installation. */
const fields = ["product", "channel", "architecture", "identity", "publisher", "version", "sequence",
  "issued", "expires", "bytes", "sha256", "url", "mirror"];
const maximum = 128 * 1024 * 1024;
// A serialized summary must never substitute for verification of the signed
// record and exact package bytes in this review process.
const verifiedReports = new WeakSet();
const reviewedChannels = new WeakMap();
const stagingReports = new WeakSet();
const inspectionReviews = new WeakMap();

// A source may stall before delivering its next chunk. Bound the wait
// independently of chunk arrival and request closure without waiting for
// an uncooperative iterator. The transport still needs its own abort wiring.
async function* releaseChunks(source, signal, remaining) {
  const iterator = source[Symbol.asyncIterator]?.() ?? source[Symbol.iterator]();
  let finished = false, rejectRead;
  const stop = () => rejectRead?.(Error("Release transfer stopped"));
  const timer = setTimeout(stop, remaining);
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
// Keep unsigned .49 review independent of historical and signed staging.
// A future notice decision applies only to this profile. Never accept either digest interchangeably.
const private49Inputs = Object.freeze({ ...requiredInputs,
  "notices/Vendor-LICENSES.txt": "6d24eeb4feec1d676bc65bb8ec1acb7368ee5b8dd9db516f592b36df90b72a1d"
});
const legacyPayload = [...Object.keys(requiredInputs), "AppxManifest.xml", "PinHiveConnect.exe",
  "observer.cjs", "website.cjs", "Assets/StoreLogo.png", "Assets/Square44x44Logo.png",
  "Assets/Square150x150Logo.png"].sort();

// The caller must authenticate the exact v26.15.0 checksum file independently
// before supplying its digest. Never obtain staging hashes from the MSIX.
export function reviewPayloadInputs(rows, sums, reviewedSumsSha256, layout = "legacy") {
  requireValid(layout === "legacy" || layout === "connect41" || layout === "private49");
  const pins = layout === "private49" ? private49Inputs : requiredInputs;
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
  const payload = createHash("sha256");
  for (const path of payloadNames) payload.update(inputs.get(path) + "  " + path + "\n");
  const report = Object.freeze({ state: "staging-comparison-only", files: inputs.size, layout,
    payloadSha256: payload.digest("hex"), manifestSha256: inputs.get("AppxManifest.xml"),
    projectLicenseSha256: inputs.get("notices/PinHive-LICENSE.txt"), reviewedSumsSha256,
    upstreamSignatureChecked: false, installAuthorized: false });
  stagingReports.add(report);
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

// Trust and the last accepted floor must come from independent protected state.
// Metadata acceptance is separate from OS package signature and identity checks.
export async function verifyReleaseRecord({ record, signature, publicKey, trust, floor, now, source, clock = Date.now, signal }) {
  signal?.throwIfAborted();
  const started = clock();
  requireValid(Buffer.isBuffer(record) && record.length > 0 && record.length <= 4096 &&
    Buffer.isBuffer(signature) && signature.length === 64 && publicKey?.type === "public" &&
    publicKey.asymmetricKeyType === "ed25519");
  const fingerprint = createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex");
  requireValid(trust.root === fingerprint && verify(null, record, publicKey, signature));
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(record));
  requireValid(data && Object.keys(data).length === fields.length &&
    fields.every(key => Object.hasOwn(data, key)) && Buffer.from(JSON.stringify(data, fields)).equals(record));
  requireValid(data.product === "PinHive Connect" && data.channel === "stable" && data.architecture === "x64" &&
    typeof trust.identity === "string" && /^[A-Za-z0-9.-]{3,50}$/.test(trust.identity) && data.identity === trust.identity &&
    !/lab/i.test(data.identity) && typeof trust.publisher === "string" && /^CN=[^\r\n]+$/.test(trust.publisher) &&
    !/placeholder/i.test(trust.publisher) && data.publisher === trust.publisher);
  requireValid([data.sequence, data.issued, data.expires, data.bytes, floor.sequence, now].every(Number.isSafeInteger) &&
    floor.sequence >= 0 && data.sequence > floor.sequence && versionNumber(data.version) > versionNumber(floor.version) &&
    data.issued > 0 && data.issued <= now && now < data.expires && data.expires - data.issued <= 7 * 86400000);
  requireValid(data.bytes > 0 && data.bytes <= maximum && typeof data.sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(data.sha256) && trust.withdrawn instanceof Set && !trust.withdrawn.has(data.sha256));
  requireValid(typeof trust.repository === "string" && /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(trust.repository));
  const asset = "PinHive-Connect-" + data.version + "-win-x64.msix";
  const repository = trust.repository;
  requireValid(data.url === "https://github.com/" + repository + "/releases/download/connect-v" + data.version + "/" + asset);
  if (data.mirror !== null) {
    requireValid(typeof data.mirror === "string" && data.mirror.length <= 100);
    const cid = CID.parse(data.mirror);
    requireValid(cid.version === 1 && cid.code === 0x70 && cid.multihash.code === 0x12 &&
      cid.multihash.size === 32 && cid.toString() === data.mirror);
  }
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
    versionNumber(data.version) > versionNumber(floor.version) &&
    received === data.bytes && hash.digest("hex") === data.sha256);
  const report = Object.freeze({ identity: data.identity, publisher: data.publisher, architecture: data.architecture,
    version: data.version, sequence: data.sequence, sha256: data.sha256, bytes: data.bytes, expires: data.expires,
    checkedAt: now + previous, root: fingerprint, repository, baseSequence, baseVersion,
    state: "metadata-and-bytes-only", requiresWindowsVerification: true });
  verifiedReports.add(report);
  reviewedChannels.set(report, Object.freeze({ github: data.url, mirror: data.mirror,
    website: "https://pinhive.xyz/downloads/connect-v" + data.version + "/" + asset }));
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
function matchInspection(record, inspection, policy, floor, now, staging) {
  // Require independent staging evidence from the same review process. A
  // matching downloaded report cannot stand in for the checked input list.
  requireValid(stagingReports.has(staging) && staging.reviewedSumsSha256 === policy.reviewedSumsSha256);
  requireValid(staging.layout === (["0.9.37.41", "0.9.37.42", "0.9.37.43", "0.9.37.44", "0.9.37.45", "0.9.37.46", "0.9.37.47", "0.9.37.48", "0.9.37.49"].includes(record.version) ? "connect41" : "legacy"));
  for (const key of ["manifestSha256", "payloadSha256", "projectLicenseSha256"])
    requireValid(staging[key] === policy[key]);
  requireValid(verifiedReports.has(record) && record.state === "metadata-and-bytes-only" && record.requiresWindowsVerification === true &&
    inspection.stage === "signature-manifest-payload-only" && inspection.installAuthorized === false &&
    record.architecture === "x64" && record.identity === policy.identity && record.publisher === policy.publisher);
  for (const key of identityFields) {
    requireValid(Object.hasOwn(record, key) && Object.hasOwn(inspection, key) && record[key] === inspection[key]);
  }
  for (const key of pinFields) {
    requireValid(typeof policy[key] === "string" && /^[0-9a-f]{64}$/.test(policy[key]) && inspection[key] === policy[key]);
  }
  requireValid(policy.root === record.root && policy.repository === record.repository &&
    Number.isSafeInteger(now) && now >= record.checkedAt && now < record.expires &&
    policy.withdrawn instanceof Set && !policy.withdrawn.has(record.sha256) &&
    floor.sequence === record.baseSequence && floor.version === record.baseVersion &&
    Number.isSafeInteger(floor.sequence) && floor.sequence >= 0 && record.sequence > floor.sequence &&
    versionNumber(record.version) > versionNumber(floor.version));
}

export function compareInspection(record, inspection, policy, floor, now, staging) {
  const captured = evidenceValues(inspection, [...identityFields, ...pinFields, "stage", "installAuthorized"]);
  matchInspection(record, captured, policy, floor, now, staging);
  const review = Object.freeze({ state: "consistent-rehearsal-only", installAuthorized: false });
  inspectionReviews.set(review, { record, captured, staging, now });
  return review;
}

/* START: Offline distribution channel reconciliation */
// The caller supplies independently captured final bytes. No URL is fetched,
// no metadata is written and this cannot enable the download controls.
export function compareDownloadChannels(review, copies, policy, floor, now) {
  const before = inspectionReviews.get(review);
  requireValid(before && now >= before.now);
  const { record, captured, staging } = before;
  matchInspection(record, captured, policy, floor, now, staging);
  const channels = reviewedChannels.get(record);
  const expected = [channels.website, channels.github];
  if (channels.mirror) expected.push("ipfs://" + channels.mirror);
  requireValid(Array.isArray(copies) && copies.length === expected.length);
  const seen = new Set(), ranges = [];
  for (const copy of copies) {
    const { location, bytes } = evidenceValues(copy, ["location", "bytes"]);
    requireValid(expected.includes(location) && !seen.has(location) && Buffer.isBuffer(bytes) &&
      bytes.buffer instanceof ArrayBuffer && bytes.length === record.bytes);
    for (const prior of ranges) requireValid(prior.buffer !== bytes.buffer ||
      prior.byteOffset + prior.length <= bytes.byteOffset || bytes.byteOffset + bytes.length <= prior.byteOffset);
    requireValid(createHash("sha256").update(bytes).digest("hex") === record.sha256);
    seen.add(location);
    ranges.push(bytes);
  }
  matchInspection(record, captured, policy, floor, now, staging);
  // Preserve the latest observed time across repeat channel and installation checks.
  before.now = now;
  return Object.freeze({ ...channels, version: record.version, sha256: record.sha256, bytes: record.bytes,
    architecture: record.architecture, publisher: record.publisher, identity: record.identity,
    expires: record.expires, sequence: record.sequence,
    state: "channel-bytes-only", installAuthorized: false, distributionAuthorized: false });
}
/* END: Offline distribution channel reconciliation */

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
    proposedFloor: Object.freeze({ version: record.version, sequence: record.sequence }),
    installAuthorized: false, commitAuthorized: false, writeAuthorized: false });
}
/* END: Offline release metadata rehearsal */
