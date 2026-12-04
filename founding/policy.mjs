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
  let state = readHiveState(initialState);
  let busy = false;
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
    await persist(next);
    state = next;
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
      const requests = active();
      return requests.length ? (await createFeed(requests.map(({ envelope }) => envelope), {}, time)).text : null;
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
        const owned = current.filter((entry) => entry.wallet === wallet && entry !== previous);
        if (owned.some((entry) => entry.cid === cid && entry.status !== "cancelled")) {
          throw new HiveError(409, "This wallet already has an active or pending request for this content.");
        }
        if ((!previous && current.length >= maximumRecords) ||
            owned.filter(({ status }) => status === "pending-size").length >= maximumPending) {
          throw new HiveError(429, "Too many pending or saved requests. Wait for another request to expire or be reviewed.");
        }
        let eligible;
        try { eligible = await checkEligibility(wallet); }
        catch { throw new HiveError(503, "The publisher could not check MOOP eligibility. Try again later."); }
        if (eligible !== true) throw new HiveError(403, "This wallet needs at least 1 MOOP on Ethereum mainnet.");
        if (request.expiresAt <= now()) throw new HiveError(409, "This signed request expired during eligibility verification.");
        let bytes;
        try { bytes = measurement(await measureContent(cid)); } catch { bytes = null; }
        if (request.expiresAt <= now()) throw new HiveError(409, "This signed request expired while it was being checked.");
        if (bytes !== null) {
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
