import { createHash } from "node:crypto";
import { cidIdentity } from "../../js/cid.js";
import { reviewRoot } from "./car.mjs";
import { validVerificationTime } from "./limits.mjs";

const digest = text => createHash("sha256").update(text).digest("hex");
const limit = 16;
const byteLimit = 1048576;
const invalid = () => { throw Error("Invalid private journal"); };
// Reconciliation records an observation only. It is never a dated receipt.
const observation = (intent, head) => JSON.stringify({ observed: intent.id, cid: intent.cid, head });

// Older digest-only confirmations can block replay but lack accounting evidence.
export function receipt(text, verifiedAt, executionStarted) {
  if (executionStarted !== undefined) return JSON.stringify({ executionStarted, verifiedAt,
    digest: digest(JSON.stringify([text, executionStarted, verifiedAt])) });
  return JSON.stringify({ verifiedAt, digest: digest(text + "\n" + verifiedAt) });
}
// A separate record shape for a bounded, host-reviewed CAR. Do not reinterpret
// any legacy fixture intent or admit these records without both witnesses.
export function reviewedIntent(row, nodeHash, version) {
  const { id, cid, bytes, blocks, issued, fingerprint } = row;
  if (row.scope !== "reviewed-car-v1" || version !== "0.43.1" || !/^[a-f0-9]{64}$/.test(nodeHash) ||
      typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) || reviewRoot(cid) !== cid ||
      !Number.isSafeInteger(bytes) || bytes < 1 || bytes > byteLimit ||
      !Number.isSafeInteger(blocks) || blocks < 1 || blocks > 256 ||
      !Number.isSafeInteger(issued) || issued <= 0 || !Number.isSafeInteger(issued + 30000) ||
      (row.carDigest !== undefined && (typeof row.carDigest !== "string" || !/^[a-f0-9]{64}$/.test(row.carDigest))) ||
      !(fingerprint === null || typeof fingerprint === "string" && /^0x[a-f0-9]{64}$/.test(fingerprint))) invalid();
  return Object.freeze({ operation: "pin-recursive", scope: row.scope, id, nodeHash, version,
    cid, bytes, blocks, issued, expires: issued + 30000,
    // Keep prior reservations byte-identical. New native dispatch requires the digest.
    ...(row.carDigest === undefined ? {} : { carDigest: row.carDigest }), fingerprint });
}

// Compare all prior reservations, including CIDv0/v1 aliases. An uncertain
// dispatch blocks other roots too, even when a fresh listing looks empty.
export function reservationConflict(records, root) {
  if (!(records instanceof Map) || records.size > limit) invalid();
  const identity = cidIdentity(root);
  const seen = new Set();
  let duplicate = false, incomplete = false;
  for (const [cid, record] of records) {
    const key = cidIdentity(cid);
    if (!record || !Object.hasOwn(record, "unresolved") || record.unresolved !== false ||
        seen.has(key) || (record.intent && record.intent.cid !== cid)) return "reconciliation-required";
    seen.add(key);
    if (key === identity) duplicate = true;
    if (!record.intent) incomplete = true;
  }
  if (duplicate) return "previously-recorded";
  if (incomplete) return "reconciliation-required";
  return records.size === limit ? "journal-full" : null;
}
// Only compare records from two authenticated scans of this journal.
// scan() enforces canonical serialization, so order and every intent field
// can be compared without reopening files or retaining any payload bytes.
export function requireStableJournal(before, after) {
  const changed = () => { throw Error("Journal changed during verification"); };
  if (before.size !== after.size) changed();
  const entries = after.entries();
  for (const [cid, previous] of before) {
    const [key, next] = entries.next().value;
    if (key !== cid || JSON.stringify(next.intent) !== JSON.stringify(previous.intent) ||
        next.unresolved !== previous.unresolved || next.verifiedAt !== previous.verifiedAt ||
        next.executionStarted !== previous.executionStarted) changed();
  }
}

// One canonical, append-only stream behind the native compare-and-swap
// boundary. The host independently checks both witnesses on every load.
export function protectedJournal(nodeHash, storage) {
  const version = "0.43.1";
  let floor = "", replacing = false;
  async function scan() {
    if (replacing) invalid();
    const text = await storage.load();
    if (replacing || typeof text !== "string" || !text.startsWith(floor) || text.length > 32768 ||
        (text && !text.endsWith("\n"))) invalid();
    const records = new Map(), ids = new Set();
    let bytes = 0, pending, offset = 0;
    for (const line of text.split("\n").slice(0, -1)) {
      offset += line.length + 1;
      if (!line || line.length > 2048) invalid();
      const row = JSON.parse(line);
      if (pending) {
        if (line === observation(pending.intent, pending.head)) {
          pending.observed = true;
        } else {
          if (!validVerificationTime(pending.intent, row.verifiedAt) ||
              receipt(JSON.stringify(pending.intent), row.verifiedAt) !== line) invalid();
          pending.verifiedAt = row.verifiedAt;
        }
        delete pending.head;
        pending.unresolved = false;
        pending = null;
        continue;
      }
      const intent = reviewedIntent(row, nodeHash, version);
      if (line !== JSON.stringify(intent) || ids.has(intent.id) || reservationConflict(records, intent.cid) ||
          (bytes += intent.bytes) > byteLimit) invalid();
      ids.add(intent.id);
      pending = { intent, unresolved: true, verifiedAt: null, head: digest(text.slice(0, offset)) };
      records.set(intent.cid, pending);
    }
    floor = text;
    return { records, bytes, remainingBytes: byteLimit - bytes, unresolved: !!pending, head: digest(text), text };
  }
  async function append(previous, next, guard) {
    if ((await scan()).head !== previous.head) invalid();
    guard();
    const text = previous.text + next + "\n";
    // A failed reply is not proof of a failed flush. Never admit an older
    // head on this binding after dispatch, even if the acknowledgement is lost.
    if (replacing || previous.text !== floor || text.length > 32768) invalid();
    replacing = true;
    floor = text;
    try { await storage.replace(previous.head, text); }
    finally { replacing = false; }
    const result = await scan();
    if (result.text !== text) invalid();
    return result;
  }
  async function reconcile(cid, id, head, guard) {
    const before = await scan();
    const record = before.records.get(cid);
    if (!record?.unresolved || record.intent.id !== id || before.head !== head) invalid();
    await append(before, observation(record.intent, head), guard);
  }
  async function reserve(intent) {
    const line = JSON.stringify(reviewedIntent(intent, nodeHash, version));
    const before = await scan();
    if (line !== JSON.stringify(intent) || before.remainingBytes < intent.bytes ||
        reservationConflict(before.records, intent.cid) ||
        [...before.records.values()].some(record => record.intent.id === intent.id)) invalid();
    return async guard => {
      const persisted = await append(before, line, guard);
      return async verifiedAt => {
        if (!validVerificationTime(intent, verifiedAt)) invalid();
        await append(persisted, receipt(line, verifiedAt), guard);
      };
    };
  }
  return Object.freeze({ nodeHash, version, retained: true, scan, reserve, reconcile });
}
