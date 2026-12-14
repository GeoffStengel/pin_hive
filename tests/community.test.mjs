import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Wallet } from "ethers";
import { CID } from "multiformats/basics";
import { APP_CONFIG, FOUNDING_PUBLICATION_SOURCE } from "../js/config.js";
import {
  assertPreservationAuditAdvance, configuredPreservationAudit, CONTENT_NAMES_KEY, createContentNameStore, createFeedStore,
  createPinContributionStore, createPinTrackingStore, createRemoteReportStore, discoverConfiguredPreservationAudit,
  FEED_STORAGE_KEY, LEGACY_PIN_CONTRIBUTIONS_KEY, PIN_CONTRIBUTIONS_KEY, PIN_TRACKING_KEY, pinCommands,
  parsePreservationAudit, PRESERVATION_AUDIT_MAX_BYTES, readFeedFile, RENEWED_AUDIT_LIFETIME, RENEWED_AUDIT_SCHEMA,
  summarizePreservationAudit, verifyBundledPreservationAudit, verifyConfiguredPreservationAudit, verifyPreservationAudit
} from "../js/community-store.js";
import { createFeed, decodeFeedBytes, identifyFeed, MAX_FEED_BYTES, MAX_FEED_REQUESTS, parseFeedJson } from "../js/feeds.js";
import { checkGatewayHealth, discoverFeed, feedBlockCid, gatewayContentUrl, parseIpnsName } from "../js/gateway.js";
import { configuredPublisher, verifyPublisherSnapshot } from "../js/followed-feed.js";
import { checkpointBytes, checkpointCid } from "../js/founding-checkpoint.js";
import { clearDiagnosticReports, diagnosticReports } from "../js/logger.js";
import { createRequestStore } from "../js/request-store.js";
import { parseLocalPreview } from "../js/preview-text.js";
import { nextPublication } from "../js/publication-history.js";
import { verifySavedPublication, inspectPublicationSnapshot } from "../js/feed-publication.js";
import { assertPinScope, publicationSession } from "../js/local-pinning.js";
import { canReadDashboard, dashboardAccess } from "../js/node-activity.js";
import { formatStorageSize } from "../js/storage-size.js";
import { calculateStoragePlan, parsePlanMegabytes, planMegabytes, readStoragePreference } from "../js/storage-plan.js";
import { createSignedAudit } from "../tools/preservation-audit.mjs";
import { createRequestBudget } from "../js/resource-protection.js";
import {
  CHECK_INTERVAL, observeRenewalNode, prepareRenewalDraft, renewalSshArgs, RETRY_COOLDOWN, runRenewal, validateRenewalRoster
} from "../tools/preservation-renewal.mjs";
import {
  createRequest, currentUnixTime, makeSignedEnvelope, parseRequestContent,
  REQUEST_DOMAIN, REQUEST_TYPES, requireValidSignature, signedRequestFingerprint
} from "../js/requests.js";

const cid = "bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm";

test("private dashboard checks two independent live issuers and rejects replacements", () => {
  let lease = null, proof = null;
  const native = () => lease, wallet = () => proof;
  const allowed = () => dashboardAccess(native, wallet);
  assert.equal(allowed(), false);
  proof = Object.freeze({});
  assert.equal(allowed(), false);
  lease = "approved-local-tab";
  assert.equal(allowed(), true);
  assert.equal(canReadDashboard(native), false); // No wallet controller mounted.
  proof = null;
  assert.equal(allowed(), false);
  assert.equal(native(), "approved-local-tab");
  assert.equal(dashboardAccess(native, () => true), false);
  assert.equal(dashboardAccess(native, () => ({})), false);
  proof = Object.freeze({});
  assert.equal(dashboardAccess(() => true, wallet), false);
  assert.equal(dashboardAccess(native, () => { lease = "different-tab"; return proof; }), false);
  assert.equal(dashboardAccess(native, () => { lease = null; return proof; }), false);
  assert.equal(allowed(), false);
});

test("publication resource budget shares admission across reloads, reserves manual capacity, and rolls off by time", () => {
  let at = 1_000_000;
  const records = new Map();
  const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) };
  const policy = { cooldown: 60_000, limit: 6, automaticLimit: 4, storage, key: "fixture", now: () => at };
  const first = createRequestBudget(policy);
  const nextTab = createRequestBudget(policy);
  assert.equal(first({ automatic: true }), null);
  assert.equal(nextTab(), at + 60_000);
  for (let index = 0; index < 3; index++) {
    at += 60_000;
    assert.equal(nextTab({ automatic: true }), null);
  }
  at += 60_000;
  assert.equal(first({ automatic: true }), 4_600_000);
  assert.equal(first(), null);
  at += 60_000;
  assert.equal(createRequestBudget(policy)(), null);
  at += 60_000;
  assert.equal(nextTab(), 4_600_000);
  at = 4_600_000;
  assert.equal(first(), null);
  const deniedStorage = { getItem: () => null, setItem: () => { throw new Error("denied"); } };
  const recover = createRequestBudget({ ...policy, storage: deniedStorage });
  assert.equal(recover(), null);
  assert.equal(recover(), at + 60_000);
});

test("bundled preservation checkpoint requires exact trusted bytes and keeps expired observations historical", async () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const issuedAt = Math.floor(Date.now() / 1000) - RENEWED_AUDIT_LIFETIME - 1;
  const packet = { schema: RENEWED_AUDIT_SCHEMA, freshnessSeconds: RENEWED_AUDIT_LIFETIME, complete: true,
    sequence: 1, issuedAt, copies: [{ participant: "a".repeat(32), cid, bytes: 51, observedAt: issuedAt }] };
  const signed = createSignedAudit(JSON.stringify(packet), privateKey, issuedAt);
  const source = { schema: packet.schema, sequence: 1, checkpoint: await feedBlockCid(Buffer.from(signed.envelope)),
    fingerprint: signed.fingerprint };
  const verified = await verifyBundledPreservationAudit(signed.envelope, source);
  assert.equal(summarizePreservationAudit(verified), null);
  assert.equal(summarizePreservationAudit(verified, issuedAt).uniqueBytes, 51);
  await assert.rejects(verifyBundledPreservationAudit(signed.envelope + "\n", source), /checkpoint/);
  await assert.rejects(verifyBundledPreservationAudit(signed.envelope, { ...source, fingerprint: "0".repeat(64) }), /trusted verifier/);
  const later = createSignedAudit(JSON.stringify({ ...packet, sequence: 2 }), privateKey, issuedAt);
  await assert.rejects(verifyBundledPreservationAudit(later.envelope, source), /checkpoint sequence/);
});

test("preservation audits bind signed observations to an explicitly trusted verifier and expire each distinct copy", async () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const now = Math.floor(Date.now() / 1000);
  const content = await feedBlockCid(new Uint8Array(51));
  const early = { participant: "a".repeat(32), cid: content, bytes: 51, observedAt: now - 100 };
  const later = { ...early, participant: "b".repeat(32), observedAt: now - 10 };
  const packet = { schema: "pinhive-preservation-audit-v1", sequence: 2, issuedAt: now, copies: [early, early, later] };
  const { envelope, fingerprint } = createSignedAudit(JSON.stringify(packet), privateKey, now);
  const audit = await verifyPreservationAudit(envelope, fingerprint);
  assert.deepEqual(summarizePreservationAudit(audit, now), {
    nodes: 2, roots: 1, replicatedBytes: 102, verifiedCopies: 2, uniqueBytes: 51, minimumCopies: 2,
    lastCheck: now - 10, expiresAt: now + 800
  });
  assert.equal(summarizePreservationAudit(audit, now + 800).replicatedBytes, 51);
  assert.equal(summarizePreservationAudit(audit, now + 890), null);
  assert.equal(summarizePreservationAudit(audit, now - 1), null);
  assert.doesNotThrow(() => assertPreservationAuditAdvance(audit, audit));
  assert.throws(() => assertPreservationAuditAdvance(audit, { ...audit, sequence: 1 }), /older/);
  assert.throws(() => assertPreservationAuditAdvance(audit, { ...audit, digest: "0".repeat(64) }), /conflicting/);
  assert.throws(() => assertPreservationAuditAdvance(audit, { ...audit, fingerprint: "0".repeat(64) }), /different verifier/);
  await assert.rejects(verifyPreservationAudit(envelope, "0".repeat(64)), /trusted verifier/);
  const changed = JSON.parse(envelope);
  changed.payload = Buffer.from(JSON.stringify({ ...packet, copies: [{ ...later, bytes: 61 }] })).toString("base64url");
  await assert.rejects(verifyPreservationAudit(JSON.stringify(changed), fingerprint), /signature is invalid/);
  assert.throws(() => createSignedAudit(JSON.stringify({ ...packet, copies: [early, { ...later, bytes: 52 }] }), privateKey, now), /disagrees/);
  assert.throws(() => createSignedAudit(JSON.stringify({ ...packet, issuedAt: now - 900 }), privateKey, now), /expired/);
  assert.throws(() => createSignedAudit(JSON.stringify({ ...packet, issuedAt: now + 1 }), privateKey, now), /Invalid/);
  assert.throws(() => createSignedAudit(JSON.stringify(packet).replace('"sequence":2', '"sequence":1,"sequence":2'), privateKey, now), /duplicate/);
  const withdrawal = createSignedAudit(JSON.stringify({ ...packet, sequence: 3, copies: [] }), privateKey, now);
  const next = await verifyPreservationAudit(withdrawal.envelope, fingerprint);
  assert.doesNotThrow(() => assertPreservationAuditAdvance(audit, next));
  assert.equal(summarizePreservationAudit(next, now).nodes, 0);
});
const cidV0 = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const wallet = Wallet.createRandom();
const encoder = new TextEncoder();

