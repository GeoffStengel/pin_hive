import { execFile } from "node:child_process";
import { createHash, createPrivateKey, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createKuboClient } from "../companion/kubo.mjs";
import { isKuboPeerId } from "../js/cid.js";
import { parsePreservationAudit, PRESERVATION_AUDIT_MAX_BYTES, RENEWED_AUDIT_LIFETIME,
  RENEWED_AUDIT_SCHEMA, verifyPreservationAudit } from "../js/community-store.js";
import { feedBlockCid, parseRawFeedCid } from "../js/gateway.js";
import { parseUniqueJson } from "../js/json-input.js";
import { createSignedAudit } from "./preservation-audit.mjs";

export const CHECK_INTERVAL = 12 * 60 * 60;
export const RETRY_COOLDOWN = 5 * 60;
const commandArgumentCounts = {
  init: [1, 2], status: [0], check: [0], retry: [0], sign: [3], export: [1], "confirm-published": [1], retire: [1]
};
const encoder = new TextEncoder();
const stateLimit = 4 * PRESERVATION_AUDIT_MAX_BYTES;
const utcSeconds = () => Math.floor(Date.now() / 1000);
const sha = (text) => createHash("sha256").update(text).digest("hex");
const loopback = "http://127.0.0.1:5001";
const sshExecutable = process.platform === "win32"
  ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "OpenSSH", "ssh.exe") : "ssh";
const sshTarget = /^(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,31}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/;
const sshOptions = ["-n", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=5",
  "-o", "PreferredAuthentications=publickey", "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none", "-o", "IdentityFile=none",
  "-o", "ClearAllForwardings=yes", "-o", "ForwardAgent=no", "-o", "PermitLocalCommand=no", "-o", "UpdateHostKeys=no",
  "-o", "ControlMaster=no", "-o", "ControlPath=none", "-o", "ProxyCommand=none", "-o", "ProxyJump=none"];

export function renewalSshArgs(node, cid, sshConfig) {
  if (!sshConfig || typeof node.ssh !== "string" || !sshTarget.test(node.ssh) ||
      !isKuboPeerId(node.peer) || parseRawFeedCid(cid) !== cid) {
    throw new Error("Invalid SSH enrollment for the offline check.");
  }
  return ["-F", resolve(sshConfig), ...sshOptions, node.ssh, "pinhive-audit-v1", cid, node.peer];
}

export function validateRenewalRoster(value) {
  if (!value || Object.keys(value).length !== 4 || typeof value.fingerprint !== "string" ||
      !/^[0-9a-f]{64}$/.test(value.fingerprint) || typeof value.cid !== "string" ||
      parseRawFeedCid(value.cid) !== value.cid || !Number.isSafeInteger(value.bytes) ||
      value.bytes < 1 || value.bytes > 256 * 1024 || !Array.isArray(value.nodes) || !value.nodes.length || value.nodes.length > 8) {
    throw new Error("Invalid pilot roster.");
  }
  const aliases = new Set(), peers = new Set(), hosts = new Set();
  for (const node of value.nodes) {
    if (!node || Object.keys(node).sort().join() !== "participant,peer,ssh" ||
        typeof node.participant !== "string" || !/^[0-9a-f]{32}$/.test(node.participant) ||
        !isKuboPeerId(node.peer) || (node.ssh !== null && (typeof node.ssh !== "string" || !sshTarget.test(node.ssh)))) {
      throw new Error("Invalid enrolled pilot node.");
    }
    const host = node.ssh?.split("@").at(-1).toLowerCase() ?? null;
    if (aliases.has(node.participant) || peers.has(node.peer) || hosts.has(host)) throw new Error("The pilot roster contains a duplicate node.");
    aliases.add(node.participant);
    peers.add(node.peer);
    hosts.add(host);
  }
  return value;
}

