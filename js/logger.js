import { APP_VERSION } from "./config.js";

const maxReports = 100;
const reports = new Map();
const listeners = new Set();
const serviceStates = new Map();
let nextId = 1;
let kuboVersion;
let companionApiVersion;

// Only these literals may cross the diagnostic boundary. Never pass error text, URLs, or payloads through.
const allowed = Object.fromEntries(Object.entries({
  severity: ["information", "warning", "error"],
  component: ["application", "feed-publication", "ipfs-desktop", "founding-hive", "pin-library", "discovery",
    "content-viewer", "node-activity", "bandwidth-accounting"],
  operation: ["runtime", "prepare-feed", "publish-feed", "connect", "check-pin", "pin", "measure-size",
    "storage-metrics", "list-pins", "save-contribution", "refresh-overview", "content-names", "copy",
    "resolve-ipns", "retrieve-publication", "refresh-publisher", "preview-content", "measure-activity", "account-bandwidth"],
  stage: ["runtime", "transport", "response", "compatibility", "prepare-node", "prepared-feed", "pre-write-node",
    "existing-pin", "pre-write-node-recheck", "write", "post-write-node", "post-write-pin",
    "post-write-node-recheck", "existing-readback", "written-readback", "existing-final-node", "written-final-node",
    "verified-result", "save-result"],
  code: ["runtime-error", "unhandled-rejection", "connection-failed", "http-error", "unexpected-response", "incompatible-api",
    "kubo-unavailable", "node-changed", "verification-unavailable", "pin-failed", "pin-timeout", "publication-failed",
    "publication-timeout", "publication-unverified", "publication-unknown", "prepared-cid-mismatch",
    "published-evidence-mismatch", "storage-failed", "clipboard-failed", "service-disabled", "service-unavailable",
    "service-recovered", "companion-unavailable", "pairing-expired", "gateway-rate-limited", "gateway-cooldown-active",
    "gateway-timeout", "gateway-failure",
    "gateway-fallback-succeeded", "publication-cid-mismatch", "signature-verification-failed", "publisher-continuity-failed",
    "verified-publication-retained", "publisher-refresh-recovered",
    "response-too-large", "invalid-publication", "preview-unavailable", "preview-unsupported", "preview-failed",
    "preview-directory", "preview-local-missing", "preview-node-unavailable",
    "preview-capability-unavailable", "preview-connection-unavailable", "activity-disconnected", "activity-unavailable", "activity-stale",
    "accounting-unavailable", "accounting-persistence-failed", "accounting-backup-recovered", "accounting-counter-reset",
    "accounting-clock-changed", "accounting-node-changed", "accounting-stale"],
  reason: ["network-error", "timeout", "deadline", "denied", "unreachable", "connection-lost", "rejected",
    "bad-response", "invalid-json", "missing-body", "response-too-large", "unexpected-failure", "node-mismatch",
    "cid-mismatch", "hash-mismatch", "unexpected-pin-state", "clipboard-denied", "clipboard-unavailable"],
  expected: ["valid-response", "supported-api", "prepared-cid", "same-node", "pin-status", "recursive-pin",
    "matching-feed-bytes", "matching-write-cid", "valid-node-id", "publisher-statistics"],
  observed: ["unavailable", "malformed", "unverified", "node-changed", "cid-changed", "hash-mismatch",
    "not-pinned", "direct", "indirect", "kubo-unavailable", "verification-unavailable", "pin-failed", "pin-timeout"],
  rpcMethod: ["id", "version", "pin/ls", "pin/add", "block/put", "block/get", "cat", "dag/stat", "repo/stat"],
  gateway: ["ipfs.io", "gateway.pinata.cloud"]
}).map(([field, values]) => [field, new Set(values)]));

export function sanitizeDiagnostic(candidate) {
  const fields = {};
  for (const [field, values] of Object.entries(allowed)) {
    const value = candidate?.[field];
    if (values.has(value)) fields[field] = value;
  }
  // rpcHttpStatus describes the upstream Kubo reply. httpStatus describes the browser-facing reply.
  for (const field of ["httpStatus", "rpcHttpStatus"]) {
    const value = candidate?.[field];
    if (Number.isInteger(value) && value >= 100 && value <= 599) fields[field] = value;
  }
  return fields;
}

export function setDiagnosticVersions({ kubo, companion } = {}) {
  if (typeof kubo === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:rc|dev|alpha|beta)[.\d]{0,10})?$/.test(kubo)) {
    kuboVersion = kubo;
  }
  if (Number.isInteger(companion) && companion >= 1 && companion <= 999) companionApiVersion = companion;
}

export function reportDiagnostic(candidate) {
  const fields = sanitizeDiagnostic(candidate);
  if (!fields.component || !fields.operation || !fields.stage || !fields.code) return;
  fields.severity ??= "error";
  fields.pinHiveVersion = APP_VERSION;
  if (fields.component === "feed-publication" || fields.component === "ipfs-desktop") {
    if (kuboVersion) fields.kuboVersion = kuboVersion;
    if (companionApiVersion) fields.companionApiVersion = companionApiVersion;
  }
  const key = JSON.stringify(fields);
  const previous = reports.get(key);
  const timestamp = new Date().toISOString();
  reports.delete(key);
  reports.set(key, {
    id: previous?.id ?? nextId++, timestamp, firstSeen: previous?.firstSeen ?? timestamp,
    occurrences: (previous?.occurrences ?? 0) + 1, ...fields
  });
  if (reports.size > maxReports) reports.delete(reports.keys().next().value);
  for (const listener of listeners) listener();
}

export function diagnosticReports() {
  return [...reports.values()].reverse().map((report) => ({ ...report }));
}

export function reportServiceState(component, operation, code, severity) {
  const previous = serviceStates.get(component);
  if (previous === code) return;
  serviceStates.set(component, code);
  if (code === "available" && !previous) return;
  reportDiagnostic({ component, operation, stage: "response", code: code === "available" ? "service-recovered" : code, severity });
}

export function clearDiagnosticReports() {
  reports.clear();
  for (const listener of listeners) listener();
}

export function observeDiagnosticReports(listener) {
  listeners.add(listener);
}