function pilotRoster(cid, fingerprint = "f".repeat(64)) {
  return { fingerprint, cid, bytes: 51, nodes: [
    { participant: "a".repeat(32), peer: cidV0, ssh: null },
    { participant: "b".repeat(32), peer: "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz", ssh: "pilot-pi" }
  ] };
}

test("renewal SSH runs only a validated fixed request with isolated authentication and no forwarding", () => {
  const remote = pilotRoster(cid).nodes[1];
  const config = join(tmpdir(), "pinhive test", "ssh_config");
  const args = renewalSshArgs(remote, cid, config);
  assert.deepEqual(args.slice(0, 2), ["-F", config]);
  assert.deepEqual(args.slice(-4), [remote.ssh, "pinhive-audit-v1", cid, remote.peer]);
  for (const option of ["-n", "-T", "BatchMode=yes", "StrictHostKeyChecking=yes", "IdentityAgent=none",
    "IdentityFile=none", "IdentitiesOnly=yes", "ClearAllForwardings=yes", "ControlPath=none"]) {
    assert.ok(args.includes(option), option);
  }
  assert.throws(() => renewalSshArgs({ ...remote, ssh: "-F" }, cid, config), /Invalid SSH enrollment/);
  assert.throws(() => renewalSshArgs({ ...remote, peer: remote.peer + "\n" }, cid, config), /Invalid SSH enrollment/);
  assert.throws(() => renewalSshArgs(remote, cid + " extra", config));
  assert.throws(() => renewalSshArgs(remote, cid), /Invalid SSH enrollment/);
});

test("renewed audits bind the signed 24-hour policy, expire copies separately and prevent a configured downgrade", async () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const now = Math.floor(Date.now() / 1000);
  const roster = pilotRoster(cid);
  const copy = (participant, observedAt) => ({ participant, cid, bytes: 51, observedAt });
  const packet = { schema: RENEWED_AUDIT_SCHEMA, freshnessSeconds: RENEWED_AUDIT_LIFETIME, complete: false,
    sequence: 1, issuedAt: now, copies: [copy(roster.nodes[0].participant, now - 30), copy(roster.nodes[1].participant, now)] };
  const signed = createSignedAudit(JSON.stringify(packet), privateKey, now);
  const accepted = await verifyPreservationAudit(signed.envelope, signed.fingerprint);
  assert.equal(summarizePreservationAudit(accepted, now + 15 * 60).verifiedCopies, 2);
  assert.equal(summarizePreservationAudit(accepted, now + RENEWED_AUDIT_LIFETIME - 30).verifiedCopies, 1);
  assert.equal(summarizePreservationAudit(accepted, now + RENEWED_AUDIT_LIFETIME), null);
  assert.equal(summarizePreservationAudit({ ...accepted, copies: [] }, now), null);
  assert.equal(summarizePreservationAudit({ ...accepted, copies: [], complete: true }, now).nodes, 0);
  assert.throws(() => parsePreservationAudit(JSON.stringify({ ...packet, freshnessSeconds: 172_800 }), now), /Invalid/);
  const v1 = createSignedAudit(JSON.stringify({ schema: "pinhive-preservation-audit-v1", sequence: 2, issuedAt: now,
    copies: packet.copies }), privateKey, now);
  const source = configuredPreservationAudit({ name: cidV0, fingerprint: signed.fingerprint, sequence: 1,
    schema: RENEWED_AUDIT_SCHEMA, checkpoint: await feedBlockCid(encoder.encode(signed.envelope)) });
  await assert.rejects(verifyConfiguredPreservationAudit(v1.envelope, source), /checkpoint/);
  assert.throws(() => assertPreservationAuditAdvance(accepted, { ...accepted, sequence: 2, schema: "pinhive-preservation-audit-v1" }), /older/);
});

test("renewal checks bind node identity to offline raw bytes and retain only unexpired evidence during a partial outage", async () => {
  const block = Buffer.alloc(51, 3);
  const roster = pilotRoster(await feedBlockCid(block));
  const [local, remote] = roster.nodes;
  assert.throws(() => validateRenewalRoster({ ...roster, nodes: [local, { ...remote, peer: local.peer }] }), /duplicate/);
  const kubo = { peerId: async () => local.peer, pinState: async () => "pinned", readFeedBytes: async () => block };
  assert.equal(await observeRenewalNode(local, roster, { kubo }), "verified");
  assert.equal(await observeRenewalNode(local, roster, { kubo: { ...kubo, pinState: async () => "not-pinned" } }), "absent");
  assert.equal(await observeRenewalNode(local, roster, { kubo: { ...kubo, peerId: async () => remote.peer } }), "unavailable");
  assert.equal(await observeRenewalNode(remote, roster, { remote: async () => Buffer.concat([Buffer.from("present\n"), block]) }), "verified");
  assert.equal(await observeRenewalNode(remote, roster, { remote: async () => Buffer.concat([Buffer.from("present\n"), Buffer.alloc(51)]) }), "integrity-failed");
  assert.equal(await observeRenewalNode(remote, roster, { remote: async () => { throw new Error(); } }), "unavailable");
  const at = Math.floor(Date.now() / 1000);
  const initial = await prepareRenewalDraft(roster, null, async () => "verified", () => at);
  const prior = parsePreservationAudit(initial.draft, at);
  const renewed = await prepareRenewalDraft(roster, prior, async (node) => node === local ? "verified" : "unavailable", () => at + CHECK_INTERVAL);
  assert.deepEqual(parsePreservationAudit(renewed.draft, at + CHECK_INTERVAL).copies.map(copy => copy.observedAt), [at + CHECK_INTERVAL, at]);
  assert.equal((await prepareRenewalDraft(roster, prior, async () => "unavailable", () => at + CHECK_INTERVAL)).draft, null);
  const withdrawal = await prepareRenewalDraft(roster, prior, async (node) => node === local ? "absent" : "unavailable", () => at + CHECK_INTERVAL);
  assert.deepEqual(parsePreservationAudit(withdrawal.draft, at + CHECK_INTERVAL).copies.map(copy => copy.participant), [remote.participant]);
  const unknown = await prepareRenewalDraft(roster, { ...prior, copies: [prior.copies[0]] },
    async (node) => node === local ? "absent" : "unavailable", () => at + CHECK_INTERVAL);
  assert.equal(summarizePreservationAudit(parsePreservationAudit(unknown.draft, at + CHECK_INTERVAL), at + CHECK_INTERVAL), null);
});