function readRemote(node, cid, sshConfig) {
  const args = renewalSshArgs(node, cid, sshConfig);
  return new Promise((resolve, reject) => {
    execFile(sshExecutable, args,
      { timeout: 23_000, encoding: "buffer", maxBuffer: 256 * 1024 + 16, windowsHide: true },
      (error, stdout) => error ? reject(new Error("The authenticated offline check did not complete.")) : resolve(stdout));
  });
}

export async function observeRenewalNode(node, roster, {
  remote = readRemote, sshConfig, kubo = createKuboClient(loopback, { readTimeoutMs: 4_000 })
} = {}) {
  try {
    let bytes;
    if (node.ssh !== null) {
      const raw = await remote(node, roster.cid, sshConfig);
      if (raw.equals(Buffer.from("absent\n"))) return "absent";
      if (raw.subarray(0, 8).toString("ascii") !== "present\n") return "unavailable";
      bytes = raw.subarray(8);
    } else {
      if (await kubo.peerId() !== node.peer) return "unavailable";
      const state = await kubo.pinState(roster.cid);
      if (["not-pinned", "direct", "indirect"].includes(state)) {
        return await kubo.peerId() === node.peer ? "absent" : "unavailable";
      }
      if (state !== "pinned") return "unavailable";
      bytes = await kubo.readFeedBytes(roster.cid);
      if (await kubo.pinState(roster.cid) !== "pinned" || await kubo.peerId() !== node.peer) return "unavailable";
    }
    return bytes.length === roster.bytes && await feedBlockCid(bytes) === roster.cid ? "verified" : "integrity-failed";
  } catch { return "unavailable"; }
}

export async function prepareRenewalDraft(roster, prior, observe = observeRenewalNode, now = utcSeconds) {
  const results = [];
  for (const node of roster.nodes) results.push({ participant: node.participant,
    outcome: await observe(node, roster), observedAt: now() });
  const issuedAt = now();
  if (prior && prior.issuedAt > issuedAt) throw new Error("The verifier clock is earlier than its signed head.");
  const previous = new Map((prior?.schema === RENEWED_AUDIT_SCHEMA ? prior.copies : [])
    .filter(copy => copy.cid === roster.cid && copy.bytes === roster.bytes && copy.observedAt + RENEWED_AUDIT_LIFETIME > issuedAt)
    .map(copy => [copy.participant, copy]));
  const copies = [];
  let changed = false;
  for (const { participant, outcome, observedAt } of results) {
    if (outcome === "verified") {
      copies.push({ participant, cid: roster.cid, bytes: roster.bytes, observedAt });
      changed = true;
    } else if (outcome === "unavailable") {
      if (previous.has(participant)) copies.push(previous.get(participant));
    } else if (["absent", "integrity-failed"].includes(outcome)) changed ||= previous.has(participant);
    else throw new Error("Unrecognized verification outcome.");
  }
  const complete = results.every(({ outcome }) => outcome !== "unavailable");
  // A complete, explicitly empty sample is evidence. An outage alone issues nothing.
  if (complete && !copies.length && (!prior || prior.copies.length || !prior.complete)) changed = true;
  const draft = changed ? JSON.stringify({ schema: RENEWED_AUDIT_SCHEMA, freshnessSeconds: RENEWED_AUDIT_LIFETIME,
    complete, sequence: (prior?.sequence ?? 0) + 1, issuedAt, copies }) : null;
  if (draft) parsePreservationAudit(draft, issuedAt);
  return { draft, results };
}

async function readBounded(file, limit) {
  const metadata = await lstat(file);
  if (!metadata.isFile() || metadata.size > limit) throw new Error("Use a small regular local audit file.");
  const data = await readFile(file, "utf8");
  if (Buffer.byteLength(data) > limit) throw new Error("The audit file exceeds its size limit.");
  return data;
}

