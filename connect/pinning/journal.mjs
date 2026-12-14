import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, open, opendir, realpath, rename } from "node:fs/promises";
import { basename, dirname, join, resolve, relative, sep, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { directoryCid, nestedCid, importCid, importProfile, tierFor, siteTiming, validVerificationTime } from "./graph.mjs";
import { parseRawFeedCid } from "../../js/gateway.js";
import { cidIdentity } from "../../js/cid.js";
import { receipt, reviewedIntent, reservationConflict, requireStableJournal } from "./records.mjs";
export { reviewedIntent, reservationConflict, requireStableJournal };

/* START: Private qualification journal and native decision */
const helper = fileURLToPath(new URL("./native.ps1", import.meta.url));
const windows = process.platform === "win32";
const digest = text => createHash("sha256").update(text).digest("hex");
const limit = 16;
const invalid = () => { throw Error("Invalid private journal"); };

function native(action, input, signal) {
  if (!windows) throw Error("Windows required");
  // On Windows a hidden child can fire WinForms Shown without a visible
  // window. Only the two explicit consent actions may present UI.
  const interactive = action === "approve" || action === "disposable";
  return new Promise((accept, reject) => {
    const child = execFile(join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-STA", "-File", helper, action],
      { signal, timeout: interactive ? 30000 : 10000, maxBuffer: 1024, windowsHide: !interactive },
      (error, stdout) => error ? reject(Error("Native check failed")) :
        accept(interactive ? stdout : stdout.trim()));
    if (action === "disposable") {
      // Fixed diagnostics only. Never interpret a UI event as consent.
      const started = performance.now();
      let pending = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", chunk => {
        const lines = (pending + chunk).split(/\r?\n/);
        pending = lines.pop().slice(0, 16);
        for (const line of lines) {
          if (["shown", "clicked", "closed"].includes(line)) {
            console.log("Native dialog", line, Math.round(performance.now() - started), "ms after launch");
          }
        }
      });
    }
    child.stdin.on("error", () => reject(Error("Native input failed")));
    child.stdin.end(input + "\n");
  });
}

// Recheck at delivery, even if the helper emitted the answer before expiry.
export function parseNativeDecision(output, id, expires, started, signal) {
  signal.throwIfAborted();
  const elapsed = performance.now() - started;
  if (!Number.isSafeInteger(expires) || Date.now() >= expires || !(elapsed >= 0 && elapsed < 30000)) return "expired";
  if (output === "") return "";
  if (output === "expired\r\n") return "expired";
  if (!/^[a-f0-9]{64}$/.test(id) || output !== id + "\r\n") throw Error("Invalid native decision");
  return id;
}

export async function nativeApproval({ id, cid, bytes, nodeHash, expires, blocks = 1 }, signal, disposable = false) {
  const started = performance.now();
  signal.throwIfAborted();
  const remaining = expires - Date.now();
  if (!Number.isSafeInteger(expires) || remaining > 30000) throw Error("Invalid native deadline");
  if (remaining <= 0) return "expired";
  const output = await native(disposable ? "disposable" : "approve",
    [id, cid, bytes, nodeHash, expires, blocks].join(" "), signal);
  return parseNativeDecision(output, id, expires, started, signal);
}

// Only a trusted harness supplies the disposable parent. Never repair existing permissions.
async function createPrivate(parent, name) {
  const path = join(await realpath(parent), name);
  if (windows) {
    if (await native("create", Buffer.from(path).toString("base64")) !== "private") invalid();
  } else await mkdir(path, { mode: 0o700 });
  return path;
}

export const createJournal = parent => createPrivate(parent, "journal");

// New disposable profiles only. Never infer or rebuild a missing witness
// from the journal whose integrity is being checked.
export async function createWitnessedJournal(parent) {
  await createPrivate(parent, "witness");
  return createPrivate(parent, "witnessed");
}

// Qualification profiles only. A separate host-selected tree must survive
// replacement of the package and journal. Never reconstruct it during open.
async function retentionParent(parent, retained) {
  if (typeof retained !== "string" || !isAbsolute(retained) || await realpath(retained) !== retained) invalid();
  const delta = relative(parent, retained);
  if (!delta || !(isAbsolute(delta) || delta.startsWith(".." + sep))) invalid();
  return retained;
}

