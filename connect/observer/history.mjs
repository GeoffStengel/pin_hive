import { createHash } from "node:crypto";
import { accountingView, advanceAccounting, emptyAccounting, ranges, validSample,
  validateAccounting, validateSettings } from "../../companion/bandwidth-history.mjs";
import { captureRetainedEvidence, openReviewStorage, reviewRetainedState } from "../pinning/journal.mjs";
import { reviewPreferences } from "../pinning/car.mjs";
import { reviewContributionTransition } from "../pinning/contributions.mjs";
import { check, counters, pinInventory, unpack, verifyNode } from "./status.mjs";
import { decodeProfile, loadProfile, openResourceReview as openProfile } from "./review.mjs";
export { contentReview, scopedTrafficSource, readTrafficSample } from "./review.mjs";
export const openResourceReview = options => openProfile({ storage: openReviewStorage, ...options });

/* START: Local-only legacy history review. No file lookup, polling or pairing credentials. */
const totals = ({ from, to, covered, incoming, outgoing, combined, coverage }) =>
  Object.freeze({ from, to, covered, incoming, outgoing, combined, coverage });

export function reviewLegacyBandwidth(bytes, expectedNode, range, now) {
  check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 256 * 1024 &&
    Buffer.isBuffer(expectedNode) && expectedNode.length === 32 &&
    typeof range === "string" && Object.hasOwn(ranges, range) &&
    Number.isSafeInteger(now) && now > 0 && now < 8e15, "Invalid history review");
  const state = validateAccounting(unpack(bytes));
  check(state.baseline && state.baseline.at <= now, "No historical baseline");
  verifyNode({ ID: state.baseline.node }, expectedNode);
  // No implicit opt-in, alert restoration, credit, or continuation from an
  // imported baseline. Expose aggregate fields only, even for fresh samples.
  const settings = validateSettings(state.settings);
  const view = accountingView(state, range, now, "historical-only");
  return Object.freeze({ source: "legacy-history-only", sampledAt: view.sampledAt, range,
    history: totals(view.history), billing: totals(view.billing),
    advisoryBudgetBytes: settings.budgetEnabled ? settings.budgetBytes : null,
    currentUsageBytes: null, monitoringEnabled: false });
}
// Stopped transition only. Keep the independently retained digests and
// observations separate. The histories may overlap or cover different gaps.
export function reviewHistoryTransition({ legacy, profile, legacyDigest, profileDigest }, node, range, now) {
  check(Buffer.isBuffer(legacy) && legacy.length > 0 && legacy.length <= 256 * 1024 &&
    createHash("sha256").update(legacy).digest("hex") === legacyDigest, "Changed companion history");
  const companion = reviewLegacyBandwidth(legacy, node, range, now);
  const saved = reviewSavedResources(profile, node, profileDigest, range, now);
  return Object.freeze({ companion, saved, currentUsageBytes: null, monitoringEnabled: false,
    writeAuthorized: false, removalAuthorized: false, contributionCredit: false });
}

// Compare one stopped, independently witnessed transition. A restored profile
// must match the same journal floor, host binding and legacy inputs after restart.
export function reviewStoppedTransition({ evidence, history, contributions, snapshot, nodeId, range, now }) {
  const floor = captureRetainedEvidence(evidence.journal);
  const node = createHash("sha256").update(nodeId).digest();
  check(evidence.profileDigest === history.profileDigest && evidence.legacyDigest === history.legacyDigest &&
    evidence.contributionDigest === contributions.digest && snapshot.head === floor.head &&
    snapshot.records instanceof Map && snapshot.records.size === floor.entries &&
    snapshot.unresolved === floor.unresolved && snapshot.bytes === floor.recordedBytes, "Changed transition evidence");
  const usage = reviewHistoryTransition(history, node, range, now);
  const comparison = reviewContributionTransition({ bytes: contributions.bytes, digest: contributions.digest,
    records: snapshot.records, nodeId, nodeHash: node.toString("hex"), now });
  check(Boolean(comparison.pending) === floor.unresolved, "Inconsistent recovery state");
  return Object.freeze({ usage, comparison, state: floor.unresolved ? "reconciliation-required" : "compared",
    monitoringEnabled: false, migrationAuthorized: false, contributionCredit: false, writeAuthorized: false });
}
/* END: Local-only legacy history review */

// Only review bytes supplied by the private host. A prior digest must come
// from outside the profile. Never return a live handle or inherit consent.
export function reviewSavedResources(bytes, expectedNode, priorDigest, range, now) {
  check(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 256 * 1024 &&
    Buffer.isBuffer(expectedNode) && expectedNode.length === 32 &&
    createHash("sha256").update(bytes).digest("hex") === priorDigest &&
    typeof range === "string" && Object.hasOwn(ranges, range) &&
    Number.isSafeInteger(now) && now > 0 && now < 8e15, "Invalid saved profile");
  const { policy, state, advisory } = decodeProfile(new TextDecoder("utf8",
    { fatal: true, ignoreBOM: true }).decode(bytes), expectedNode);
  check(!state.baseline || state.baseline.at <= now, "Future historical baseline");
  const { history, billing, sampledAt } = accountingView(state, range, now, "historical-only");
  return Object.freeze({ source: "saved-profile-only", preferences: policy,
    advisory: Object.freeze({ ...advisory, enabled: false }), sampledAt, range,
    history: totals(history), billingBytes: billing.combined, currentUsageBytes: null,
    monitoringEnabled: false, writeAuthorized: false });
}

// Quiescent host only. Keep this proof independently of both local trees.
// A missing profile is a failure even if the journal still matches.
export async function reviewStoppedUpdate({ profile, directory, retained, version, phase, prior }) {
  check(phase === "before" ? prior === undefined : phase === "after" && prior &&
    Object.getPrototypeOf(prior) === Object.prototype && Object.keys(prior).length === 2 &&
    Object.hasOwn(prior, "profileDigest") && Object.hasOwn(prior, "journal"), "Invalid update evidence");
  const expected = prior && { profileDigest: prior.profileDigest, journal: captureRetainedEvidence(prior.journal) };
  check(Buffer.isBuffer(profile.expectedNode), "Invalid resource binding");
  const binding = { parent: profile.parent, expectedNode: Buffer.from(profile.expectedNode),
    preferences: reviewPreferences(profile.preferences), settings: validateSettings(profile.settings) };
  const { store, node } = await loadProfile(binding, false, openReviewStorage);
  const profileDigest = createHash("sha256").update(store.text).digest("hex");
  if (phase === "after") check(expected.profileDigest === profileDigest, "Resource history changed");
  const result = await reviewRetainedState({ directory, retained, version, phase,
    nodeHash: node.toString("hex"), prior: expected?.journal });
  const final = await loadProfile(binding, false, openReviewStorage);
  check(node.equals(final.node) && final.store.text === store.text, "Resource history changed");
  return Object.freeze({ evidence: Object.freeze({ journal: result.evidence, profileDigest }),
    state: result.state, monitoringStarted: false, installAuthorized: false, writeAuthorized: false,
    removalAuthorized: false });
}
