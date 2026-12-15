import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { on, once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open as openFile, readFile, readdir, rename, rm, rmdir, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { Wallet } from "ethers";
import { createHivePolicy, HIVE_LIMITS } from "../founding/policy.mjs";
import { createHiveHandler, createMoopCheck, openHiveLedger } from "../founding/service.mjs";
import { MOOP_CONFIG } from "../js/config.js";
import { cidIdentity } from "../js/cid.js";
import { COMPANION_API_VERSION } from "../js/companion-config.js";
import { feedBlockCid } from "../js/gateway.js";
import { createFeed, parseFeedJson } from "../js/feeds.js";
import { createRequest, makeSignedEnvelope, parseRequestContent, REQUEST_DOMAIN, REQUEST_TYPES, signedRequestFingerprint } from "../js/requests.js";

const owner = Wallet.createRandom();
const other = Wallet.createRandom();
const originalCid = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";
const alias = cidIdentity(originalCid);
const epoch = 1_800_000_000;
const cidFor = (label) => feedBlockCid(Buffer.from(label));
const bytes = (mb) => String(mb * 1_000_000);

test("static and combined startup expose the Founding Hive only when configured", { timeout: 20_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-startup-"));
  try {
    for (const { combined, founding } of [{ combined: false, founding: false }, { combined: false, founding: true },
      { combined: true, founding: true }]) {
      const portFinder = createServer();
      portFinder.listen(0, "127.0.0.1");
      await once(portFinder, "listening");
      const port = portFinder.address().port;
      await new Promise((resolve) => portFinder.close(resolve));
      const origin = `http://127.0.0.1:${port}`;
      const args = combined ? ["--input-type=module", "-e", `
        import { runLocalEnvironment } from "./companion/start.mjs";
        const { companion } = await runLocalEnvironment({
          dev: true, companionPort: 0, readPhrase: async () => "isolated startup test phrase"
        });
        console.log("Test companion ready " + companion.address().port);
      `] : ["tools/dev.mjs"];
      const child = spawn(process.execPath, args, {
        cwd: new URL("../", import.meta.url), windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
        env: {
          ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}),
          PINHIVE_FOUNDING_HIVE: founding ? "1" : "0", PINHIVE_DEV_PORT: String(port),
          PINHIVE_ETHEREUM_RPC: "http://127.0.0.1:1", PINHIVE_KUBO_RPC: "http://127.0.0.1:1",
          PINHIVE_HIVE_LEDGER: join(directory, "test-ledger.json"), PINHIVE_HIVE_DONATION_BYTES: "1200000000"
        }
      });
      const exited = once(child, "exit");
      const stdout = createInterface({ input: child.stdout });
      const controller = AbortSignal.timeout(7_000);
      try {
        let companionPort;
        for await (const [line] of on(stdout, "line", { signal: controller })) {
          if (combined) {
            assert.ok(!line.includes("development server at"), "combined startup should wait before printing a site URL");
            companionPort = /^Test companion ready (\d+)$/.exec(line)?.[1];
            if (companionPort) break;
          } else if (line.includes(origin)) break;
        }
        const summary = await fetch(`${origin}/api/hive`, { signal: controller });
        if (!founding) {
          assert.equal(summary.status, 200);
          assert.equal(summary.headers.get("cache-control"), "no-store");
          assert.deepEqual(await summary.json(), { enabled: false, status: "disabled", code: "founding-hive-disabled" });
          assert.equal((await fetch(origin + "/api/hive/feed", { signal: controller })).status, 404);
          assert.equal((await fetch(origin + "/api/hive", { method: "POST", signal: controller })).status, 405);
          const homepage = await fetch(`${origin}/`, { signal: controller });
          assert.equal(homepage.status, 200);
          assert.equal(homepage.headers.get("x-content-type-options"), "nosniff");
          assert.equal(homepage.headers.get("content-security-policy"), "frame-ancestors 'none'");
          assert.equal(homepage.headers.get("referrer-policy"), "no-referrer");
          assert.match(homepage.headers.get("permissions-policy"), /camera=\(\)/);
          const html = await homepage.text();
          assert.match(html, /script-src 'self'/);
          assert.match(html, /connect-src 'self' http:\/\/127\.0\.0\.1:8787/);
          assert.ok(Number(html.match(/data-release-bytes="(\d{16})"/)?.[1]) > 0);
          const head = await fetch(`${origin}/`, { method: "HEAD", signal: controller });
          assert.equal(Number(head.headers.get("content-length")), Buffer.byteLength(html));
          assert.equal((await fetch(`${origin}/package-lock.json`, { signal: controller })).status, 404);
          continue;
        }
        assert.equal(summary.status, 200);
        assert.equal((await summary.json()).donation, "1200000000");
        assert.equal((await fetch(`${origin}/api/hive/feed`, { signal: controller })).status, 204);
        if (combined) {
          const health = `http://127.0.0.1:${companionPort}/health`;
          const approved = await fetch(health, { headers: { Origin: origin }, signal: controller });
          assert.equal(approved.status, 200);
          assert.equal((await approved.json()).apiVersion, COMPANION_API_VERSION);
          assert.equal((await fetch(health, { headers: { Origin: "http://localhost" }, signal: controller })).status, 403);
        }
      } finally {
        stdout.close();
        child.kill();
        await exited;
      }
    }
  } finally {
    await rmdir(directory);
  }
});

