import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, realpath, rm, readdir, readFile, writeFile, link, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { feedBlockCid } from "../../js/gateway.js";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { once } from "node:events";
import { fixtureTransport, confirmLoopbackOwner } from "../pinning/transport.mjs";
import { createJournal, createWitnessedJournal, createRetainedJournal, nativeApproval, parseNativeDecision,
  requireStableJournal } from "../pinning/journal.mjs";
import { testPage } from "./session.mjs";
const qualificationPage = process.env.PINHIVE_TEST_EDGE === "1" ?
  (await import("./edge-session.mjs")).edgeSession : testPage;
import { diskCheckpoint, readbackFailure, sampleScratch, importWatch } from "../pinning/disposable.mjs";
import { directoryCid, fixedGraph, nestedCid, importCid } from "../pinning/graph.mjs";
import { coordinateObservation, pinQualification, operationWindow } from "../pinning/intent.mjs";
import { contributionCoverage } from "../pinning/contributions.mjs";

/* START: Synthetic isolated adapters. Never invoke a live node. */
const data = Buffer.alloc(51, 7);
const cid = await feedBlockCid(data);
const stream = bytes => new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } });
async function setup(t, witnessed = false, retained) {
  const parent = await mkdtemp(join(await realpath(tmpdir()), "pinhive-intent-"));
  t.after(() => rm(parent, { recursive: true }));
  const directory = await (retained ? createRetainedJournal(parent, retained) :
    witnessed ? createWitnessedJournal(parent) : createJournal(parent));
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const page = keys.publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("hex");
  const node = { ID: "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz", version: "0.43.1", pin: "unpinned" };
  const events = [];
  const fixture = {
    synthetic: true,
    inspect: () => node,
    retrieve: () => stream(data),
    offline: () => stream(data),
    async commit(intent, bytes) {
      events.push("commit");
      assert.deepEqual(bytes, data);
      const [name] = await readdir(directory);
      assert.deepEqual(JSON.parse(await readFile(join(directory, name))), intent);
      node.pin = "recursive";
    }
  };
  let elapsed = 0, valid = true;
  const options = { simulation: true, fixture, directory, retained, page, session: "a".repeat(64), version: node.version,
    nodeHash: createHash("sha256").update(node.ID).digest("hex"), current: () => valid, clock: () => elapsed,
    approve: intent => { events.push("approve"); return intent.id; } };
  const open = changes => pinQualification({ ...options, ...changes });
  const pilot = await open();
  const request = (target = pilot) => ({
    host: "127.0.0.1:49768", origin: "http://127.0.0.1:49770", remoteAddress: "127.0.0.1",
    proof: sign("sha256", Buffer.from(target.challenge(cid, data.length)),
      { key: keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("hex")
  });
  const cancel = new AbortController();
  const run = (target = pilot, body = request(target)) => target.execute(body, cancel.signal);
  return { parent, directory, pilot, open, request, run, cancel, events, fixture, node, expire: () => elapsed += 30000, revoke: () => valid = false };
}
/* END: Synthetic isolated adapters */

test("import watchdog distinguishes a stalled child, deliberate stops and exit failure", async t => {
  const run = async reason => {
    const child = spawn(process.execPath, ["-e", reason === "exit" ? "process.exit(3)" : "setTimeout(()=>{}, 10000)"],
      { windowsHide: true, stdio: "ignore" });
    const watch = importWatch(child, 5000, { pipeWritten: 4096 });
    if (reason && reason !== "exit") {
      watch.stop(reason);
      watch.stop("pipe-error");
    }
    return watch.done;
  };
  const timeout = await run();
  t.diagnostic(JSON.stringify(timeout));
  assert.equal(timeout.cause, "child-timeout");
  assert.equal(timeout.cutoffBytes, 4096);
  assert.equal((await run("cancelled")).cause, "cancelled");
  assert.equal((await run("storage-monitor")).cause, "storage-monitor");
  assert.equal((await run("exit")).cause, "nonzero-exit");
});

test("large site has a single approval-to-execution transition and continuous revocation", async () => {
  const { tiers, siteTiming } = await import("../pinning/graph.mjs");
  const site = tiers.find(item => item.mb === 100);
  const intent = { cid: site.cid, issued: 1000, expires: 31000, ...siteTiming(site.cid) };
  let elapsed = 0, wall = 1000, active = true;
  const deadline = new AbortController(), cancel = new AbortController(), session = new AbortController();
  const start = (request = intent, controls = [cancel.signal, session.signal]) =>
    operationWindow({ intent: request, start: 0, deadline: deadline.signal }, controls, () => active, () => wall, () => elapsed);
  const test = start();
  elapsed = 30000;
  assert.throws(() => test.begin(), /expired/);
  elapsed = 29999;
  wall = 31000;
  assert.throws(() => test.begin(), /expired/);
  wall--;
  assert.throws(() => start({ ...intent, executionMs: 45001 }).begin(), /Invalid/);
  assert.throws(() => start({ ...intent, cid }).begin(), /Invalid/);
  const other = start(intent, [cancel.signal]), third = start(intent, [session.signal]);
  const withCancellation = other.begin();
  const withSession = third.begin();
  const execution = test.begin();
  assert.equal(test.executionStarted, wall);
  assert.throws(() => test.begin(), /Invalid/);
  deadline.abort();
  assert.throws(() => start().begin(), { name: "AbortError" });
  wall += 44999;
  elapsed += 44999;
  test.guard();
  assert.equal(execution.aborted, false);
  active = false;
  assert.throws(test.guard, /expired/);
  active = true;
  elapsed++;
  assert.throws(test.guard, /expired/);
  elapsed--;
  wall++;
  assert.throws(test.guard, /expired/);
  session.abort();
  assert.ok(withSession.aborted);
  assert.equal(withCancellation.aborted, false);
  cancel.abort();
  assert.ok(withCancellation.aborted);
});

test("large import crosses the former cutoff but still stops at its fixed ceiling", { timeout: 20000 }, async t => {
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{}, 16000)"],
    { windowsHide: true, stdio: "ignore" });
  const progress = { pipeWritten: 8192 };
  const watch = importWatch(child, 12000, progress);
  const change = setTimeout(() => { progress.pipeWritten = 16384; }, 6500);
  const outcome = await watch.done;
  clearTimeout(change);
  t.diagnostic(JSON.stringify(outcome));
  assert.equal(outcome.cutoffBytes, 8192);
  assert.equal(progress.pipeWritten, 16384);
  assert.equal(outcome.cause, "child-timeout");
  assert.equal(outcome.limit, 12000);
});

test("witnessed site receipt binds execution start across reopening and never renews", async t => {
  const { openJournal } = await import("../pinning/journal.mjs");
  const { tiers, siteTiming } = await import("../pinning/graph.mjs");
  const { historicalContributions } = await import("../pinning/contributions.mjs");
  const site = tiers.find(item => item.mb === 100);
  const { directory, node, fixture } = await setup(t, true);
  const nodeHash = createHash("sha256").update(node.ID).digest("hex");
  const intent = { operation: "pin-recursive", id: "d".repeat(64), nodeHash, version: node.version,
    cid: site.cid, bytes: site.encodedBytes, blocks: site.blocks, issued: 1000, expires: 31000, ...siteTiming(site.cid) };
  const open = () => openJournal(directory, nodeHash, node.version, fixture);
  const journal = await open();
  const finish = await (await journal.reserve(intent))(() => {});
  for (const [verified, began] of [[31001, undefined], [32000, 31000], [500, 600], [76000, 30999], [51000, 6000]]) {
    await assert.rejects(finish(verified, began));
  }
  assert.equal((await journal.scan()).unresolved, true);
  await finish(75998, 30999);
  const reopened = await open();
  const { records } = await reopened.scan();
  assert.equal(historicalContributions(records, node.ID, 76000).encodedBytes, site.encodedBytes);
  await assert.rejects(reopened.reserve(intent), /existing intent/);
  const path = join(directory, "0.intent.verified");
  const marker = JSON.parse(await readFile(path));
  await writeFile(path, JSON.stringify({ ...marker, executionStarted: 30998 }));
  await assert.rejects(reopened.scan());
});

