import {
  currentUnixTime, inspectSignedRequest, signedRequestFingerprint
} from "./requests.js";
import { parseCid } from "./cid.js";
import { parseUniqueJson } from "./json-input.js";
import { CID, getAddress, TypedDataEncoder, verifyTypedData } from "./vendor/ethereum-and-cid.js";

export const FEED_VERSION = 1;
export const SIGNED_FEED_VERSION = 2;
export const MAX_FEED_BYTES = 256 * 1024;
export const MAX_FEED_REQUESTS = 100;
const FEED_ID = /^sha256:[0-9a-f]{64}$/;
const REQUEST_ID = /^0x[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const publisherDomain = { name: "PinHive Feed Snapshot", version: "1", chainId: 1 };
const publisherTypes = { FeedSnapshot: [{ name: "digest", type: "bytes32" }] };
const publisherPayload = (feedId) => ({ digest: `0x${feedId.slice(7)}` });

export function normalizePublisherAddress(address) {
  try {
    if (typeof address !== "string" || !/^0x[0-9a-f]{40}$/i.test(address.trim())) throw new Error();
    return getAddress(address.trim());
  } catch {
    throw new Error("Enter a valid Ethereum publisher wallet address.");
  }
}

/* START: Feed identity and format */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value, depth = 0) {
  if (depth > 16) throw new Error("Feed JSON is nested too deeply.");
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item, depth + 1)).join(",")}]`;
  }
  if (isObject(value)) {
    const fields = Object.keys(value).sort().map((key) => (
      `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`
    ));
    return `{${fields.join(",")}}`;
  }
  if (value === null || typeof value === "boolean" || typeof value === "string" || Number.isFinite(value)) {
    return JSON.stringify(value);
  }
  throw new Error("The feed contains an unsupported JSON value.");
}

export async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export function isFeedId(value) {
  return typeof value === "string" && FEED_ID.test(value);
}

export async function identifyFeed(feed) {
  const { feedId, ...body } = feed;
  if (feed.formatVersion === SIGNED_FEED_VERSION) delete body.publisherSignature;
  const hash = await sha256(encoder.encode(canonicalJson(body)));
  return `sha256:${Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function validateManifest(feed) {
  const allowed = ["formatVersion", "createdAt", "feedId", "publisher", "previousFeedId", "requests"];
  if (feed?.formatVersion === SIGNED_FEED_VERSION) allowed.push("sequence", "previousSnapshotCid", "publisherSignature");
  if (!isObject(feed) || Object.keys(feed).some((key) => !allowed.includes(key))) {
    throw new Error("The JSON does not match the community feed schema.");
  }
  if (![FEED_VERSION, SIGNED_FEED_VERSION].includes(feed.formatVersion)) {
    throw new Error("This community feed version is unsupported.");
  }
  if (!isFeedId(feed.feedId) || !Number.isSafeInteger(feed.createdAt) ||
      feed.createdAt < 1 || feed.createdAt > 8_640_000_000_000 || !Array.isArray(feed.requests)) {
    throw new Error("The feed identifier, creation date, or request list is invalid.");
  }
  if (feed.requests.length < 1 || feed.requests.length > MAX_FEED_REQUESTS) {
    throw new Error(`A feed must contain 1 to ${MAX_FEED_REQUESTS} request records.`);
  }
  if (Object.hasOwn(feed, "previousFeedId") && !isFeedId(feed.previousFeedId)) {
    throw new Error("The previous feed identifier is invalid.");
  }
  const publisher = feed.publisher;
  const signed = feed.formatVersion === SIGNED_FEED_VERSION;
  if (signed && (!isObject(publisher) || !Object.hasOwn(publisher, "address") ||
      normalizePublisherAddress(publisher.address) !== publisher.address ||
      !Number.isSafeInteger(feed.sequence) || feed.sequence < 1 ||
      typeof feed.publisherSignature !== "string" || !/^0x[0-9a-f]{130}$/i.test(feed.publisherSignature))) {
    throw new Error("The signed feed publisher, sequence, or signature is invalid.");
  }
  if (signed && Object.hasOwn(feed, "previousSnapshotCid")) {
    const cid = CID.parse(parseCid(feed.previousSnapshotCid).cid);
    if (cid.toString() !== feed.previousSnapshotCid || cid.version !== 1 || cid.code !== 0x55 ||
        cid.multihash.code !== 0x12 || cid.multihash.size !== 32 || feed.sequence < 2) {
      throw new Error("Use a canonical raw SHA-256 CID for the previous snapshot and a sequence of at least 2.");
    }
  }
  if (Object.hasOwn(feed, "publisher")) {
    if (!isObject(publisher) || Object.keys(publisher).some((key) => key !== "name" && !(signed && key === "address")) ||
        ((!signed || Object.hasOwn(publisher, "name")) &&
        (typeof publisher.name !== "string" || publisher.name !== publisher.name.trim() ||
        !publisher.name || publisher.name.length > 80 ||
        /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(publisher.name)))) {
      throw new Error("Use a single-line publisher name of up to 80 characters.");
    }
  }
}

export function encodeFeedJson(feed) {
  return JSON.stringify(feed, null, 2);
}

export function decodeFeedBytes(bytes) {
  if (bytes.byteLength > MAX_FEED_BYTES) throw new Error("Feed JSON must be 256 KiB or smaller.");
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("Feed JSON must use valid UTF-8 text.");
  }
}
/* END: Feed identity and format */

