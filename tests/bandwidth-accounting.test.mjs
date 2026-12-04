import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { createBandwidthAccounting, loadBandwidthFile } from "../companion/bandwidth-accounting.mjs";
import { accountingView, advanceAccounting, billingPeriod, emptyAccounting, minute, withBudgetAlert } from "../companion/bandwidth-history.mjs";
import { accountingHistoryPlot } from "../js/bandwidth-dashboard.js";
import { bandwidthBudgetUsage, budgetBytesFromGigabytes, budgetGigabytesFromBytes, estimateBillingTraffic } from "../js/bandwidth-budget.js";
import { formatBandwidthRate } from "../js/bandwidth-format.js";
import { formatStorageSize } from "../js/storage-size.js";

const node = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
const otherNode = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const start = Date.UTC(2026, 10, 10, 12);
const settings = { enabled: true, budgetEnabled: true, budgetBytes: "200", billingDay: 10, alerts: true };
const sample = (at, incoming, outgoing, overrides) => ({ at, node, epoch: 1_700_000_000, incoming, outgoing, ...overrides });

test("exact counter deltas exclude the first baseline, duplicates, invalid state and other nodes", () => {
  const first = advanceAccounting(emptyAccounting(), sample(start, "9007199254740993", "10")).state;
  assert.equal(accountingView(first, "5m", start, null).history.combined, null);
  const next = sample(start + minute, "9007199254741092", "12");
  const second = advanceAccounting(first, next, { continuous: true }).state;
  const { history } = accountingView(second, "5m", start + minute, null);
  assert.deepEqual([history.incoming, history.outgoing, history.combined], ["99", "2", "101"]);
  assert.equal(advanceAccounting(second, next, { continuous: true }).state, second);
  assert.equal(advanceAccounting(second, { ...next, at: start, incoming: "91" }).issue, "accounting-clock-changed");
  assert.equal(accountingView({ ...second, settings }, "5m", start, null).state, "stale");
  assert.equal(advanceAccounting(second, { ...next, at: start + 2 * minute, node: otherNode }).issue, "accounting-node-changed");
  assert.equal(advanceAccounting(second, { ...next, incoming: "-1" }).issue, "accounting-unavailable");
  const zero = advanceAccounting(second, { ...next, at: start + 2 * minute }, { continuous: true }).state;
  assert.equal(zero.recent.at(-1).incoming, "0");
  assert.equal(zero.recent.at(-1).outgoing, "0");
});

test("daemon changes, reset counters, downtime and clock shifts create gaps before accounting resumes", () => {
  let ledger = advanceAccounting(emptyAccounting(), sample(start, "10", "20")).state;
  const observations = [
    [sample(start + minute, "11", "21"), { continuous: true }, null],
    [sample(start + 2 * minute, "99", "99", { epoch: 1_700_001_000 }), { continuous: true }, "accounting-counter-reset"],
    [sample(start + 3 * minute, "8", "6", { epoch: 1_700_001_000 }), { continuous: true }, "accounting-counter-reset"],
    [sample(start + 7 * minute, "38", "46", { epoch: 1_700_001_000 }), { continuous: true }, null],
    [sample(start + 8 * minute, "39", "47", { epoch: 1_700_001_000 }), { continuous: true, clockShift: true }, "accounting-clock-changed"],
    [sample(start + 9 * minute, "40", "48", { epoch: 1_700_001_000 }), { continuous: true }, null]
  ];
  for (const [reading, options, expected] of observations) {
    const next = advanceAccounting(ledger, reading, options);
    assert.equal(next.issue, expected);
    ledger = next.state;
  }
  const view = accountingView(ledger, "1h", start + 9 * minute, null);
  assert.equal(view.history.combined, "4");
  assert.equal(view.history.covered, 2 * minute);
  assert.equal(view.history.coverage, "partial");
  assert.equal(accountingHistoryPlot(view.history).incoming.match(/M/g).length, 2);
});

