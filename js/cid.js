import { CID, bases, digest } from "./vendor/ethereum-and-cid.js";

export const MAX_CID_LENGTH = 512;
export const MAX_CID_INPUT_LENGTH = 4096;

/* START: CID parsing */
const basesByPrefix = new Map(Object.values(bases).map((base) => [base.prefix, base]));

export function parseCid(input) {
  const original = typeof input === "string" ? input.trim() : "";
  if (!original || original.length > MAX_CID_LENGTH) {
    throw new Error(`Enter an IPFS CID of up to ${MAX_CID_LENGTH} characters.`);
  }

  try {
    const isCidV0 = original.startsWith("Qm");
    const inputBase = isCidV0 ? bases.base58btc : basesByPrefix.get([...original][0]);
    // Decode and rebuild to reject noncanonical encodings and overlong varints.
    const cid = CID.parse(original, inputBase?.decoder);
    if ((cid.version === 0 && cid.multihash.size !== 32) ||
        !Number.isSafeInteger(cid.code) || !Number.isSafeInteger(cid.multihash.code)) {
      throw new Error("Unsupported CID encoding");
    }
    const canonical = CID.create(cid.version, cid.code,
      digest.create(cid.multihash.code, cid.multihash.digest));
    if (inputBase == null || canonical.toString(inputBase.encoder) !== original) {
      throw new Error("Noncanonical CID encoding");
    }
    const normalized = canonical.toString();
    if (normalized.length > MAX_CID_LENGTH) throw new Error("CID too long after normalization");
    return { cid: normalized, original };
  } catch {
    throw new Error("Enter a valid CIDv0 or CIDv1, without a URL or path.");
  }
}

export function cidIdentity(value) {
  return CID.parse(parseCid(value).cid).toV1().toString();
}

export function isKuboPeerId(value) {
  if (typeof value !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,80}$/.test(value)) return false;
  try {
    const bytes = bases.base58btc.decode(`z${value}`);
    const hash = digest.decode(bytes);
    return bases.base58btc.encode(hash.bytes) === `z${value}` &&
      ((hash.code === 0x12 && hash.size === 32) || (hash.code === 0 && hash.size > 0 && hash.size <= 42));
  } catch {
    return false;
  }
}

// Share links are input conveniences. Signed payloads and RPC parameters still use parseCid.
export function parseCidInput(input) {
  const value = typeof input === "string" ? input.trim() : "";
  if (value.length > MAX_CID_INPUT_LENGTH) throw new Error("The IPFS link is too long.");
  if (!/^(?:ipfs|https?):\/\//i.test(value)) return { ...parseCid(value), linked: false, nestedPath: "" };

  const invalid = new Error("Enter a valid CID or an IPFS share link with a CID.");
  if (/[\u0000-\u0020\u007f\\]/u.test(value)) throw invalid;
  const parts = /^(ipfs|https?):\/\/([^/?#]+)([^?#]*)/i.exec(value);
  if (!parts || parts[2].includes("@")) throw invalid;
  const [, scheme, authority, path] = parts;
  let root;
  let remainder;
  if (scheme.toLowerCase() === "ipfs") {
    if (!/^[a-z0-9]+$/i.test(authority)) throw invalid;
    root = authority;
    remainder = path;
  } else {
    let url;
    try { url = new URL(value); } catch { throw invalid; }
    if (!url.hostname || url.username || url.password || authority.includes("%")) throw invalid;
    const subdomain = /^([a-z0-9]+)\.ipfs\..+$/i.exec(authority.replace(/:\d+$/, ""));
    const gatewayPath = /^\/ipfs\/([^/]+)(.*)$/.exec(path);
    if (subdomain) {
      root = subdomain[1];
      remainder = path;
    }
    else if (gatewayPath) [, root, remainder] = gatewayPath;
    else throw invalid;
  }
  const cid = parseCid(root);
  return { ...cid, linked: true, nestedPath: remainder === "/" ? "" : remainder };
}
/* END: CID parsing */
