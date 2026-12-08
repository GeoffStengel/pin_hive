import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_VERSION } from "../js/config.js";
import { clearDiagnosticReports, diagnosticReports, DIAGNOSTIC_STORAGE_KEY, reportDiagnostic, reportServiceState, sanitizeDiagnostic,
  setDiagnosticVersions } from "../js/logger.js";

const failure = {
  component: "feed-publication", operation: "publish-feed", stage: "existing-pin", code: "verification-unavailable",
  reason: "rejected", rpcMethod: "pin/ls", httpStatus: 200, rpcHttpStatus: 500
};

test("diagnostic reports allow only typed facts, preserve known versions, and exclude sensitive data", () => {
  clearDiagnosticReports();
  const sensitive = "C:/private phrase; Authorization: Bearer example; https://user:pass@example.test";
  setDiagnosticVersions({ kubo: "0.36.0", companion: 5 });
  setDiagnosticVersions({ kubo: sensitive, companion: sensitive });
  const candidate = { ...failure, expected: sensitive, observed: sensitive, timestamp: sensitive,
    severity: sensitive, kuboVersion: sensitive, cid: sensitive, nodeId: sensitive, token: sensitive,
    headers: { Authorization: sensitive }, body: sensitive, response: sensitive, stack: sensitive, url: sensitive };
  assert.deepEqual(sanitizeDiagnostic(candidate), failure);
  assert.deepEqual(sanitizeDiagnostic({ ...failure, httpStatus: 600, rpcHttpStatus: "500" }),
    { component: failure.component, operation: failure.operation, stage: failure.stage, code: failure.code,
      reason: failure.reason, rpcMethod: failure.rpcMethod });
  reportDiagnostic(candidate);
  reportDiagnostic({ ...candidate, reason: "rejected", stack: "different secret stack" });
  reportDiagnostic({ ...candidate, code: "x".repeat(10_000) });
  const [report] = diagnosticReports();
  assert.equal(diagnosticReports().length, 1);
  assert.equal(report.occurrences, 2);
  assert.equal(report.severity, "error");
  assert.equal(report.kuboVersion, "0.36.0");
  assert.equal(report.companionApiVersion, 5);
  assert.equal(report.pinHiveVersion, APP_VERSION);
  assert.ok(Date.parse(report.firstSeen) <= Date.parse(report.timestamp));
  assert.ok(!JSON.stringify(report).includes(sensitive));
  report.code = sensitive;
  assert.equal(diagnosticReports()[0].code, failure.code);
});

test("report retention evicts the oldest entry and keeps deduplicated counts within the cap", () => {
  clearDiagnosticReports();
  for (let status = 300; status <= 400; status++) {
    reportDiagnostic({ ...failure, httpStatus: status });
  }
  assert.equal(diagnosticReports().length, 100);
  assert.equal(diagnosticReports().at(-1).httpStatus, 301);
  reportDiagnostic({ ...failure, httpStatus: 301 });
  assert.equal(diagnosticReports().length, 100);
  assert.equal(diagnosticReports()[0].httpStatus, 301);
  assert.equal(diagnosticReports()[0].occurrences, 2);
  clearDiagnosticReports();
  assert.deepEqual(diagnosticReports(), []);
});

test("service reports track disabled, unavailable and recovery transitions without polling noise", () => {
  clearDiagnosticReports();
  for (const [code, severity] of [["service-disabled", "information"], ["service-disabled", "information"],
    ["service-unavailable", "warning"], ["available", "information"], ["available", "information"]]) {
    reportServiceState("founding-hive", "refresh-overview", code, severity);
  }
  assert.deepEqual(diagnosticReports().map(({ code, severity, occurrences }) => [code, severity, occurrences]), [
    ["service-recovered", "information", 1], ["service-unavailable", "warning", 1], ["service-disabled", "information", 1]
  ]);
  assert.deepEqual(sanitizeDiagnostic({ gateway: "https://example.com/private?token=secret", body: "secret" }), {});
});

function useDiagnosticStorage(testContext, storage) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: storage });
  testContext.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  });
}