async function atomicState(directory, state) {
  const path = join(directory, "state.json");
  const temporary = join(directory, `state-${randomUUID()}.tmp`);
  const text = JSON.stringify(state);
  if (Buffer.byteLength(text) > stateLimit) throw new Error("Renewal state exceeds its size limit.");
  const file = await open(temporary, "wx", 0o600);
  try {
    try {
      await file.writeFile(text);
      await file.sync();
    } finally { await file.close(); }
    await rename(temporary, path);
    if (process.platform !== "win32") {
      const parent = await open(directory, "r");
      try { await parent.sync(); } finally { await parent.close(); }
    }
  } finally { await unlink(temporary).catch(() => {}); }
}

async function loadState(directory) {
  const state = parseUniqueJson(await readBounded(join(directory, "state.json"), stateLimit));
  if (state?.version !== 1 || !Number.isSafeInteger(state.lastAttempt) || state.lastAttempt < 0 ||
      (state.head !== null && !["pending", "published", "retired"].includes(state.head?.status)) ||
      (state.draft !== null && typeof state.draft !== "string") ||
      !Array.isArray(state.results)) throw new Error("Renewal state is invalid. Stop and reconcile the signed head.");
  const { lastScheduledAttempt = state.lastAttempt } = state;
  if (!Number.isSafeInteger(lastScheduledAttempt) || lastScheduledAttempt < 0 || lastScheduledAttempt > state.lastAttempt) {
    throw new Error("Renewal timing is invalid. Stop and reconcile the journal.");
  }
  validateRenewalRoster(state.roster);
  const prior = state.head && await verifyPreservationAudit(state.head.text, state.roster.fingerprint, { allowExpired: true });
  if (prior && await feedBlockCid(encoder.encode(state.head.text)) !== state.head.cid) {
    throw new Error("The durable signed head does not match its CID. Stop and reconcile the signed head.");
  }
  return { state, prior, lastScheduledAttempt };
}