async function signed(cid, signer = owner, at = epoch) {
  const request = createRequest(parseRequestContent(cid, "Founding Hive fixture"), signer.address, at);
  return makeSignedEnvelope(request, await signer.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request));
}

function fixture(options = {}) {
  const sizes = new Map();
  const time = { value: epoch };
  let saved;
  const policy = createHivePolicy({
    now: () => time.value,
    measureContent: async (cid) => sizes.get(cid),
    checkEligibility: async () => true,
    persist: async (state) => { saved = state; },
    ...options
  });
  return { policy, sizes, time, saved: () => saved, submit: (envelope) => policy.submit(JSON.stringify(envelope)) };
}

test("balances are cumulative per wallet while aliases and independent requesters share one content demand", async () => {
  const { policy, sizes, submit } = fixture();
  const [second, third] = await Promise.all([cidFor("second"), cidFor("third")]);
  sizes.set(alias, bytes(40)).set(second, bytes(35)).set(third, bytes(30));
  const first = await signed(originalCid);
  const result = await submit(first);
  assert.equal(result.status, "accepted");
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(60));
  const repeated = await submit(first);
  assert.deepEqual(repeated, result);
  const equivalent = await signed(alias);
  await assert.rejects(submit(equivalent), /already has an active or pending request/);
  await submit(await signed(second));
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(25));
  const excessive = await signed(third);
  await assert.rejects(submit(excessive), /remaining active request allowance/);
  await submit(await signed(alias, other));
  const totals = policy.overview();
  assert.equal(totals.accepted, 3);
  assert.equal(totals.uniqueAccepted, 2);
  assert.equal(totals.uniqueAcceptedBytes, bytes(75));
  assert.equal(policy.allowance(other.address, null).remaining, bytes(60));
  assert.equal((await parseFeedJson(await policy.acceptedFeed(), epoch)).entries.length, 3);
});

test("cumulative allowance rejects one extra byte and releases only the cancelled share", async () => {
  const { policy, sizes, submit } = fixture();
  const [second, third] = await Promise.all([cidFor("boundary"), cidFor("one more")]);
  sizes.set(alias, "99999999").set(second, "1").set(third, "1");
  const first = await signed(alias);
  await submit(first);
  const last = await signed(second);
  await submit(last);
  assert.equal(policy.allowance(owner.address, null).remaining, "0");
  const extra = await signed(third);
  await assert.rejects(submit(extra), /remaining active request allowance/);
  assert.equal(policy.overview().uniqueAcceptedBytes, "100000000");
  await policy.manage("cancel", last.request.requestId);
  assert.equal(policy.allowance(owner.address, null).remaining, "1");
  await submit(extra);
  assert.equal(policy.allowance(owner.address, null).remaining, "0");
  assert.equal((await submit(last)).status, "cancelled");
});

