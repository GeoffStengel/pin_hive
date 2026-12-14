import { cidIdentity } from "../js/cid.js";
import { createFeed, MAX_FEED_REQUESTS, normalizePublisherAddress } from "../js/feeds.js";
import { currentUnixTime, inspectSignedRequest, parseSignedRequestJson, signedRequestFingerprint } from "../js/requests.js";

export const HIVE_LIMITS = Object.freeze({
  donation: 1_000_000_000n, individual: 100_000_000n, wallet: 100_000_000n, metadata: 2_000_000
});
export const MAX_RESERVATION_METADATA = 400_000;
const maximumRecords = 512;
const maximumPending = 5;
const requestIdPattern = /^0x[0-9a-f]{64}$/;
const statuses = ["accepted", "pending-size", "cancelled"];

export class HiveError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function measurement(value) {
  return typeof value === "string" && /^(0|[1-9]\d{0,19})$/.test(value) && BigInt(value) < 2n ** 64n ? BigInt(value) : null;
}

function requireCid(input) {
  try { return cidIdentity(input); } catch { throw new HiveError(400, "Enter a valid content CID."); }
}

function requireWallet(input) {
  try { return normalizePublisherAddress(input); } catch { throw new HiveError(400, "Enter a valid wallet address."); }
}

function recordBytes(entry) {
  return entry.bytes === null ? 0n : BigInt(entry.bytes);
}

/* START: Local admission ledger and replay protection */
export function readHiveState(saved) {
  if (saved == null) return { version: 1, requests: [], reservations: [] };
  if (saved.version !== 1 || !Array.isArray(saved.requests) || !Array.isArray(saved.reservations) ||
      saved.requests.length > maximumRecords || saved.reservations.length > maximumRecords) throw new Error("Invalid Hive ledger.");
  const seen = new Set();
  for (const entry of saved.requests) {
    const request = entry?.envelope?.request;
    const checked = inspectSignedRequest(entry?.envelope, request?.createdAt);
    if (!checked.signer || checked.signer !== entry.wallet || seen.has(request.requestId) ||
        entry.cid !== cidIdentity(request.cid) || !statuses.includes(entry.status) ||
        (entry.status === "accepted" ? measurement(entry.bytes) === null : entry.bytes !== null) ||
        !Number.isSafeInteger(entry.updatedAt) || entry.updatedAt < 1) throw new Error("Invalid Hive request ledger.");
    seen.add(request.requestId);
  }
  const reserved = new Set();
  for (const entry of saved.reservations) {
    if (entry?.cid !== cidIdentity(entry?.cid) || reserved.has(entry.cid) || measurement(entry.bytes) === null) {
      throw new Error("Invalid Hive storage ledger.");
    }
    reserved.add(entry.cid);
  }
  return saved;
}

