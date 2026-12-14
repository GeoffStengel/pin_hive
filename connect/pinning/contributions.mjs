import { createHash } from "node:crypto";
import { validVerificationTime } from "./limits.mjs";
import { createPinContributionStore, PIN_CONTRIBUTIONS_KEY } from "../../js/community-store.js";
import { cidIdentity, isKuboPeerId } from "../../js/cid.js";
import { parseUniqueJson } from "../../js/json-input.js";

/* START: Private projection of confirmed operations. No browser storage writes. */
export function historicalContributions(records, nodeId, now) {
  if (!(records instanceof Map) || records.size > 16 || !isKuboPeerId(nodeId) ||
      !Number.isSafeInteger(now) || now <= 0) throw Error("Invalid contribution history");
  const owner = createHash("sha256").update(nodeId).digest("hex");
  const ids = new Set();
  const roots = new Set();
  const rows = [];
  let pending = 0, legacy = 0;
  for (const [cid, { intent, unresolved, verifiedAt, executionStarted }] of records) {
    const root = cidIdentity(cid);
    if (owner !== intent.nodeHash || ids.has(intent.id) || pending || roots.has(root) || cid !== intent.cid ||
        intent.operation !== "pin-recursive" || typeof intent.id !== "string" || !/^[a-f0-9]{64}$/.test(intent.id) ||
        typeof unresolved !== "boolean" || !Number.isSafeInteger(intent.bytes) || intent.bytes <= 0 ||
        !Number.isSafeInteger(intent.issued) || intent.issued < 0 || intent.issued > now ||
        !Number.isSafeInteger(intent.expires) || intent.expires <= intent.issued ||
        (unresolved && verifiedAt !== null)) throw Error("Invalid contribution binding");
    ids.add(intent.id);
    roots.add(root);
    if (unresolved) { pending++; continue; }
    if (verifiedAt === null) { legacy++; continue; }
    if (!validVerificationTime(intent, verifiedAt, executionStarted) || verifiedAt > now) throw Error("Invalid contribution time");
    rows.push({ cid: root, nodeId, confirmedAt: verifiedAt, bytes: String(intent.bytes), label: "", title: "" });
  }
  // Reuse the same canonical CID, node and duplicate checks as the legacy store.
  // A rebuild cannot append credit or refresh the original confirmation time.
  const view = createPinContributionStore(() => ({
    getItem: key => key === PIN_CONTRIBUTIONS_KEY ? JSON.stringify({ version: 2, records: rows }) : null
  }), null);
  const validated = view.list();
  const encodedBytes = validated.reduce((sum, row) => sum + Number(row.bytes), 0);
  if (!Number.isSafeInteger(encodedBytes)) throw Error("Invalid contribution size");
  return { historical: validated.map(({ cid, bytes, confirmedAt }) => ({ cid, encodedBytes: Number(bytes), confirmedAt })),
    pending, legacy, encodedBytes };
}

// Stopped, host-supplied v2 history and authenticated journal scan only.
// Never merge a browser assertion into the independently verified ledger.
export function reviewContributionTransition({ bytes, digest, nodeId, nodeHash, records, now }) {
  const invalid = () => { throw Error("Contribution comparison unavailable"); };
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 512 * 1024 ||
      createHash("sha256").update(bytes).digest("hex") !== digest || !isKuboPeerId(nodeId) ||
      createHash("sha256").update(nodeId).digest("hex") !== nodeHash) invalid();
  const text = new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const input = parseUniqueJson(text);
  if (input?.version !== 2 || Object.keys(input).length !== 2 || !Array.isArray(input.records) ||
      input.records.some(entry => !entry || Object.keys(entry).length !== 6)) invalid();
  const rows = createPinContributionStore(() => ({
    getItem: key => key === PIN_CONTRIBUTIONS_KEY ? text : null
  }), null).list();
  const native = historicalContributions(records, nodeId, now);
  const reserved = new Set([...records.keys()].map(cidIdentity));
  let overlaps = 0, unbound = 0, unmatched = 0;
  for (const row of rows) {
    if (row.confirmedAt > now) invalid();
    if (row.nodeId === null) unbound++;
    else if (row.nodeId !== nodeId) invalid();
    else if (reserved.has(row.cid)) overlaps++;
    else unmatched++;
  }
  return Object.freeze({ overlaps, unbound, unmatched, nativeConfirmed: native.historical.length,
    pending: native.pending, undated: native.legacy, currentUsageBytes: null,
    contributionCredit: false, writeAuthorized: false, removalAuthorized: false });
}

// A single Verify Pin result covers at most one historical contribution.
// Unchecked rows and unavailable content are unknown, never zero storage.
export function contributionCoverage(contributions, cid, presence) {
  let canonical;
  try { canonical = cidIdentity(cid); } catch { /* Unknown roots have no verified coverage. */ }
  const row = canonical && contributions.historical.find(entry => entry.cid === canonical);
  const unchecked = contributions.historical.length - (row ? 1 : 0);
  const known = row && (presence === "verified" || presence === "unpinned");
  return {
    coverage: !known ? "unavailable" : unchecked ? "partial" : "complete",
    unchecked,
    verifiedEncodedBytes: !known ? null : presence === "verified" ? row.encodedBytes : 0
  };
}
/* END: Private projection of confirmed operations */