test("community limits resist configuration changes and conflicting recovered requests", async () => {
  for (const key of ["wallet", "individual"]) {
    assert.throws(() => fixture({ limits: { ...HIVE_LIMITS, [key]: 100_000_001n } }), /limit/);
  }
  const limits = { ...HIVE_LIMITS, donation: 9_000_000_000n };
  const first = fixture({ limits });
  limits.wallet = 900_000_000n;
  first.sizes.set(alias, "100000000");
  await first.submit(await signed(alias));
  assert.equal(first.policy.allowance(owner.address, null).remaining, "0");
  assert.equal(first.policy.overview().donation, "9000000000");
  const state = first.saved();
  const restarted = fixture({ initialState: state });
  state.requests[0].bytes = "100000001";
  assert.throws(() => fixture({ initialState: state }), /Conflicting/);
  assert.equal(restarted.policy.allowance(owner.address, null).remaining, "0");
  state.requests[0].bytes = "1";
  state.requests.push({ ...state.requests[0], envelope: await signed(originalCid) });
  assert.throws(() => fixture({ initialState: state }), /Conflicting/);
});

test("shared content sizes stay consistent across requests, cancellation and restart", async () => {
  const source = fixture();
  source.sizes.set(alias, "4");
  const first = await signed(originalCid);
  const second = await signed(alias, other);
  await source.submit(first);
  source.sizes.set(alias, "3");
  await assert.rejects(source.submit(second), /size conflicts/);
  assert.equal(source.policy.overview().uniqueAcceptedBytes, "4");
  await source.policy.manage("reserve", alias);
  const saved = source.saved();
  saved.reservations[0].bytes = "3";
  assert.throws(() => fixture({ initialState: saved }), /Conflicting accepted/);
  await source.policy.manage("cancel", first.request.requestId);
  await assert.rejects(source.submit(second), /size conflicts/);
  source.sizes.set(alias, "4");
  assert.equal((await source.submit(second)).status, "accepted");
  assert.equal(source.policy.overview().reserved, "4");
});

test("unknown and falsely declared sizes cannot be admitted or published", async () => {
  const { policy, sizes, submit } = fixture();
  const request = await signed(originalCid);
  await assert.rejects(submit({ ...request, size: 1 }), /complete signed request/);
  const tampered = { ...request, request: { ...request.request, bytes: 1 } };
  await assert.rejects(submit(tampered), /complete signed request/);
  const pending = await submit(request);
  assert.equal(pending.status, "pending-size");
  assert.equal(pending.bytes, null);
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(100));
  assert.equal(await policy.acceptedFeed(), null);
  sizes.set(alias, bytes(101));
  await assert.rejects(submit(request), /maximum size for a single request/);
  assert.equal(policy.overview().accepted, 0);
  sizes.set(alias, bytes(100));
  assert.equal((await submit(request)).status, "accepted");
  assert.equal(policy.allowance(owner.address, null).remaining, "0");
});

test("cancellation and expiry free allowance without allowing an old signature to be replayed", async () => {
  const { policy, sizes, submit, time } = fixture();
  sizes.set(alias, bytes(100));
  const original = await signed(alias);
  await submit(original);
  await policy.manage("cancel", original.request.requestId);
  assert.equal(policy.allowance(owner.address, original.request.requestId).request.status, "cancelled");
  assert.equal((await submit(original)).status, "cancelled");
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(100));
  const renewed = await signed(alias);
  await submit(renewed);
  time.value = renewed.request.expiresAt;
  assert.equal(policy.allowance(owner.address, renewed.request.requestId).request.status, "expired");
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(100));
  await assert.rejects(submit(renewed), /expired/);
  assert.equal((await submit(await signed(alias, owner, time.value))).status, "accepted");
});

test("the enforced donation reservation is independent of admission and does not imply a pin", async () => {
  const { policy, sizes, submit } = fixture({ limits: { ...HIVE_LIMITS, donation: 100_000_000n } });
  sizes.set(alias, bytes(100));
  const first = await signed(originalCid);
  await submit(first);
  assert.equal((await policy.manage("reserve", originalCid)).status, "reserved");
  assert.equal((await policy.manage("reserve", alias)).status, "reserved");
  assert.equal(policy.overview().remainingDonation, "0");
  const anotherCid = await cidFor("founding reservation");
  sizes.set(anotherCid, bytes(100));
  const another = await signed(anotherCid, other);
  assert.equal((await submit(another)).status, "accepted");
  assert.equal((await parseFeedJson(await policy.acceptedFeed(), epoch)).entries.length, 2);
  await assert.rejects(policy.manage("reserve", anotherCid), /storage reservation allowance/);
  await policy.manage("cancel", first.request.requestId);
  assert.equal(policy.overview().remainingDonation, "0");
  await policy.manage("release", alias);
  assert.equal(policy.overview().remainingDonation, bytes(100));
  const fullMetadata = fixture({ limits: { ...HIVE_LIMITS, metadata: 32 } });
  fullMetadata.sizes.set(alias, bytes(1));
  await assert.rejects(fullMetadata.submit(first), /metadata allowance is full/);
  assert.equal(fullMetadata.policy.overview().accepted, 0);
});