export async function createRetainedJournal(parent, retained) {
  await retentionParent(await realpath(parent), retained);
  const name = "retained-" + randomBytes(16).toString("hex");
  await createPrivate(retained, name);
  await createPrivate(parent, "witness");
  return createPrivate(parent, name);
}

function checkOwner(info) {
  if (!windows && (Number(info.uid) !== process.getuid() || (Number(info.mode) & 0o077))) invalid();
}

const read = path => readBounded(path, 2048);
async function readBounded(path, maximum) {
  const info = await lstat(path, { bigint: true });
  checkOwner(info);
  if (!info.isFile() || info.nlink !== 1n || !info.size || info.size > maximum) invalid();
  const file = await open(path, "r");
  try {
    // Windows may report dev=0 for a path even when the handle has a volume ID.
    const actual = await file.stat({ bigint: true });
    checkOwner(actual);
    if (actual.ino !== info.ino || (info.dev && actual.dev !== info.dev) || actual.nlink !== 1n) invalid();
    const bytes = Buffer.alloc(Number(info.size) + 1);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead !== Number(info.size)) invalid();
    const after = await lstat(path, { bigint: true });
    checkOwner(after);
    if (!after.isFile() || after.nlink !== 1n || after.ino !== info.ino || after.dev !== info.dev ||
        after.size !== info.size || after.mtimeNs !== info.mtimeNs || after.ctimeNs !== info.ctimeNs) invalid();
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, bytesRead));
  } finally { await file.close(); }
}

async function append(path, text) {
  if (Buffer.byteLength(text) > 2048) invalid();
  if (windows) {
    const input = [Buffer.from(dirname(path)).toString("base64"), basename(path),
      Buffer.from(text).toString("base64")].join(" ");
    if (await native("append", input) !== "private") invalid();
  } else {
    const file = await open(path, "wx", 0o600);
    try {
      await file.writeFile(text);
      await file.sync();
    } finally { await file.close(); }
    const folder = await open(dirname(path), "r");
    try { await folder.sync(); } finally { await folder.close(); }
  }
  // Reopen the synced file before reporting either reservation or completion.
  if (await read(path) !== text) invalid();
}


// A worker can reopen the same disposable fixture after losing a session.
// Retain its last validated prefix without keeping retired fixtures alive.
const checkpoints = new WeakMap();
async function privateNames(root, ino, checkProfile) {
  const current = await lstat(root, { bigint: true });
  checkOwner(current);
  if (!current.isDirectory() || current.ino !== ino || await realpath(root) !== root) invalid();
  if (windows) {
    if (checkProfile) await checkProfile();
    else if (await native("check", Buffer.from(root).toString("base64")) !== "private") invalid();
  }
  const names = new Set();
  for await (const entry of await opendir(root)) {
    if (!entry.isFile() || names.size >= limit * 2) invalid();
    names.add(entry.name);
  }
  return names;
}

// Four fresh ACL scans for one mutable profile replacement. A missing,
// partial or out-of-order reply cannot release the next filesystem step.
async function withProfileChecks(root, operation) {
  if (!windows) return operation();
  let step = 0, pending, output = "";
  const finished = Promise.withResolvers();
  const child = execFile(join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-STA", "-File", helper, "check-profile"],
    { timeout: 10000, maxBuffer: 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (pending) pending.resolve(false);
      finished.resolve(!error && !stderr && stdout ===
        "private-1\r\nprivate-2\r\nprivate-3\r\nprivate-4\r\nprivate\r\n");
    });
  child.stdin.on("error", () => child.kill());
  child.stdout.on("data", data => {
    output += data.toString();
    if (pending && output.includes("\n")) {
      const end = output.indexOf("\n") + 1;
      pending.resolve(output.slice(0, end) === "private-" + step + "\r\n");
      output = output.slice(end);
    }
  });
  try {
    child.stdin.write(Buffer.from(root).toString("base64") + "\n");
    await operation(async () => {
      if (++step > 4 || child.exitCode !== null || child.killed || output) invalid();
      pending = Promise.withResolvers();
      child.stdin.write("check-" + step + "\n");
      if (!await Promise.race([pending.promise, finished.promise.then(() => false)])) invalid();
      pending = undefined;
    });
    child.stdin.end();
    if (step !== 4 || !await finished.promise) invalid();
  } finally { if (child.exitCode === null) child.kill(); }
}