/* START: Independent request verification */
function inspectRecords(feed, now) {
  const groups = new Map();
  const entries = feed.requests.map((record, index) => {
    const position = index + 1;
    const id = typeof record?.requestId === "string" && REQUEST_ID.test(record.requestId) ? record.requestId : null;
    const { envelope } = record ?? {};
    if (!isObject(record) || Object.keys(record).length !== 2 || !id || envelope?.request?.requestId !== id) {
      return { position, id, status: "invalid", message: "The record must contain a matching signed request identifier and envelope." };
    }
    const verification = inspectSignedRequest(envelope, now);
    if (!verification.signer) return { position, id, status: "invalid", message: verification.error };

    const entry = {
      position, id, envelope, fingerprint: signedRequestFingerprint(envelope),
      status: verification.expired ? "expired" : "verified"
    };
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(entry);
    return entry;
  });

  for (const group of groups.values()) {
    const conflicting = new Set(group.map(({ fingerprint }) => fingerprint)).size > 1;
    if (conflicting) {
      for (const entry of group) {
        entry.status = "conflict";
        entry.message = "Different signed payloads use this identifier. Neither payload can be added from this feed.";
      }
    } else {
      for (const entry of group.slice(1)) {
        entry.status = "duplicate";
        entry.message = "This signed payload already appears in the feed.";
      }
    }
  }
  return entries;
}

export async function parseFeedJson(text, now = currentUnixTime()) {
  if (typeof text !== "string" || text.length > MAX_FEED_BYTES || encoder.encode(text).length > MAX_FEED_BYTES) {
    throw new Error("Feed JSON must be 256 KiB or smaller.");
  }
  const feed = parseUniqueJson(text, "Enter valid JSON from a community feed export.");
  validateManifest(feed);
  if (await identifyFeed(feed) !== feed.feedId) {
    throw new Error("The feed identifier does not match its contents.");
  }
  let publisherAddress = null;
  if (feed.formatVersion === SIGNED_FEED_VERSION) {
    try {
      publisherAddress = verifyTypedData(publisherDomain, publisherTypes, publisherPayload(feed.feedId), feed.publisherSignature);
    } catch {
      throw new Error("The feed publisher signature is invalid.");
    }
    if (publisherAddress !== feed.publisher.address) {
      throw new Error("The feed publisher signature does not match the publisher wallet.");
    }
  }
  return { feed, text, publisherAddress, entries: inspectRecords(feed, now) };
}

export async function createFeed(envelopes, {
  publisherName = "", previousFeedId = "", publisherAddress, sequence, previousSnapshotCid = "", sign
} = {}, now = currentUnixTime()) {
  const name = publisherName.trim();
  const candidate = {
    formatVersion: FEED_VERSION,
    createdAt: now,
    feedId: `sha256:${"0".repeat(64)}`,
    ...(name ? { publisher: { name } } : {}),
    ...(previousFeedId.trim() ? { previousFeedId: previousFeedId.trim() } : {}),
    requests: envelopes.map((envelope) => ({ requestId: envelope?.request?.requestId ?? null, envelope }))
  };
  validateManifest(candidate);
  const problem = inspectRecords(candidate, now).find(({ status }) => !["verified", "expired"].includes(status));
  if (problem) throw new Error(`Request ${problem.position} could not be included. ${problem.message}`);
  /* WALLET ONLY */
  if (publisherAddress) {
    Object.assign(candidate, {
      formatVersion: SIGNED_FEED_VERSION, sequence,
      publisher: { address: normalizePublisherAddress(publisherAddress), ...(name ? { name } : {}) },
      ...(previousSnapshotCid ? { previousSnapshotCid: parseCid(previousSnapshotCid).cid } : {}),
      publisherSignature: `0x${"0".repeat(130)}`
    });
    validateManifest(candidate);
  }
  /* END WALLET ONLY */
  if ((publisherAddress || sign) && candidate.formatVersion !== SIGNED_FEED_VERSION) {
    throw new Error("Publisher signing is unavailable here.");
  }
  candidate.feedId = await identifyFeed(candidate);
  if (encoder.encode(encodeFeedJson(candidate)).byteLength > MAX_FEED_BYTES) {
    throw new Error("Feed JSON must be 256 KiB or smaller.");
  }
  /* WALLET ONLY */
  if (publisherAddress) {
    candidate.publisherSignature = await sign(TypedDataEncoder.getPayload(
      publisherDomain, publisherTypes, publisherPayload(candidate.feedId)
    ));
  }
  /* END WALLET ONLY */
  return parseFeedJson(encodeFeedJson(candidate), now);
}
/* END: Independent request verification */
