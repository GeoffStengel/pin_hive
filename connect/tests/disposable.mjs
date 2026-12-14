import assert from "node:assert/strict";
import { testPage } from "./session.mjs";
import { edgeSession } from "./edge-session.mjs";
import { startLab } from "./pin-lab.mjs";
import { withDisposable } from "../pinning/disposable.mjs";
import { reviewArchiveInput, reviewPreservationInput } from "../pinning/archive.mjs";
import { tiers } from "../pinning/graph.mjs";
import { coordinateObservation, pinQualification } from "../pinning/intent.mjs";

/* START: Explicit interactive qualification only. Never run by test discovery. */
const modes = new Map([
  ...tiers.map(tier => ["--review-site-" + tier.mb, "site-" + tier.mb]),
  ["--review-car-import", "car-import"], ["--review-car-cancel", "car-cancel"],
  ["--review-application-nested", "nested-export"],
  ["--review-application-export", "directory-export"],
  ["--review-application-directory", "directory"],
  ["--review-native-browser", "normal"],
  ["--review-browser-pin", "normal"], ["--review-offline-pin", "normal"], ["--review-interrupt", "interrupt"],
  ["--review-lost-ack", "lost"], ["--review-directory", "directory"],
  ["--review-directory-cancel", "directory-cancel"], ["--review-directory-stop", "directory-stop"]
]);
function localLimits(values, count) {
  assert.ok(values.length === count && values.every(item => /^[1-9]\d{0,5}$/.test(item)), "Invalid local limits");
  return values.map(Number);
}
const directoryReview = ["directory-export", "nested-export"].includes(modes.get(process.argv[2]));
if ((process.argv.length === 3 || directoryReview) && modes.has(process.argv[2])) {
  let preferences;
  if (directoryReview && process.argv.length !== 3) {
    const [archiveBytes, encodedBytes, blocks] = localLimits(process.argv.slice(3), 3);
    preferences = { archiveBytes, encodedBytes, blocks };
  }
  const mode = modes.get(process.argv[2]);
  const importing = mode === "car-import" || mode === "car-cancel" || mode.startsWith("site-");
  const partial = mode === "directory-cancel" || mode === "directory-stop";
  let lab, client;
  const { default: observer } = await import("./observer.cjs");
  const read = () => coordinateObservation(() => true, () => observer());
  const outcome = await withDisposable(async (fixture, audit) => {
    const application = process.argv[2] === "--review-application-directory" || directoryReview || importing;
    const native = application || process.argv[2] === "--review-native-browser";
    const connect = application ? (await import("./application-session.mjs")).applicationSession :
      native || process.argv[2] === "--review-browser-pin" ? edgeSession : testPage;
    if (native) lab = await startLab(true, application);
    client = await connect(fixture.nodeHash, () => observer(), lab, fixture.cid);
    const open = () => pinQualification({ fixture, directory: fixture.directory, nodeHash: fixture.nodeHash,
      binding: client.binding, version: "0.43.1" });
    const pilot = await open();
    const reading = read();
    assert.throws(() => pilot.challenge(fixture.cid, fixture.bytes), /Unsupported/);
    assert.deepEqual((await reading).order, [0, 1, 2, 3, 2, 1]);
    if (partial) lab = await startLab();
    const issued = Date.now();
    const request = await client.request(pilot.challenge(fixture.cid, fixture.bytes));
    const stop = new AbortController();
    const signal = lab ? AbortSignal.any([lab.signal, stop.signal]) : stop.signal;
    const initialCalls = fixture.usage().calls;
    const writing = pilot.execute(request, signal);
    let result;
    try {
      [result] = await Promise.all([writing, (async () => {
        await assert.rejects(read(), /unavailable/);
        assert.equal((await client.action("status")).state, "ready");
      })()]);
    } catch (error) {
      // A failed status check must not leave a detached writer during cleanup.
      stop.abort();
      await writing.catch(() => {});
      if (error.name === "TimeoutError" && fixture.usage().attemptedPayload === 0) {
        throw Error("Operation expired before staging. No payload sent.");
      }
      throw error;
    }
    await assert.rejects(pilot.execute(request, new AbortController().signal), /Unauthorized/);
    if (partial) await lab.recover();
    console.log("Coordinator:", result);
    if (mode.startsWith("site-")) console.log("Coordinator elapsed ms", Date.now() - issued);
    console.log("Kubo commands from consent through coordinator settlement:", fixture.usage().calls - initialCalls);
    const reopened = await open();
    const records = await reopened.history();
    if (records.length !== 1 || records[0].cid !== fixture.cid ||
        records[0].unresolved !== (result === "unresolved")) throw Error("Unexpected journal");
    const observation = result === "unresolved" ? await reopened.reconcile(fixture.cid) : null;
    const status = await audit();
    if (observation && observation !== (status === "recursive" ? "observed-only" : "unresolved")) throw Error("Recovery mismatch");
    if (partial || mode === "lost" || mode === "interrupt" || mode === "car-cancel") {
      if (result !== "unresolved" || !(await reopened.history())[0].unresolved) throw Error("Lost uncertainty");
      console.log("Journal remains unresolved after readback.");
    }
    const review = await reopened.verifyPin(fixture.cid);
    const success = result === "verified-disposable";
    console.log("Reopened history:", review.contributions.historical.length,
      "Encoded bytes:", review.contributions.encodedBytes, "Current presence:", review.presence);
    assert.equal(review.presence, status === "recursive" ? "verified" : "unpinned");
    assert.equal(review.contributions.historical.length, success ? 1 : 0);
    assert.equal(review.contributions.encodedBytes, success ? fixture.bytes : 0);
    assert.equal(review.contributions.pending, success ? 0 : 1);
    assert.equal(review.currentContributions.verifiedEncodedBytes, success ? fixture.bytes : null);
    if (mode === "normal" && !success) {
      assert.equal(review.unresolved, true);
      console.log("Unresolved preservation received no contribution credit.");
      throw Error("Unconfirmed write");
    }
    if (mode === "car-cancel") {
      assert.equal(review.presence, "unpinned");
      assert.equal(fixture.usage().verifiedExports, 0);
      assert.equal(fixture.usage().transfer.verified, 0);
    } else if ((mode === "directory" || application) && !success) throw Error("Unconfirmed directory write");
    if (success && (mode === "normal" || application)) {
      const restarted = await open();
      const repeated = await restarted.verifyPin(fixture.cid);
      assert.deepEqual(repeated.contributions, review.contributions);
      assert.equal(repeated.presence, "verified");
      if (directoryReview || importing) {
        assert.equal(fixture.usage().transfer.verified, 3 * fixture.bytes);
        const { verifiedExports, exports } = fixture.usage();
        assert.equal(verifiedExports, 3);
        assert.equal(exports.received, exports.reserved);
        assert.equal(exports.admitted, exports.reserved);
      }
      assert.deepEqual(repeated.currentContributions, review.currentContributions);
      if (native) {
        await client.displayReceipt(repeated);
        // Let the operator see the summary before exercising disconnect.
        await new Promise(resolve => setTimeout(resolve, 2500));
      }
      console.log("Receipt rebuild unchanged after reopening.");
    }
    console.log("Historical operations:", review.contributions.historical.length,
      "Encoded bytes:", review.contributions.encodedBytes);
    if (partial) await lab.release();
    assert.equal((await client.action("refresh")).state, "ready");
    await client.action("disconnect");
    if (native) await client.assertReceiptCleared();
    if (native) await lab.release();
    await assert.rejects(reopened.history(), /unavailable/);

    console.log("Packaged observer exclusion, release and proof replay checks passed.");
    return result;
  }, mode, () => lab.staged(mode === "directory-cancel"), preferences).finally(async () => {
    await Promise.all([lab?.close(), client?.close()]);
  });
  console.log(mode === "car-cancel" ? "Interrupted import and zero-credit recovery passed." :
    "Readback, pin verification, raw blockstore and cleanup passed.", outcome);
}
// Offline operator preflight. Only the explicit interactive modes above can
// enter a write path. Do not accept a repository, URL or local path here.
if (process.argv[2] === "--review-preservation-stdin") {
  try {
    const [root, ...values] = process.argv.slice(3);
    assert.ok(!process.stdin.isTTY && values.length === 5 && values.every(value => /^[1-9]\d{0,8}$/.test(value)));
    const [archiveBytes, encodedBytes, blocks, verificationBytes, milliseconds] = values.map(Number);
    const result = await reviewPreservationInput(root, process.stdin,
      { archiveBytes, encodedBytes, blocks, verificationBytes, milliseconds });
    console.log(JSON.stringify(result));
  } catch {
    console.error("Preservation review unavailable. Check CID, content, limits and deadline.");
    process.exitCode = 1;
  }
}
if (process.argv[2] === "--review-car-stdin") {
  try {
    const [root, ...values] = process.argv.slice(3);
    assert.ok(!process.stdin.isTTY);
    const [archiveBytes, encodedBytes, blocks, ms] = localLimits(values, 4);
    const result = await reviewArchiveInput(root, process.stdin, { archiveBytes, encodedBytes, blocks }, ms);
    console.log(JSON.stringify(result));
  } catch {
    console.error("Offline CAR review unavailable. Check CID, content, limits and deadline.");
    process.exitCode = 1;
  }
}
if (process.argv.length === 3 && process.argv[2] === "--check-limits") {
  await withDisposable(() => assert.fail("unexpected writer"), "limits");
}
if (process.argv.length === 3 && process.argv[2] === "--check-reopen-reads") {
  await withDisposable(() => assert.fail("unexpected writer"), "read-probe");
}
if (process.argv.length === 3 && process.argv[2] === "--check-import-options") {
  await withDisposable(() => assert.fail("unexpected writer"), "import-help");
}
if (process.argv.length === 3 && process.argv[2] === "--check-export") {
  await withDisposable(() => assert.fail("unexpected writer"), "export-probe");
}
// Negative preflight never opens a pin prompt or stages bytes.
if (process.argv.length === 3 && ["--check-disconnect", "--check-browser-disconnect"].includes(process.argv[2])) {
  await withDisposable(async fixture => {
    const connect = process.argv[2] === "--check-browser-disconnect" ? edgeSession : testPage;
    const client = await connect(fixture.nodeHash);
    try {
      const options = { fixture, directory: fixture.directory, version: "0.43.1",
        nodeHash: fixture.nodeHash, binding: client.binding };
      const pilot = await pinQualification(options);
      const body = await client.request(pilot.challenge(fixture.cid, fixture.bytes));
      await client.action("disconnect");
      await assert.rejects(pilot.execute(body, new AbortController().signal), /unavailable/);
      await assert.rejects(pinQualification(options), /Unauthenticated/);
      assert.equal(fixture.usage().attemptedPayload, 0);
      console.log("Disconnected page denied before approval or staging.");
    } finally { await client.close(); }
  });
}
/* END: Explicit interactive qualification only */