// A separate mutable, advisory resource snapshot. Never use this store as a
// journal or a rollback floor. A stranded pending file requires review.
export async function openReviewStorage(parent, initial) {
  const maximum = 256 * 1024;
  const root = initial === undefined ? join(await realpath(parent), "resources") :
    await createPrivate(parent, "resources");
  const { ino } = await lstat(root, { bigint: true });
  const file = join(root, "state.json"), pending = join(root, "pending");
  let previous;
  async function snapshot(checkProfile, writing = false) {
    const names = await privateNames(root, ino, checkProfile);
    if (writing && !names.delete("pending")) invalid();
    if (!names.size && previous === undefined) return undefined;
    if (names.size !== 1 || !names.has("state.json")) invalid();
    return readBounded(file, maximum);
  }
  async function replace(text) {
    await withProfileChecks(root, checkProfile => persist(text, checkProfile));
    previous = text;
  }
  async function persist(text, checkProfile) {
    if (typeof text !== "string" || !text || Buffer.byteLength(text) > maximum ||
        await snapshot(checkProfile) !== previous) invalid();
    const handle = await open(pending, "wx", 0o600);
    try {
      if (await snapshot(checkProfile, true) !== previous) invalid();
      await handle.writeFile(text);
      await handle.sync();
    } finally { await handle.close(); }
    if (await snapshot(checkProfile, true) !== previous || await readBounded(pending, maximum) !== text) invalid();
    await rename(pending, file);
    if (await snapshot(checkProfile) !== text) invalid();
  }
  if (initial !== undefined) await replace(initial);
  else previous = await snapshot();
  if (!previous) invalid();
  return Object.freeze({ text: previous, replace });
}

