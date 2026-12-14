import { APP_VERSION } from "./config.js";

const maxReports = 100;
const maxStoredCharacters = 64 * 1024;
export const DIAGNOSTIC_STORAGE_KEY = "pinhive-diagnostic-reports-v1";
const appVersionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const kuboVersionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:rc|dev|alpha|beta)[.\d]{0,10})?$/;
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
    "content-viewer", "node-activity", "bandwidth-accounting", "pinhive-connect"],
  operation: ["runtime", "prepare-feed", "publish-feed", "connect", "check-pin", "pin", "measure-size",
    "storage-metrics", "list-pins", "save-contribution", "refresh-overview", "content-names", "copy",
    "resolve-ipns", "retrieve-publication", "refresh-publisher", "preview-content", "measure-activity", "account-bandwidth",
    "authorize-website", "read-website-status", "website-session", "configure-audit-source", "read-audit-checkpoint",
    "configure-publisher-source", "read-publisher-checkpoint"],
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
    "accounting-clock-changed", "accounting-node-changed", "accounting-stale",
    "connect-service-unreachable", "connect-response-unverified", "connect-stream-closed",
    "connect-end-unverified", "connect-node-changed"],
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
  if (isKuboVersion(kubo)) kuboVersion = kubo;
  if (isCompanionVersion(companion)) companionApiVersion = companion;
}

function isKuboVersion(value) {
  return typeof value === "string" && kuboVersionPattern.test(value);
}

function isCompanionVersion(value) {
  return Number.isInteger(value) && value >= 1 && value <= 999;
}

function diagnosticFields(candidate, versions) {
  const fields = sanitizeDiagnostic(candidate);
  if (!fields.component || !fields.operation || !fields.stage || !fields.code) return;
  fields.severity ??= "error";
  fields.pinHiveVersion = versions.pinHiveVersion;
  if (fields.component === "feed-publication" || fields.component === "ipfs-desktop") {
    if (isKuboVersion(versions.kuboVersion)) fields.kuboVersion = versions.kuboVersion;
    if (isCompanionVersion(versions.companionApiVersion)) fields.companionApiVersion = versions.companionApiVersion;
  }
  return fields;
}

function storeReport(key, report) {
  reports.delete(key);
  reports.set(key, report);
  if (reports.size > maxReports) reports.delete(reports.keys().next().value);
}

function serializeReports() {
  return JSON.stringify([...reports.values()].map(({ id, ...report }) => report));
}

function updateDiagnosticStorage() {
  try {
    const storage = globalThis.window?.sessionStorage;
    if (!storage) return;
    if (reports.size) {
      const saved = serializeReports();
      if (saved.length <= maxStoredCharacters) {
        storage.setItem(DIAGNOSTIC_STORAGE_KEY, saved);
        return;
      }
    }
    storage.removeItem(DIAGNOSTIC_STORAGE_KEY);
  } catch {
    // Storage can be disabled or over quota. The in-memory reports are still available.
  }
}

function isTimestamp(value) {
  if (typeof value !== "string" || value.length !== 24) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}

function restoreDiagnosticReports() {
  let saved;
  let entries;
  try {
    saved = globalThis.window?.sessionStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
    if (saved == null) return;
    if (saved.length <= maxStoredCharacters) entries = JSON.parse(saved);
  } catch {
    // An unreadable or malformed snapshot must stay outside the report store.
  }
  if (Array.isArray(entries)) {
    for (const entry of entries.slice(-maxReports)) {
      if (typeof entry?.pinHiveVersion !== "string" || !appVersionPattern.test(entry.pinHiveVersion) ||
          !allowed.severity.has(entry.severity) || !isTimestamp(entry.timestamp) || !isTimestamp(entry.firstSeen) ||
          entry.firstSeen > entry.timestamp || !Number.isSafeInteger(entry.occurrences) || entry.occurrences < 1) continue;
      const fields = diagnosticFields(entry, entry);
      if (!fields) continue;
      const { timestamp, firstSeen, occurrences } = entry;
      storeReport(JSON.stringify(fields), { id: nextId++, timestamp, firstSeen, occurrences, ...fields });
    }
  }
  if (saved != null && (!reports.size || saved !== serializeReports())) updateDiagnosticStorage();
}

restoreDiagnosticReports();

export function reportDiagnostic(candidate) {
  const fields = diagnosticFields(candidate, { pinHiveVersion: APP_VERSION, kuboVersion, companionApiVersion });
  if (!fields) return;
  const key = JSON.stringify(fields);
  const previous = reports.get(key);
  const now = new Date().toISOString();
  const timestamp = previous?.timestamp > now ? previous.timestamp : now;
  storeReport(key, {
    id: previous?.id ?? nextId++, timestamp, firstSeen: previous?.firstSeen ?? timestamp,
    occurrences: Math.min((previous?.occurrences ?? 0) + 1, Number.MAX_SAFE_INTEGER), ...fields
  });
  updateDiagnosticStorage();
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
  updateDiagnosticStorage();
  for (const listener of listeners) listener();
}

export function observeDiagnosticReports(listener) {
  listeners.add(listener);
}
