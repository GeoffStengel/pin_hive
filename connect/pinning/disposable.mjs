import { execFile, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { archiveBudget, createArchiveCheck, exportLength, labLimits, importCheck, importSections, siteCheck } from "./archive.mjs";
import { lstat, open, opendir, statfs, mkdtemp, readFile, realpath, rm, writeFile, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { CID } from "multiformats/cid";
import { base32 } from "multiformats/bases/base32";
import { fixedGraph, nestedGraph, importGraph, importProfile, importCid, tiers, tierFor, siteGraph, siteTiming } from "./graph.mjs";
import { createJournal, createWitnessedJournal, nativeApproval } from "./journal.mjs";

/* START: Fixed offline Windows qualification. No existing repository or arbitrary commands. */
const registered = new WeakMap();
export async function reviewDisposable(fixture, intent, signal) {
  check(registered.has(fixture) && intent.cid === fixture.cid && intent.nodeHash === fixture.nodeHash &&
    intent.bytes === fixture.bytes && intent.version === "0.43.1" && intent.blocks === fixture.count, "approval scope");
  console.log("Native review requested at", Date.now() - intent.issued, "ms");
  const id = await nativeApproval(intent, signal, true);
  console.log("Native review returned at", Date.now() - intent.issued, "ms. Accepted:", id === intent.id);
  if (id === intent.id && !signal.aborted) registered.set(fixture, intent);
  return id;
}
export const isDisposable = fixture => registered.has(fixture);
// The public-facing result stays unavailable on any readback failure. Keep
// only bounded categories for the offline harness, never paths or raw errors.
export function readbackFailure(error) {
  if (error?.overflow === true) return "output-limit";
  const message = error?.message;
  if (/^Storage monitor stopped (block|dag|id|pin) \((ENOENT|EPERM|EACCES|unknown|tree depth|tree entries|tree links|scratch budget|free space)\)$/.test(message)) return message;
  if (/^Offline command failed: (block|dag|id|pin)$/.test(message)) return message;
  if (["Content mismatch", "Staging limit", "Pin state changed", "Version changed",
    "Disposable check failed: identity", "Disposable check failed: inventory",
    "Disposable check failed: block readback", "Disposable check failed: command budget"].includes(message)) return message;
  return "verification-failed";
}
const hash = data => createHash("sha256").update(data).digest("hex");
export const binaryHash = "4ef1abe407a1abaa18b09c7abb65bcde1ecb4fbb0bb4a5a417dac3c74218f7b8";
export async function qualifiedKubo() {
  check(process.platform === "win32", "Windows");
  const exe = join(homedir(), "AppData/Local/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe");
  check(await realpath(exe) === exe && (await lstat(exe)).isFile(), "binary path");
  const digest = createHash("sha256");
  for await (const part of createReadStream(exe)) digest.update(part);
  check(digest.digest("hex") === binaryHash, "binary hash");
  return exe;
}

export function disposableEnvironment(root) {
  return { SystemRoot: process.env.SystemRoot, HOME: root, USERPROFILE: root,
    TEMP: root, TMP: root, APPDATA: root, LOCALAPPDATA: root, IPFS_PATH: join(root, "repo") };
}
function check(ok, label) {
  if (!ok) throw Error("Disposable check failed: " + label);
}
async function absent(path) {
  try { await lstat(path); return false; }
  catch (error) { if (error.code === "ENOENT") return true; throw error; }
}

// Bound the entire scratch tree, including datastore churn and the journal.
// These checkpoints cannot impose an OS quota while a command is running.
export async function diskCheckpoint(root, tier) {
  if (tier) check(tiers.includes(tier), "scratch profile");
  const maxScratch = tier ? BigInt(tier.mb + 16) * 1000000n : 8n * 1024n * 1024n;
  const { bsize, bavail } = await statfs(root, { bigint: true });
  check(bsize > 0n && bsize * bavail >= 32n * 1024n * 1024n, "free space");
  const store = join(root, "repo", "blocks"), temporary = join(store, ".temp");
  let entries = 0, bytes = 0n;
  async function visit(path, depth) {
    check(depth <= 8, "tree depth");
    // Check short-lived siblings (especially repo.lock) before walking
    // hundreds of shards. Stat each deferred directory just before descent.
    const folders = [];
    async function account(child, directory) {
      const info = await lstat(child, { bigint: true });
      check(directory ? info.isDirectory() : info.isFile() && info.nlink === 1n, "tree links");
      bytes += ((info.size + bsize - 1n) / bsize + 1n) * bsize;
      check(bytes <= maxScratch, "scratch budget");
    }
    for await (const entry of await opendir(path)) {
      check(++entries <= (tier ? 256 + 2 * tier.blocks : 256) && !entry.isSymbolicLink(), "tree entries");
      const child = join(path, entry.name);
      if (entry.isDirectory() && path === temporary) {
        // Batch directories can disappear as soon as Kubo moves the last block.
        await account(child, true);
        await visit(child, depth + 1);
      } else if (entry.isDirectory()) folders.push(child);
      else await account(child, false);
    }
    async function descend(child) {
      await account(child, true);
      await visit(child, depth + 1);
    }
    if (tier && path === store) {
      // Only fan out across sibling FlatFS shards. Share the same entry
      // and byte counters. Drain the entire group before propagating errors.
      const shards = [];
      for (const child of folders) {
        if (/^[A-Z2-7]{2}$/.test(basename(child))) shards.push(child);
        else await descend(child);
      }
      for (let i = 0; i < shards.length; i += 4) {
        const group = await Promise.allSettled(shards.slice(i, i + 4).map(descend));
        const errors = group.filter(item => item.status === "rejected");
        check(errors.length <= 1, "multiple scan errors");
        if (errors.length) throw errors[0].reason;
      }
    } else for (const child of folders) await descend(child);
  }
  await visit(root, 0);
  return Number(bytes);
}

// Even offline reads rotate LevelDB metadata, remove repo.lock and create
// temporary files. Only these observed transient paths may trigger a rescan.
// Never retry the command, skip a file or accept an incomplete scan.
function scratchCategory(root, path) {
  if (typeof path !== "string") return "unknown";
  const repo = join(root, "repo"), parent = dirname(path), name = basename(path);
  if (parent === repo && /^(?:repo\.lock|writetest\d{1,12})$/.test(name)) return "lock-or-probe";
  if (parent === join(repo, "datastore") &&
      /^(?:\d{6}\.log|MANIFEST-\d{6}|CURRENT\.\d{1,12})$/.test(name)) return "rotating-log";
  if (dirname(parent) === join(repo, "blocks") && /^temp-\d{1,12}$/.test(name)) {
    if (/^[A-Z2-7]{2}$/.test(basename(parent))) return "shard-temp";
    if (basename(parent) === ".temp") return "flatfs-temp";
    return "other-temp";
  }
  if (parent === join(repo, "datastore")) return "other-datastore";
  if (parent === repo) return "other-repo";
  if (parent === join(repo, "blocks")) return name === ".temp" ? "temp-directory" : "blocks-entry";
  if (parent === join(repo, "blocks", ".temp")) return "temp-entry";
  if (dirname(parent) === join(repo, "blocks")) return name.endsWith(".data") ? "block-file" : "shard-entry";
  return "unclassified";
}

// Diagnostic only. Never log paths, identifiers or arbitrary file names.
export function pathShape(root, path) {
  if (typeof path !== "string" || !path.startsWith(root + "\\")) return "external";
  return path.slice(root.length + 1).split("\\").slice(0, 8).map(name => {
    if (["repo", "blocks", ".temp", "datastore"].includes(name)) return name;
    if (/^[A-Z2-7]{2}$/.test(name)) return "shard";
    if (/^[A-Z2-7]{55}\.data$/.test(name)) return "block";
    if (/^(temp|batch|put|flatfs)-\d{1,12}$/.test(name)) return name.split("-")[0] + "-N";
    return name.slice(0, 70).replace(/[A-Za-z]+/g, "a").replace(/\d+/g, "N").replace(/[^aN.-]/g, "_");
  }).join("/");
}

export function blockFile(blocks, part) {
  const key = base32.baseEncode(part.cid.multihash.bytes).toUpperCase();
  return join(blocks, key.slice(-3, -1), key + ".data");
}

// Only during a fixed website import. A vanished batch entry must be an
// approved block already present under its canonical FlatFS key. Never
// rescan on a missing final file, unmatched name, link or failed digest.
function batchDirectory(blocks, path) {
  return dirname(path) === join(blocks, ".temp") && /^[A-Za-z]{1,16}-\d{1,20}-\d{1,20}$/.test(basename(path));
}
async function completedMove(root, path, parts) {
  const blocks = join(root, "repo", "blocks");
  const batch = dirname(path), name = basename(path);
  if (!parts || !batchDirectory(blocks, batch) ||
      !/^[A-Z2-7]{55}\.data$/.test(name)) return false;
  const part = parts.find(item => basename(blockFile(blocks, item)) === name);
  if (!part) return false;
  return verifiedShard(blocks, part);
}
async function verifiedShard(blocks, part) {
  const dest = blockFile(blocks, part);
  if (await realpath(dest) !== dest) return false;
  const info = await lstat(dest);
  const size = part.bytes.length;
  if (!info.isFile() || info.nlink !== 1 || info.size !== size || size > 262144) return false;
  const file = await open(dest, "r");
  try {
    const data = Buffer.alloc(size + 1);
    const { bytesRead } = await file.read(data, 0, data.length, 0);
    return bytesRead === size && hash(data.subarray(0, size)) === Buffer.from(part.cid.multihash.digest).toString("hex");
  } finally { await file.close(); }
}

export async function sampleScratch(root, scan = diskCheckpoint, settled = Promise.resolve(), importingParts, completed) {
  try { return { bytes: await scan(root), rescanned: false }; }
  catch (error) {
    if (error.code !== "ENOENT" || error.syscall !== "lstat" || typeof error.path !== "string") throw error;
    const transient = ["lock-or-probe", "rotating-log", "shard-temp", "flatfs-temp"].includes(scratchCategory(root, error.path));
    const blocks = join(root, "repo", "blocks");
    const directory = importingParts?.length && completed && batchDirectory(blocks, error.path);
    if (!transient && !directory && !(await completedMove(root, error.path, importingParts))) throw error;
    // Exit removes several files in succession. Prefer a settled tree, but
    // never let a stalled command postpone the sole rescan indefinitely.
    const exit = await Promise.race([settled, delay(transient ? 50 : 250)]);
    if (directory) {
      if (exit !== 0 || !completed()) throw error;
      for (const part of importingParts) if (!(await verifiedShard(blocks, part))) throw error;
    }
    try {
      const bytes = await scan(root);
      if (!transient && !directory && !(await completedMove(root, error.path, importingParts))) throw error;
      if (!transient) console.log("Validated FlatFS move", directory ? "whole manifest" : "individual block");
      return { bytes, rescanned: true };
    }
    catch (failure) { failure.rescanFailed = true; throw failure; }
  }
}

// Only the fixed dag export command uses incremental stdout. Account for
// rejected chunks as well. Never release the lease on an early parser error.
function startExport(exe, args, options, signal, limit, expected, totals, accept, reject) {
  const parser = tierFor(args.at(-1)) ? siteCheck(args.at(-1), signal) : args.at(-1) === importCid ? importCheck(signal, expected) :
    createArchiveCheck(args.at(-1), { archiveBytes: limit }, signal, expected);
  const child = spawn(exe, args, options);
  let failed = false, stdout = 0, stderr = 0;
  const fail = () => {
    failed = true;
    if (!child.killed && child.pid) child.kill();
  };
  child.on("error", fail);
  child.stdout.on("error", fail);
  child.stderr.on("error", fail);
  child.stdout.on("data", chunk => {
    stdout += chunk.length;
    totals.received += chunk.length;
    if (!failed) {
      try { parser.push(chunk); }
      catch { fail(); }
    }
  });
  child.stderr.on("data", chunk => {
    stderr += chunk.length;
    totals.stderr += chunk.length;
    if (stderr > Math.min(limit, labLimits.outputBytes)) fail();
  });
  child.once("close", code => {
    const usage = parser.usage();
    totals.admitted += usage.admitted;
    totals.largestFrame = Math.max(totals.largestFrame, usage.largestFrame);
    try {
      signal?.throwIfAborted();
      check(!failed && !child.killed && code === 0 && child.stdout.readableEnded &&
        child.stderr.readableEnded && stdout === limit, "export completion");
      accept(parser.finish());
    } catch {
      const failure = Error("Offline command failed: dag");
      failure.overflow = stdout > limit || stderr > Math.min(limit, labLimits.outputBytes);
      reject(failure);
    }
  });
  return child;
}

// The full directory workflow includes one confirmation and two reopened
// readbacks. Reject insufficient local budgets before creating a repository.
export function planDirectoryExports(graph, preferences) {
  const importing = graph.cid === importCid ? importProfile : tierFor(graph.cid);
  const limits = importing ? { ...importing, archiveBytes: 3 * importing.archiveBytes } : archiveBudget(preferences);
  if (importing) check(preferences === undefined, "fixed import limits");
  const perPass = exportLength(graph.cid, graph.blocks);
  const required = perPass * 3;
  check((importing ? perPass === importing.archiveBytes : perPass <= labLimits.outputBytes) && required <= limits.archiveBytes &&
    (graph.encodedBytes ?? graph.bytes.length) <= limits.encodedBytes && graph.blocks.length <= limits.blocks, "directory budget");
  let reserved = 0;
  return Object.freeze({
    reserve() {
      check(reserved + perPass <= required, "export budget");
      reserved += perPass;
      return perPass;
    },
    reserved: () => reserved
  });
}

// Short-lived diagnostic for generated sites only. Read resource counters
// solely for the sequential child PIDs we launch. No process enumeration.
function sampleChildren() {
  const script = `
    $ErrorActionPreference = 'Stop'
    $peak = 0L
    $cpu = 0L
    $count = 0
    while ($null -ne ($line = [Console]::ReadLine())) {
      $child = $null
      $last = 0L
      try {
        $child = [Diagnostics.Process]::GetProcessById([int]$line)
        if ($child.ProcessName -ne 'ipfs') { continue }
        for ($i = 0; $i -lt 300; $i++) {
          $child.Refresh()
          $peak = [Math]::Max($peak, $child.PeakWorkingSet64)
          $last = $child.TotalProcessorTime.Ticks
          if ($i -eq 0) { $count++ }
          if ($child.WaitForExit(20)) { break }
        }
      } catch {} finally {
        $cpu += $last
        if ($child) { $child.Dispose() }
      }
    }
    [Console]::WriteLine("$count $cpu $peak")
  `;
  const done = Promise.withResolvers();
  const child = execFile(join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, timeout: 120000, maxBuffer: 1024 }, (error, stdout) => {
      if (error || !/^\d+ \d+ \d+$/.test(stdout.trim())) done.resolve(null);
      else {
        const [sampled, ticks, peakBytes] = stdout.trim().split(" ").map(Number);
        done.resolve({ sampled, cpuMs: ticks / 10000, peakBytes });
      }
    });
  child.stdin.on("error", () => {});
  return {
    observe(pid) { if (Number.isInteger(pid) && child.stdin.writable) child.stdin.write(pid + "\n"); },
    async finish() { child.stdin.end(); return done.promise; }
  };
}

// Explicit timeout owner for the measured import. First stop reason wins,
// even if termination also closes the pipe and triggers other callbacks.
export function importWatch(child, limit, counters, started = performance.now()) {
  check(limit === 5000 || limit === 12000, "child deadline");
  let closed = false, cause, cutoffBytes;
  const stop = reason => {
    if (closed || cause) return;
    cause = reason;
    if (!child.killed) child.kill();
  };
  const remaining = ms => Math.max(1, ms - (performance.now() - started));
  const cutoff = setTimeout(() => { cutoffBytes = counters.pipeWritten; }, remaining(5000));
  const timeout = setTimeout(() => stop("child-timeout"), remaining(limit));
  const done = new Promise(resolve => {
    child.once("error", () => { cause ??= "child-error"; });
    child.once("close", (code, signal) => {
      closed = true;
      clearTimeout(timeout);
      clearTimeout(cutoff);
      const elapsed = performance.now() - started;
      cause ??= elapsed >= limit ? "late-close" : child.killed ? "other-kill" :
        signal ? "signal" : code === 0 ? "complete" : "nonzero-exit";
      resolve({ cause, code, signalled: Boolean(signal), limit, elapsed: Math.round(elapsed), cutoffBytes });
    });
  });
  return { stop, done };
}

export async function withDisposable(run, mode = "normal", onStaged, preferences) {
  const partial = mode === "directory-cancel" || mode === "directory-stop";
  const probe = mode === "read-probe";
  const tier = tiers.find(item => mode === "site-" + item.mb);
  const profile = tier ?? importProfile;
  const importing = Boolean(tier) || mode === "car-import" || mode === "car-cancel";
  const batched = importing || mode === "directory-export" || mode === "nested-export";
  check(batched || preferences === undefined, "budget scope");
  check(partial ? typeof onStaged === "function" : batched || ["normal", "lost", "interrupt", "directory", "limits", "read-probe", "export-probe", "import-help"].includes(mode), "mode");
  const temp = await realpath(tmpdir());
  if (tier) {
    const { bsize, bavail } = await statfs(temp, { bigint: true });
    check(bsize * bavail >= BigInt(2 * tier.mb + 64) * 1000000n, "tier free space");
    console.log("Tier MB / free MB", tier.mb, Number(bsize * bavail / 1000000n));
  }
  const graph = tier ? await siteGraph(tier.mb) : importing ? await importGraph() :
    mode === "nested-export" ? await nestedGraph() : await fixedGraph(partial || batched || mode === "directory");
  const { cid, bytes: data, blocks: parts, files: entries } = graph;
  const contentBytes = graph.encodedBytes ?? data.length;
  if (tier) check(cid === tier.cid && contentBytes === tier.encodedBytes && parts.length === tier.blocks &&
    entries.length === tier.files, "site binding");
  const exportPlan = batched ? planDirectoryExports(graph, preferences) : null;
  if (mode === "nested-export") check(exportLength(cid, parts) === 6621, "native readback allowance");
  let confirmed = 0, cancelled = false, progress, pinStarted = false;
  let interrupted = false, lost = false;
  const exe = await qualifiedKubo();
  const parent = await mkdtemp(join(temp, "pinhive-offline-"));
  let pending, fixture, calls = 0, configHash, highWater = 0, inputBytes = 0, outputBytes = 0;
  let samples = 0, rescans = 0;
  const exports = { received: 0, admitted: 0, stderr: 0, largestFrame: 0 };
  const transfer = { attempted: 0, pipeWritten: 0, admitted: 0, verified: 0 };
  const cpu = process.cpuUsage();
  const timing = { total: 0, staging: 0, exports: 0, audit: 0 };
  const started = performance.now();
  let peakRss = process.memoryUsage.rss(), counters;
  try {
    if (tier) counters = sampleChildren();
    const root = await createJournal(parent); // Reuse owner-only creation for the entire lab.
    const directory = importing ? await createWitnessedJournal(root) : await createJournal(root);
    const repo = join(root, "repo");
    const config = join(repo, "config");
    const env = disposableEnvironment(root);
    const scans = { count: 0, total: 0, longest: 0 };
    const scan = async path => {
      const start = performance.now();
      try { return await diskCheckpoint(path, tier); }
      finally {
        const elapsed = performance.now() - start;
        scans.count++;
        scans.total += elapsed;
        scans.longest = Math.max(scans.longest, elapsed);
      }
    };
    async function measure() {
      highWater = Math.max(highWater, await scan(root));
    }
    async function guard() {
      check(await realpath(root) === root && await absent(join(repo, "api")), "isolation");
      await measure();
      if (configHash) {
        check(await realpath(repo) === repo && await realpath(config) === config &&
          hash(await readFile(config)) === configHash, "repository changed");
      } else check(await absent(repo), "new repository");
    }
    async function cli(args, signal, input, outputLimit = labLimits.outputBytes, expected) {
      const largeExport = importing && expected === parts && args[2] === cid;
      const importingCar = importing && args[0] === "dag" && args[1] === "import";
      check(Number.isSafeInteger(outputLimit) && outputLimit > 0 &&
        (largeExport ? outputLimit === profile.archiveBytes : outputLimit <= labLimits.outputBytes), "output budget");
      check(!pending && calls < labLimits.commands, "command budget");
      const completion = Promise.withResolvers();
      pending = completion.promise;
      let timer, sample, stopped = false, monitorFailure, watch;
      const importLimit = importingCar && siteTiming(cid)?.importMs;
      const waits = { samples: 0, monitor: 0, longestMonitor: 0, pipe: 0, longestPipe: 0, paused: 0 };
      try {
        await guard();
        signal?.throwIfAborted();
        if (expected) check(args.length === 3 && args[0] === "dag" && args[1] === "export" && !input, "export scope");
        if (importingCar) {
          check(!input && !inputBytes && transfer.admitted === profile.archiveBytes, "import reservation");
          inputBytes = contentBytes;
        }
        if (input) {
          // Debit the full attempted block before spawn, including interrupted writes.
          check(args[0] === "block" && args[1] === "put" && inputBytes + input.length <= data.length, "payload budget");
          inputBytes += input.length;
        }
        calls++;
        const commandStart = performance.now();
        const output = await new Promise((accept, reject) => {
          const argv = ["--offline", "--repo-dir=" + repo, ...args];
          const options = { cwd: root, env, windowsHide: true, timeout: importLimit ? 0 : 5000 };
          const child = expected ? startExport(exe, argv, options, signal, outputLimit, expected, exports, accept, reject) :
            execFile(exe, argv, { ...options, maxBuffer: outputLimit, encoding: "buffer" },
            (error, stdout) => {
              if (!error) return accept(stdout);
              const failure = Error("Offline command failed: " + args[0]);
              failure.overflow = error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
              reject(failure);
            });
          counters?.observe(child.pid);
          if (mode === "interrupt" && args[0] === "pin" && args[1] === "add") {
            // Target only the just-spawned disposable command. Wait for close
            // before allowing the read-only recovery probe.
            child.once("spawn", () => { interrupted = child.kill("SIGKILL"); });
          }
          if (importLimit) watch = importWatch(child, importLimit, transfer, commandStart);
          const stop = () => {
            if (!watch) return child.kill();
            watch.stop(monitorFailure ? "storage-monitor" : signal.aborted ?
              (signal.reason?.name === "TimeoutError" ? "execution-timeout" : "cancelled") : "pipe-error");
          };
          const settled = Promise.withResolvers();
          child.once("close", settled.resolve);
          // Short transfers are checked at the boundaries. Longer commands
          // also get a non-overlapping monitor, including stalled transfers.
          let scanning = false, pauseAt = Infinity, due = Infinity, resume, pausedAt;
          function schedule(milliseconds) {
            due = performance.now() + milliseconds;
            // Stop feeding the pipe shortly before a large import sample.
            // Leave its original due time intact. Do not starve a slow scan.
            pauseAt = milliseconds > 80 ? due - 60 : Infinity;
            timer = setTimeout(poll, milliseconds);
          }
          const poll = () => {
            scanning = true;
            samples++;
            const started = performance.now();
            const manifest = tier && importingCar ? parts : undefined;
            const completed = () => !child.killed && !signal?.aborted && child.stdin.writableFinished &&
              transfer.pipeWritten === profile.archiveBytes;
            sample = sampleScratch(root, scan, settled.promise, manifest, completed).then(({ bytes, rescanned }) => {
              highWater = Math.max(highWater, bytes);
              if (rescanned) rescans++;
              if (!stopped) schedule(Math.max(1, (probe ? 15 : 250) - (performance.now() - started)));
            }, error => {
              // Keep paths private. Any unresolved scan failure stops the command.
              const reason = /^E[A-Z]+$/.test(error?.code) ? error.code :
                /^Disposable check failed: ([a-z ]+)$/.exec(error?.message)?.[1] ?? "unknown";
              monitorFailure = Error("Storage monitor stopped " + args[0] + " (" + reason + ")");
              console.log("Monitor sample", samples, reason, scratchCategory(root, error.path),
                { rescans, second: !!error.rescanFailed, shape: pathShape(root, error.path),
                  syscall: ["lstat", "opendir", "readdir"].includes(error.syscall) ? error.syscall : "other" });
              stop();
            }).finally(() => {
              const elapsed = performance.now() - started;
              waits.samples++;
              waits.monitor += elapsed;
              waits.longestMonitor = Math.max(waits.longestMonitor, elapsed);
              scanning = false;
              const next = resume;
              resume = undefined;
              if (next) waits.paused += performance.now() - pausedAt;
              if (next && !stopped && !monitorFailure) queueMicrotask(next);
            });
          };
          schedule(probe && configHash ? 15 : 250);
          signal?.addEventListener("abort", stop, { once: true });
          child.once("close", () => signal?.removeEventListener("abort", stop));
          child.stdin.on("error", stop);
          if (importingCar) {
            // One section in flight. Never send EOF until the exact CAR is
            // written. Abort this command only, keeping recovery read-only.
            const sections = importSections(graph);
            let section = 0;
            const send = error => {
              if (error || signal.aborted || child.killed || monitorFailure || stopped) return stop();
              // Backpressure while monitoring a large import. Stop writing
              // until the full sample (including any rescan) completes.
              if (tier && (scanning || performance.now() >= pauseAt)) {
                pausedAt = performance.now();
                resume = send;
                return;
              }
              const next = sections.next();
              if (next.done) {
                if (transfer.pipeWritten !== profile.archiveBytes) return stop();
                if (tier) {
                  // Sample before EOF can trigger the final FlatFS batch.
                  // The regular timer continues to cover a stalled commit.
                  clearTimeout(timer);
                  pausedAt = performance.now();
                  resume = () => {
                    if (monitorFailure || signal.aborted || child.killed || stopped) return stop();
                    child.stdin.end();
                  };
                  schedule(Math.max(1, Math.min(60, due - performance.now())));
                  return;
                }
                child.stdin.end();
                return;
              }
              const chunk = next.value;
              if (transfer.attempted + chunk.length > profile.archiveBytes) return stop();
              transfer.attempted += chunk.length;
              const writeStart = performance.now();
              child.stdin.write(chunk, failure => {
                const elapsed = performance.now() - writeStart;
                waits.pipe += elapsed;
                waits.longestPipe = Math.max(waits.longestPipe, elapsed);
                if (failure) return stop();
                transfer.pipeWritten += chunk.length;
                if (++section === 25 && mode === "car-cancel") {
                  cancelled = true;
                  importCancel.abort();
                } else send();
              });
            };
            child.once("spawn", send);
          } else if (mode === "directory-stop" && args[1] === "put" && confirmed === 2) {
            // Withhold EOF so the third block cannot complete before termination.
            child.once("spawn", () => {
              child.stdin.write(input.subarray(0, 1), error => {
                if (!error) interrupted = child.kill("SIGKILL");
              });
            });
          } else child.stdin.end(input);
        });
        const elapsed = performance.now() - commandStart;
        if (watch) check((await watch.done).cause === "complete", "import termination");
        timing.total += elapsed;
        if (expected) timing.exports += elapsed;
        if (args[0] === "cat" || args[1] === "verify") timing.audit += elapsed;
        if (input || importingCar || args[1] === "add") timing.staging += elapsed;
        peakRss = Math.max(peakRss, process.memoryUsage.rss());
        stopped = true;
        clearTimeout(timer);
        await sample;
        if (monitorFailure) throw monitorFailure;
        await measure();
        outputBytes += expected ? outputLimit : output.length;
        signal?.throwIfAborted();
        check(await absent(join(repo, "api")), "API descriptor");
        if (args[1] === "put" || args[1] === "add") console.log("Offline command completed:", args[0], args[1]);
        return output;
      } finally {
        stopped = true;
        clearTimeout(timer);
        await sample;
        if (watch) console.log("Import exit and waits (ms)", await watch.done,
          Object.fromEntries(Object.entries(waits).map(([key, value]) => [key, Math.round(value)])));
        completion.resolve();
        pending = undefined;
        if (monitorFailure) throw monitorFailure;
      }
    }
    const text = async (...args) => (await cli(...args)).toString().trim();
    check(await text(["version", "--number"]) === "0.43.1", "version");
    if (mode === "import-help") {
      const help = await text(["dag", "import", "--help"]);
      check(help.includes("--pin-roots"), "import capability");
      console.log(help.split("\n").filter(line => /--pin-roots|--silent|stdin|--stats/.test(line)).join("\n"));
      return;
    }
    await cli(["init", "--empty-repo=true", "--profile=autoconf-off"]);
    check(await realpath(repo) === repo && (await readFile(join(repo, "version"), "utf8")).trim() === "18", "format");
    const settings = JSON.parse(await readFile(config));
    check(settings.AutoConf.Enabled === false, "autoconf");
    settings.Addresses = { API: "", Gateway: "", Swarm: [] };
    settings.Bootstrap = [];
    settings.Peering = { Peers: [] };
    settings.Routing = { Type: "none" };
    settings.Discovery = { MDNS: { Enabled: false } };
    const encoded = JSON.stringify(settings);
    await writeFile(config, encoded);
    configHash = hash(encoded);
    const ID = settings.Identity.PeerID;
    let verifiedExports = 0;
    const importCancel = new AbortController();
    const pins = async signal => (await text(["pin", "ls", "--type=recursive", "-q"], signal)).split(/\s+/).filter(Boolean);
    const blocks = join(repo, "blocks");
    const inventory = async () => (await readdir(blocks, { recursive: true })).filter(file => file.endsWith(".data"));
    const blockPath = part => blockFile(blocks, part);
    // Establish identity before taking the one baseline recursive inventory.
    // The fixed five-block flow including two full reopen checks uses all
    // 48 commands. Each later observation still rechecks both ID and pins.
    check(await text(["id", "--format=<id>"]) === ID, "identity");
    const initial = await pins();
    check(initial.length === 1 && !initial.includes(cid), "initial pins");
    async function inspect(target, signal) {
      check(target === cid && await text(["id", "--format=<id>"], signal) === ID, "identity");
      const list = await pins(signal);
      check(list.includes(initial[0]) && list.every(value => value === initial[0] || value === cid), "inventory");
      return { ID, version: "0.43.1", pin: list.includes(cid) ? "recursive" : "unpinned" };
    }
    const baseline = await inventory();
    check(baseline.length === 1, "baseline inventory");
    for (const part of parts) check(await absent(blockPath(part)), "target absent");
    if (mode === "limits" || mode === "export-probe" || probe) {
      // Exercise the installed CLI against only its built-in empty-directory block.
      const original = CID.parse(initial[0]);
      const args = ["block", "get", original.toString()];
      const expected = Buffer.from([10, 2, 8, 1]);
      if (mode === "export-probe") {
        const target = original.toString(), blocks = [{ cid: original, bytes: expected }];
        const limit = exportLength(target, blocks);
        const read = cap => cli(["dag", "export", target], undefined, undefined, cap, blocks);
        check((await read(limit)).equals(expected), "bootstrap archive");
        let refused = false;
        try { await read(limit - 1); }
        catch (error) { refused = error.overflow === true; }
        check(refused, "archive output limit");
        check(inputBytes === 0 && (await inventory()).join() === baseline.join() &&
          (await pins()).join() === initial.join(), "unchanged export baseline");
        console.log("Verified streamed archive and one-byte-short refusal", { limit, calls, inputBytes, exports });
        return;
      }
      if (probe) {
        // No target, approval or writer. Reproduce the read-only command
        // sequence with the pin Kubo supplies in an empty repository.
        for (let pass = 1; pass <= 3; pass++) {
          const signal = AbortSignal.timeout(30000);
          const before = await inspect(cid, signal);
          const block = await cli(args, signal, undefined, expected.length);
          check(block.equals(expected) && hash(block) === Buffer.from(original.multihash.digest).toString("hex"),
            "bootstrap block");
          const after = await inspect(cid, signal);
          check(before.pin === "unpinned" && after.pin === "unpinned" && !inputBytes &&
            (await inventory()).join() === baseline.join(), "read-only probe");
          console.log("Read-only sequence", pass, { calls, samples, rescans, highWater });
        }
        return;
      }
      const bytes = await cli(args, undefined, undefined, expected.length);
      check(bytes.equals(expected) && hash(bytes) === Buffer.from(original.multihash.digest).toString("hex"),
        "bootstrap block");
      let refused = false;
      try { await cli(args, undefined, undefined, expected.length - 1); }
      catch (error) { refused = error.overflow === true; }
      check(refused && inputBytes === 0 && (await inventory()).length === 1 &&
        (await pins()).join() === initial.join(), "bounded read refusal");
      console.log("Exact four-byte read verified. Three-byte limit refused. No writer created.",
        { calls, inputBytes, highWater });
      return;
    }
    async function verifyStorage(count = parts.length, signal) {
      signal?.throwIfAborted();
      await measure();
      const files = await inventory();
      check(files.length === baseline.length + count && files.includes(baseline[0]), "block count");
      for (const part of parts.slice(0, count)) {
        signal?.throwIfAborted();
        const path = blockPath(part);
        const expected = part.bytes;
        check((await lstat(path)).size === expected.length, "block size");
        const raw = await readFile(path);
        check(raw.equals(expected) && hash(raw) === Buffer.from(part.cid.multihash.digest).toString("hex"),
          "independent blockstore");
      }
    }
    const stream = load => new ReadableStream({ async start(controller) {
      controller.enqueue(await load());
      controller.close();
    } });
    let dispatched = false, admission;
    const siteTimings = [];
    fixture = Object.freeze({
      cid, directory, nodeHash: hash(ID), bytes: contentBytes, count: parts.length, inspect,
      async prepareSite(signal) {
        check(tier && !admission, "site admission");
        const parser = siteCheck(cid, signal);
        let n = 0;
        for (const chunk of importSections(graph)) {
          parser.push(chunk);
          if (++n % 8 === 0) await delay(0, undefined, { signal });
        }
        admission = parser.finish();
        transfer.admitted = admission.archiveBytes;
        return admission;
      },
      async readSite(signal) {
        check(tier, "site readback");
        const start = performance.now();
        const observed = await cli(["dag", "export", cid], signal, undefined, exportPlan.reserve(), parts);
        siteTimings.push(Math.round(performance.now() - start));
        verifiedExports++;
        transfer.verified += observed.encodedBytes;
        return observed;
      },
      retrieve: () => stream(() => Buffer.from(data)),
      offline: (target, signal) => stream(async () => {
        check(target === cid, "block");
        if (batched) {
          const observed = await cli(["dag", "export", cid], signal, undefined, exportPlan.reserve(), parts);
          verifiedExports++;
          transfer.verified += observed.length;
          return observed;
        }
        const chunks = [];
        for (const part of parts) {
          const bytes = await cli(["block", "get", part.cid.toString()], signal, undefined, part.bytes.length);
          check(bytes.equals(part.bytes), "block readback");
          chunks.push(bytes);
        }
        return Buffer.concat(chunks);
      }),
      usage: () => ({ calls, attemptedPayload: inputBytes, stdoutBytes: outputBytes, estimatedPeak: highWater, transfer: { ...transfer },
        samples, rescans, verifiedExports, exports: { ...exports, reserved: exportPlan?.reserved() } }),
      drained: () => progress ?? pending,
      async commit(intent, bytes, signal, guardExecution) {
        guardExecution();
        console.log("Dispatch reached at", Date.now() - intent.issued, "ms");
        check(!dispatched && registered.get(fixture) === intent && Date.now() < intent.expires &&
          intent.cid === cid && (tier ? admission && bytes === admission : bytes.equals(data)), "fixed input");
        dispatched = true;
        // UnixFS add produced an extra metadata block even with raw leaves.
        if (importing) {
          let checked = admission;
          if (!tier) {
            const parser = importCheck(signal);
            for (const chunk of importSections(graph)) parser.push(chunk);
            checked = parser.finish();
          }
          check(checked.blocks === parts.length && checked.encodedBytes === contentBytes &&
            checked.archiveBytes === profile.archiveBytes && checked.files === entries.length, "CAR admission");
          transfer.admitted = checked.archiveBytes;
          await cli(["dag", "import", "--pin-roots=false", "--fast-provide-root=false", "--silent"],
            AbortSignal.any([signal, importCancel.signal]));
          check((tier || mode === "car-import") && transfer.pipeWritten === checked.archiveBytes, "import completion");
          await verifyStorage(parts.length, signal);
          check(await text(["pin", "ls", "--type=direct", "-q"], signal) === "", "unexpected direct pin");
        } else for (const [index, part] of parts.entries()) {
          check(Date.now() < intent.expires, "expired staging");
          const returned = await text(["block", "put", "--cid-codec=" + part.codec, "--mhtype=sha2-256", "--pin=false"],
            signal, part.bytes);
          check(CID.parse(returned).toV1().equals(part.cid), "block put");
          await verifyStorage(index + 1);
          confirmed = index + 1;
          if (partial && confirmed === 2) {
            progress = onStaged();
            try { await progress; } finally { progress = undefined; }
            cancelled = signal.aborted;
            signal.throwIfAborted();
            check(mode === "directory-stop", "expected cancellation");
          }
        }
        check((await inspect(cid, signal)).pin === "unpinned", "pre-pin");
        // pin add has no quiet flag. Verify status independently of its display text.
        guardExecution();
        check(intent.executionMs !== undefined || Date.now() < intent.expires, "expired pin");
        check(!partial, "incomplete staging");
        pinStarted = true;
        await cli(["pin", "add", "--recursive=true", cid], signal);
        if (mode === "lost") {
          lost = true;
          throw Error("Simulated loss after successful pin command");
        }
        // The coordinator immediately checks identity and recursive status
        // both before and after offline readback. Audit remains independent.
      }
    });
    registered.set(fixture, null);
    const audit = async () => {
      check(dispatched && (mode !== "interrupt" || interrupted) && (mode !== "lost" || lost), "fault injection");
      const status = (await inspect(cid)).pin;
      if (partial) {
        check(confirmed === 2 && !pinStarted && status === "unpinned", "partial staging state");
        check(mode === "directory-stop" ? interrupted : cancelled, "directory fault");
        await verifyStorage(confirmed);
        for (const part of parts.slice(0, confirmed)) {
          const stored = await cli(["block", "get", part.cid.toString()], undefined, undefined, part.bytes.length);
          check(stored.equals(part.bytes), "partial readback");
        }
        for (const part of parts.slice(confirmed)) check(await absent(blockPath(part)), "unexpected block");
        check(await text(["pin", "verify", "--quiet"]) === "", "existing pin verification");
        await verifyStorage(confirmed);
        console.log("Verified two staged chunks, three absent blocks and no recursive directory pin.");
        return status;
      }
      if (mode === "car-cancel" || (tier && status === "unpinned")) {
        if (!tier) check(cancelled && !pinStarted && status === "unpinned" && transfer.pipeWritten < transfer.admitted,
          "expected interrupted import");
        const files = await inventory();
        check(files.includes(baseline[0]) && await text(["pin", "ls", "--type=direct", "-q"]) === "", "cancel inventory");
        let retained = 0;
        for (const part of parts) {
          const path = blockPath(part);
          if (await absent(path)) continue;
          check((await lstat(path)).size === part.bytes.length && (await readFile(path)).equals(part.bytes), "partial CAR");
          retained++;
        }
        check(files.length === retained + 1 && retained <= (tier ? tier.blocks : 24), "interrupted inventory");
        console.log("Unpinned blocks retained after interrupted import:", retained);
        return status;
      }
      check(status === "recursive" || mode === "interrupt", "recursive pin");
      check(await text(["pin", "verify", "--quiet"]) === "", "pin verification");
      // Every imported block is independently audited by FlatFS and CAR.
      // Keep one additional file-level sentinel for the 48-file vector.
      for (const entry of tier ? entries.filter(file => file.suffix === "/index.html") : importing ? entries.slice(0, 1) : entries) {
        const cat = await cli(["cat", cid + entry.suffix], undefined, undefined, entry.bytes.length);
        check(cat.equals(entry.bytes), "independent cat");
      }
      await verifyStorage();
      await measure();
      console.log("FlatFS payload verified. Recursive status:", status);
      return status;
    };
    try { return await run(fixture, audit); }
    finally {
      console.log("Offline lab resource counters:", fixture.usage());
      console.log("Node process CPU microseconds", process.cpuUsage(cpu));
      if (tier) {
        console.log("Node process max RSS KiB / readbacks ms", process.resourceUsage().maxRSS, siteTimings);
        console.log("Storage scans count / total ms / longest ms", scans.count, Math.round(scans.total), Math.round(scans.longest));
      }
      console.log("Lab elapsed ms including operator", Math.round(performance.now() - started),
        "Sampled Node peak RSS bytes", peakRss, "Successful child ms",
        Object.fromEntries(Object.entries(timing).map(([key, value]) => [key, Math.round(value)])));
    }
  } finally {
    registered.delete(fixture);
    await pending;
    if (counters) console.log("Kubo child samples (lower bounds)", await counters.finish());
    check(dirname(parent) === temp && await realpath(parent) === parent, "cleanup");
    await rm(parent, { recursive: true, maxRetries: 2 });
    check(await absent(parent), "cleanup incomplete");
  }
}
/* END: Fixed offline Windows qualification */