export async function openJournal(directory, nodeHash, version, fixture, trustedPrefix, retained) {
  const root = await realpath(directory);
  const info = await lstat(directory, { bigint: true });
  checkOwner(info);
  const name = basename(root);
  const external = /^retained-[a-f0-9]{32}$/.test(name);
  if (root !== resolve(directory) || !info.isDirectory() || (external !== (retained !== undefined)) ||
      (!external && !["journal", "witnessed"].includes(name))) invalid();
  const witnesses = [];
  if (name !== "journal") witnesses.push(join(dirname(root), "witness"));
  if (external) witnesses.push(join(await retentionParent(dirname(root), retained), name));
  const witness = witnesses.length > 0;
  const anchors = [];
  for (const path of witnesses) anchors.push({ path, ino: (await lstat(path, { bigint: true })).ino });
  // Optional host-held evidence from a prior verified scan. Never derive
  // the expected minimum from the files currently being checked.
  let minimum;
  if (trustedPrefix !== undefined) {
    if (!witness || !trustedPrefix || Object.getPrototypeOf(trustedPrefix) !== Object.prototype) invalid();
    const { count, head } = trustedPrefix;
    if (Object.keys(trustedPrefix).length !== 2 || !Object.hasOwn(trustedPrefix, "count") ||
        !Object.hasOwn(trustedPrefix, "head") || !Number.isSafeInteger(count) || count < 1 || count > limit * 2 ||
        typeof head !== "string" || !/^[0-9a-f]{64}$/.test(head)) invalid();
    minimum = Object.freeze({ count, head });
  }
  const seed = digest(JSON.stringify(["pinhive-local-prefix-v1", nodeHash, version, ...(external ? [name] : [])]));
  const extend = (head, file, hash) => digest(JSON.stringify([head, file, hash]));
  async function persist(path, text, head) {
    await append(path, text);
    if (witness) {
      const file = basename(path);
      const hash = extend(head, file, digest(text));
      for (const { path } of anchors) await append(join(path, file), hash);
    }
  }

  const checkpoint = checkpoints.get(fixture) ?? {
    root, ino: info.ino, anchors, nodeHash, version, observed: new Map(), regressed: false
  };
  if (checkpoint.root !== root || checkpoint.ino !== info.ino || checkpoint.nodeHash !== nodeHash ||
      checkpoint.version !== version || checkpoint.anchors.length !== anchors.length ||
      anchors.some(({ path, ino }, i) => checkpoint.anchors[i].path !== path || checkpoint.anchors[i].ino !== ino)) invalid();
  if (fixture) checkpoints.set(fixture, checkpoint);
  async function scan() {
    if (checkpoint.regressed) invalid();
    const snapshot = new Map();
    const names = await privateNames(root, info.ino);
    const records = new Map(), ids = new Set(), roots = new Set();
    let bytes = 0, unresolved = false;
    while (names.size) {
      const name = records.size + ".intent";
      if (unresolved || !names.delete(name)) invalid();
      const text = await read(join(root, name));
      snapshot.set(name, digest(text));
      const row = JSON.parse(text);
      const { id, cid, bytes: size, issued, executionMs } = row;
      const reviewed = external && row.scope === "reviewed-car-v1";
      const site = reviewed ? null : tierFor(cid);
      const intent = reviewed ? reviewedIntent(row, nodeHash, version) : { operation: "pin-recursive", id, nodeHash, version, cid, bytes: size,
        blocks: site?.blocks ?? (cid === directoryCid ? 5 : cid === nestedCid ? 8 : cid === importCid ? importProfile.blocks : 1),
        issued, expires: issued + 30000, ...(executionMs === undefined ? {} : siteTiming(cid)) };
      // Exact serialization rejects duplicate keys, extra fields and stale bindings.
      if (JSON.stringify(intent) !== text || typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) ||
          ids.has(id) || typeof cid !== "string" || records.has(cid) ||
          (!reviewed && (cid === directoryCid ? size !== 317 : cid === nestedCid ? size !== 6258 :
          cid === importCid ? size !== importProfile.encodedBytes : !site && parseRawFeedCid(cid) !== cid)) ||
          !Number.isSafeInteger(issued) || issued < 0 || !Number.isSafeInteger(intent.expires) ||
          !Number.isSafeInteger(size) || size < 1 || (!reviewed && !site && cid !== importCid && size > 262144) ||
          (site && (!witness || bytes || size !== site.encodedBytes)) ||
          (bytes += size) > (site?.encodedBytes ?? 1048576)) invalid();
      const identity = cidIdentity(cid);
      if (roots.has(identity)) invalid();
      roots.add(identity);
      ids.add(id);
      unresolved = !names.delete(name + ".verified");
      let verifiedAt = null, executionStarted;
      if (!unresolved) {
        const marker = await read(join(root, name + ".verified"));
        snapshot.set(name + ".verified", digest(marker));
        if (reviewed || executionMs !== undefined || marker !== digest(text)) {
          ({ verifiedAt, executionStarted } = JSON.parse(marker));
          if (verifiedAt <= 0 || !validVerificationTime(intent, verifiedAt, executionStarted) ||
              marker !== receipt(text, verifiedAt, executionStarted)) invalid();
        }
      }
      records.set(cid, { intent: Object.freeze(intent), unresolved, verifiedAt, executionStarted });
    }
    let head = seed;
    for (const anchor of anchors) {
      head = seed;
      const hashes = await privateNames(anchor.path, anchor.ino);
      if (hashes.size !== snapshot.size || (minimum && snapshot.size < minimum.count)) invalid();
      let count = 0;
      for (const [file, hash] of snapshot) {
        head = extend(head, file, hash);
        if (!hashes.delete(file) || await read(join(anchor.path, file)) !== head) invalid();
        if (++count === minimum?.count && head !== minimum.head) invalid();
      }
    }
    for (const [file, hash] of checkpoint.observed) {
      if (snapshot.get(file) !== hash) {
        checkpoint.regressed = true;
        invalid();
      }
    }
    if (checkpoint.regressed) invalid();
    checkpoint.observed = snapshot;
    const prefix = witness && snapshot.size ? Object.freeze({ count: snapshot.size, head }) : null;
    return { records, bytes, unresolved, head, prefix };
  }
  await scan();
  async function reserve(intent) {
    if (intent.scope !== undefined && (!external ||
        JSON.stringify(intent) !== JSON.stringify(reviewedIntent(intent, nodeHash, version)))) invalid();
    const state = await scan();
    if (reservationConflict(state.records, intent.cid)) throw Error("Reconcile existing intent");
    const site = intent.scope ? null : tierFor(intent.cid);
    if (site && (!witness || state.records.size || intent.bytes !== site.encodedBytes || intent.blocks !== site.blocks)) invalid();
    if (state.records.size >= limit || state.bytes + intent.bytes > (site?.encodedBytes ?? 1048576)) throw Error("Journal budget reached");
    const path = join(root, state.records.size + ".intent");
    const text = JSON.stringify(intent);
    // Competing processes must win the same exclusive slot before dispatch.
    return async guard => {
      const latest = await scan();
      requireStableJournal(state.records, latest.records);
      if (latest.unresolved || latest.records.size !== state.records.size || latest.bytes !== state.bytes) invalid();
      guard();
      await persist(path, text, latest.head);
      const stored = (await scan()).records.get(intent.cid);
      if (!stored?.unresolved || stored.intent.id !== intent.id) invalid();
      return async (verifiedAt = Date.now(), executionStarted) => {
        if (!validVerificationTime(intent, verifiedAt, executionStarted)) invalid();
        const before = await scan();
        const current = before.records.get(intent.cid);
        if (!current?.unresolved || JSON.stringify(current.intent) !== text) invalid();
        guard();
        await persist(path + ".verified", receipt(text, verifiedAt, executionStarted), before.head);
        const confirmed = (await scan()).records.get(intent.cid);
        if (!confirmed || confirmed.unresolved || confirmed.intent.id !== intent.id) invalid();
      };
    };
  }
  return Object.freeze({ scan, reserve, nodeHash, version, retained: external });
}