test("renewal journal persists the exact signed sequence before export and recovers without signing again", async (t) => {
  const prefix = join(tmpdir(), "pinhive-renewal-test-");
  const directory = await mkdtemp(prefix);
  assert.ok(directory.startsWith(prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const at = Math.floor(Date.now() / 1000);
  const payload = { schema: "pinhive-preservation-audit-v1", sequence: 1, issuedAt: at, copies: [] };
  const { fingerprint } = createSignedAudit(JSON.stringify(payload), privateKey, at);
  const config = join(directory, "roster.json");
  const key = join(directory, "test-key.pem");
  const output = join(directory, "out.json");
  const state = join(directory, "state");
  await writeFile(config, JSON.stringify(pilotRoster(cid, fingerprint)));
  await writeFile(key, privateKey.export({ type: "pkcs8", format: "pem" }));
  await runRenewal("init", state, [config]);
  await assert.rejects(runRenewal("init", state, [config]), { code: "EEXIST" });
  const options = { now: () => at, observe: async () => "verified" };
  const { draftSha256 } = await runRenewal("check", state, [], options);
  assert.deepEqual(await runRenewal("check", state, [], options), { nextAttempt: at + CHECK_INTERVAL });
  await assert.rejects(runRenewal("sign", state, ["0".repeat(64), key, output], options), /review/i);
  await writeFile(output, "existing");
  await assert.rejects(runRenewal("sign", state, [draftSha256, key, output], options), { code: "EEXIST" });
  const { head } = await runRenewal("status", state, []);
  assert.equal(head.status, "pending");
  assert.equal(head.sequence, 1);
  const recovery = join(directory, "recovered.json");
  await runRenewal("export", state, [recovery]);
  const recovered = await readFile(recovery);
  assert.equal(await feedBlockCid(recovered), head.cid);
  assert.equal((await verifyPreservationAudit(recovered.toString("utf8"), fingerprint)).sequence, 1);
  assert.equal(await readFile(output, "utf8"), "existing");
  assert.deepEqual(await runRenewal("check", state, [], options), { pending: head });
  const journal = join(state, "state.json");
  const pending = await readFile(journal, "utf8");
  assert.deepEqual(await runRenewal("retry", state, [], {
    now: () => at + RETRY_COOLDOWN, observe: () => assert.fail("A pending audit blocks retries")
  }), { pending: head });
  assert.equal(await readFile(journal, "utf8"), pending);
  await assert.rejects(runRenewal("unknown", state, [head.cid]), /unknown renewal command/i);
  await assert.rejects(runRenewal("confirm-published", state, [cid]), /exact pending/);
  await runRenewal("confirm-published", state, [head.cid]);
  await runRenewal("check", state, [], { ...options, now: () => at + CHECK_INTERVAL });
  assert.equal((await runRenewal("status", state, [])).draft.sequence, 2);
});

test("manual retries recover a partial existing journal without moving the scheduled interval or advancing the unsigned sequence", async (t) => {
  const prefix = join(tmpdir(), "pinhive-renewal-retry-");
  const directory = await mkdtemp(prefix);
  assert.ok(directory.startsWith(prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const roster = pilotRoster(cid, "a".repeat(64));
  const config = join(directory, "roster.json");
  const state = join(directory, "state");
  const journal = join(state, "state.json");
  const at = Math.floor(Date.now() / 1000);
  const unexpected = { now: () => at, observe: () => assert.fail("A blocked retry must not read a node") };
  const partial = { now: () => at, observe: async (node) => node.ssh ? "unavailable" : "verified" };
  await writeFile(config, JSON.stringify(roster));
  await runRenewal("init", state, [config]);
  await assert.rejects(runRenewal("retry", state, [], unexpected), /incomplete or interrupted/);
  const first = await runRenewal("check", state, [], partial);
  const saved = JSON.parse(await readFile(journal, "utf8"));
  delete saved.lastScheduledAttempt;
  await writeFile(journal, JSON.stringify(saved));
  assert.deepEqual(await runRenewal("retry", state, [], unexpected), { nextRetry: at + RETRY_COOLDOWN });
  assert.equal(await readFile(journal, "utf8"), JSON.stringify(saved));
  assert.equal((await runRenewal("status", state, [])).draft.complete, false);

  const retryAt = at + RETRY_COOLDOWN;
  await runRenewal("retry", state, [], { ...partial, now: () => retryAt });
  assert.deepEqual(await runRenewal("retry", state, [], { ...unexpected, now: () => retryAt + 1 }),
    { nextRetry: retryAt + RETRY_COOLDOWN });
  await assert.rejects(runRenewal("retry", state, [], { ...unexpected, now: () => at }), /clock moved backward/);
  const successful = {
    now: () => retryAt + RETRY_COOLDOWN,
    observe: async () => {
      await assert.rejects(runRenewal("retry", state, [], unexpected), /locked/);
      return "verified";
    }
  };
  const renewed = await runRenewal("retry", state, [], successful);
  assert.notEqual(renewed.draftSha256, first.draftSha256);
  const { head, draft } = await runRenewal("status", state, []);
  assert.equal(head, null);
  assert.equal(draft.sequence, 1);
  assert.equal(draft.complete, true);
  assert.equal(draft.copies.length, 2);
  await assert.rejects(runRenewal("retry", state, [], { ...unexpected, now: successful.now }), /incomplete or interrupted/);
  assert.deepEqual(await runRenewal("check", state, [], { ...unexpected, now: () => at + CHECK_INTERVAL - 1 }),
    { nextAttempt: at + CHECK_INTERVAL });
  await runRenewal("check", state, [], { now: () => at + CHECK_INTERVAL, observe: async () => "absent" });
  await assert.rejects(runRenewal("retry", state, [], { ...unexpected, now: () => at + CHECK_INTERVAL + RETRY_COOLDOWN }),
    /incomplete or interrupted/);
});

test("an interrupted verification remains eligible for retry after the persisted cooldown", async (t) => {
  const prefix = join(tmpdir(), "pinhive-renewal-interrupted-");
  const directory = await mkdtemp(prefix);
  assert.ok(directory.startsWith(prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = join(directory, "roster.json");
  const state = join(directory, "state");
  const at = Math.floor(Date.now() / 1000);
  const interrupt = () => { throw new Error("Simulated interruption"); };
  await writeFile(config, JSON.stringify(pilotRoster(cid, "a".repeat(64))));
  await runRenewal("init", state, [config]);
  await assert.rejects(runRenewal("check", state, [], { now: () => at, observe: interrupt }), /interruption/);
  assert.deepEqual(await runRenewal("retry", state, [], { now: () => at + 1, observe: interrupt }),
    { nextRetry: at + RETRY_COOLDOWN });
  const retryAt = at + RETRY_COOLDOWN;
  await assert.rejects(runRenewal("retry", state, [], { now: () => retryAt, observe: interrupt }), /interruption/);
  assert.deepEqual(await runRenewal("retry", state, [], { now: () => retryAt + 1, observe: interrupt }),
    { nextRetry: retryAt + RETRY_COOLDOWN });
  const recovered = await runRenewal("retry", state, [], { now: () => retryAt + RETRY_COOLDOWN, observe: async () => "verified" });
  assert.match(recovered.draftSha256, /^[a-f0-9]{64}$/);
});

test("automatic audit lookup uses the configured trust and bounded fallback, retaining an expired exact checkpoint only as history", async () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const other = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
  const now = Math.floor(Date.now() / 1000);
  const earlier = now - 901;
  const copy = { participant: "a".repeat(32), cid, bytes: 51, observedAt: earlier };
  const draft = { schema: "pinhive-preservation-audit-v1", sequence: 1, issuedAt: earlier, copies: [copy] };
  const checkpoint = createSignedAudit(JSON.stringify(draft), privateKey, earlier);
  const source = configuredPreservationAudit({ name: cidV0, fingerprint: checkpoint.fingerprint, sequence: 1,
    checkpoint: await feedBlockCid(encoder.encode(checkpoint.envelope)) });
  const payload = JSON.stringify({ ...draft, sequence: 2, issuedAt: now, copies: [{ ...copy, observedAt: now }] });
  const next = createSignedAudit(payload, privateKey, now);
  const stranger = createSignedAudit(payload, other, now);
  const deliveries = [];
  const result = await discoverConfiguredPreservationAudit(source, null, { cooldowns: new Map(), fetcher: async (url, options) => {
    deliveries.push(url);
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.mode, "cors");
    return new Response(deliveries.length === 1 ? stranger.envelope : next.envelope);
  } });
  assert.equal(result.audit.sequence, 2);
  assert.deepEqual(deliveries, [`https://ipfs.io/ipns/${source.name}`, `https://gateway.pinata.cloud/ipns/${source.name}`]);
  await assert.rejects(discoverConfiguredPreservationAudit(source, result.audit, {
    cooldowns: new Map(), fetcher: async (url) => {
      assert.match(url, /\/ipns\//);
      return new Response(checkpoint.envelope);
    }
  }), /No gateway returned a verified audit/);
  const sameSequence = createSignedAudit(JSON.stringify({ ...draft, copies: [] }), privateKey, earlier);
  await assert.rejects(verifyConfiguredPreservationAudit(sameSequence.envelope, source, { allowExpired: true }), /configured checkpoint/);
  const cached = await discoverConfiguredPreservationAudit(source, null, {
    cooldowns: new Map(), fetcher: async (url) => {
      if (url.includes("/ipns/")) return new Response("x".repeat(PRESERVATION_AUDIT_MAX_BYTES + 1));
      assert.match(url, new RegExp(`/ipfs/${source.checkpoint}\\?format=raw$`));
      return new Response(url.startsWith("https://ipfs.io/") ? checkpoint.envelope + "\n" : checkpoint.envelope);
    }
  });
  assert.equal(cached.audit.sequence, 1);
  assert.equal(summarizePreservationAudit(cached.audit, now), null);
});

test("publication approval follows one pairing, node and exact review, with no replay", async () => {
  let generation = "1/1", sends = 0;
  const session = publicationSession(() => generation);
  const nodeId = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const intent = { cid: checkpointCid, nodeId, confirmation: "f".repeat(64) };
  const send = data => {
    sends++;
    assert.ok(data.confirmation === intent.confirmation && data.cid === checkpointCid);
    return { state: "published", nodeId, cid: checkpointCid };
  };
  const first = session.prepare(intent);
  assert.deepEqual(Object.keys(first), ["cid", "nodeId"]);
  assert.ok(Object.isFrozen(first));
  await assert.rejects(session.publish({ ...first }, send), /Review this publication/);
  session.discard(first);
  await assert.rejects(session.publish(first, send), /Review this publication/);
  for (const next of ["2/1", "2/3"]) {
    const pending = session.prepare(intent);
    generation = next;
    await assert.rejects(session.publish(pending, send), /Connection changed/);
  }
  assert.equal(sends, 0);
  const pending = session.prepare(intent);
  const late = session.publish(pending, send);
  generation = "2/4";
  await assert.rejects(late, /result is unknown/);
  await assert.rejects(session.publish(pending, send), /Review this publication/);
  assert.equal(sends, 1);
  const reviewed = session.prepare(intent);
  const accepted = session.publish(reviewed, send);
  await assert.rejects(session.publish(reviewed, send), /Review this publication/);
  assert.equal((await accepted).state, "published");
  assert.equal(sends, 2);
});

test("saved publication verification binds the exact bytes, signatures, and offline result", async () => {
  const text = new TextDecoder().decode(checkpointBytes);
  const parsed = await parseFeedJson(text);
  const report = { ...parsed, publication: { cid: checkpointCid } };
  assert.deepEqual(await verifySavedPublication(report), { local: "unchecked", signed: true });
  assert.deepEqual(await inspectPublicationSnapshot(report), {
    cid: checkpointCid, bytes: checkpointBytes.length, signed: true, count: parsed.entries.length,
    expired: parsed.entries.filter(entry => entry.status === "expired").length
  });
  const changed = { ...report };
  const reviewing = inspectPublicationSnapshot(changed);
  changed.text += "\n";
  await assert.rejects(reviewing, /does not match its publication identity/);
  assert.deepEqual(await verifySavedPublication(report, async (requested) => {
    assert.equal(requested, checkpointCid);
    return checkpointBytes;
  }), { local: "verified", signed: true });
  assert.deepEqual(await verifySavedPublication(report, async () => encoder.encode(text + "\n")),
    { local: "mismatch", signed: true });
  const alteredBytes = new Uint8Array(checkpointBytes);
  alteredBytes[0] ^= 1;
  assert.deepEqual(await verifySavedPublication(report, async () => alteredBytes),
    { local: "mismatch", signed: true });
  assert.deepEqual(await verifySavedPublication(report, async () => text),
    { local: "unavailable", signed: true });
  for (const failure of [false, true]) {
    const changing = { ...report, publication: { ...report.publication, nodeId: "first" } };
    let attempts = 0;
    await assert.rejects(verifySavedPublication(changing, async requested => {
      attempts++;
      assert.equal(requested, checkpointCid);
      changing.publication.nodeId = "second";
      if (failure) throw Object.assign(new Error("missing"), { status: 404 });
      return checkpointBytes;
    }), /does not match its publication identity/);
    assert.equal(attempts, 1);
  }
  assert.deepEqual(await verifySavedPublication(report, async () => { throw Object.assign(new Error(), { status: 404 }); }),
    { local: "missing", signed: true });
  assert.deepEqual(await verifySavedPublication(report, async () => { throw new Error("deadline"); }),
    { local: "unavailable", signed: true });
  await assert.rejects(verifySavedPublication({ ...report, text: text + "\n" }), /does not match its publication identity/);
  const altered = JSON.parse(text);
  altered.publisherSignature = "0x" + "3".repeat(130);
  await assert.rejects(verifySavedPublication({ ...report, text: JSON.stringify(altered) }), /publisher signature/);
  const unsigned = await createFeed([await signed("Read-only verification fixture")]);
  assert.deepEqual(await verifySavedPublication(unsigned), { local: "unchecked", signed: false });
  const invalidRequest = JSON.parse(unsigned.text);
  invalidRequest.requests[0].envelope.signature = "0x" + "3".repeat(130);
  invalidRequest.feedId = await identifyFeed(invalidRequest);
  await assert.rejects(verifySavedPublication({ feed: invalidRequest, text: JSON.stringify(invalidRequest) }), /invalid or conflicting signed requests/);
});

test("storage planning separates exact measured, remaining and overage bytes", () => {
  assert.equal(calculateStoragePlan(null), null);
  assert.deepEqual(calculateStoragePlan(0n, 20n), {
    capacity: 0n, withinPlan: 0n, remaining: 0n, overage: 20n
  });
  assert.deepEqual(calculateStoragePlan(1_000_000n, 20n), {
    capacity: 1_000_000n, withinPlan: 20n, remaining: 999_980n, overage: 0n
  });
  assert.equal(calculateStoragePlan(500_000_000n, 900_000_000n).overage, 400_000_000n);
});

test("legacy storage preferences retain exact effective plans without writing the original key", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null };
  const legacy = APP_CONFIG.legacyPreferencesStorageKey;
  const current = APP_CONFIG.preferencesStorageKey;
  assert.equal(readStoragePreference(storage).bytes, 250_000_000n);
  for (const [amount, reserve, expected] of [[500, 50, 250_000_000n], [501, 30, 350_700_000n],
    [7, 40, 4_200_000n], [0, 50, 0n], [500, undefined, 250_000_000n]]) {
    const record = JSON.stringify({ storageMb: amount, spareCapacityPercent: reserve });
    values.set(legacy, record);
    assert.equal(readStoragePreference(storage).bytes, expected);
    assert.equal(readStoragePreference(storage).bytes, expected);
    assert.equal(values.get(legacy), record);
    assert.equal(parsePlanMegabytes(planMegabytes(expected)), expected);
  }
  values.set(legacy, JSON.stringify({ storageMb: -1, spareCapacityPercent: 40 }));
  assert.throws(() => readStoragePreference(storage), /could not be migrated/);
  values.set(current, JSON.stringify({ version: 2, planBytes: "500000001", custom: true }));
  assert.deepEqual(readStoragePreference(storage), { bytes: 500_000_001n, custom: true });
  values.set(current, JSON.stringify({ version: 2, planBytes: "10000000000001" }));
  assert.throws(() => readStoragePreference(storage), /could not be read/);
  assert.equal(parsePlanMegabytes("0.000001"), 1n);
  assert.equal(parsePlanMegabytes("500.0000001"), null);
});

test("removing a subscription or publication preserves the other association to the same feed", async () => {
  const saved = new Map();
  const store = createFeedStore(() => ({
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value)
  }), null);
  const feed = await createFeed([await signed("Published and subscribed")]);
  const address = await feedBlockCid(encoder.encode(feed.text));
  const evidence = { cid: address, nodeId: cidV0, observedAt: Date.now() };
  const source = { kind: "ipfs", address, subscribedAt: Date.now() };
  await store.recordPublication(feed.text, evidence);
  await store.save(feed.text, source);
  await store.remove(feed.feed.feedId, "source");
  assert.deepEqual((await store.list())[0].publication, evidence);
  assert.equal((await store.list())[0].source.kind, "local");
  await store.save(feed.text, source);
  await store.remove(feed.feed.feedId, "publication");
  assert.equal((await store.list())[0].publication, undefined);
  assert.deepEqual((await store.list())[0].source, source);
});

test("publication versions use only the same wallet's verified, unambiguous retained history", async () => {
  const envelope = await signed("Publication history fixture");
  const secondWallet = Wallet.createRandom();
  async function report(sequence, { parent, publisher = wallet, name = "", source = "local", retained = true } = {}) {
    const { text } = await createFeed([envelope], {
      publisherName: name, publisherAddress: publisher.address, sequence,
      previousSnapshotCid: parent?.publication.cid, previousFeedId: parent?.feed.feedId,
      sign: ({ domain, types, message }) => publisher.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
    });
    return { ...await parseFeedJson(text), source: { kind: source },
      ...(retained ? { publication: { cid: await feedBlockCid(encoder.encode(text)) } } : {}) };
  }
  const first = await report(1);
  const draft = await report(2, { parent: first, retained: false });
  const second = await report(2, { parent: first });
  // Reuse this synthetic signed chain for the host's separate review.
  const { contentReview } = await import("../connect/observer/history.mjs");
  const live = new AbortController();
  const host = contentReview({ expectedNode: Buffer.alloc(32, 3), signal: live.signal,
    preferences: { archiveBytes: 8192, encodedBytes: 8000, verificationBytes: 24576, blocks: 1, milliseconds: 5000 } });
  const snapshot = record => ({ text: record.text, cid: record.publication.cid, feedId: record.feed.feedId });
  const review = (record, parent, address = wallet.address) =>
    host.reviewPublication(snapshot(record), address, parent, live.signal);
  const start = await review(first, null);
  assert.equal(start.sequence, 1);
  assert.equal(start.writeAuthorized, false);
  const next = await review(second, snapshot(first));
  assert.equal(next.sequence, 2);
  assert.equal(next.cid, second.publication.cid);
  assert.equal(next.bytes, encoder.encode(second.text).length);
  assert.equal(next.publicationAuthorized, false);
  assert.equal(next.contributionCredit, false);
  await assert.rejects(review(first, undefined), /history/);
  await assert.rejects(review(second, null), /history/);
  await assert.rejects(review(second, snapshot(first), secondWallet.address), /selected publisher/);
  await assert.rejects(review(second, { ...snapshot(first), text: first.text + "\n" }), /history/);
  await assert.rejects(review(await report(3, { parent: first }), snapshot(first)), /history/);
  await assert.rejects(review({ ...second, text: second.text + "\n" }, snapshot(first)), /Unexpected publication/);
  live.abort();
  await assert.rejects(review(second, snapshot(first)), { code: "cancelled" });
  assert.deepEqual(nextPublication([draft], wallet.address), { sequence: 1, previousSnapshotCid: "", previousFeedId: "" });
  assert.deepEqual(nextPublication([first, draft], wallet.address), {
    sequence: 2, previousSnapshotCid: first.publication.cid, previousFeedId: first.feed.feedId
  });
  assert.deepEqual(nextPublication([second, first], wallet.address), {
    sequence: 3, previousSnapshotCid: second.publication.cid, previousFeedId: second.feed.feedId
  });
  assert.equal(nextPublication([first], secondWallet.address).sequence, 1);
  assert.equal(nextPublication([first, await report(1, { name: "Separate history" })], wallet.address).manual, true);
  assert.equal(nextPublication([await report(2, { parent: first, source: "imported", retained: false })], wallet.address).manual, true);
  assert.equal(nextPublication([{ error: "Saved record could not be read" }], wallet.address).manual, true);
});

test("storage summaries prefer decimal MB and GB while retaining very small and exact byte measurements", () => {
  for (const [value, expected] of [[0, "0 MB"], ["1", "1 byte"], [20n, "20 bytes"], [850, "850 bytes"], [999, "999 bytes"],
    [1_000, "0.001 MB"], [25_000, "0.025 MB"], [850_000, "0.85 MB"], ["6650023", "6.65 MB"],
    [250_000_000, "250 MB"], [500_000_000, "500 MB"], [1_500_000_000n, "1.5 GB"], [1_000_000_000_000n, "1,000 GB"]]) {
    assert.equal(formatStorageSize(value), expected);
  }
  assert.equal(formatStorageSize(1_000_000), "1 MB");
  assert.equal(formatStorageSize(1_000_000_000), "1 GB");
  assert.equal(formatStorageSize(0, { exact: true }), "0 bytes");
  assert.equal(formatStorageSize("6650023", { exact: true }), "6,650,023 bytes");
  for (const invalid of [null, "", -1, 1.5, Infinity]) assert.equal(formatStorageSize(invalid), "Unavailable");
});

test("health probes are HEAD-only, do not follow redirects, and differentiate HTTP failure and timeout", async () => {
  const calls = [];
  const result = await checkGatewayHealth(cid, { fetcher: (url, options) => {
    calls.push([url, options.method, options.credentials, options.redirect]);
    return Promise.resolve(new Response(null, { status: url.includes("ipfs.io") ? 200 : 302 }));
  } });
  assert.deepEqual(result.map(({ state }) => state), ["responded", "redirected"]);
  assert.match(result[1].detail, /redirected/);
  assert.deepEqual(calls, [[`https://ipfs.io/ipfs/${cid}`, "HEAD", "omit", "manual"],
    [`https://${cid}.ipfs.dweb.link/`, "HEAD", "omit", "manual"]]);
  await assert.rejects(checkGatewayHealth("http://127.0.0.1:5001", { fetcher: () => assert.fail("Unsafe URL fetched") }), /CID/);
  const cooldowns = new Map();
  const failure = await checkGatewayHealth(cid, { cooldowns, timeoutMs: 1, fetcher: async (url, { signal }) => {
    if (url.includes("ipfs.io")) return new Response(null, { status: 429 });
    await new Promise((resolve) => setTimeout(resolve, 15));
    signal.throwIfAborted();
  } });
  assert.equal(failure[0].detail, "HTTP 429");
  assert.deepEqual(failure.map(({ state }) => state), ["rate-limited", "timeout"]);
  const cooling = await checkGatewayHealth(cid, { cooldowns, fetcher: async url => {
    assert.ok(!url.includes("ipfs.io"));
    return new Response(null, { status: 200 });
  } });
  assert.deepEqual(cooling.map(({ state }) => state), ["rate-limited", "responded"]);
  assert.match(cooling[0].detail, /Try again in/);
  const ambiguous = await checkGatewayHealth(cid, { fetcher: async (url) => {
    if (url.includes("ipfs.io")) return new Response(null, { status: 503 });
    throw new TypeError("Failed to fetch");
  } });
  assert.deepEqual(ambiguous.map(({ state }) => state), ["http-error", "inconclusive"]);
  for (const status of [404, 410]) {
    const unavailable = await checkGatewayHealth(cid, { fetcher: async () => new Response(null, { status }) });
    assert.deepEqual(unavailable.map(({ state }) => state), ["content-unavailable", "content-unavailable"]);
  }
  assert.match(ambiguous[1].detail, /inspection link may still load/);
});

test("remote pin reports stay local, deduplicate by label and CID, and can be removed", async () => {
  const storage = memoryStorage();
  const reports = createRemoteReportStore(() => storage, null);
  await reports.save(cidV0, "Operator A");
  await reports.save(CID.parse(cidV0).toV1().toString(), "operator a");
  assert.equal(reports.list(cidV0).length, 1);
  assert.equal(reports.list(cid).length, 0);
  assert.throws(() => reports.save(cid, "\u202eunsafe"), /operator label/);
  await reports.remove(cidV0, "operator a");
  assert.equal(reports.list(cidV0).length, 0);
});

test("voluntary pinning binds a signed request to its exact root while personal pinning requires access", async () => {
  const ticket = {};
  const access = { assert(value) { if (value !== ticket) throw Error("Locked"); } };
  const envelope = await signed("Volunteer");
  const requestContext = { envelope, requester: wallet.address, fingerprint: signedRequestFingerprint(envelope) };
  assert.doesNotThrow(() => assertPinScope({ cid, requestContext }, null, access));
  assert.doesNotThrow(() => assertPinScope({ cid }, ticket, access));
  assert.throws(() => assertPinScope({ cid }, null, access), /Locked/);
  assert.throws(() => assertPinScope({ cid, requestContext: {} }, null, access));
  assert.throws(() => assertPinScope({ cid: cidV0, requestContext }, null, access), /original community/);
  for (const change of [{ requester: Wallet.createRandom().address }, { fingerprint: "wrong" },
    { envelope: { ...envelope, signature: "0x" } }]) {
    assert.throws(() => assertPinScope({ cid, requestContext: { ...requestContext, ...change } }, null, access));
  }
});

async function signed(title, overrides = {}) {
  const request = { ...createRequest(parseRequestContent(cid, title), wallet.address), ...overrides };
  return makeSignedEnvelope(request, await wallet.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request));
}

function record(envelope) {
  return { requestId: envelope.request.requestId, envelope };
}

async function feedWith(records, fields = {}) {
  const content = { formatVersion: 1, createdAt: currentUnixTime(), requests: records, ...fields };
  return JSON.stringify({ ...content, feedId: await identifyFeed(content) });
}

function memoryStorage() {
  const records = new Map();
  return { getItem: (key) => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) };
}