test("UTC day and billing boundaries omit crossing intervals and clamp the billing day in short months", () => {
  const boundary = Date.UTC(2026, 11, 10);
  const seeded = { ...emptyAccounting(), settings };
  const first = advanceAccounting(seeded, sample(boundary - minute / 2, "0", "0")).state;
  const crossing = advanceAccounting(first, sample(boundary + minute / 2, "110", "100"), { continuous: true }).state;
  const last = advanceAccounting(crossing, sample(boundary + minute * 1.5, "111", "101"), { continuous: true }).state;
  const view = accountingView(last, "24h", boundary + 2 * minute, null);
  assert.equal(view.billing.from, boundary);
  assert.equal(view.billing.combined, "2");
  assert.equal(view.daily.combined, "2");
  assert.equal(view.billing.coverage, "partial");
  const february = billingPeriod(Date.UTC(2028, 1, 29, 3), 31);
  assert.deepEqual(february, { from: Date.UTC(2028, 1, 29), to: Date.UTC(2028, 2, 31) });
});

test("a counter read that overlaps midnight is not used to split bytes at the billing boundary", () => {
  const midnight = Date.UTC(2026, 11, 10);
  const before = { ...emptyAccounting(), settings };
  const readings = [
    sample(midnight - minute, "100", "10"),
    sample(midnight + 500, "130", "12", { readStartedAt: midnight - 500 }),
    sample(midnight + minute, "160", "14"),
    sample(midnight + 2 * minute, "170", "15")
  ];
  const state = readings.reduce((ledger, reading) => advanceAccounting(ledger, reading, { continuous: true }).state, before);
  const view = accountingView(state, "5m", midnight + 2 * minute, null);
  assert.equal(view.daily.combined, "11");
  assert.equal(view.daily.covered, minute);
});

test("billing alerts advance once per period and disabling leaves the same history", () => {
  const first = advanceAccounting({ ...emptyAccounting(), settings }, sample(start, "0", "0")).state;
  const reading = sample(start + minute, "140", "10");
  const ledger = advanceAccounting(first, reading, { continuous: true }).state;
  assert.equal(accountingView(ledger, "5m", reading.at, null).billing.threshold, 75);
  assert.equal(withBudgetAlert(ledger, reading.at), ledger);
  const disabled = { ...ledger, settings: { ...settings, budgetEnabled: false } };
  assert.equal(accountingView(disabled, "5m", reading.at, null).billing.threshold, null);
  assert.equal(accountingView(disabled, "5m", reading.at, null).billing.recordedThreshold, 75);
  assert.equal(accountingView(disabled, "5m", reading.at, null).billing.combined, "150");
  const raised = withBudgetAlert({ ...ledger, settings: { ...settings, budgetBytes: "1000" } }, reading.at);
  assert.deepEqual(raised.alerts, ledger.alerts);
  assert.equal(accountingView(raised, "5m", reading.at, null).billing.threshold, null);
  assert.equal(accountingView(raised, "5m", reading.at, null).billing.recordedThreshold, 75);
});

test("plain decimal budget values round-trip as exact byte counts without exponent notation", () => {
  const cases = [
    ["0.1", "100000000"], ["0.5", "500000000"], ["1", "1000000000"],
    ["5", "5000000000"], ["10", "10000000000"], ["100", "100000000000"],
    ["0.000000005", "5"], ["1000000", "1000000000000000"], ["69.650000001", "69650000001"]
  ];
  for (const [gigabytes, bytes] of cases) {
    assert.equal(budgetBytesFromGigabytes(gigabytes), bytes);
    assert.equal(budgetGigabytesFromBytes(bytes), gigabytes);
  }
  assert.equal(budgetBytesFromGigabytes(".5"), "500000000");
  assert.equal(budgetBytesFromGigabytes("0.000000001"), "1");
  for (const input of ["", " ", "0", "-1", "0.0000000001", "5e-9", "1e3", "1,5", "5 GB", "1.2.3",
    "1000000.000000001", "1000001", null, 5]) assert.equal(budgetBytesFromGigabytes(input), null);
  for (const badBytes of ["0", "-5", "5e-9", "1000000000000001", null, 5]) assert.equal(budgetGigabytesFromBytes(badBytes), "");
  for (const [bytes, formatted] of [[0, "0 bytes"], [5, "5 bytes"], [1500, "1.5 kB"], [500000, "500 kB"],
    [1000000, "1 MB"], [5000000000, "5 GB"]]) {
    assert.equal(formatStorageSize(bytes, { useKilobytes: true }), formatted);
  }
});