test("tab diagnostics restore only validated facts, retain counts and versions, and clear the stored reports", async (testContext) => {
  const firstSeen = "2026-12-06T01:00:00.000Z";
  const timestamp = "2026-12-06T01:01:00.000Z";
  const canary = "synthetic-private-operator-token";
  const initial = { ...failure, severity: "warning", pinHiveVersion: APP_VERSION, kuboVersion: "0.43.1",
    companionApiVersion: 5, firstSeen, timestamp, occurrences: 7 };
  let stored = JSON.stringify([
    { ...initial, token: canary, nodeId: canary, url: canary, id: -1 },
    { ...initial, httpStatus: 502, pinHiveVersion: "0.9.28", kuboVersion: canary },
    { ...initial, code: canary }, { ...initial, timestamp: canary }, { ...initial, occurrences: -1 },
    { ...initial, severity: canary }, { ...initial, pinHiveVersion: canary },
    { ...initial, firstSeen: timestamp, timestamp: firstSeen }
  ]);
  const sessionStorage = {
    getItem(key) { assert.equal(key, DIAGNOSTIC_STORAGE_KEY); return stored; },
    setItem(key, value) { assert.equal(key, DIAGNOSTIC_STORAGE_KEY); stored = value; },
    removeItem(key) { assert.equal(key, DIAGNOSTIC_STORAGE_KEY); stored = null; }
  };
  useDiagnosticStorage(testContext, { sessionStorage });
  const logger = await import("../js/logger.js?diagnostic-restore-test");
  assert.equal(logger.diagnosticReports().length, 2);
  assert.ok(logger.diagnosticReports().every((report) => report.id > 0));
  assert.ok(!stored.includes(canary));
  assert.equal(logger.diagnosticReports()[0].pinHiveVersion, "0.9.28");
  assert.equal(logger.diagnosticReports()[0].kuboVersion, undefined);
  logger.setDiagnosticVersions({ kubo: "0.43.1", companion: 5 });
  logger.reportDiagnostic({ ...failure, severity: "warning", authentication: canary });
  const [newest] = logger.diagnosticReports();
  assert.equal(newest.firstSeen, firstSeen);
  assert.ok(newest.timestamp >= timestamp);
  assert.equal(newest.occurrences, 8);
  assert.ok(!stored.includes(canary));
  assert.equal(JSON.parse(stored).at(-1).occurrences, 8);
  logger.clearDiagnosticReports();
  assert.deepEqual(logger.diagnosticReports(), []);
  assert.equal(stored, null);
});

test("malformed, oversized, and over-cap diagnostic snapshots are handled safely", async (testContext) => {
  let stored;
  const time = "2026-12-06T01:00:00.000Z";
  const sessionStorage = {
    getItem() { return stored; },
    setItem(_key, value) { stored = value; },
    removeItem() { stored = null; }
  };
  useDiagnosticStorage(testContext, { sessionStorage });
  stored = "{malformed";
  const malformed = await import("../js/logger.js?diagnostic-malformed-test");
  assert.deepEqual(malformed.diagnosticReports(), []);
  assert.equal(stored, null);
  stored = " ".repeat(65_537);
  const oversized = await import("../js/logger.js?diagnostic-oversize-test");
  assert.deepEqual(oversized.diagnosticReports(), []);
  assert.equal(stored, null);
  stored = JSON.stringify(Array.from({ length: 101 }, (_, index) => ({
    ...failure, httpStatus: 300 + index, severity: "warning", pinHiveVersion: APP_VERSION,
    timestamp: time, firstSeen: time, occurrences: 1
  })));
  const bounded = await import("../js/logger.js?diagnostic-bounds-test");
  assert.equal(JSON.parse(stored).length, 100);
  assert.equal(bounded.diagnosticReports().at(-1).httpStatus, 301);
});

test("diagnostics keep working when session storage access or writes fail", async (testContext) => {
  const window = { get sessionStorage() { throw new Error("Storage is blocked."); } };
  useDiagnosticStorage(testContext, window);
  const blocked = await import("../js/logger.js?diagnostic-blocked-test");
  blocked.reportDiagnostic(failure);
  assert.equal(blocked.diagnosticReports()[0].occurrences, 1);
  blocked.clearDiagnosticReports();
  assert.deepEqual(blocked.diagnosticReports(), []);
  const unavailable = () => { throw new Error("Storage is unavailable."); };
  Object.defineProperty(window, "sessionStorage", { value: { getItem: () => null, setItem: unavailable, removeItem: unavailable } });
  const writeFailure = await import("../js/logger.js?diagnostic-write-failure-test");
  writeFailure.reportDiagnostic(failure);
  writeFailure.reportDiagnostic(failure);
  assert.equal(writeFailure.diagnosticReports()[0].occurrences, 2);
  writeFailure.clearDiagnosticReports();
  assert.deepEqual(writeFailure.diagnosticReports(), []);
});