test("content names share canonical identity and keep original contribution and corrupt records intact", async () => {
  const storage = memoryStorage();
  const names = createContentNameStore(() => storage, null);
  const canonical = CID.parse(cidV0).toV1().toString();
  const original = "original contribution records";
  storage.setItem(PIN_CONTRIBUTIONS_KEY, original);
  assert.equal(await names.save(cidV0, "  <img src=x>  "), true);
  assert.equal(names.list().get(canonical), "<img src=x>");
  assert.equal(await names.save(canonical, "x".repeat(81)), false);
  assert.equal(await names.save(canonical, "x\u202e"), false);
  assert.equal((await createContentNameStore(() => storage, null).list()).get(canonical), "<img src=x>");
  assert.equal(await names.save(canonical, "", { suppressLegacy: true }), true);
  assert.deepEqual([...names.list()], [[canonical, null]]);
  assert.equal(await names.save(cidV0, "name"), true);
  assert.equal(await names.save(cidV0, ""), true);
  assert.equal(names.list().has(canonical), false);
  assert.equal(storage.getItem(PIN_CONTRIBUTIONS_KEY), original);
  const invalid = JSON.stringify({ version: 1, records: [{ cid: cidV0, name: "bad key" }] });
  storage.setItem(CONTENT_NAMES_KEY, invalid);
  await assert.rejects(names.save(cidV0, "safe"), /original browser data was kept/);
  assert.equal(storage.getItem(CONTENT_NAMES_KEY), invalid);
});