test("the current budget determines exact allowance, overage and threshold boundaries", () => {
  const bytes = "5000000000";
  assert.equal(bandwidthBudgetUsage(null, bytes), null);
  assert.deepEqual(bandwidthBudgetUsage("0", bytes), { percent: 0n, remaining: bytes, overage: "0", threshold: null });
  assert.deepEqual(bandwidthBudgetUsage("750000000", bytes), {
    percent: 15n, remaining: "4250000000", overage: "0", threshold: null
  });
  for (const [usage, threshold] of [["2499999999", null], ["2500000000", 50], ["3750000000", 75],
    ["4500000000", 90], ["4999999999", 90], ["5000000000", 100]]) {
    assert.equal(bandwidthBudgetUsage(usage, bytes).threshold, threshold);
  }
  assert.deepEqual(bandwidthBudgetUsage("5000000001", bytes), { percent: 100n, remaining: "0", overage: "1", threshold: 100 });
});

test("billing estimates require an up-to-date period with at least seven days and 95 percent coverage", () => {
  const day = 1440 * minute;
  const from = Date.UTC(2026, 11, 1);
  const to = from + 10 * day;
  const bill = { from, to, endsAt: from + 31 * day, covered: 9.5 * day, combined: "950000000" };
  assert.deepEqual(estimateBillingTraffic(bill, to, "1814400000"), {
    daily: "100000000", projected: "3100000000", budgetPace: 1000
  });
  assert.deepEqual(estimateBillingTraffic({ ...bill, combined: "0" }, to), {
    daily: "0", projected: "0", budgetPace: null
  });
  for (const reading of [
    { ...bill, covered: bill.covered - 1 }, { ...bill, to: from + 6 * day, covered: 6 * day },
    { ...bill, covered: 11 * day }, { ...bill, combined: null }, { ...bill, to: to + 1 },
    { ...bill, endsAt: to }, { ...bill, endsAt: from + 32 * day }
  ]) assert.equal(estimateBillingTraffic(reading, to), null);
  assert.equal(estimateBillingTraffic(bill, to + 120_001), null);
});

test("small transfer rates use bytes per second and preserve measured zero", () => {
  for (const [rate, displayed] of [[NaN, "—"], [-1, "—"], [0, "0 B/s"], [0.001, "<0.01 B/s"],
    [0.2, "0.2 B/s"], [22, "22 B/s"], [1500, "1.5 kB/s"], [2e6, "2 MB/s"], [1e9, "1 GB/s"]]) {
    assert.equal(formatBandwidthRate(rate), displayed);
  }
});

