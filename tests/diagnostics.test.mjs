import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_VERSION } from "../js/config.js";
import { clearDiagnosticReports, diagnosticReports, reportDiagnostic, reportServiceState, sanitizeDiagnostic,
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
