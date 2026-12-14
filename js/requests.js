import { MOOP_CONFIG } from "./config.js";
import { parseCid } from "./cid.js";
import { parseUniqueJson } from "./json-input.js";
import { getAddress, TypedDataEncoder, verifyTypedData } from "./vendor/ethereum-and-cid.js";

export const MAX_TITLE_LENGTH = 80;
export const MAX_JSON_BYTES = 8192;
export const REQUEST_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

/* START: EIP-712 protocol */
// This name is a protocol constant and stays fixed if the website is renamed.
export const REQUEST_DOMAIN = Object.freeze({
  name: "PinHive Pin Request",
  version: "1",
  chainId: MOOP_CONFIG.chainId
});

export const REQUEST_TYPES = Object.freeze({
  PinRequest: Object.freeze([
    { name: "requester", type: "address" },
    { name: "cid", type: "string" },
    { name: "title", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "tokenContract", type: "address" },
    { name: "requestId", type: "bytes32" },
    { name: "createdAt", type: "uint64" },
    { name: "expiresAt", type: "uint64" },
    { name: "protocolVersion", type: "string" }
  ].map(Object.freeze))
});

const REQUEST_FIELDS = REQUEST_TYPES.PinRequest.map((field) => field.name);
const MAX_CLOCK_SKEW_SECONDS = 300;
const CLOCK_LIMIT_SECONDS = 8_640_000_000_000;
const PRIMARY_TYPE = "PinRequest";

export function currentUnixTime() {
  return Math.floor(Date.now() / 1000);
}

export function randomRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function parseRequestTitle(title) {
  const cleanTitle = typeof title === "string" ? title.trim() : "";
  if (!cleanTitle || cleanTitle.length > MAX_TITLE_LENGTH ||
      /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(cleanTitle)) {
    throw new Error(`Enter a single-line title of up to ${MAX_TITLE_LENGTH} characters.`);
  }
  return cleanTitle;
}

export function parseRequestContent(cid, title) {
  const cleanTitle = parseRequestTitle(title);
  return { ...parseCid(cid), title: cleanTitle };
}

/* WALLET ONLY */
export function createRequest(content, requester, now = currentUnixTime()) {
  return Object.freeze({
    requester: getAddress(requester),
    cid: content.cid,
    title: content.title,
    chainId: MOOP_CONFIG.chainId,
    tokenContract: MOOP_CONFIG.tokenAddress,
    requestId: randomRequestId(),
    createdAt: now,
    expiresAt: now + REQUEST_LIFETIME_SECONDS,
    protocolVersion: REQUEST_DOMAIN.version
  });
}

export function makeSignedEnvelope(request, signature) {
  return { domain: REQUEST_DOMAIN, primaryType: PRIMARY_TYPE, request, signature };
}

export async function signRequest(provider, request) {
  const payload = TypedDataEncoder.getPayload(REQUEST_DOMAIN, REQUEST_TYPES, request);
  let signature;
  try {
    signature = await provider.request({
      method: "eth_signTypedData_v4",
      params: [request.requester, JSON.stringify(payload)]
    });
  } catch (error) {
    const codes = [error?.code, error?.data?.originalError?.code].map(Number);
    if (codes.includes(4001) || error?.code === "ACTION_REJECTED") {
      throw Object.assign(new Error("Wallet signature was declined. You can review and try again."), { code: "SIGNATURE_DECLINED" });
    }
    if (codes.some((code) => [-32601, -32004, 4200].includes(code)) ||
        /unsupported|not supported|not implemented|method not found/i.test(error?.message ?? "")) {
      throw new Error("This wallet does not support EIP-712 signing (eth_signTypedData_v4). Use a compatible wallet.");
    }
    throw new Error("The wallet could not sign the request. Check the wallet and try again.");
  }
  return makeSignedEnvelope(request, signature);
}
/* END WALLET ONLY */
/* END: EIP-712 protocol */