test("pin pilot stays disabled and refuses unsupported versions, CIDs and budgets", async t => {
  const { open, pilot } = await setup(t);
  for (const change of [{ simulation: undefined }, { version: "0.36.0" }, { version: "0.43.2" }, { fixture: {} }]) {
    await assert.rejects(open(change), /disabled/);
  }
  for (const bytes of [0, -1, 262145, 1.5]) assert.throws(() => pilot.challenge(cid, bytes));
  for (const input of [cid + "/file", "ipfs://" + cid, "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz"]) {
    assert.throws(() => pilot.challenge(input, 51));
  }
});

test("one page proof, exact loopback binding, one decision and one durable verified operation", async t => {
  const { pilot, request, run, events } = await setup(t);
  const first = request(), body = request();
  for (const bad of [first, { origin: "https://pinhive.xyz" }, { host: "localhost:49768" },
    { remoteAddress: "::1" }, { proof: "0".repeat(128) }]) {
    await assert.rejects(run(pilot, { ...body, ...bad }), /Unauthorized/);
  }
  assert.deepEqual(events, []);
  const once = run(pilot, body);
  await assert.rejects(run(pilot, body), /Unauthorized/);
  assert.equal(await once, "verified-fixture");
  await assert.rejects(run(pilot, body), /Unauthorized/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("declined, expired and revoked operations cannot dispatch", async t => {
  const { run, open, request, pilot, expire, revoke, events } = await setup(t);
  await assert.rejects(run(await open({ approve: () => true })), /denied/);
  const stale = request();
  expire();
  await assert.rejects(run(pilot, stale), /expired/);
  await assert.rejects(run(await open({ approve: intent => { revoke(); return intent.id; } })), /expired/);
  assert.deepEqual(events, []);
});

test("reject overflow, tampering, changed identity, existing pins and cancelled staging", async t => {
  const { fixture, run, events, cancel, node } = await setup(t);
  node.pin = "recursive";
  assert.equal(await run(), "already-pinned");
  node.pin = "unpinned";
  for (const size of [50, 51, 52]) {
    fixture.retrieve = () => stream(Buffer.alloc(size));
    await assert.rejects(run(), /Staging limit|Content mismatch/);
  }
  const original = node.ID;
  fixture.retrieve = () => { node.ID = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy"; return stream(data); };
  await assert.rejects(run(), /Unexpected node/);
  node.ID = original;
  let stopped = false;
  fixture.retrieve = () => new ReadableStream({ pull() { cancel.abort(); }, cancel() { stopped = true; } });
  await assert.rejects(run(), { name: "AbortError" });
  assert.ok(stopped);
  assert.ok(!events.includes("commit"));
});

test("lost acknowledgment requires read-only reconciliation across restart without a second write", async t => {
  const { run, fixture, open, node, events } = await setup(t);
  const commit = fixture.commit;
  fixture.commit = async (...args) => { await commit(...args); throw Error("lost acknowledgment"); };
  assert.equal(await run(), "unresolved");
  const restarted = await open();
  await assert.rejects(run(restarted), /Reconcile existing/);
  assert.equal(await restarted.reconcile(cid), "observed-only");
  node.pin = "direct";
  assert.equal(await restarted.reconcile(cid), "unresolved");
  await assert.rejects(run(restarted), /Reconcile existing/);
  assert.equal(events.filter(event => event === "commit").length, 1);
});

test("readback rejects journal replacement, lost rows and newly confirmed receipts", () => {
  const row = { intent: { id: "a".repeat(64), cid, bytes: 51 }, unresolved: true, verifiedAt: null };
  const before = new Map([[cid, row]]);
  const current = change => new Map([[cid, { ...row, ...change }]]);
  const unchanged = structuredClone(before);
  requireStableJournal(before, unchanged);
  for (const after of [new Map(), new Map([...before, ["other", row]]), new Map([["other", row]]),
    current({ intent: { ...row.intent, bytes: 52 } }), current({ intent: { ...row.intent, id: "b".repeat(64) } }),
    current({ unresolved: false, verifiedAt: 1000 }), current({ executionStarted: 1000 })]) {
    assert.throws(() => requireStableJournal(before, after), /Journal changed during verification/);
    assert.deepEqual(before, unchanged);
  }
});

test("reconciliation refuses a lost intent during readback and never replays dispatch", async t => {
  const { run, fixture, open, events, directory } = await setup(t);
  const commit = fixture.commit;
  fixture.commit = async (...args) => { await commit(...args); throw Error("lost acknowledgment"); };
  assert.equal(await run(), "unresolved");
  const reopened = await open();
  let reads = 0;
  fixture.offline = () => new ReadableStream({ async start(controller) {
    await rm(join(directory, "0.intent"));
    reads++;
    controller.enqueue(data);
    controller.close();
  } });
  assert.equal(await reopened.reconcile(cid), "unresolved");
  assert.equal(reads, 1);
  await assert.rejects(reopened.history(), /Invalid private journal/);
  await assert.rejects(run(reopened), /Invalid private journal/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("expiry after dispatch leaves independently observed preservation unattributed", async t => {
  const { fixture, run, open, expire, events } = await setup(t);
  const read = fixture.offline;
  fixture.offline = () => { expire(); return read(); };
  assert.equal(await run(), "unresolved");
  fixture.offline = read;
  const reopened = await open();
  assert.equal(await reopened.reconcile(cid), "observed-only");
  const review = await reopened.verifyPin(cid);
  assert.equal(review.presence, "verified");
  assert.equal(review.unresolved, true);
  assert.equal(review.contributions.pending, 1);
  assert.equal(review.contributions.historical.length, 0);
  assert.equal(review.currentContributions.verifiedEncodedBytes, null);
  await assert.rejects(run(reopened), /Reconcile existing intent/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("offline readback must match even after successful dispatch", async t => {
  const { fixture, run } = await setup(t);
  fixture.offline = () => stream(Buffer.alloc(51));
  assert.equal(await run(), "unresolved");
});

test("receipt loss during independent verification cannot expose stale totals or permit a retry", async t => {
  const { fixture, run, open, events, directory } = await setup(t);
  assert.equal(await run(), "verified-fixture");
  const reopened = await open();
  fixture.offline = () => new ReadableStream({ async start(controller) {
    await rm(join(directory, "0.intent.verified"));
    controller.enqueue(data);
    controller.close();
  } });
  await assert.rejects(reopened.verifyPin(cid), /Invalid private journal/);
  await assert.rejects(open(), /Invalid private journal/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("unavailable reopen retains one historical receipt without current credit or retry", async t => {
  const { fixture, run, open, events } = await setup(t);
  assert.equal(await run(), "verified-fixture");
  const reopened = await open();
  const failure = Error("Storage monitor stopped block (ENOENT)");
  assert.equal(readbackFailure(failure), failure.message);
  assert.equal(readbackFailure(Error("Offline command failed: block private-path")), "verification-failed");
  fixture.offline = () => { throw failure; };
  const review = await reopened.verifyPin(cid);
  assert.equal(review.presence, "unavailable");
  assert.equal(review.contributions.historical.length, 1);
  assert.equal(review.contributions.encodedBytes, data.length);
  assert.equal(review.currentContributions.verifiedEncodedBytes, null);
  await assert.rejects(run(reopened), /Reconcile existing intent/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("coordinator excludes a second session and reconciliation during dispatch", async t => {
  const { open, pilot, run, fixture, cancel, events } = await setup(t);
  const second = await open();
  const started = Promise.withResolvers();
  fixture.commit = async (_, bytes, signal) => {
    started.resolve();
    await once(signal, "abort");
    signal.throwIfAborted();
  };
  const writing = run();
  await started.promise;
  assert.throws(() => second.challenge(cid, data.length), /Unsupported pin request/);
  await assert.rejects(second.reconcile(cid), /unavailable/);
  cancel.abort();
  assert.equal(await writing, "unresolved");
  assert.deepEqual(await pilot.history(), [{ cid, unresolved: true }]);
  assert.deepEqual(events, ["approve"]);
});

test("restart rejects partial, linked, corrupted or foreign records", async t => {
  const { directory, run, open, pilot } = await setup(t);
  assert.equal(await run(), "verified-fixture");
  assert.deepEqual(await (await open()).history(), [{ cid, unresolved: false }]);
  await assert.rejects(open({ nodeHash: "f".repeat(64) }));
  const intent = join(directory, "0.intent");
  const saved = await readFile(intent);
  await writeFile(intent, "{");
  await assert.rejects(pilot.history());
  await writeFile(intent, saved);
  await writeFile(intent + ".verified", "0".repeat(64));
  await assert.rejects(open());
  await writeFile(intent + ".verified", createHash("sha256").update(saved).digest("hex"));
  await link(intent, join(directory, "1.intent"));
  await assert.rejects(open());
});

test("orphaned confirmation cannot authorize a new operation", async t => {
  const { directory, run, events } = await setup(t);
  await writeFile(join(directory, "0.intent.verified"), "0".repeat(64));
  await assert.rejects(run(), /Invalid private journal/);
  assert.deepEqual(events, []);
});

test("expired native decision input fails closed without a prompt", { skip: process.platform !== "win32" }, async () => {
  assert.equal(await nativeApproval({ id: "1".repeat(64), cid, bytes: 51, nodeHash: "2".repeat(64),
    expires: 1000000000000 }, AbortSignal.timeout(5000)), "expired");
});

test("late native output, cancellation, event text and extra lines cannot approve", async () => {
  const id = "1".repeat(64), reply = id + "\r\n", start = performance.now();
  const cancel = new AbortController(), deadline = Date.now() + 30000;
  const parse = (text, end = deadline, at = start) => parseNativeDecision(text, id, end, at, cancel.signal);
  assert.equal(parse(reply), id);
  assert.equal(parse(reply, Date.now()), "expired");
  assert.equal(parse(reply, deadline, start - 30000), "expired");
  assert.equal(parse(""), "");
  for (const invalid of ["clicked\r\n", "2".repeat(64) + "\r\n", reply + reply, reply.trim()]) {
    assert.throws(() => parse(invalid), /Invalid native decision/);
  }
  cancel.abort();
  assert.throws(() => parse(reply), { name: "AbortError" });
  await assert.rejects(nativeApproval({ id, expires: deadline }, cancel.signal), { name: "AbortError" });
});

test("isolated native dialog returns rejection through the private pipe", { skip: process.platform !== "win32" }, async () => {
  const { fileURLToPath } = await import("node:url");
  const helper = fileURLToPath(new URL("../pinning/native.ps1", import.meta.url));
  const rejectCheck = (target, bytes, blocks) => new Promise((resolve, reject) => {
    const child = execFile(join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-STA", "-File", helper, "reject-check"],
      { timeout: 6000, windowsHide: true, maxBuffer: 1024 },
      (error, text) => error ? reject(error) : resolve(text.trim()));
    child.stdin.on("error", reject);
    child.stdin.end(["1".repeat(64), target, bytes, "2".repeat(64), Date.now() + 15000, blocks].join(" ") + "\n");
  });
  assert.equal(await rejectCheck(cid, 51, 1), "rejected");
  assert.equal(await rejectCheck(nestedCid, 6258, 8), "rejected");
  assert.equal(await rejectCheck(importCid, 989562, 49), "rejected");
  const { tiers } = await import("../pinning/graph.mjs");
  for (const site of tiers) assert.equal(await rejectCheck(site.cid, site.encodedBytes, site.blocks), "rejected");
  await assert.rejects(rejectCheck(importCid, 989561, 49));
  await assert.rejects(rejectCheck(nestedCid, 6257, 8));
});

async function listen(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  return server;
}

test("bounded loopback fixture verifies one write and exact readback", async t => {
  const { open, run, node } = await setup(t);
  const routes = [];
  const server = await listen(t, async (req, res) => {
    const route = req.url.split("/")[2];
    routes.push(route);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (route === "commit") {
      assert.deepEqual(Buffer.concat(chunks), data);
      node.pin = "recursive";
      res.end("ok");
    } else res.end(route === "inspect" ? JSON.stringify(node) : data);
  });
  const fixture = fixtureTransport(server);
  assert.equal(await run(await open({ fixture })), "verified-fixture");
  assert.deepEqual(routes, ["inspect", "retrieve", "inspect", "commit", "inspect", "offline", "inspect"]);
  const usage = fixture.usage();
  assert.ok(usage.spent > 3 * data.length);
  assert.equal(usage.sent + usage.received, usage.spent);
  t.diagnostic(JSON.stringify(usage));
});

test("offline Verify Pin distinguishes a warm cache, eviction and corrupt content without refetch", async t => {
  const { open, run, node } = await setup(t);
  const routes = [];
  let cached;
  const server = await listen(t, async (req, res) => {
    const route = req.url.split("/")[2];
    routes.push(route);
    for await (const chunk of req) assert.equal(route, "commit");
    if (route === "inspect") return res.end(JSON.stringify(node));
    if (route === "retrieve") return res.end(data);
    if (route === "commit") {
      cached = Buffer.from(data);
      node.pin = "recursive";
      return res.end("ok");
    }
    assert.equal(route, "offline");
    if (!cached) res.statusCode = 404;
    res.end(cached);
  });
  const fixture = fixtureTransport(server);
  assert.equal(await run(await open({ fixture })), "verified-fixture");
  const reopened = await open({ fixture });
  for (cached of [Buffer.from(data), undefined, Buffer.alloc(data.length)]) {
    const present = cached?.equals(data) ?? false;
    const review = await reopened.verifyPin(cid);
    assert.equal(review.presence, present ? "verified" : "unavailable");
    assert.equal(review.currentContributions.verifiedEncodedBytes, present ? data.length : null);
    assert.equal(review.contributions.encodedBytes, data.length);
  }
  assert.equal(routes.filter(route => route === "retrieve").length, 1);
  assert.equal(routes.filter(route => route === "commit").length, 1);
  assert.equal(routes.filter(route => route === "offline").length, 4);
  t.diagnostic(JSON.stringify(fixture.usage()));
});

test("wire budget, encoding, overflow, interrupted response and revocation stop the socket", async t => {
  const { open, run, node, revoke } = await setup(t);
  let mode = "encoding";
  const closed = Promise.withResolvers();
  const server = await listen(t, (req, res) => {
    if (mode === "encoding") res.setHeader("Content-Encoding", "gzip");
    if (mode === "interrupt") { res.writeHead(200, { "Content-Length": 100 }); res.end("short"); return; }
    if (mode === "revoke" && req.url.includes("/commit/")) {
      res.on("close", closed.resolve);
      revoke();
      return;
    }
    res.end(mode === "overflow" ? Buffer.alloc(513) : req.url.includes("/retrieve/") ? data : JSON.stringify(node));
  });
  const fixture = fixtureTransport(server);
  const signal = AbortSignal.timeout(5000);
  await assert.rejects(fixtureTransport(server, 100).inspect(cid, signal), /limit/);
  for (mode of ["encoding", "overflow", "interrupt"]) await assert.rejects(fixture.inspect(cid, signal));
  assert.ok(fixture.usage().spent > 0);
  mode = "revoke";
  assert.equal(await run(await open({ fixture })), "unresolved");
  await closed.promise;
  assert.equal(fixture.usage().busy, false);
});

test("an unprotected journal and cumulative payload exhaustion fail before consent", async t => {
  const { directory, parent, open, run, events } = await setup(t);
  const unsafe = join(parent, "unprotected");
  await mkdir(unsafe, { mode: 0o755 });
  await assert.rejects(open({ directory: unsafe }));
  const nodeHash = createHash("sha256").update("QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz").digest("hex");
  for (let index = 0; index < 4; index++) {
    const text = JSON.stringify({ operation: "pin-recursive", id: String(index).repeat(64), nodeHash,
      version: "0.43.1", cid: await feedBlockCid(Buffer.alloc(262144, index)), bytes: 262144,
      blocks: 1, issued: 1, expires: 30001 });
    const path = join(directory, index + ".intent");
    await writeFile(path, text, { mode: 0o600 });
    await writeFile(path + ".verified", createHash("sha256").update(text).digest("hex"), { mode: 0o600 });
  }
  await assert.rejects(run(), /budget reached/);
  assert.deepEqual(events, []);
});

test("an unresponsive commit cannot hold the coordinator after cancellation", { timeout: 15000 }, async t => {
  const { fixture, run, cancel, pilot, open, node } = await setup(t);
  fixture.commit = () => { cancel.abort(); return new Promise(() => {}); };
  assert.equal(await run(), "unresolved");
  const restarted = await open();
  assert.deepEqual(await restarted.history(), [{ cid, unresolved: true }]);
  node.pin = "recursive";
  assert.equal(await pilot.reconcile(cid), "observed-only");
  assert.deepEqual(await restarted.history(), [{ cid, unresolved: true }]);
});

test("normal package inputs and bridge exclude the isolated pilot", async () => {
  for (const path of ["../build.ps1", "../website/bridge.mjs", "../observer/worker.mjs", "../website/worker.mjs"]) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    // The private artifact scanner itself names forbidden lab markers.
    // Exempt only the exact negative guard, never an input or bundle option.
    const guard = String.raw`if ($code -match 'node:child_process|node:fs|native\.ps1|pin-recursive-fixture|--repo-dir|pinQualification') { throw 'Unexpected worker capability' }`;
    if (path === "../build.ps1") assert.ok(source.includes(guard));
    assert.doesNotMatch(path === "../build.ps1" ? source.replace(guard, "") : source,
      /PIN_LAB|PinLab\.cs|pin-lab|pinning[\\/]|pinQualification|fixtureTransport|nativeApproval|withDisposable|reviewDisposable|--repo-dir|\/api\/v0\/pin\/add|NativeChecks|native-resources\.ps1/i);
  }
});

test("normal package inputs keep the private worker inactive and exclude fixture modules", async () => {
  const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");
  const { sources, production, builtins } = JSON.parse(await read("packaging/operational.json"));
  assert.equal(production, false);
  assert.ok(sources.includes("connect/pinning/coordinator.mjs"));
  assert.ok(sources.every(path => !/tests|fixtures|disposable|native\.ps1|transport\.mjs/.test(path)));
  assert.ok(builtins.every(path => !/child_process|fs|vm|net|tls/.test(path)));
  assert.match(await read("build.ps1"), /\$enabled = if \(\$OperationalAcceptance\) \{ 'true' \} else \{ 'false' \}/);
  assert.match(await read("native/Bundles.cs"), /if\(BuildIdentity\.Operational\)\{\s+file="operations\.cjs"/);
  const msix = await read("packaging/private-msix.ps1");
  assert.match(msix, /PinHive\.Connect\.Operations\.Lab/);
  // The separate signing-input route must also require two passes. The
  // private route cannot borrow its flag to avoid explicit preparation.
  assert.ok(msix.includes("(!$VerifyOnly -and !(($PrepareReview -or $SigningInput) -and $Repeat))"));
  assert.ok(msix.includes("if ($OperationalCandidate -or $LicensedCandidate -or $ResourceCandidate -or $PrepareReview -or $InspectSigned -or"));
  assert.ok(msix.includes("$passes = if ($Repeat) { 2 } else { 1 }"));
  assert.match(msix, /\$expected\['operations\.cjs'\] = \$CandidateOperationsSha256\.ToUpperInvariant\(\)/);
});

test("fresh coordinator rejects missing tails, substituted receipt or incomplete witness", async t => {
  const { parent, directory, fixture, run, open, events } = await setup(t, true);
  assert.equal(await run(), "verified-fixture");
  const restart = () => open({ fixture: { ...fixture } });
  const current = await (await restart()).verifyPin(cid);
  assert.equal(current.contributions.historical.length, 1);
  const marker = join(directory, "0.intent.verified");
  const saved = await readFile(marker);
  const intent = join(directory, "0.intent");
  const original = await readFile(intent);
  const companion = join(parent, "witness", "0.intent.verified");
  const hash = await readFile(companion);
  assert.match(hash.toString(), /^[a-f0-9]{64}$/);
  await writeFile(marker, createHash("sha256").update(original).digest("hex"));
  await assert.rejects(restart(), /Invalid private journal/);
  await writeFile(marker, saved);
  await rm(companion);
  await assert.rejects(restart(), /Invalid private journal/);
  await writeFile(companion, hash, { mode: 0o600 });
  await rm(marker);
  await rm(intent);
  await assert.rejects(restart(), /Invalid private journal/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("a host-held prefix rejects coordinated loss of both tails on a fresh coordinator", async t => {
  const { openJournal } = await import("../pinning/journal.mjs");
  const { parent, directory, node, fixture, open, run, events } = await setup(t, true);
  const hash = createHash("sha256").update(node.ID).digest("hex");
  const journal = await openJournal(directory, hash, node.version, fixture);
  let reservation;
  const commit = fixture.commit;
  fixture.commit = async (...args) => {
    reservation = (await journal.scan()).prefix;
    return commit(...args);
  };
  assert.equal(await run(), "verified-fixture");
  const confirmed = (await journal.scan()).prefix;
  assert.equal(reservation.count, 1);
  assert.equal(confirmed.count, 2);
  assert.ok(Object.isFrozen(confirmed));
  const restart = trustedPrefix => open({ fixture: { ...fixture }, trustedPrefix });
  assert.equal((await (await restart(reservation)).history())[0].unresolved, false);
  await assert.rejects(restart({ ...confirmed, head: "0".repeat(64) }), /Invalid private/);
  await assert.rejects(restart({ ...confirmed, count: 0 }), /Invalid private/);
  const retained = JSON.parse(JSON.stringify(confirmed));
  assert.equal((await (await restart(retained)).history())[0].unresolved, false);
  for (const name of ["0.intent.verified", "0.intent"]) {
    await rm(join(directory, name));
    await rm(join(parent, "witness", name));
    await assert.rejects(restart(retained), /Invalid private/);
  }
  await assert.rejects(restart(reservation), /Invalid private/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("separate retained hashes survive process restart and detect rollback of journal and witness", async t => {
  const retained = await mkdtemp(join(await realpath(tmpdir()), "pinhive-retained-"));
  t.after(() => rm(retained, { recursive: true }));
  await assert.rejects(createRetainedJournal(retained, retained), /Invalid private/);
  const { node, parent, directory, run, open, events } = await setup(t, true, retained);
  await assert.rejects(open({ retained: undefined }), /Invalid private/);
  assert.equal(await run(), "verified-fixture");
  const [name] = await readdir(retained);
  const anchor = join(retained, name);
  const marker = "0.intent.verified";
  assert.match(await readFile(join(anchor, marker), "utf8"), /^[a-f0-9]{64}$/);
  const hash = createHash("sha256").update(node.ID).digest("hex");
  const module = new URL("../pinning/journal.mjs", import.meta.url);
  const child = `
    import { openJournal } from "${module}";
    const journal = await openJournal(process.argv[1], "${hash}", "0.43.1", undefined, undefined, process.argv[2]);
    const state = await journal.scan();
    if (state.unresolved || state.prefix.count !== 2) throw Error("Missing confirmation");
    console.log("verified receipt");
  `;
  const restart = () => promisify(execFile)(process.execPath, ["--input-type=module", "-e", child, directory, retained],
    { windowsHide: true, timeout: 25000 });
  assert.equal((await restart()).stdout.trim(), "verified receipt");
  await assert.rejects(run(await open()), /Reconcile existing/);
  await rm(join(directory, marker));
  await rm(join(parent, "witness", marker));
  await assert.rejects(restart(), /Invalid private journal/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("retained unresolved dispatch survives a new coordinator without credit or replay", async t => {
  const retained = await mkdtemp(join(await realpath(tmpdir()), "pinhive-independent-"));
  t.after(() => rm(retained, { recursive: true }));
  const { directory, fixture, run, open, events } = await setup(t, true, retained);
  const commit = fixture.commit;
  fixture.commit = async (...args) => {
    await commit(...args);
    throw Error("Acknowledgment lost");
  };
  assert.equal(await run(), "unresolved");
  const fresh = () => open({ fixture: { ...fixture } });
  const replacement = await fresh();
  const review = await replacement.verifyPin(cid);
  assert.equal(review.presence, "verified");
  assert.equal(review.contributions.historical.length, 0);
  assert.deepEqual(await replacement.history(), [{ cid, unresolved: true }]);
  await assert.rejects(run(replacement), /Reconcile existing intent/);
  const [name] = await readdir(retained);
  const anchor = join(retained, name, "0.intent");
  await writeFile(anchor, "0".repeat(64));
  await assert.rejects(fresh(), /Invalid private journal/);
  await rm(anchor);
  await assert.rejects(fresh(), /Invalid private journal/);
  assert.deepEqual(await readdir(directory), ["0.intent"]);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("stopped lifecycle comparison requires identical retained state and preserves pending work", async t => {
  const { reviewRetainedState } = await import("../pinning/journal.mjs");
  const retained = await mkdtemp(join(await realpath(tmpdir()), "pinhive-lifecycle-"));
  t.after(() => rm(retained, { recursive: true }));
  const { directory, node, fixture, run, events } = await setup(t, true, retained);
  const args = { directory, nodeHash: createHash("sha256").update(node.ID).digest("hex"), version: node.version, retained };
  const before = () => reviewRetainedState({ ...args, phase: "before" });
  const after = prior => reviewRetainedState({ ...args, phase: "after", prior });
  const empty = await before();
  assert.equal(empty.evidence.entries, 0);
  await assert.rejects(after(), /Invalid private/);
  fixture.commit = async () => { throw Error("interrupted"); };
  assert.equal(await run(), "unresolved");
  await assert.rejects(after(empty.evidence), /Invalid private/);
  const pending = await before();
  const reopened = await after(JSON.parse(JSON.stringify(pending.evidence)));
  assert.equal(reopened.state, "reconciliation-required");
  assert.equal(reopened.writeAuthorized, false);
  assert.equal(reopened.removalAuthorized, false);
  assert.equal(reopened.evidence.entries, 1);
  assert.equal(reopened.evidence.recordedBytes, 51);
  assert.ok(!JSON.stringify(reopened).includes(cid));
  await assert.rejects(after({ ...pending.evidence, unresolved: false }), /Invalid private/);
  assert.deepEqual(events, ["approve"]);
});

test("stopped update reopens pending intent and resource history in a fresh process and detects profile rollback", async t => {
  const module = new URL("../observer/history.mjs", import.meta.url);
  const { openResourceReview, reviewStoppedUpdate } = await import(module);
  const retained = await mkdtemp(join(await realpath(tmpdir()), "pinhive-update-"));
  t.after(() => rm(retained, { recursive: true }));
  const { parent, directory, node, fixture, run, events } = await setup(t, true, retained);
  const profile = { parent, expectedNode: createHash("sha256").update(node.ID).digest(),
    preferences: { archiveBytes: 6621, encodedBytes: 6258, blocks: 8, verificationBytes: 19863, milliseconds: 3000 },
    settings: { enabled: true, budgetEnabled: true, budgetBytes: "100000", billingDay: 1, alerts: true } };
  const file = join(parent, "resources", "state.json");
  const session = new AbortController();
  const resources = await openResourceReview({ ...profile, create: true, signal: session.signal });
  const initial = await readFile(file);
  const at = Date.now();
  await resources.observe({ node: node.ID, epoch: 1000, incoming: "42", outgoing: "50", at, readStartedAt: at - 1 });
  session.abort();
  fixture.commit = async () => { throw Error("interrupted"); };
  assert.equal(await run(), "unresolved");
  const args = { profile, directory, version: node.version, retained };
  const { evidence } = await reviewStoppedUpdate({ ...args, phase: "before" });
  assert.ok(!JSON.stringify(evidence).includes(node.ID));
  const child = `
    import { reviewStoppedUpdate } from "${module}";
    const args = JSON.parse(process.argv[1]);
    args.profile.expectedNode = Buffer.from(args.profile.expectedNode.data);
    const result = await reviewStoppedUpdate(args);
    if (result.state !== "reconciliation-required" || result.installAuthorized || result.writeAuthorized ||
        result.monitoringStarted || result.removalAuthorized) process.exitCode = 1;
  `;
  const after = { ...args, phase: "after", prior: evidence };
  await promisify(execFile)(process.execPath, ["--input-type=module", "-e", child, JSON.stringify(after)], { timeout: 15000 });
  await writeFile(file, initial);
  await assert.rejects(reviewStoppedUpdate(after), /Resource history changed/);
  await assert.rejects(reviewStoppedUpdate({ ...after, prior: undefined }), /Invalid update evidence/);
  assert.deepEqual(events, ["approve"]);
});

test("process exit after intent flush leaves a visible, read-only recovery record", async t => {
  const { directory, open, run, events } = await setup(t, true);
  const module = new URL("../pinning/journal.mjs", import.meta.url);
  const child = `
    import { openJournal } from "${module}";
    import { createHash } from "node:crypto";
    const nodeHash = createHash("sha256").update("QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz").digest("hex");
    const journal = await openJournal(process.argv[1], nodeHash, "0.43.1");
    const persist = await journal.reserve({ operation: "pin-recursive", id: "a".repeat(64), nodeHash,
      version: "0.43.1", cid: "${cid}", bytes: 51, blocks: 1, issued: 1, expires: 30001 });
    await persist(() => {});
    process.exit(0);
  `;
  await promisify(execFile)(process.execPath, ["--input-type=module", "-e", child, directory], { timeout: 15000 });
  const restarted = await open();
  assert.deepEqual(await restarted.history(), [{ cid, unresolved: true }]);
  assert.equal(await restarted.reconcile(cid), "unresolved");
  await assert.rejects(run(restarted), /Reconcile existing/);
  assert.deepEqual(events, []);
});

test("abrupt writer termination preserves an exclusive slot across worker processes", { timeout: 30000 }, async t => {
  const { directory, open, run, events } = await setup(t);
  const module = new URL("../pinning/journal.mjs", import.meta.url);
  const source = `
    import { openJournal } from "${module}";
    import { createHash } from "node:crypto";
    const nodeHash = createHash("sha256").update("QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz").digest("hex");
    const journal = await openJournal(process.argv[1], nodeHash, "0.43.1");
    const persist = await journal.reserve({ operation: "pin-recursive", id: "c".repeat(64), nodeHash,
      version: "0.43.1", cid: "${cid}", bytes: 51, blocks: 1, issued: 1, expires: 30001 });
    await persist(() => {});
    process.send("flushed");
    setInterval(() => {}, 1000);
  `;
  const writer = spawn(process.execPath, ["--input-type=module", "-e", source, directory], {
    stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true, timeout: 25000
  });
  t.after(() => { if (writer.exitCode === null && !writer.killed) writer.kill(); });
  const exited = once(writer, "exit");
  assert.deepEqual(await Promise.race([once(writer, "message"), exited]), ["flushed", undefined]);
  await assert.rejects(run(), /Reconcile existing/);
  assert.ok(writer.kill("SIGKILL"));
  await exited;
  const restarted = await open();
  assert.deepEqual(await restarted.history(), [{ cid, unresolved: true }]);
  await assert.rejects(run(restarted), /Reconcile existing/);
  assert.deepEqual(events, []);
});

test("fixed directory binds five encoded blocks and cannot expand synthetic pin scope", async t => {
  const { pilot, directory, open } = await setup(t);
  const graph = await fixedGraph(true);
  assert.equal(graph.cid, directoryCid);
  assert.deepEqual(graph.blocks.map(block => block.bytes.length), [41, 33, 34, 98, 111]);
  assert.equal(graph.bytes.length, 317);
  assert.deepEqual(graph.files[0].bytes, Buffer.concat(graph.blocks.slice(0, 2).map(block => block.bytes)));
  for (const block of graph.blocks) {
    assert.deepEqual(Buffer.from(block.cid.multihash.digest), createHash("sha256").update(block.bytes).digest());
  }
  assert.throws(() => pilot.challenge(directoryCid, 317), /Unsupported|raw/);
  assert.throws(() => pilot.challenge(nestedCid, 6258), /Unsupported|raw/);
  assert.throws(() => pilot.challenge(importCid, 989562), /Unsupported|raw/);
  const nodeHash = createHash("sha256").update("QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz").digest("hex");
  const record = { operation: "pin-recursive", id: "d".repeat(64), nodeHash, version: "0.43.1",
    cid: directoryCid, bytes: 317, blocks: 5, issued: 1, expires: 30001 };
  const path = join(directory, "0.intent");
  for (const change of [{ blocks: 1 }, { bytes: 316 }]) {
    await writeFile(path, JSON.stringify({ ...record, ...change }), { mode: 0o600 });
    await assert.rejects(open(), /Invalid private journal/);
  }
  await writeFile(path, JSON.stringify(record));
  assert.deepEqual(await (await open()).history(), [{ cid: directoryCid, unresolved: true }]);
});

test("only transient Kubo entries permit one full mid-command rescan", async () => {
  const root = join(tmpdir(), "isolated-fixture");
  const lock = { syscall: "lstat", code: "ENOENT", path: join(root, "repo", "repo.lock") };
  let scans = 0;
  const sample = (first, second) => {
    scans = 0;
    return sampleScratch(root, async path => {
      assert.equal(path, root);
      if (++scans === 1) throw first;
      if (second) throw second;
      return 4096;
    });
  };
  assert.deepEqual(await sample(lock), { bytes: 4096, rescanned: true });
  const log = join(root, "repo", "datastore", "000003.log");
  assert.deepEqual(await sample({ ...lock, path: log }), { bytes: 4096, rescanned: true });
  const manifest = join(root, "repo", "datastore", "MANIFEST-000004");
  assert.deepEqual(await sample({ ...lock, path: manifest }), { bytes: 4096, rescanned: true });
  for (const suffix of ["blocks/AB/temp-431", "blocks/.temp/temp-87421", "writetest9891", "datastore/CURRENT.123"]) {
    const path = join(root, "repo", suffix);
    assert.deepEqual(await sample({ ...lock, path }), { bytes: 4096, rescanned: true });
  }
  assert.equal(scans, 2);
  for (const error of [lock, Error("scratch budget"), Error("tree links")]) {
    await assert.rejects(sample(lock, error), e => e === error);
    assert.equal(scans, 2);
  }
  for (const change of [{ code: "EPERM" }, { syscall: "opendir" },
    { path: log + ".bak" }, { path: join(root, "journal", "000003.log") },
    { path: join(root, "repo", "blocks", "AB", "temp-123.data") },
    { path: join(root, "repo", "blocks", ".temp", "temp-123.data") },
    { path: join(root, "repo", "blocks", ".tmp", "temp-123") },
    { path: join(root, "repo", "blocks", ".temp", "temp-1234567890123") },
    { path: join(root, "repo", "datastore", "CURRENT") },
    { path: join(root, "journal", "repo.lock") }, { path: join(root, "repo", "config") }]) {
    const error = { ...lock, ...change };
    await assert.rejects(sample(error), e => e === error);
    assert.equal(scans, 1);
  }
});

test("a vanished FlatFS batch block requires the approved shard digest around one full rescan", async t => {
  const { base32 } = await import("multiformats/bases/base32");
  const { parent } = await setup(t);
  const { blocks } = await fixedGraph();
  const key = base32.baseEncode(blocks[0].cid.multihash.bytes).toUpperCase();
  const store = join(parent, "repo", "blocks");
  const shard = join(store, key.slice(-3, -1));
  const final = join(shard, key + ".data");
  const batch = join(store, ".temp", "batch-123-456", key + ".data");
  await mkdir(shard, { recursive: true });
  let calls;
  const probe = (path, parts, during) => {
    calls = 0;
    return sampleScratch(parent, async root => {
      if (++calls === 1) throw Object.assign(Error("missing"), { path, code: "ENOENT", syscall: "lstat" });
      await during?.();
      return diskCheckpoint(root);
    }, Promise.resolve(), parts);
  };
  await assert.rejects(probe(batch, blocks));
  await writeFile(final, blocks[0].bytes);
  assert.equal((await probe(batch, blocks)).rescanned, true);
  assert.equal(calls, 2);
  const folder = join(store, ".temp", "batch-123-456");
  const directoryProbe = (exit, complete, manifest = blocks) => {
    calls = 0;
    return sampleScratch(parent, async root => {
      if (++calls === 1) throw Object.assign(Error("missing"), { path: folder, code: "ENOENT", syscall: "lstat" });
      return diskCheckpoint(root);
    }, Promise.resolve(exit), manifest, () => complete);
  };
  assert.equal((await directoryProbe(0, true)).rescanned, true);
  assert.equal(calls, 2);
  await assert.rejects(directoryProbe(1, true));
  await assert.rejects(directoryProbe(null, true));
  await assert.rejects(directoryProbe(0, false));
  await assert.rejects(directoryProbe(0, true, []));
  await assert.rejects(directoryProbe(0, true, [...blocks, ...(await fixedGraph(true)).blocks]));
  assert.equal(calls, 1);
  for (const [path, parts] of [[batch], [batch, []], [final, blocks], [batch + ".bak", blocks],
    [batch.replace(".temp", "other"), blocks]]) {
    await assert.rejects(probe(path, parts));
    assert.equal(calls, 1);
  }
  await assert.rejects(probe(batch, blocks, () => writeFile(final, Buffer.alloc(blocks[0].bytes.length))));
  assert.equal(calls, 2);
  await assert.rejects(probe(batch, blocks));
  assert.equal(calls, 1);
  await assert.rejects(directoryProbe(0, true));
  await writeFile(final, blocks[0].bytes);
  await link(final, join(parent, "alias"));
  await assert.rejects(probe(batch, blocks));
  assert.equal(calls, 1);
});

test("bounded sibling shard scans retain aggregate accounting and reject links", async t => {
  const { tiers } = await import("../pinning/graph.mjs");
  const { parent } = await setup(t);
  const store = join(parent, "repo", "blocks");
  for (const name of ["AA", "AC", "AE", "AG", "AI", "AK", "AM"]) {
    await mkdir(join(store, name), { recursive: true });
    await writeFile(join(store, name, "item"), name);
  }
  const tier = tiers.find(profile => profile.mb === 10);
  assert.equal(await diskCheckpoint(parent, tier), await diskCheckpoint(parent));
  await link(join(store, "AA", "item"), join(store, "AC", "alias"));
  await assert.rejects(diskCheckpoint(parent, tier), /tree links|multiple scan errors/);
});

test("scratch budget rejects oversized files and hard links", async t => {
  const { parent } = await setup(t);
  await diskCheckpoint(parent);
  const path = join(parent, "sparse");
  await writeFile(path, "x");
  const { truncate } = await import("node:fs/promises");
  await truncate(path, 8388608);
  await assert.rejects(diskCheckpoint(parent), /scratch budget/);
  await truncate(path, 1);
  await link(path, join(parent, "alias"));
  await assert.rejects(diskCheckpoint(parent), /tree links/);
});

test("observation and dispatch leases exclude each other until settlement", async t => {
  const { pilot, request, run, fixture, events } = await setup(t);
  const body = request();
  const hold = Promise.withResolvers();
  const read = () => coordinateObservation(() => true, () => hold.promise);
  const active = read();
  assert.throws(() => pilot.challenge(cid, data.length), /Unsupported pin request/);
  await assert.rejects(run(pilot, body), /Unauthorized/);
  assert.deepEqual(events, []);
  hold.resolve("read");
  assert.equal(await active, "read");
  const commit = fixture.commit;
  let blocked = false;
  fixture.commit = async (...args) => {
    await assert.rejects(read(), /unavailable/);
    blocked = true;
    await commit(...args);
  };
  assert.equal(await run(pilot, body), "verified-fixture");
  assert.ok(blocked);
  assert.equal(await read(), "read");
  await assert.rejects(run(pilot, body), /Unauthorized/);
});

test("unexpected journal changes during dispatch prevent a confirmation marker", async t => {
  const { directory, fixture, run } = await setup(t);
  const commit = fixture.commit;
  fixture.commit = async (...args) => {
    await commit(...args);
    await writeFile(join(directory, "1.intent"), "{", { mode: 0o600 });
  };
  assert.equal(await run(), "unresolved");
  assert.deepEqual((await readdir(directory)).sort(), ["0.intent", "1.intent"]);
});

test("partial directory modes require a staging callback before repository creation", async () => {
  const { withDisposable } = await import("../pinning/disposable.mjs");
  for (const mode of ["directory-stop", "directory-cancel"]) {
    await assert.rejects(withDisposable(() => assert.fail("unexpected run"), mode), /failed: mode/);
  }
});

test("WinForms lab rejects an unbound executable before launch", async () => {
  const { startLab } = await import("./pin-lab.mjs");
  const previous = process.env.PINHIVE_LAB_HASH;
  try {
    process.env.PINHIVE_LAB_HASH = "../unknown";
    await assert.rejects(startLab(), /Build the isolated shell/);
  } finally {
    if (previous === undefined) delete process.env.PINHIVE_LAB_HASH;
    else process.env.PINHIVE_LAB_HASH = previous;
  }
});

test("full application session binds one test block and clears verified totals", {
  skip: process.env.PINHIVE_TEST_EDGE !== "1", timeout: 45000
}, async t => {
  const { applicationSession } = await import("./application-session.mjs");
  const { open, node, fixture, events } = await setup(t);
  const graph = await fixedGraph(false);
  const value = graph.bytes;
  fixture.retrieve = fixture.offline = () => stream(value);
  fixture.commit = async (intent, bytes) => {
    assert.equal(intent.cid, graph.cid);
    assert.deepEqual(bytes, value);
    events.push("commit");
    node.pin = "recursive";
  };
  const client = await applicationSession(createHash("sha256").update(node.ID).digest("hex"), () => ({ exitCode: 0 }));
  t.diagnostic("Application session authenticated");
  t.after(client.close);
  const options = { binding: client.binding, page: undefined, session: undefined, current: undefined };
  const pilot = await open(options);
  await assert.rejects(client.request(pilot.challenge(cid, data.length)), /Invalid fixture/);
  const message = pilot.challenge(graph.cid, value.length);
  const request = await client.request(message);
  t.diagnostic("Single-use proof returned");
  await assert.rejects(client.request(message), /Inactive client/);
  const signal = new AbortController().signal;
  const [written, status] = await Promise.all([pilot.execute(request, signal), client.action("status")]);
  assert.equal(status.state, "ready");
  assert.equal(written, "verified-fixture");
  t.diagnostic("Preserved with synthetic storage");
  await assert.rejects(pilot.execute(request, signal), /Unauthorized/);
  const reopened = await open(options);
  const result = await reopened.verifyPin(graph.cid);
  await client.displayReceipt(result);
  t.diagnostic("Application summary visible");
  assert.deepEqual(events, ["approve", "commit"]);
  await client.action("disconnect");
  await client.assertReceiptCleared();
  await assert.rejects(reopened.history(), /unavailable/);
});

test("authenticated page owns one operation, status stays usable and disconnect closes access", async t => {
  const { open, node, run, events, fixture } = await setup(t);
  let observations = 0;
  const client = await qualificationPage(createHash("sha256").update(node.ID).digest("hex"),
    () => { observations++; return { exitCode: 0 }; });
  t.after(client.close);
  const options = { binding: client.binding, page: undefined, session: undefined, current: undefined };
  await assert.rejects(open({ ...options, binding: { ...client.binding } }), /Unauthenticated/);
  await assert.rejects(open({ ...options, nodeHash: "0".repeat(64) }), /Unauthenticated/);
  const pilot = await open(options);
  const body = await client.request(pilot.challenge(cid, data.length));
  await assert.rejects(run(pilot, { ...body, host: "localhost:1" }), /Unauthorized/);
  const writing = run(pilot, body);
  await client.action("refresh", 503);
  assert.equal(observations, 0);
  assert.equal((await client.action("status")).state, "ready");
  assert.equal(await writing, "verified-fixture");
  await assert.rejects(run(pilot, body), /Unauthorized/);
  const confirmed = await pilot.verifyPin(cid);
  assert.equal(confirmed.presence, "verified");
  assert.equal(confirmed.contributions.historical.length, 1);
  assert.equal(confirmed.contributions.encodedBytes, 51);
  await client.displayReceipt?.(confirmed);
  // Exercise mixed historical scopes in the isolated summary components.
  if (client.displayReceipt) {
    const contributions = { historical: [{ cid, encodedBytes: 51 }, { cid: "other", encodedBytes: 10 }],
      encodedBytes: 61, pending: 1, legacy: 1 };
    await client.displayReceipt({ presence: "verified", contributions,
      currentContributions: contributionCoverage(contributions, cid, "verified") });
  }
  assert.deepEqual(confirmed.currentContributions, { coverage: "complete", unchecked: 0, verifiedEncodedBytes: 51 });
  const reopened = await open(options);
  const offline = fixture.offline;
  fixture.offline = () => { throw Error("Offline read failed"); };
  const unknown = await reopened.verifyPin(cid);
  assert.equal(unknown.presence, "unavailable");
  assert.deepEqual(unknown.contributions, confirmed.contributions);
  assert.equal(unknown.currentContributions.verifiedEncodedBytes, null);
  await client.displayReceipt?.(unknown);
  fixture.offline = offline;
  node.pin = "unpinned";
  const historical = await reopened.verifyPin(cid);
  assert.equal(historical.presence, "unpinned");
  await client.displayReceipt?.(historical);
  assert.equal(historical.currentContributions.verifiedEncodedBytes, 0);
  assert.deepEqual(historical.contributions, confirmed.contributions);
  assert.deepEqual(events, ["approve", "commit"]);
  await client.action("disconnect");
  assert.ok(client.binding.signal.aborted);
  await client.assertReceiptCleared?.();
  if (client.displayReceipt) await assert.rejects(client.displayReceipt(confirmed));
  await assert.rejects(reopened.history(), /unavailable/);
  await assert.rejects(open(options), /Unauthenticated/);
});

test("bridge revocation during dispatch cancels immediately and later presence earns no credit", async t => {
  const { open, node, run, fixture } = await setup(t);
  const client = await qualificationPage(createHash("sha256").update(node.ID).digest("hex"));
  t.after(client.close);
  const pilot = await open({ binding: client.binding, page: undefined, session: undefined, current: undefined });
  let aborted = false;
  fixture.commit = async (_, bytes, signal) => {
    node.pin = "recursive";
    client.revoke();
    aborted = signal.aborted;
  };
  assert.equal(await run(pilot, await client.request(pilot.challenge(cid, data.length))), "unresolved");
  assert.ok(aborted);
  const reopened = await open();
  const review = await reopened.verifyPin(cid);
  assert.equal(review.presence, "verified");
  assert.equal(review.unresolved, true);
  assert.equal(review.currentContributions.verifiedEncodedBytes, null);
  assert.deepEqual(review.contributions, { historical: [], pending: 1, legacy: 0, encodedBytes: 0 });
});

test("no fixture consent after a missing, refused or mismatched native decision", async () => {
  for (const answer of [undefined, false, "0".repeat(64)]) {
    let requests = 0;
    await assert.rejects(testPage("a".repeat(64), undefined, undefined, async () => {
      requests++;
      return answer;
    }), /Native status denied/);
    assert.equal(requests, 1);
  }
});

test("single-CID coverage never counts unchecked or unavailable history", () => {
  const view = { historical: [{ cid, encodedBytes: 51 }, { cid: "other", encodedBytes: 100 }] };
  assert.deepEqual(contributionCoverage(view, cid, "verified"),
    { coverage: "partial", unchecked: 1, verifiedEncodedBytes: 51 });
  assert.deepEqual(contributionCoverage(view, cid, "unavailable"),
    { coverage: "unavailable", unchecked: 1, verifiedEncodedBytes: null });
  assert.equal(contributionCoverage(view, "unknown", "verified").verifiedEncodedBytes, null);
});

test("loss of a complete journal tail locks the open pilot against replay", async t => {
  const { pilot, run, directory, events, node, open } = await setup(t);
  assert.equal(await run(), "verified-fixture");
  const paths = ["0.intent", "0.intent.verified"].map(name => join(directory, name));
  const saved = await Promise.all(paths.map(path => readFile(path)));
  for (const path of paths) await rm(path);
  node.pin = "unpinned";
  await assert.rejects(open(), /Invalid private journal/);
  await assert.rejects(run(), /Invalid private journal/);
  for (const [i, path] of paths.entries()) await writeFile(path, saved[i]);
  await assert.rejects(pilot.history(), /Invalid private journal/);
  assert.deepEqual(events, ["approve", "commit"]);
});

test("altered confirmation time fails closed, legacy digests cannot mint credit", async t => {
  const { run, open, directory, fixture } = await setup(t);
  assert.equal(await run(), "verified-fixture");
  const marker = join(directory, "0.intent.verified");
  const saved = JSON.parse(await readFile(marker, "utf8"));
  await writeFile(marker, JSON.stringify({ ...saved, verifiedAt: saved.verifiedAt + 1 }));
  await assert.rejects(open(), /Invalid private journal/);
  await writeFile(marker, createHash("sha256").update(await readFile(join(directory, "0.intent"))).digest("hex"));
  await assert.rejects(open(), /Invalid private journal/);
  // A fresh worker has no volatile checkpoint. Legacy receipts still earn nothing.
  const review = await (await open({ fixture: { ...fixture } })).verifyPin(cid);
  assert.equal(review.contributions.legacy, 1);
  assert.equal(review.contributions.historical.length, 0);
});

test("held Windows image and connected owner reject substituted processes, ports and busy sockets", {
  skip: !process.env.PINHIVE_TEST_PWSH, timeout: 30000
}, async t => {
  const { createConnection, createServer } = await import("node:net");
  const { holdOwner } = await import("./connected-owner.mjs");
  const hash = "0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73";
  const signal = AbortSignal.timeout(29000);
  const server = createServer(socket => socket.resume());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const connect = async () => {
    const socket = createConnection(port, "127.0.0.1");
    t.after(() => socket.destroy());
    await once(socket, "connect");
    return socket;
  };
  t.after(() => { server.close(); });
  const open = async (digest = hash) => {
    const owner = await holdOwner(process.pid, port, process.execPath, digest, signal);
    t.after(owner.stop);
    return owner;
  };
  await assert.rejects(open("0".repeat(64)), /Unverified owner/);
  const owner = await open();
  const socket = await connect();
  assert.ok(Math.abs(Date.now() / 1000 - process.uptime() - owner.epoch) < 5);
  await owner.confirm(socket, port, process.pid, signal);
  await owner.confirm(await connect(), port, process.pid, signal);
  assert.equal(socket.bytesWritten, 0);
  socket.write("test");
  await assert.rejects(owner.confirm(socket, port, process.pid, signal));
  const fresh = await connect();
  await assert.rejects((await open()).confirm(fresh, port, process.pid + 1, signal));
  await assert.rejects((await open()).confirm(fresh, port + 1, process.pid, signal));
  await assert.rejects((await open()).confirm(fresh, port, process.pid, AbortSignal.abort()));
  assert.equal(fresh.bytesWritten, 0);
});

test("Windows checks the established peer PID before any credential bytes", {
  skip: process.platform !== "win32", timeout: 10000
}, async t => {
  const { createConnection, createServer: tcpServer } = await import("node:net");
  let delivered = 0;
  const server = tcpServer(socket => socket.on("data", bytes => { delivered += bytes.length; }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const socket = createConnection(port, "127.0.0.1");
  t.after(() => { socket.destroy(); server.close(); });
  await once(socket, "connect");
  const signal = AbortSignal.timeout(8000);
  await confirmLoopbackOwner(socket, port, process.pid, signal);
  await assert.rejects(confirmLoopbackOwner(socket, port, process.pid + 1, signal), /Unverified socket/);
  await assert.rejects(confirmLoopbackOwner(socket, port, process.pid, AbortSignal.abort()));
  assert.equal(delivered, 0);
  socket.destroy();
  await assert.rejects(confirmLoopbackOwner(socket, port, process.pid, signal), /Unverified socket/);
});

test("raw HTTP budget charges aborted headers and denies later calls before opening a socket", async t => {
  let calls = 0;
  const server = await listen(t, (req, res) => {
    calls++;
    res.setHeader("X-Large", "a".repeat(3500));
    res.end("{}");
  });
  const transport = fixtureTransport(server, 5000);
  await assert.rejects(transport.inspect(cid, AbortSignal.timeout(3000)));
  assert.ok(transport.usage().received >= 3500);
  await assert.rejects(transport.inspect(cid, AbortSignal.timeout(3000)), /limit/);
  assert.equal(calls, 1);
});