test("full publication preserves replay receipts and refuses expensive checks until capacity returns", async t => {
  let eligibility = 0, measurements = 0;
  const { policy, submit } = fixture({
    checkEligibility: async () => { eligibility++; return true; },
    measureContent: async () => { measurements++; return "1"; }
  });
  const first = await signed(originalCid);
  const receipt = await submit(first);
  for (let i = 1; i < 100; i++) await submit(await signed(await cidFor("capacity-" + i)));
  const waiting = await signed(await cidFor("waiting"), other);
  await assert.rejects(submit(waiting), error => error.status === 507);
  assert.deepEqual(await submit(first), receipt);
  assert.equal(eligibility, 100);
  assert.equal(measurements, 100);
  const started = performance.now();
  const full = await policy.acceptedFeed();
  const built = performance.now();
  assert.equal(await policy.acceptedFeed(), full);
  t.diagnostic(JSON.stringify({ feedBytes: Buffer.byteLength(full),
    buildMs: Math.round(built - started), reuseMs: Math.round(performance.now() - built) }));
  assert.equal(JSON.parse(full).requests.length, 100);
  await policy.manage("cancel", first.request.requestId);
  assert.equal(JSON.parse(await policy.acceptedFeed()).requests.length, 99);
  assert.equal((await submit(waiting)).status, "accepted");
  assert.equal(eligibility, 101);
  assert.equal(measurements, 101);
});

test("cached discovery cannot resurrect a cancelled or expired request", async () => {
  const { policy, submit, sizes, time } = fixture();
  sizes.set(alias, "100");
  const entry = await signed(originalCid);
  await submit(entry);
  assert.ok(await policy.acceptedFeed());
  time.value = entry.request.expiresAt;
  assert.equal(await policy.acceptedFeed(), null);
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(100));
});

test("admission serializes overlapping work and preserves its prior state on failed commits", async () => {
  const gate = Promise.withResolvers();
  const start = Promise.withResolvers();
  const { policy, sizes, submit } = fixture({
    checkEligibility: async () => { start.resolve(); return gate.promise; },
    persist: async () => { throw new Error("disk full"); }
  });
  sizes.set(alias, bytes(20));
  const request = await signed(alias);
  const running = submit(request);
  await start.promise;
  await assert.rejects(submit(request), /checking another request/);
  gate.resolve(true);
  await assert.rejects(running, /disk full/);
  assert.equal(policy.overview().accepted, 0);
  assert.equal(policy.allowance(owner.address, null).remaining, bytes(100));
});

test("persisted request replay decisions survive restart and a stale process cannot overwrite them", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-ledger-"));
  const path = join(directory, "ledger.json");
  context.after(async () => {
    await rm(path, { force: true });
    await rmdir(directory);
  });
  const first = await openHiveLedger(path, HIVE_LIMITS.metadata);
  const stale = await openHiveLedger(path, HIVE_LIMITS.metadata);
  const source = fixture({ persist: first.persist });
  source.sizes.set(alias, bytes(40));
  const signedRequest = await signed(alias);
  await source.submit(signedRequest);
  await assert.rejects(stale.persist({ version: 1, requests: [], reservations: [] }), /Another process changed/);
  const restored = await openHiveLedger(path, HIVE_LIMITS.metadata);
  const fresh = fixture({ initialState: restored.state, persist: restored.persist });
  assert.equal((await fresh.submit(signedRequest)).status, "accepted");
  assert.equal(fresh.policy.allowance(owner.address, null).remaining, bytes(60));
  await writeFile(path, '{"version":1,"requests":[1],"requests":[],"reservations":[]}');
  await assert.rejects(openHiveLedger(path, HIVE_LIMITS.metadata), /duplicate field/);
  await writeFile(path, Buffer.from([0x22, 0xff, 0x22]));
  await assert.rejects(openHiveLedger(path, HIVE_LIMITS.metadata), TypeError);
});

