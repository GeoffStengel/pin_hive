import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePreservationAudit, PRESERVATION_AUDIT_MAX_BYTES, RENEWED_AUDIT_SCHEMA } from "../js/community-store.js";

// A verifier uses this tool only after independently witnessing the listed checks.
export function createSignedAudit(text, privateKey, now) {
  parsePreservationAudit(text, now);
  if (privateKey.type !== "private" || privateKey.asymmetricKeyType !== "ec" ||
      privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("Use a separate P-256 verifier signing key.");
  }
  const payload = Buffer.from(text, "utf8");
  const key = createPublicKey(privateKey).export({ type: "spki", format: "der" });
  const signature = sign("sha256", payload, { key: privateKey, dsaEncoding: "ieee-p1363" });
  const envelope = JSON.stringify({
    payload: payload.toString("base64url"), key: key.toString("base64url"), signature: signature.toString("base64url")
  });
  if (Buffer.byteLength(envelope) > PRESERVATION_AUDIT_MAX_BYTES) throw new Error("The signed audit exceeds the 32 KiB limit.");
  return { envelope, fingerprint: createHash("sha256").update(key).digest("hex") };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [confirmation, draft, keyPath, output, ...extra] = process.argv.slice(2);
    if (confirmation !== "--witnessed" || !draft || !keyPath || !output || extra.length) {
      throw new Error("Usage: node tools/preservation-audit.mjs --witnessed <audit-draft.json> <verifier-key.pem> <signed-audit.json>");
    }
    const input = await stat(draft);
    if (!input.isFile() || input.size > PRESERVATION_AUDIT_MAX_BYTES) throw new Error("Use a local audit draft of at most 32 KiB.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(draft));
    if (parsePreservationAudit(text).schema === RENEWED_AUDIT_SCHEMA) {
      throw new Error("Use the preservation renewal sign command for v2 audits.");
    }
    let key;
    try { key = createPrivateKey(await readFile(keyPath)); }
    catch { throw new Error("The verifier signing key could not be loaded."); }
    const { envelope, fingerprint } = createSignedAudit(text, key);
    await writeFile(output, envelope, { flag: "wx", mode: 0o600 });
    console.log("Signed audit created. Authenticate the verifier fingerprint separately.");
    console.log(fingerprint);
  } catch (error) {
    console.error(error.code === "EEXIST" ? "The signed audit output already exists." :
      error.code ? "An audit file could not be read or written." : error.message);
    process.exitCode = 1;
  }
}