export function createHivePolicy({
  initialState, persist, checkEligibility, measureContent, limits = HIVE_LIMITS, now = currentUnixTime
}) {
  // Operators can lower admission limits and set independent contributor
  // capacity. Never let configuration or a later object mutation raise MOOP limits.
  limits = Object.freeze({ ...limits });
  for (const key of ["wallet", "individual"]) {
    if (typeof limits[key] !== "bigint" || limits[key] <= 0n || limits[key] > HIVE_LIMITS[key])
      throw Error("Invalid community request limit.");
  }
  let state = readHiveState(structuredClone(initialState));
  const restored = new Map(), owners = new Set(), pending = new Map();
  const measured = new Map(state.reservations.map(row => [row.cid, row.bytes]));
  let acceptedCount = 0;
  const opened = now();
  for (const row of state.requests) {
    if (row.status === "cancelled" || row.envelope.request.expiresAt <= opened) continue;
    const key = row.wallet + "/" + row.cid;
    const used = (restored.get(row.wallet) ?? 0n) + recordBytes(row);
    if (owners.has(key) || used > HIVE_LIMITS.wallet || recordBytes(row) > HIVE_LIMITS.individual)
      throw Error("Conflicting active Hive request ledger.");
    if (row.status === "accepted") {
      if (++acceptedCount > MAX_FEED_REQUESTS || (measured.has(row.cid) && measured.get(row.cid) !== row.bytes))
        throw Error("Conflicting accepted Hive request ledger.");
      measured.set(row.cid, row.bytes);
    } else {
      pending.set(row.wallet, (pending.get(row.wallet) ?? 0) + 1);
      if (pending.get(row.wallet) > maximumPending) throw Error("Conflicting pending Hive request ledger.");
    }
    restored.set(row.wallet, used);
    owners.add(key);
  }
  let busy = false;
  let snapshot;
  const active = () => state.requests.filter(({ envelope, status }) =>
    status === "accepted" && envelope.request.expiresAt > now());
  const reservationsTotal = () => state.reservations.reduce((sum, entry) => sum + recordBytes(entry), 0n);

  async function commit(next) {
    if (next.reservations.length > maximumRecords ||
        Buffer.byteLength(JSON.stringify(next.reservations)) > MAX_RESERVATION_METADATA) {
      throw new HiveError(507, "The storage reservation list is full.");
    }
    if (next.requests.length > maximumRecords || Buffer.byteLength(JSON.stringify(next.requests)) > limits.metadata) {
      throw new HiveError(507, "The publisher's metadata allowance is full. Try again after older requests expire.");
    }
    await persist(structuredClone(next));
    state = next;
    snapshot = undefined;
  }

  async function change(perform) {
    if (busy) throw new HiveError(429, "The publisher is checking another request. Try again shortly.");
    busy = true;
    try { return await perform(); } finally { busy = false; }
  }

  function remaining(wallet) {
    const used = active().filter((entry) => entry.wallet === wallet).reduce((sum, entry) => sum + recordBytes(entry), 0n);
    return used < limits.wallet ? limits.wallet - used : 0n;
  }

  function receipt(entry) {
    return { status: entry.envelope.request.expiresAt <= now() ? "expired" : entry.status,
      bytes: entry.bytes, updatedAt: entry.updatedAt,
      expiresAt: entry.envelope.request.expiresAt };
  }

  return {
    allowance(input, id, fingerprint = null) {
      const wallet = requireWallet(input);
      if (id !== null && !requestIdPattern.test(id)) throw new HiveError(400, "Enter a valid signed request ID.");
      if (fingerprint !== null && (id === null || !requestIdPattern.test(fingerprint))) {
        throw new HiveError(400, "Enter a valid signed request fingerprint and ID.");
      }
      const entry = id === null ? undefined : state.requests.find(({ wallet: owner, envelope }) =>
        owner === wallet && envelope.request.requestId === id &&
          (fingerprint === null || signedRequestFingerprint(envelope) === fingerprint));
      return { maximum: String(limits.wallet), remaining: String(remaining(wallet)), individual: String(limits.individual),
        request: entry ? receipt(entry) : null };
    },
    overview() {
      const current = active();
      const unique = new Map(current.map(({ cid, bytes }) => [cid, BigInt(bytes)]));
      const reserved = reservationsTotal();
      return {
        accepted: current.length,
        pending: state.requests.filter(({ status, envelope }) => status === "pending-size" && envelope.request.expiresAt > now()).length,
        uniqueAccepted: unique.size,
        uniqueAcceptedBytes: String([...unique.values()].reduce((sum, bytes) => sum + bytes, 0n)),
        donation: String(limits.donation), reserved: String(reserved),
        remainingDonation: String(reserved < limits.donation ? limits.donation - reserved : 0n),
        checkedAt: now()
      };
    },
    async acceptedFeed() {
      const time = now();
      // Reuse only a verified, unchanged publication in its creation second.
      // Never reuse an eligibility decision, failed build or expired feed.
      if (snapshot?.time === time) return snapshot.text;
      snapshot = undefined;
      const source = state;
      const requests = active();
      if (!requests.length) return null;
      const { text } = await createFeed(requests.map(({ envelope }) => envelope), {}, time);
      const finished = now();
      if (state !== source || finished < time || requests.some(({ envelope }) => envelope.request.expiresAt <= finished)) {
        throw new HiveError(429, "The publisher snapshot changed. Refresh to check the latest requests.");
      }
      snapshot = { time, text };
      return text;
    },
    submit(text) {
      return change(async () => {
        let envelope;
        try { envelope = parseSignedRequestJson(text, now()); }
        catch (error) { throw new HiveError(400, error.message); }
        const request = envelope.request;
        const wallet = requireWallet(request.requester);
        const cid = cidIdentity(request.cid);
        const current = state.requests.filter(({ envelope: previous }) => previous.request.expiresAt > now());
        const previous = current.find(({ envelope: stored }) => stored.request.requestId === request.requestId);
        if (previous && signedRequestFingerprint(previous.envelope) !== signedRequestFingerprint(envelope)) {
          throw new HiveError(409, "A different signed request already uses this ID.");
        }
        if (previous && previous.status !== "pending-size") return receipt(previous);
        // Preserve idempotent receipts above. Avoid another eligibility lookup
        // and local measurement when no additional request can be published.
        if (active().length >= MAX_FEED_REQUESTS) {
          throw new HiveError(507, "The publisher's active feed is full. Try again after a request expires.");
        }
        const owned = current.filter((entry) => entry.wallet === wallet && entry !== previous);
        if (owned.some((entry) => entry.cid === cid && entry.status !== "cancelled")) {
          throw new HiveError(409, "This wallet already has an active or pending request for this content.");
        }
        if ((!previous && current.length >= maximumRecords) ||
            owned.filter(({ status }) => status === "pending-size").length >= maximumPending) {
          throw new HiveError(429, "Too many pending or saved requests. Wait for another request to expire or be reviewed.");
        }
        // Charge no allowance on an old observation after a slow measurement.
        // Time is in seconds. A clock rollback invalidates the observation too.
        const verifyAdmission = async () => {
          const started = now();
          let eligible;
          try { eligible = await checkEligibility(wallet); }
          catch { throw new HiveError(503, "The publisher could not check MOOP eligibility. Try again later."); }
          if (eligible !== true) throw new HiveError(403, "This wallet needs at least 1 MOOP on Ethereum mainnet.");
          const checked = now();
          if (request.expiresAt <= checked) throw new HiveError(409, "This signed request expired during eligibility verification.");
          if (checked < started || checked - started >= 30) throw new HiveError(503, "MOOP verification expired.");
          return started;
        };
        const verifiedAt = await verifyAdmission();
        let bytes;
        try { bytes = measurement(await measureContent(cid)); } catch { bytes = null; }
        if (request.expiresAt <= now()) throw new HiveError(409, "This signed request expired while it was being checked.");
        if (now() < verifiedAt) throw new HiveError(503, "MOOP verification expired.");
        if (bytes !== null && now() - verifiedAt >= 30) await verifyAdmission();
        if (bytes !== null) {
          // One canonical content root has one measured DAG size, even when
          // shared by several requesters or an existing donation reservation.
          const known = state.reservations.find(entry => entry.cid === cid) ?? active().find(entry => entry.cid === cid);
          if (known && recordBytes(known) !== bytes)
            throw new HiveError(409, "The measured size conflicts with an existing record for this CID.");
          if (bytes > limits.individual) throw new HiveError(422, "This content exceeds the publisher's maximum size for a single request.");
          if (bytes > remaining(wallet)) throw new HiveError(422, "This content exceeds the wallet's remaining active request allowance.");
          if (active().length >= MAX_FEED_REQUESTS) throw new HiveError(507, "The publisher's active feed is full. Try again after a request expires.");
        }
        const entry = { envelope, cid, wallet, status: bytes === null ? "pending-size" : "accepted",
          bytes: bytes === null ? null : String(bytes), updatedAt: now() };
        await commit({ ...state, requests: [...current.filter((record) => record !== previous &&
          record.envelope.request.expiresAt > now()), entry] });
        return receipt(entry);
      });
    },
    manage(action, value) {
      return change(async () => {
        if (action === "cancel") {
          if (!requestIdPattern.test(value)) throw new HiveError(400, "Enter a valid signed request ID.");
          const entry = state.requests.find(({ envelope }) => envelope.request.requestId === value);
          if (!entry) throw new HiveError(404, "This request is unknown.");
          await commit({ ...state, requests: state.requests.map((record) => record === entry ?
            { ...record, status: "cancelled", bytes: null, updatedAt: now() } : record) });
          return { status: "cancelled" };
        }
        if (!["reserve", "release"].includes(action)) throw new HiveError(400, "Choose cancel, reserve, or release.");
        const cid = requireCid(value);
        const existing = state.reservations.find((entry) => entry.cid === cid);
        if (action === "release") {
          if (existing) await commit({ ...state, reservations: state.reservations.filter((entry) => entry !== existing) });
          return { status: "released" };
        }
        if (existing) return { status: "reserved", bytes: existing.bytes };
        const selected = active().find((entry) => entry.cid === cid);
        if (!selected) throw new HiveError(409, "Choose an accepted request with a verified content size.");
        if (reservationsTotal() + recordBytes(selected) > limits.donation) {
          throw new HiveError(422, "This content exceeds the founding node's remaining storage reservation allowance.");
        }
        await commit({ ...state, reservations: [...state.reservations, { cid, bytes: selected.bytes }] });
        return { status: "reserved", bytes: selected.bytes };
      });
    }
  };
}
/* END: Local admission ledger and replay protection */