test("contribution history separates nodes, deduplicates aliases, and preserves unassigned v1 history", async () => {
  const storage = memoryStorage();
  const nodeId = cidV0;
  const otherNode = "QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz";
  const alias = CID.parse(cidV0).toV1().toString();
  const legacy = JSON.stringify({ version: 1, records: [{ cid: alias, confirmedAt: 123, bytes: "6650023" }] });
  storage.setItem(LEGACY_PIN_CONTRIBUTIONS_KEY, legacy);
  const contributions = createPinContributionStore(() => storage, null);
  await contributions.measure(cidV0, nodeId, "130");
  assert.equal(contributions.list()[0].nodeId, null);
  assert.equal(contributions.list()[0].bytes, "6650023");
  assert.equal(storage.getItem(PIN_CONTRIBUTIONS_KEY), null);
  await contributions.record(cidV0, { nodeId, title: "<img src=x>" });
  assert.equal(contributions.list()[0].bytes, null);
  await contributions.measure(cidV0, nodeId, "18446744073709551616");
  assert.equal(contributions.list()[0].bytes, null);
  await contributions.measure(cidV0, nodeId, "130");
  await contributions.setLabel(alias, nodeId, " My pin ");
  assert.throws(() => contributions.setLabel(alias, nodeId, "bad\u202elabel"), /label/);
  await contributions.record(alias, { nodeId });
  await contributions.record(alias, { nodeId: otherNode, bytes: "260" });
  const restored = createPinContributionStore(() => storage, null);
  assert.deepEqual(restored.list().map(({ nodeId, bytes, label }) => [nodeId, bytes, label]), [
    [otherNode, "260", ""], [nodeId, "130", "My pin"], [null, "6650023", ""]
  ]);
  assert.equal(restored.list()[1].title, "<img src=x>");
  assert.equal(storage.getItem(LEGACY_PIN_CONTRIBUTIONS_KEY), legacy);
  const corrupted = JSON.stringify({ version: 1, records: [{ cid: cidV0, confirmedAt: 1, bytes: "130" }] });
  storage.setItem(PIN_CONTRIBUTIONS_KEY, corrupted);
  await assert.rejects(contributions.record(cid, { nodeId }), /could not be read/);
  assert.equal(storage.getItem(PIN_CONTRIBUTIONS_KEY), corrupted);
});

test("builds a versioned feed and round-trips exact v1 envelopes through JSON", async () => {
  const [first, second] = await Promise.all([signed("First"), signed("Second")]);
  const previousFeedId = `sha256:${"a".repeat(64)}`;
  const { feed, text } = await createFeed([first, second], { publisherName: " Local volunteer ", previousFeedId });
  assert.deepEqual(feed.publisher, { name: "Local volunteer" });
  assert.equal(feed.previousFeedId, previousFeedId);
  const { entries } = await parseFeedJson(text);
  assert.deepEqual(entries.map(({ envelope }) => envelope), [first, second]);
  entries.forEach(({ status, envelope }) => {
    assert.equal(status, "verified");
    assert.equal(requireValidSignature(envelope), wallet.address);
  });
  const reordered = { requests: feed.requests.map(({ requestId, envelope }) => ({ envelope, requestId })),
    previousFeedId, feedId: feed.feedId, publisher: feed.publisher, createdAt: feed.createdAt, formatVersion: 1 };
  assert.equal((await parseFeedJson(JSON.stringify(reordered))).feed.feedId, feed.feedId);
  assert.notEqual(await identifyFeed({ ...feed, requests: [...feed.requests].reverse() }), feed.feedId);
  const digest = createHash("sha256").update('{"a":[{"b":"é","c":null},true],"z":1}').digest("hex");
  assert.equal(await identifyFeed({ z: 1, feedId: "excluded", a: [{ c: null, b: "é" }, true] }), `sha256:${digest}`);
});