async function lockFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "hive-lock-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "ledger.json"), lock = path + ".lock";
  const initial = { version: 1, requests: [], reservations: [] };
  const host = createHash("sha256").update(process.platform + ":" + hostname()).digest("hex");
  const pid = process.pid === 1234 ? 1235 : 1234;
  const marker = (id = pid, machine = host) => "v1-" + machine + "-" + id + "-" + randomUUID();
  const open = () => openHiveLedger(path, HIVE_LIMITS.metadata);
  await (await open()).persist(initial);
  return { path, lock, initial, open, marker, pid };
}

test("ledger lock refuses live, ambiguous, malformed and unowned evidence regardless of age", async t => {
  const { path, lock, initial, open, marker, pid } = await lockFixture(t);
  const ledger = await open();
  const reject = async () => {
    await utimes(lock, 1, 1);
    await assert.rejects(ledger.persist({ changed: true }), /ledger is busy/);
    assert.equal(await readFile(path, "utf8"), JSON.stringify(initial));
  };
  await writeFile(lock, "", { flag: "wx" });
  await reject();
  assert.equal(await readFile(lock, "utf8"), "");
  await rm(lock);
  await mkdir(lock);
  await reject();
  let denied = false;
  const probe = t.mock.method(process, "kill", (id, signal) => {
    assert.equal(id, pid);
    assert.equal(signal, 0);
    if (denied) throw Object.assign(Error(), { code: "EPERM" });
    return true;
  });
  for (const name of [marker(process.pid), marker(pid, "f".repeat(64)), marker(0), "broken"]) {
    await mkdir(join(lock, name));
    await reject();
    assert.deepEqual(await readdir(lock), [name]);
    await rmdir(join(lock, name));
  }
  assert.equal(probe.mock.callCount(), 0);
  const owner = marker();
  await mkdir(join(lock, owner));
  await reject();
  denied = true;
  await reject();
  assert.equal(probe.mock.callCount(), 2);
  assert.deepEqual(await readdir(lock), [owner]);
});

test("ledger lock recovers only a dead generation and keeps interrupted bytes out of committed state", async t => {
  const { path, lock, open, marker, pid, initial } = await lockFixture(t);
  const stale = await open();
  const staged = path + "." + randomUUID() + ".tmp";
  await writeFile(staged, '{"version":', { flag: "wx" });
  await mkdir(lock);
  await mkdir(join(lock, marker()));
  // OS process table is synthetic. All filesystem operations are real.
  t.mock.method(process, "kill", (id, signal) => {
    if (id !== pid || signal !== 0) throw Error("Unexpected probe");
    throw Object.assign(Error(), { code: "ESRCH" });
  });
  const writers = await Promise.all(Array.from({ length: 8 }, () => open()));
  assert.deepEqual(writers[0].state, initial);
  const results = await Promise.allSettled(writers.map((writer, i) => writer.persist({ ...initial, writer: i })));
  const winner = results.findIndex(result => result.status === "fulfilled");
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const committed = { ...initial, writer: winner };
  assert.deepEqual((await open()).state, committed);
  assert.equal(await readFile(staged, "utf8"), '{"version":');
  // Termination after rename must not let an earlier reader replace the new state.
  await mkdir(lock);
  await mkdir(join(lock, marker()));
  await assert.rejects(stale.persist(initial), /Another process changed/);
  assert.deepEqual((await open()).state, committed);
  await assert.rejects(readdir(lock), { code: "ENOENT" });
});

test("ledger lock cannot reap a replacement generation and serializes the same handle", async t => {
  const { lock, open, marker, initial } = await lockFixture(t);
  const ledger = await open();
  const old = marker(), replacement = marker(process.pid);
  await mkdir(lock);
  await mkdir(join(lock, old));
  const { renameSync } = await import("node:fs");
  const probe = t.mock.method(process, "kill", () => {
    renameSync(join(lock, old), join(lock, replacement));
    throw Object.assign(Error(), { code: "ESRCH" });
  });
  await assert.rejects(ledger.persist(initial), /ledger is busy/);
  probe.mock.restore();
  assert.deepEqual(await readdir(lock), [replacement]);
  await rmdir(join(lock, replacement));
  await rmdir(lock);
  const first = ledger.persist(initial);
  await assert.rejects(ledger.persist(initial), /ledger is busy/);
  await first;
});