/* START: Signature verification and import */
function hasFields(value, fields) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field));
}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= CLOCK_LIMIT_SECONDS;
}

function recoverRequestSigner(envelope, now) {
  if (!hasFields(envelope, ["domain", "primaryType", "request", "signature"]) ||
      !hasFields(envelope.request, REQUEST_FIELDS)) {
    throw new Error("The JSON must contain a complete signed request.");
  }

  const { domain, primaryType, request, signature } = envelope;
  const domainFields = Object.keys(REQUEST_DOMAIN);
  if (primaryType !== PRIMARY_TYPE || !hasFields(domain, domainFields) ||
      !domainFields.every((field) => domain[field] === REQUEST_DOMAIN[field])) {
    throw new Error("The EIP-712 domain or request type is unsupported.");
  }
  if (request.chainId !== MOOP_CONFIG.chainId ||
      typeof request.tokenContract !== "string" ||
      request.tokenContract.toLowerCase() !== MOOP_CONFIG.tokenAddress ||
      request.protocolVersion !== REQUEST_DOMAIN.version) {
    throw new Error("The request must use Ethereum mainnet, the configured MOOP contract, and protocol version 1.");
  }
  if (typeof request.requestId !== "string" || !/^0x[0-9a-f]{64}$/.test(request.requestId)) {
    throw new Error("The request identifier must be a lowercase 32-byte hexadecimal value.");
  }
  if (!validTimestamp(request.createdAt) || !validTimestamp(request.expiresAt) ||
      request.createdAt > now + MAX_CLOCK_SKEW_SECONDS || request.expiresAt <= request.createdAt ||
      request.expiresAt - request.createdAt > REQUEST_LIFETIME_SECONDS) {
    throw new Error("The request creation or expiration time is invalid.");
  }
  const content = parseRequestContent(request.cid, request.title);
  if (content.cid !== request.cid || content.title !== request.title) {
    throw new Error("The signed CID and title must use their normalized forms.");
  }
  if (typeof request.requester !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(request.requester)) {
    throw new Error("The requester must be an Ethereum address.");
  }
  let claimedAddress;
  try {
    claimedAddress = getAddress(request.requester);
    getAddress(request.tokenContract);
  } catch {
    throw new Error("A request address has an invalid checksum.");
  }
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{128}(?:00|01|1[bBcC])$/.test(signature)) {
    throw new Error("The request signature must be a 65-byte Ethereum signature.");
  }

  let signer;
  try {
    signer = verifyTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request, signature);
  } catch {
    throw new Error("The request signature is malformed or could not be recovered.");
  }
  if (signer !== claimedAddress) {
    throw new Error("The signature does not match the requester. The signed fields may have changed.");
  }
  return signer;
}

export function inspectSignedRequest(envelope, now = currentUnixTime()) {
  try {
    const signer = recoverRequestSigner(envelope, now);
    const expired = envelope.request.expiresAt <= now;
    return { signer, expired, error: expired ? "This signed request has expired." : null };
  } catch (error) {
    return { signer: null, expired: false, error: error.message };
  }
}

export function requireValidSignature(envelope, now) {
  const result = inspectSignedRequest(envelope, now);
  if (result.error) throw new Error(result.error);
  return result.signer;
}

// Compare the signed message, independent of the signature encoding or address casing.
export function signedRequestFingerprint(envelope) {
  return TypedDataEncoder.hash(REQUEST_DOMAIN, REQUEST_TYPES, envelope.request);
}

export function parseSignedRequestJson(text, now) {
  if (typeof text !== "string" || text.length > MAX_JSON_BYTES ||
      new TextEncoder().encode(text).length > MAX_JSON_BYTES) {
    throw new Error("Signed request JSON must be 8 KB or smaller.");
  }
  const envelope = parseUniqueJson(text, "Enter valid JSON from a signed request export.");
  requireValidSignature(envelope, now);
  return envelope;
}
/* END: Signature verification and import */