test("signed snapshots bind metadata and retain independent request verification", async () => {
  const publisher = Wallet.createRandom();
  const envelope = await signed("A request from another wallet");
  const previous = await createFeed([envelope]);
  const previousSnapshotCid = await feedBlockCid(encoder.encode(previous.text));
  let typedData;
  const result = await createFeed([envelope], {
    publisherAddress: publisher.address, publisherName: "Community library", sequence: 2, previousSnapshotCid,
    async sign(payload) {
      typedData = payload;
      return publisher.signTypedData(payload.domain, { FeedSnapshot: payload.types.FeedSnapshot }, payload.message);
    }
  });
  const { feed } = result;
  assert.equal(feed.formatVersion, 2);
  assert.equal(feed.previousSnapshotCid, previousSnapshotCid);
  assert.equal(result.publisherAddress, publisher.address);
  assert.equal(requireValidSignature(result.entries[0].envelope), wallet.address);
  assert.equal(typedData.domain.name, "PinHive Feed Snapshot");
  assert.equal(typedData.primaryType, "FeedSnapshot");
  assert.equal(typedData.message.digest, `0x${feed.feedId.slice(7)}`);
  assert.equal((await parseFeedJson(JSON.stringify(feed))).publisherAddress, publisher.address);
  assert.notEqual(await feedBlockCid(encoder.encode(JSON.stringify(feed))), await feedBlockCid(encoder.encode(result.text)));
  await assert.rejects(parseFeedJson(JSON.stringify({ ...feed, sequence: 3 })), /identifier does not match/);
  const forged = { ...feed, publisher: { address: wallet.address } };
  forged.feedId = await identifyFeed(forged);
  await assert.rejects(parseFeedJson(JSON.stringify(forged)), /does not match the publisher/);
  const invalid = { ...envelope, request: { ...envelope.request, title: "Changed request" } };
  const signedInvalid = { ...feed, requests: [record(invalid)] };
  signedInvalid.feedId = await identifyFeed(signedInvalid);
  signedInvalid.publisherSignature = await publisher.signTypedData(typedData.domain,
    { FeedSnapshot: typedData.types.FeedSnapshot }, { digest: `0x${signedInvalid.feedId.slice(7)}` });
  const checked = await parseFeedJson(JSON.stringify(signedInvalid));
  assert.equal(checked.publisherAddress, publisher.address);
  assert.equal(checked.entries[0].status, "invalid");
  await assert.rejects(createFeed([envelope], {
    publisherAddress: publisher.address, sequence: 1, previousSnapshotCid,
    sign: () => assert.fail("Invalid metadata reached the wallet")
  }), /sequence of at least 2/);
});

test("malformed manifests, hash mismatches, unsupported versions and oversized feeds are rejected", async () => {
  const request = await signed("Valid");
  const { feed } = await createFeed([request]);
  await assert.rejects(parseFeedJson("{"), /valid JSON/);
  await assert.rejects(parseFeedJson("[]"), /schema/);
  await assert.rejects(parseFeedJson(JSON.stringify({ ...feed, publisher: { name: "Changed" } })), /does not match/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { formatVersion: 3 })), /unsupported/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { formatVersion: 2 })), /signed feed publisher/);
  await assert.rejects(parseFeedJson(await feedWith([], { previousFeedId: "bad" })), /1 to 100/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { previousFeedId: "bad" })), /previous feed/);
  await assert.rejects(parseFeedJson(await feedWith([record(request)], { publisher: { name: "bad\nname" } })), /single-line publisher/);
  await assert.rejects(parseFeedJson(await feedWith(Array(MAX_FEED_REQUESTS + 1).fill(null))), /1 to 100/);
  await assert.rejects(parseFeedJson("é".repeat(MAX_FEED_BYTES / 2 + 1)), /256 KiB/);
  await assert.rejects(readFeedFile(new Blob([new Uint8Array(MAX_FEED_BYTES + 1)])), /256 KiB/);
  await assert.rejects(readFeedFile(new Blob([Uint8Array.of(0xc0)])), /valid UTF-8/);
  await assert.rejects(createFeed([request, request]), /already appears/);
});

test("publication import rejects duplicate names without rewriting accepted bytes", async () => {
  const { text } = await createFeed([await signed("Unique publication fields")], { publisherName: "Fixture" });
  const ambiguous = text.replace('"name":', '"name": "Fixture", "name":');
  assert.notEqual(ambiguous, text);
  await assert.rejects(parseFeedJson(ambiguous), /duplicate field/);
  assert.equal((await parseFeedJson(text)).text, text);
});

test("offline preview rejects malformed UTF-8 and binary data and keeps nested JSON as plain output text", () => {
  for (const input of [Uint8Array.of(0xc0), Uint8Array.of(0)]) {
    assert.throws(() => parseLocalPreview(input), /text|format/);
  }
  const bounded = "[".repeat(2048) + "0" + "]".repeat(2048);
  assert.deepEqual(parseLocalPreview(encoder.encode(bounded)), { type: "JSON", text: bounded });
});

test("valid records survive tampered, duplicate, malformed and expired records in one feed", async () => {
  const now = currentUnixTime();
  const [valid, tampered, expired] = await Promise.all([
    signed("Genuine"), signed("Before tampering"), signed("Expired", { createdAt: now - 20, expiresAt: now - 1 })
  ]);
  const changed = { ...tampered, request: { ...tampered.request, title: "After tampering" } };
  const report = await parseFeedJson(await feedWith([null, record(valid), record(changed), record(valid), record(expired)]), now);
  assert.deepEqual(report.entries.map(({ status }) => status), ["invalid", "verified", "invalid", "duplicate", "expired"]);
  assert.deepEqual(report.entries[1].envelope, valid);
  assert.match(report.entries[2].message, /does not match the requester/);
  assert.equal(report.entries[2].envelope, undefined);
});

test("distinct signed payloads with the same nonce conflict and the local store never overwrites the original", async () => {
  const first = await signed("First variant");
  const second = await signed("Second variant", { requestId: first.request.requestId });
  const unrelated = await signed("Other good request");
  const report = await parseFeedJson(await feedWith([record(first), record(unrelated), record(second)]));
  assert.deepEqual(report.entries.map(({ status }) => status), ["conflict", "verified", "conflict"]);

  const storage = memoryStorage();
  const requests = createRequestStore(() => storage, null);
  const legacy = JSON.stringify([{ title: "Legacy data", cid: cidV0 }]);
  storage.setItem(APP_CONFIG.catalogStorageKey, legacy);
  await requests.initialize();
  await requests.saveSigned(first, { sourceFeedId: report.feed.feedId });
  await assert.rejects(requests.saveSigned(first), /already saved locally/);
  await assert.rejects(requests.saveSigned(second), /different signed payload/);
  assert.equal(requests.list()[0].sourceFeedId, report.feed.feedId);
  assert.deepEqual(requests.list()[0].envelope, first);
  assert.equal(requests.list()[1].title, "Legacy data");
  assert.equal(storage.getItem(APP_CONFIG.catalogStorageKey), legacy);
});

test("feed import persistence rejects concurrent duplicate feeds and preserves stored data during quota and corruption errors", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const { text, feed } = await createFeed([await signed("Saved record")]);
  const other = await createFeed([await signed("Second record")]);
  const results = await Promise.allSettled([store.save(text, { kind: "local" }), store.save(text, { kind: "imported" })]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.match(results.find(({ status }) => status === "rejected").reason.message, /already saved/);
  assert.equal((await store.list())[0].feed.feedId, feed.feedId);

  const raw = storage.getItem(FEED_STORAGE_KEY);
  const decoded = JSON.parse(raw);
  decoded.records.push({ id: other.feed.feedId, text: "damaged JSON" });
  storage.setItem(FEED_STORAGE_KEY, JSON.stringify(decoded));
  const read = await store.list();
  assert.equal(read[0].feed.feedId, feed.feedId);
  assert.match(read[1].error, /valid JSON/);
  await store.remove(other.feed.feedId);
  assert.equal((await store.list()).length, 1);

  const set = storage.setItem;
  storage.setItem = () => { throw new Error("QuotaExceededError"); };
  await assert.rejects(store.save(other.text, { kind: "imported" }), /storage quota/);
  assert.equal((await store.list())[0].feed.feedId, feed.feedId);
  storage.setItem = set;
  storage.setItem(FEED_STORAGE_KEY, "corrupted root");
  await assert.rejects(store.save(other.text, { kind: "imported" }), /original browser data was kept/);
  assert.equal(storage.getItem(FEED_STORAGE_KEY), "corrupted root");
});

test("snapshot refresh preserves the selected publisher and immutable bytes and cannot recreate a removed subscription", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const envelope = await signed("Subscribed snapshot");
  const { text, feed } = await createFeed([envelope], {
    publisherAddress: wallet.address, sequence: 1,
    sign: ({ domain, types, message }) => wallet.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
  });
  const source = { kind: "ipfs", address: await feedBlockCid(encoder.encode(text)) };
  const pinnedSource = { ...source, subscribedAt: 1_000, lastRefreshAt: 1_000, expectedPublisher: wallet.address };
  await store.save(text, { kind: "imported" });
  await assert.rejects(store.save(text, { ...pinnedSource, expectedPublisher: Wallet.createRandom().address }), /selected publisher/);
  assert.equal((await store.list())[0].source.kind, "imported");
  await store.save(text, pinnedSource);
  const [previous] = await store.list();
  assert.deepEqual(previous.source, pinnedSource);
  await assert.rejects(store.refresh(previous, `${text}\n`, source, 1_500), /immutable feed/);
  assert.equal((await store.list())[0].source.lastRefreshAt, 1_000);
  await store.refresh(previous, text, source, 2_000);
  await store.refresh(previous, text, source, 1_500);
  const [updated] = await createFeedStore(() => storage, null).list();
  assert.deepEqual(updated.source, { ...pinnedSource, lastRefreshAt: 2_000 });
  assert.equal(updated.text, text);
  await store.remove(feed.feedId);
  await assert.rejects(store.refresh(updated, text, source, 3_000), /saved source changed/);
  assert.deepEqual(await store.list(), []);
});

test("keeps publication evidence distinct from discovery and preserves the exact saved snapshot", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const { text } = await createFeed([await signed("Published snapshot")]);
  const cid = await feedBlockCid(encoder.encode(text));
  const evidence = { cid, nodeId: cidV0, observedAt: 2_000 };
  await assert.rejects(store.recordPublication(text, { ...evidence, cid: cidV0 }), /publication evidence is invalid/);
  await store.recordPublication(text, evidence);
  const [beforeDiscovery] = await store.list();
  assert.equal(beforeDiscovery.source.kind, "local");
  assert.deepEqual(beforeDiscovery.publication, evidence);
  await store.save(text, { kind: "ipfs", address: cid, subscribedAt: 3_000, lastRefreshAt: 3_000 });
  const [afterDiscovery] = await store.list();
  assert.equal(afterDiscovery.source.kind, "ipfs");
  assert.deepEqual(afterDiscovery.publication, evidence);
  assert.equal(afterDiscovery.text, text);
});