test("ledger lock loss after flushing cannot publish or remove another writer's evidence", async t => {
  const { path, lock, initial, open, marker } = await lockFixture(t);
  const writer = await open();
  const replacement = marker(process.pid);
  const handle = await openFile(path);
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const sync = prototype.sync;
  const hook = t.mock.method(prototype, "sync", async function () {
    await sync.call(this);
    const [owner] = await readdir(lock);
    await rename(join(lock, owner), join(lock, replacement));
  });
  await assert.rejects(writer.persist({ ...initial, unexpected: true }), /ledger is busy/);
  hook.mock.restore();
  assert.deepEqual((await open()).state, initial);
  assert.deepEqual(await readdir(lock), [replacement]);
});

test("independent eligibility reads Ethereum mainnet and the configured token contract", async () => {
  let chain = "0x1";
  let decimals = 18n;
  let balance = 10n ** 18n;
  let conflictingError = false;
  const calls = [];
  const verify = createMoopCheck("https://rpc.example.org/mainnet", async (url, options) => {
    assert.equal(url.href, "https://rpc.example.org/mainnet");
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    calls.push(body);
    const value = body.params[0]?.data === "0x313ce567" ? decimals : balance;
    const result = body.method === "eth_chainId" ? chain : `0x${value.toString(16).padStart(64, "0")}`;
    return Response.json({ jsonrpc: "2.0", id: 1, result, ...(conflictingError ? { error: { code: -32000 } } : {}) });
  });
  assert.equal(await verify(owner.address), true);
  assert.equal(calls[1].params[0].to, MOOP_CONFIG.tokenAddress);
  assert.equal(calls[1].params[0].data, "0x313ce567");
  assert.equal(calls[2].params[0].to, MOOP_CONFIG.tokenAddress);
  assert.ok(calls[2].params[0].data.endsWith(owner.address.slice(2).toLowerCase()));
  decimals = 6n;
  await assert.rejects(verify(owner.address), /precision/);
  decimals = 18n;
  balance--;
  assert.equal(await verify(owner.address), false);
  conflictingError = true;
  await assert.rejects(verify(owner.address), /did not return a result/);
  conflictingError = false;
  chain = "0x89";
  await assert.rejects(verify(owner.address), /not on Ethereum mainnet/);
  assert.throws(() => createMoopCheck("http://rpc.example.org/"), /Use an HTTPS/);
  const denied = fixture({ checkEligibility: async () => false });
  await assert.rejects(denied.submit(await signed(originalCid)), /needs at least 1 MOOP/);
});

test("slow measurement rechecks MOOP before admission and refuses balance loss without a reservation", async () => {
  let checks = 0;
  const context = fixture({
    checkEligibility: async () => ++checks === 1,
    async measureContent() { context.time.value += 30; return "10"; }
  });
  await assert.rejects(context.submit(await signed(originalCid)), /at least 1 MOOP/);
  assert.equal(checks, 2);
  assert.equal(context.saved(), undefined);
  assert.equal(context.policy.allowance(owner.address, null).remaining, "100000000");
});

test("a request expiring during independent eligibility never reaches measurement or persistence", async () => {
  let time = epoch;
  let measurements = 0;
  let saves = 0;
  const envelope = await signed(originalCid);
  const policy = createHivePolicy({
    now: () => time,
    persist: async () => { saves++; },
    async checkEligibility(address) {
      assert.equal(address, owner.address);
      time = envelope.request.expiresAt;
      return true;
    },
    async measureContent() { measurements++; return "10"; }
  });
  await assert.rejects(policy.submit(JSON.stringify(envelope)), /expired during eligibility/);
  assert.deepEqual([measurements, saves], [0, 0]);
});