test("long history uses bounded hourly groups and fixed UTC periods across host timezone changes", () => {
  let state = { ...emptyAccounting(), settings };
  let total = 0;
  for (let index = 0; index < 34 * 24; index++) {
    const intervalStart = start + index * 60 * minute;
    state = advanceAccounting(state, sample(intervalStart, String(total), "0"), { continuous: false }).state;
    state = advanceAccounting(state, sample(intervalStart + minute, String(++total), "0"), { continuous: true }).state;
  }
  const now = state.baseline.at;
  const view = accountingView(state, "30d", now, null);
  assert.ok(state.hourly.length <= 770);
  assert.ok(view.history.points.length <= 31);
  assert.equal(view.history.coverage, "partial");
  assert.equal(view.history.incoming, "720");
  assert.equal(accountingView(state, "24h", now, null).history.incoming, "24");
  const previousZone = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles";
    const west = billingPeriod(now, 31);
    process.env.TZ = "Pacific/Auckland";
    assert.deepEqual(billingPeriod(now, 31), west);
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

async function until(predicate) {
  for (let count = 0; count < 200; count++) {
    if (predicate()) return;
    await delay(10);
  }
  assert.fail("The background accounting state did not settle.");
}

test("background sampling persists without browser reads, resumes after restart and recovers a valid backup", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-bandwidth-"));
  const path = join(directory, "bandwidth.json");
  t.after(() => rm(directory, { recursive: true, force: true }));
  let time = start;
  let counter = 10;
  let mono = 0;
  let calls = 0;
  const build = () => createBandwidthAccounting({ path, interval: 10, now: () => time, monotonic: () => mono,
    readSample: async () => {
      calls++;
      time += minute;
      mono += minute;
      return sample(time, String(++counter), String(++counter));
    } });
  const first = await build();
  first.start();
  await delay(25);
  assert.equal(calls, 0);
  await first.save(settings);
  await until(() => calls >= 3);
  await first.stop();
  const saved = await loadBandwidthFile(path);
  assert.ok(saved.state.recent.length >= 1);
  const restored = await build();
  const previous = calls;
  restored.start();
  await until(() => calls >= previous + 2);
  await restored.stop();
  const current = await loadBandwidthFile(path);
  assert.equal(current.state.startedAt, saved.state.startedAt);
  assert.ok(current.state.baseline.at > saved.state.baseline.at);
  assert.ok(current.state.recent.every((entry) => entry.to !== saved.state.baseline.at + minute));
  await writeFile(path, "{broken");
  assert.equal((await loadBandwidthFile(path)).recovered, true);
  await writeFile(path + ".backup", "{broken");
  assert.equal((await loadBandwidthFile(path)).problem, "accounting-persistence-failed");
  assert.equal((await readFile(path, "utf8")), "{broken");
});

test("a second writer cannot replace committed accounting preferences", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-bandwidth-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const options = { path: join(directory, "bandwidth.json"), readSample: async () => {} };
  const one = await createBandwidthAccounting(options);
  const two = await createBandwidthAccounting(options);
  await writeFile(options.path + ".tmp", "Interrupted temporary write");
  await one.save(settings);
  await assert.rejects(readFile(options.path + ".tmp"), { code: "ENOENT" });
  await assert.rejects(two.save({ ...settings, billingDay: 11 }), /another process/);
  assert.equal((await loadBandwidthFile(options.path)).state.settings.billingDay, 10);
});

test("accounting backs off on a stopped daemon, keeps preferences and leaves a gap on recovery", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "pinhive-bandwidth-offline-"));
  const path = join(directory, "bandwidth.json");
  let at = start;
  let calls = 0;
  const instance = await createBandwidthAccounting({ path, interval: 25, now: () => at, monotonic: () => at - start,
    readSample: async () => {
      calls++;
      at += minute;
      if (calls <= 3 || calls === 6 || calls === 7) throw new Error("Fixture daemon stopped");
      return sample(at, String(calls < 6 ? calls : calls - 8), "0",
        { epoch: calls < 6 ? 1_700_000_000 : Math.floor((start + 7 * minute) / 1000) });
    } });
  t.after(async () => {
    await instance.stop();
    await rm(directory, { recursive: true, force: true });
  });
  await instance.save(settings);
  instance.start();
  await until(() => calls >= 2);
  const startup = instance.view("1h");
  assert.equal(startup.state, "unavailable");
  assert.equal(startup.history.combined, null);
  assert.deepEqual(startup.events.map(({ code }) => code), ["accounting-unavailable"]);
  await until(() => calls >= 7);
  const stopped = instance.view("1h");
  assert.equal(stopped.state, "stale");
  assert.equal(stopped.history.combined, "1");
  assert.equal(stopped.billing.coverage, "partial");
  await until(() => instance.view("1h").history.combined === "2");
  const resumed = instance.view("1h");
  assert.equal(resumed.settings.budgetBytes, "200");
  assert.equal(resumed.state, "measured");
  assert.equal(resumed.history.points[1].from, start + 8 * minute);
  assert.equal(resumed.history.covered, 2 * minute);
  assert.deepEqual(resumed.events.map(({ code }) => code), ["accounting-unavailable", "service-recovered",
    "accounting-unavailable", "accounting-counter-reset", "service-recovered"]);
});