test("followed publisher verifies the checkpoint and retains its last verified revision after invalid updates", async () => {
  const signer = Wallet.createRandom();
  const untrusted = Wallet.createRandom();
  const envelope = await signed("Followed community archive");
  async function snapshot(sequence, previousSnapshotCid = "", publisher = signer, previousFeedId = "") {
    const { text, feed } = await createFeed([envelope], {
      sequence, previousSnapshotCid, previousFeedId, publisherAddress: publisher.address,
      sign: ({ domain, types, message }) => publisher.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message)
    });
    return { text, feedId: feed.feedId, cid: await feedBlockCid(encoder.encode(text)) };
  }
  const first = await snapshot(1);
  const second = await snapshot(2, first.cid);
  const third = await snapshot(3, second.cid, signer, second.feedId);
  const wrongFeedId = await snapshot(3, second.cid, signer, first.feedId);
  const fork = await snapshot(2);
  const spoof = await snapshot(4, third.cid, untrusted);
  const distant = await snapshot(9, third.cid);
  const tamperedPublisher = JSON.stringify({ ...JSON.parse(third.text), publisherSignature: `0x${"0".repeat(130)}` });
  let resolved = third.text;
  const resolvedName = parseIpnsName(cidV0);
  const byCid = new Map([[first.cid, first.text], [second.cid, second.text], [third.cid, third.text]]);
  const calls = [];
  const lookup = async (kind, address, { timeoutMs }) => {
    calls.push({ kind, address });
    assert.equal(timeoutMs, 40_000);
    if (kind === "ipns") {
      assert.equal(address, resolvedName);
      if (!resolved) throw new Error("Gateway unavailable");
      return { text: resolved };
    }
    return { text: byCid.get(address) };
  };
  const store = createFeedStore(() => memory, null);
  const memory = memoryStorage();
  byCid.set(first.cid, second.text);
  await assert.rejects(store.follow(cidV0, signer.address, first.cid, lookup), /bytes do not match/);
  byCid.set(first.cid, first.text);
  await assert.rejects(store.follow(cidV0, untrusted.address, first.cid, lookup), /not signed by the selected publisher/);
  assert.deepEqual(await store.list(), []);
  const followed = await store.follow(cidV0, signer.address, first.cid, lookup);
  assert.equal(followed.source.cid, first.cid);
  resolved = fork.text;
  await assert.rejects(store.refreshPublisher(followed, lookup), /does not link/);
  resolved = wrongFeedId.text;
  await assert.rejects(store.refreshPublisher(followed, lookup), /previous feed ID does not match/);
  assert.equal((await store.list())[0].source.cid, first.cid);
  resolved = third.text;
  byCid.delete(second.cid);
  await assert.rejects(store.refreshPublisher(followed, async (kind, address, options) => {
    const result = await lookup(kind, address, options);
    if (!result.text) throw new Error("Predecessor unavailable");
    return result;
  }), /Predecessor unavailable/);
  assert.equal((await store.list())[0].source.cid, first.cid);
  byCid.set(second.cid, second.text);
  await store.refreshPublisher(followed, lookup);
  assert.ok(calls.some(({ address }) => address === second.cid));
  const [latest] = await store.list();
  assert.equal(latest.feed.sequence, 3);
  assert.equal(latest.source.cid, third.cid);
  for (const [text, error] of [[first.text, /older or conflicting/], [wrongFeedId.text, /older or conflicting/],
    [spoof.text, /not signed by the selected publisher/], [tamperedPublisher, /publisher signature is invalid/],
    [distant.text, /more than four/], [null, /Gateway unavailable/]]) {
    resolved = text;
    await assert.rejects(store.refreshPublisher(latest, lookup), error);
    assert.equal((await store.list())[0].source.cid, third.cid);
  }
});

test("publisher refresh preserves local publication evidence and rejects a late write", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const envelope = await signed("Locally published archive");
  const options = { publisherAddress: wallet.address,
    sign: ({ domain, types, message }) => wallet.signTypedData(domain, { FeedSnapshot: types.FeedSnapshot }, message) };
  const first = await createFeed([envelope], { ...options, sequence: 1 });
  const cid = await feedBlockCid(encoder.encode(first.text));
  const evidence = { cid, nodeId: cidV0, observedAt: 2_000 };
  const second = await createFeed([envelope], { ...options, sequence: 2, previousSnapshotCid: cid });
  const secondEvidence = { ...evidence, cid: await feedBlockCid(encoder.encode(second.text)), observedAt: 3000 };
  const followed = await store.follow(cidV0, wallet.address, cid, async () => first);
  await store.recordPublication(first.text, evidence);
  await store.save(second.text, { kind: "local" });
  await assert.rejects(store.refreshPublisher(followed, async () => second), /already saved elsewhere/);
  assert.equal((await store.list()).find((report) => report.text === second.text).source.kind, "local");
  await store.recordPublication(second.text, secondEvidence);
  let finishLookup;
  const late = store.refreshPublisher(followed, () => new Promise((resolve) => { finishLookup = resolve; }));
  await store.refreshPublisher(followed, async () => second);
  finishLookup(first);
  await assert.rejects(late, /followed publisher changed while it was being checked/);
  const [current, historical] = await store.list();
  assert.equal(current.source.kind, "publisher");
  assert.equal(current.text, second.text);
  assert.deepEqual(current.publication, secondEvidence);
  assert.deepEqual(historical.source, { kind: "local" });
  assert.deepEqual(historical.publication, evidence);
  assert.equal(historical.text, first.text);
});

test("automatic bootstrap reuses the exact public checkpoint and preserves a manually followed copy", async () => {
  const { name, wallet: publisher, checkpoint } = configuredPublisher(FOUNDING_PUBLICATION_SOURCE);
  assert.equal(checkpointCid, checkpoint);
  assert.equal(checkpointBytes.byteLength, 1409);
  assert.equal(createHash("sha256").update(checkpointBytes).digest("hex"),
    "6a19306872a45d7c618fc7d4d53a1c762ae3644c36329fb706779f541f6f7640");
  const text = decodeFeedBytes(checkpointBytes);
  assert.equal((await verifyPublisherSnapshot(text, publisher)).cid, checkpoint);
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const manual = await store.follow(name, publisher, checkpoint, async () => ({ text }));
  const adopted = await store.follow(name, publisher, checkpoint, async () => ({ text }), { configured: true });
  assert.equal(adopted.source.lastRefreshAt, manual.source.lastRefreshAt);
  assert.equal(adopted.source.lastNameCheckAt, undefined);
  assert.equal(adopted.source.checkpoint, checkpoint);
  const current = await store.refreshPublisher(adopted, async () => ({ unchangedCid: checkpoint }));
  assert.equal(current.source.lastNameCheckAt, current.source.lastRefreshAt);
  assert.equal((await store.list()).length, 1);
});

test("pin status persists across instances, tracks equivalent CIDs once, and rejects invalid status and command input", async () => {
  const storage = memoryStorage();
  const createStore = () => createPinTrackingStore(() => storage, null);
  const store = createStore();
  const equivalent = CID.parse(cidV0).toV1().toString();
  await store.set(cidV0, "interested");
  assert.equal(createStore().statusFor(equivalent), "interested");
  await store.set(equivalent, "planning");
  await store.set(cidV0, "attempted");
  assert.equal(store.countPinned(), 0);
  await store.set(equivalent, "pinned");
  assert.equal(createStore().countPinned(), 1);
  assert.deepEqual(pinCommands(cidV0), [`ipfs pin add ${cidV0}`, `ipfs pin ls ${cidV0}`, "ipfs pin verify"]);
  assert.throws(() => pinCommands(`${cid}; ipfs daemon`), /valid CID/);
  assert.throws(() => store.set(cid, "replica-confirmed"), /valid personal pin status/);
  await store.set(equivalent, "");
  assert.equal(store.statusFor(cidV0), "");
  storage.setItem(PIN_TRACKING_KEY, '{"version":1,"records":[{"cid":"bad","status":"pinned"}]}');
  assert.throws(() => store.countPinned(), /original browser data was kept/);
});

test("discovery validates IPFS and IPNS and refuses unsafe destinations before fetching", async () => {
  const avoided = () => assert.fail("An unsafe address reached fetch");
  for (const invalid of ["file:///tmp/feed", "https://ipfs.io/path", "10.0.0.1", "news.local", "localhost",
    "x@y.example.com", "a..example.com", "good.example.com:443", "example.com%2F..", "a.example.com?query", cid]) {
    await assert.rejects(discoverFeed("ipns", invalid, { fetcher: avoided }), /IPNS peer key or public DNSLink/);
  }
  for (const invalid of [`ipfs://${cid}/asset`, "http://127.0.0.1:5001", cidV0, cid + "/hidden"]) {
    await assert.rejects(discoverFeed("ipfs", invalid, { fetcher: avoided }), /valid CID|raw SHA-256|without a file path/);
  }
  await assert.rejects(discoverFeed("https", cid, { fetcher: avoided }), /IPFS CID or IPNS name/);
  assert.equal(parseIpnsName("Example.COM"), "example.com");
  const peer = parseIpnsName(cidV0);
  assert.match(peer, /^k51|^k2/);
  assert.equal(parseIpnsName(peer), peer);
  assert.equal(gatewayContentUrl(cid), `https://ipfs.io/ipfs/${cid}`);
  assert.throws(() => gatewayContentUrl("javascript:alert(1)"), /valid CID/);
});