test("the development API requires exact origin, bounds the body, and protects operator changes", async (context) => {
  let eligible = false;
  const checked = [];
  const { policy, sizes, saved } = fixture({ checkEligibility: async (wallet) => {
    checked.push(wallet);
    return eligible;
  } });
  sizes.set(alias, bytes(40));
  let handler;
  const server = createServer((request, response) => void handler(request, response));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const operatorToken = "a".repeat(64);
  handler = createHiveHandler({ origin, operatorToken, policy });
  const envelope = await signed(originalCid);
  const post = (path, value, site = origin, token) => fetch(`${origin}/api/hive${path}`, {
    method: "POST", headers: { "content-type": "application/json", Origin: site,
      ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(value)
  });
  assert.equal((await post("/requests", envelope, "https://other.example")).status, 403);
  assert.equal((await post("/requests", "a".repeat(8_193))).status, 413);
  const feed = await createFeed([envelope], {
    publisherAddress: other.address, sequence: 1,
    sign: ({ domain, types, message }) => other.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
  }, epoch);
  assert.equal(feed.entries[0].status, "verified");
  assert.equal(feed.publisherAddress, other.address);
  assert.equal((await post("/requests", JSON.parse(feed.text))).status, 400);
  assert.equal((await post("/requests", { ...envelope, preparation: { balance: "1000000000000000000", checkedAt: epoch } })).status, 400);
  assert.equal((await post("/requests", { ...envelope, request: { ...envelope.request, requester: other.address } })).status, 400);
  assert.equal((await post("/requests", envelope)).status, 403);
  assert.deepEqual(checked, [owner.address]);
  assert.equal(saved(), undefined);
  assert.equal((await fetch(origin + "/api/hive/feed")).status, 204);
  assert.equal((await post("/manage", { action: "reserve", value: originalCid }, origin, operatorToken)).status, 409);
  eligible = true;
  const accepted = await post("/requests", envelope);
  assert.equal((await accepted.json()).status, "accepted");
  const id = envelope.request.requestId;
  const fingerprint = signedRequestFingerprint(envelope);
  const conflictingRequest = { ...envelope.request, title: "Different signed payload" };
  const conflicting = makeSignedEnvelope(conflictingRequest, await owner.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, conflictingRequest));
  eligible = false;
  const lookup = async (query) => fetch(`${origin}/api/hive/requests?${new URLSearchParams(query)}`);
  const found = await lookup({ wallet: owner.address, id, fingerprint });
  assert.equal((await found.json()).request.status, "accepted");
  const wrongPayload = await lookup({ wallet: owner.address, id, fingerprint: signedRequestFingerprint(conflicting) });
  assert.equal((await wrongPayload.json()).request, null);
  const wrongWallet = await lookup({ wallet: other.address, id, fingerprint });
  assert.equal((await wrongWallet.json()).request, null);
  assert.equal((await lookup({ wallet: owner.address, fingerprint })).status, 400);
  assert.equal((await lookup({ wallet: owner.address, id, fingerprint: "invalid" })).status, 400);
  assert.equal((await post("/requests", conflicting)).status, 409);
  assert.equal((await post("/requests", await signed(await cidFor("New request while ineligible")))).status, 403);
  assert.equal((await post("/requests", envelope)).status, 200, "Exact replay only reports the admission already recorded");
  assert.equal(policy.overview().accepted, 1);
  assert.equal((await post("/manage", { action: "reserve", value: originalCid })).status, 403);
  assert.equal((await post("/manage", { action: "cancel", value: id })).status, 403);
  assert.equal((await post("/manage", { action: "cancel", value: id }, origin, operatorToken)).status, 200);
  const find = await fetch(`${origin}/api/hive/requests?${new URLSearchParams({ wallet: owner.address, id })}`);
  assert.equal((await find.json()).request.status, "cancelled");
  let clock = 1000;
  handler = createHiveHandler({ origin, operatorToken, policy, now: () => clock });
  for (let i = 0; i < 20; i++) assert.equal((await post("/requests", envelope)).status, 200);
  const busy = await post("/requests", envelope);
  assert.equal(busy.status, 429);
  assert.equal(busy.headers.get("retry-after"), "60");
  clock += 59500;
  assert.equal((await post("/requests", envelope)).headers.get("retry-after"), "1");
  assert.equal((await (await lookup({ wallet: owner.address, id })).json()).request.status, "cancelled");
  clock += 500;
  assert.equal((await post("/requests", envelope)).status, 200);
});