// Capture the independent floor before any async file checks. Never
// compare a newly read journal with a caller's mutable view of that scan.
export function captureRetainedEvidence(value) {
  const keys = ["schema", "head", "entries", "unresolved", "recordedBytes"];
  if (!value || Object.getPrototypeOf(value) !== Object.prototype || Reflect.ownKeys(value).length !== keys.length)
    invalid();
  const copy = {};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, "value")) invalid();
    copy[key] = field.value;
  }
  const { schema, head, entries, unresolved, recordedBytes } = copy;
  if (schema !== 1 || typeof head !== "string" || !/^[0-9a-f]{64}$/.test(head) ||
      !Number.isSafeInteger(entries) || entries < 0 || entries > limit ||
      typeof unresolved !== "boolean" || !Number.isSafeInteger(recordedBytes) || recordedBytes < entries ||
      (entries === 0 && (unresolved || recordedBytes !== 0))) invalid();
  return Object.freeze(copy);
}

// Host-only lifecycle evidence, taken while operations are quiescent. The
// independent pre-change snapshot must survive replacement of the package.
// A new valid entry is still unexpected during a stopped update.
export async function reviewRetainedState({ directory, nodeHash, version, retained, phase, prior }) {
  if (!retained || !/^[0-9a-f]{64}$/.test(nodeHash) || version !== "0.43.1" ||
      !["before", "after"].includes(phase) ||
      (phase === "before" ? prior !== undefined : !prior || typeof prior !== "object")) invalid();
  const expected = phase === "after" ? captureRetainedEvidence(prior) : null;
  const journal = await openJournal(directory, nodeHash, version, undefined, undefined, retained);
  const snapshot = await journal.scan();
  const evidence = captureRetainedEvidence({ schema: 1, head: snapshot.head, entries: snapshot.records.size,
    unresolved: snapshot.unresolved, recordedBytes: snapshot.bytes });
  if (expected && !Object.entries(evidence).every(([key, value]) => expected[key] === value)) invalid();
  return Object.freeze({ evidence, state: snapshot.unresolved ? "reconciliation-required" :
    phase === "before" ? "recorded" : "unchanged", writeAuthorized: false, removalAuthorized: false });
}
/* END: Private qualification journal and native decision */