test("raw IPFS discovery verifies exact bytes, while IPNS only records an unverified source", async () => {
  const storage = memoryStorage();
  const store = createFeedStore(() => storage, null);
  const { text } = await createFeed([await signed("Gateway feed")]);
  const rawCid = await feedBlockCid(encoder.encode(text));
  const result = await discoverFeed("ipfs", rawCid, { fetcher: async (url, options) => {
    assert.equal(url, `https://ipfs.io/ipfs/${rawCid}?format=raw`);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Accept, "application/vnd.ipld.raw");
    return new Response(text);
  } });
  assert.deepEqual(result, { text, source: { kind: "ipfs", address: rawCid } });
  await store.save(result.text, result.source);
  assert.deepEqual((await store.list())[0].source, result.source);
  await assert.rejects(discoverFeed("ipfs", rawCid, { fetcher: async () => new Response(`${text}\n`) }), /bytes do not match/);
  await assert.rejects(store.save(`${text}\n`, result.source), /source information is invalid/);
  const ipns = await discoverFeed("ipns", "example.com", { fetcher: async (url) => {
    assert.equal(url, "https://ipfs.io/ipns/example.com");
    return new Response(text);
  } });
  assert.deepEqual(ipns.source, { kind: "ipns", address: "example.com" });
});

test("discovery extracts CID share links and always uses the configured HTTPS gateway", async () => {
  const { text } = await createFeed([await signed("Shared archive")]);
  const address = await feedBlockCid(encoder.encode(text));
  const fetcher = async (url) => {
    assert.equal(url, `https://ipfs.io/ipfs/${address}?format=raw`);
    return new Response(text);
  };
  for (const input of [address, `ipfs://${address}`,
    `https://gateway.example/ipfs/${address}?query=ignored#fragment`, `https://${address}.ipfs.dweb.link/`]) {
    assert.deepEqual(await discoverFeed("ipfs", input, { fetcher }), { text, source: { kind: "ipfs", address } });
  }
});

test("publisher lookup skips the body for an unchanged root and verifies new hinted bytes", async () => {
  const { text } = await createFeed([await signed("Gateway root hint")]);
  const root = await feedBlockCid(encoder.encode(text));
  let pulled = false;
  let cancelled = false;
  const stream = new ReadableStream({
    pull() { pulled = true; },
    cancel() { cancelled = true; }
  }, { highWaterMark: 0 });
  const response = (body, roots) => new Response(body, { headers: { "X-Ipfs-Roots": roots } });
  const check = (knownCid, fetcher) => discoverFeed("ipns", "example.com", { knownCid, fetcher, cooldowns: new Map() });
  assert.deepEqual(await check(root, async () => response(stream, root)), { unchangedCid: root });
  assert.equal(pulled, false);
  assert.equal(cancelled, true);
  assert.equal((await check(cid, async () => response(text, root))).text, text);
  await assert.rejects(check(cid, async () => response(`${text}\n`, root)), /bytes do not match/);
  assert.equal((await check(cid, async () => response(text, `${root},${cid}`))).text, text);
});

test("gateway response sizes, redirects, HTTP errors, network failures, and timeouts are bounded", async () => {
  const get = (fetcher, timeoutMs) => discoverFeed("ipns", "example.com", { fetcher, timeoutMs });
  await assert.rejects(get(async () => new Response("x", { headers: { "content-length": String(MAX_FEED_BYTES + 1) } })), /exceeds/);
  await assert.rejects(get(async () => new Response(new Uint8Array(MAX_FEED_BYTES + 1))), /exceeds/);
  await assert.rejects(get(async () => ({ redirected: true })), /redirect/);
  await assert.rejects(get(async () => new Response("missing", { status: 404 })), /HTTP 404/);
  await assert.rejects(get(async () => { throw new TypeError("offline"); }), /could not be reached/);
  await assert.rejects(get(async (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }), 10), /timed out/);
});

test("configured publication retries once on transport failure and never retries invalid bytes", async () => {
  const configuredName = "example.com";
  const calls = [];
  const cooldowns = new Map();
  const query = (primary) => discoverFeed("ipns", configuredName, {
    configuredName, knownCid: cid, cooldowns, fetcher: async (url, options) => {
      assert.equal(options.redirect, "error");
      assert.equal(options.credentials, "omit");
      calls.push(url);
      return url.startsWith("https://ipfs.io/") ? primary() : new Response(null, { headers: { "X-Ipfs-Roots": cid } });
    }
  });
  await assert.rejects(query(() => new Response("bad bytes")), { code: "invalid-publication" });
  assert.equal(calls.length, 1);
  assert.deepEqual(await query(() => new Response(null, { status: 429, headers: { "Retry-After": "60" } })), { unchangedCid: cid });
  await query(() => assert.fail("primary cooldown ignored"));
  assert.deepEqual(calls.slice(1), ["https://ipfs.io/ipns/example.com", "https://gateway.pinata.cloud/ipns/example.com",
    "https://gateway.pinata.cloud/ipns/example.com"]);
});

test("IPNS hint lookup reports rate limits and opaque network failures without trying an immutable fallback", async () => {
  const calls = [];
  const cooldowns = new Map();
  const url = "https://ipfs.io/ipns/example.com";
  const privateError = "credential or path from browser transport";
  const responses = [
    () => new Response(null, { status: 429, headers: { "Retry-After": "120" } }),
    () => { throw new TypeError(privateError); }
  ];
  clearDiagnosticReports();
  const lookup = () => discoverFeed("ipns", "example.com", {
    cooldowns,
    readLocal: () => assert.fail("IPNS must not use the offline CID reader"),
    fetcher: async (url, options) => {
      calls.push(url);
      assert.equal(options.redirect, "error");
      assert.equal(options.referrerPolicy, "no-referrer");
      return responses.shift()();
    }
  });
  await assert.rejects(lookup(), /HTTP 429/);
  await assert.rejects(lookup(), /rate limited/);
  assert.deepEqual(calls, [url]);
  cooldowns.clear();
  await assert.rejects(lookup(), /could not be reached/);
  assert.deepEqual(calls, [url, url]);
  const reports = diagnosticReports();
  assert.deepEqual(reports.map(({ operation, code, reason, stage, httpStatus }) => [operation, code, reason, stage, httpStatus]), [
    ["resolve-ipns", "gateway-failure", "network-error", "transport", undefined],
    ["resolve-ipns", "gateway-cooldown-active", undefined, "response", undefined],
    ["resolve-ipns", "gateway-rate-limited", undefined, "response", 429]
  ]);
  for (const value of [url, "example.com", privateError]) assert.ok(!JSON.stringify(reports).includes(value));
});

test("publication retrieval prefers verified local bytes, caps the complete lookup, and honors gateway cooldowns", async () => {
  const { text } = await createFeed([await signed("Mirror fixture")]);
  const bytes = encoder.encode(text);
  const cid = await feedBlockCid(bytes);
  const calls = [];
  const cooldowns = new Map();
  const fetcher = async (url, options) => {
    const { hostname } = new URL(url);
    calls.push(hostname);
    assert.equal(options.mode, "cors");
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers.Authorization, undefined);
    if (hostname === "ipfs.io") return new Response(null, { status: 429, headers: { "Retry-After": "123" } });
    return new Response(bytes);
  };
  const readLocal = async () => bytes;
  const result = { text, source: { address: cid, kind: "ipfs" } };
  assert.deepEqual(await discoverFeed("ipfs", cid, { fetcher, readLocal, cooldowns }), result);
  assert.deepEqual(calls, []);
  clearDiagnosticReports();
  assert.deepEqual(await discoverFeed("ipfs", cid, { fetcher, cooldowns }), result);
  assert.deepEqual(await discoverFeed("ipfs", cid, { fetcher, cooldowns }), result);
  assert.deepEqual(calls, ["ipfs.io", "gateway.pinata.cloud", "gateway.pinata.cloud"]);
  assert.ok(cooldowns.get("ipfs.io") > Date.now() + 100_000);
  const reports = diagnosticReports();
  assert.ok(reports.some(({ code, httpStatus }) => code === "gateway-rate-limited" && httpStatus === 429));
  assert.ok(reports.some(({ code, severity, occurrences }) =>
    code === "gateway-fallback-succeeded" && severity === "information" && occurrences === 2));
  assert.ok(!JSON.stringify(reports).includes(cid));

  const neverReply = () => new Promise(() => {});
  await assert.rejects(discoverFeed("ipfs", cid, { fetcher: neverReply, cooldowns: new Map(), timeoutMs: 10 }), /timed out/);
  const controller = new AbortController();
  const pending = discoverFeed("ipfs", cid, { fetcher: neverReply, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /cancelled/);
  await assert.rejects(discoverFeed("ipfs", cid, { fetcher, readLocal: async () => encoder.encode("wrong") }), /bytes do not match/);
});

test("publication discovery rejects malformed manifests and bad signatures even at the matching CID", async () => {
  const original = await createFeed([await signed("Corrupt fixture")]);
  const changed = JSON.parse(original.text);
  changed.requests[0].envelope.request.title = "Changed after signing";
  changed.feedId = await identifyFeed(changed);
  for (const [text, message] of [["{broken", /valid PinHive publication/], [JSON.stringify(changed), /invalid or conflicting request signature/]]) {
    const bytes = encoder.encode(text);
    const cid = await feedBlockCid(bytes);
    await assert.rejects(discoverFeed("ipfs", cid, {
      fetcher: async () => new Response(bytes), cooldowns: new Map()
    }), message);
  }
});

test("the configured publisher requires a normalized wallet, name and exact checkpoint", async () => {
  const { text } = await createFeed([await signed("Checkpoint fixture")]);
  const checkpoint = await feedBlockCid(encoder.encode(text));
  assert.deepEqual(configuredPublisher({ checkpoint, name: cidV0, wallet: wallet.address }),
    { checkpoint, name: parseIpnsName(cidV0), wallet: wallet.address });
  assert.throws(() => configuredPublisher({ checkpoint: cidV0, name: cidV0, wallet: wallet.address }), /raw SHA-256/);
  assert.throws(() => configuredPublisher({ checkpoint, name: "http://localhost", wallet: wallet.address }), /IPNS peer key/);
});