// Neither a scheduled check nor a recovery export has a path to the signing key.
export async function runRenewal(command, directory, args, {
  observe = (node, roster) => observeRenewalNode(node, roster, { sshConfig: join(directory, "ssh_config") }),
  now = utcSeconds
} = {}) {
  if (!Object.hasOwn(commandArgumentCounts, command) || !commandArgumentCounts[command].includes(args.length)) {
    throw new Error("Unknown renewal command or incorrect number of arguments.");
  }
  if (command === "init") {
    const [config, baseline] = args;
    const roster = validateRenewalRoster(parseUniqueJson(await readBounded(config, 8192)));
    let head = null;
    if (baseline) {
      const text = await readBounded(baseline, PRESERVATION_AUDIT_MAX_BYTES);
      await verifyPreservationAudit(text, roster.fingerprint, { allowExpired: true });
      head = { text, cid: await feedBlockCid(encoder.encode(text)), status: "retired" };
    }
    await mkdir(directory, { mode: 0o700 });
    await atomicState(directory, { version: 1, roster, lastAttempt: 0, head, draft: null, results: [] });
    return { initialized: true };
  }
  const lockPath = join(directory, "audit.lock");
  let lock;
  try { lock = await open(lockPath, "wx", 0o600); }
  catch (error) {
    if (error.code === "EEXIST") throw new Error("Audit state is locked. Wait for the current job or follow the interruption recovery procedure.");
    throw error;
  }
  try {
    await lock.writeFile(String(process.pid));
    await lock.sync();
    const { state, prior, lastScheduledAttempt } = await loadState(directory);
    const head = state.head && { cid: state.head.cid, status: state.head.status, sequence: prior.sequence };
    if (command === "status") return { head, lastAttempt: state.lastAttempt, results: state.results,
      draftSha256: state.draft && sha(state.draft), draft: state.draft && parseUniqueJson(state.draft) };
    if (command === "check" || command === "retry") {
      if (head?.status === "pending") return { pending: head };
      const at = now();
      if (at < state.lastAttempt || (prior && at < prior.issuedAt)) throw new Error("The verifier clock moved backward. Check UTC before proceeding.");
      const retry = command === "retry";
      if (retry) {
        // An interrupted attempt leaves an empty result list. Confirmed absence is a completed check.
        if (!state.lastAttempt || (state.results.length && !state.results.some(result => result?.outcome === "unavailable"))) {
          throw new Error("Retry requires an incomplete or interrupted sweep. Use check for normal sweeps.");
        }
        if (at - state.lastAttempt < RETRY_COOLDOWN) return { nextRetry: state.lastAttempt + RETRY_COOLDOWN };
      } else if (at - lastScheduledAttempt < CHECK_INTERVAL) {
        return { nextAttempt: lastScheduledAttempt + CHECK_INTERVAL };
      }
      // Reserve the cooldown before any reads and keep the scheduled interval independent of manual retries.
      const attempt = { ...state, lastAttempt: at, lastScheduledAttempt: retry ? lastScheduledAttempt : at, draft: null, results: [] };
      await atomicState(directory, attempt);
      const { draft, results } = await prepareRenewalDraft(state.roster, prior, observe, now);
      await atomicState(directory, { ...attempt, draft, results });
      return { results, draftSha256: draft && sha(draft) };
    }
    if (command === "sign") {
      const [digest, keyPath, output] = args;
      if (head?.status === "pending" || !state.draft || digest !== sha(state.draft)) {
        throw new Error("Review the current draft and supply its exact digest. Resolve any pending audit first.");
      }
      const draft = parsePreservationAudit(state.draft, now());
      if (draft.schema !== RENEWED_AUDIT_SCHEMA || draft.sequence !== (prior?.sequence ?? 0) + 1 ||
          (prior && draft.issuedAt < prior.issuedAt) || draft.copies.some(copy => copy.observedAt + RENEWED_AUDIT_LIFETIME <= now())) {
        throw new Error("The reviewed draft is no longer eligible for signing.");
      }
      let key;
      try { key = createPrivateKey(await readBounded(keyPath, 8192)); }
      catch { throw new Error("The verifier signing key could not be loaded."); }
      const signed = createSignedAudit(state.draft, key, now());
      if (signed.fingerprint !== state.roster.fingerprint) throw new Error("The signing key does not match the approved verifier.");
      const cid = await feedBlockCid(encoder.encode(signed.envelope));
      await atomicState(directory, { ...state, draft: null, head: { text: signed.envelope, cid, status: "pending" } });
      await writeFile(output, signed.envelope, { flag: "wx", mode: 0o600 });
      return { cid, sequence: draft.sequence, status: "pending" };
    }
    if (head?.status !== "pending") throw new Error("There is no pending signed audit.");
    if (command === "export") {
      await writeFile(args[0], state.head.text, { flag: "wx", mode: 0o600 });
      return head;
    }
    if (args[0] !== head.cid) throw new Error("Supply the exact pending audit CID.");
    if (command === "retire" && now() < prior.issuedAt + RENEWED_AUDIT_LIFETIME) {
      throw new Error("Only an expired pending audit can be retired. Its sequence remains used.");
    }
    const status = command === "confirm-published" ? "published" : "retired";
    await atomicState(directory, { ...state, head: { ...state.head, status } });
    return { ...head, status };
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [command, directory, ...rest] = process.argv.slice(2);
    const args = command === "sign" && rest[0] === "--approve-sign" ? rest.slice(1) : rest;
    if (!directory || (command === "sign" && rest[0] !== "--approve-sign")) {
      throw new Error("Use init, status, check, retry, sign --approve-sign, export, confirm-published or retire as documented.");
    }
    console.log(JSON.stringify(await runRenewal(command, resolve(directory), args), null, 2));
  } catch (error) {
    console.error(error.code === "EEXIST" ? "A local file already exists. Use status and export to recover pending signed bytes." :
      error.code ? "A private renewal file could not be read or written. Check the state directory." : error.message);
    process.exitCode = 1;
  }
}
