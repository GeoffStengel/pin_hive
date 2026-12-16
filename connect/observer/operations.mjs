import { createHash, randomBytes } from "node:crypto";
import { createPreservationSession } from "../pinning/operation-review.mjs";
import { integratedOrigin } from "../website/bridge.mjs";
import { reviewRoot } from "../pinning/car.mjs";
import { check, verifyNode } from "./status.mjs";
import { openLocalSite } from "../website/site.mjs";
import { reader } from "./read.mjs";
import { websiteController, runWebsiteWorker } from "../website/controller.mjs";
import { desktopOperations } from "./desktop-operations.mjs";
import { openResourceReview } from "./review.mjs";
import { protectedJournal } from "../pinning/records.mjs";

// Construction is private to a trusted owner. Only reopen already protected
// stores. Never bootstrap a missing history or create an RPC credential.
export async function openOperationalHost({ desktop, storage, expectedNode, preferences, signal,
    ethereum, currentWallet, publication }) {
  signal.throwIfAborted();
  check(Buffer.isBuffer(expectedNode) && expectedNode.length === 32, "No owner");
  const node = Buffer.from(expectedNode);
  const { authorize, epoch, makeReader, capacity } = desktop;
  const client = { authorize, epoch, makeReader };
  const { writer, ...exports } = desktop.ownerTransport ?
    desktop.ownerTransport(repositoryAdmission(client, node, capacity, true)) :
    !desktop.authorizeCache && !desktop.authorizeRetrieval && !desktop.authorizePin ?
    {} : desktopOperations({ ...desktop,
      capacity: desktop.authorizeRetrieval && repositoryAdmission(client, node, capacity) });
  const { source, trafficReader } = desktopSource({ ...exports, ...client });
  const journal = storage?.journal && protectedJournal(node.toString("hex"), storage.journal);
  check(!writer || journal?.retained, "Missing retained evidence");
  // A stored preference cannot initiate a read. Open only under monitor consent.
  let profile;
  const resources = storage?.settings?.enabled && storage.profile && {
    async sampleTraffic(reader, active) {
      active.throwIfAborted();
      profile ??= await openResourceReview({ expectedNode: node, preferences, settings: storage.settings,
        signal, storage: storage.profile, create: true });
      return profile.sampleTraffic(reader, active);
    },
    diagnostics(range) { return profile.diagnostics(range); }
  };
  signal.throwIfAborted();
  return Object.freeze({ source, expectedNode: node, preferences, signal, trafficReader,
    journal, writer, resources, ethereum, currentWallet, publication, ownerPolicy: desktop.ownerPolicy });
}

// Independently check the Kubo target AND require a positive owner decision
// for free disk, cumulative use and contribution limits. Never substitute
// website estimates or the repository target for physical capacity.
export function repositoryAdmission({ authorize, epoch, makeReader = reader }, expectedNode, capacity, ownerAccounting = false) {
  check(typeof capacity === "function", "No capacity policy");
  return async (request, signal) => {
    signal.throwIfAborted();
    const held = epoch(), client = makeReader(authorize);
    const read = name => client.read(name, signal, { requireScoped: true });
    const identify = async () => {
      check((await read("version")).Version === "0.43.1", "Unexpected version");
      verifyNode(await read("identity"), expectedNode);
      check(held > 0 && epoch() === held, "Desktop changed");
    };
    await identify();
    const { RepoSize, StorageMax } = await read("repository");
    await identify();
    check([RepoSize, StorageMax, request.bytes].every(n => Number.isSafeInteger(n) && n >= 0) &&
      request.bytes > 0 && (ownerAccounting || request.bytes <= StorageMax - RepoSize), "No repository headroom");
    signal.throwIfAborted();
    const allowed = await capacity(Object.freeze({ ...request, RepoSize, StorageMax }), signal);
    signal.throwIfAborted();
    return allowed === true && held === epoch();
  };
}

// The expected digest must come from a separately approved, pinned plan.
// Copy the bytes before opening stores so the caller cannot swap a script.
export function verifiedAssets(entries, expected) {
  check(entries instanceof Map && entries.size === 49 && entries.has("/") &&
    entries.has("/connect-status.js") && entries.has("/js/connect-actions.js"), "Missing local assets");
  const copy = new Map(), manifest = [];
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  let size = 0;
  for (const [route, [mime, value]] of entries) {
    check(Buffer.isBuffer(value) && (size += value.length) <= 2000000, "Invalid asset");
    const bytes = Buffer.from(value);
    copy.set(route, [mime, bytes]);
    manifest.push({ route, mime, bytes: bytes.length, sha256: digest(bytes) });
  }
  check(digest(JSON.stringify(manifest)) === expected, "Unapproved local assets");
  return copy;
}

// This entry accepts only host-provisioned capabilities and verified assets.
// It has no CLI or environment switch in the read-only Windows package.
export async function startOperationalApplication({ version, entries, assetDigest, ...trusted }) {
  const approved = verifiedAssets(entries, assetDigest);
  const host = await openOperationalHost(trusted);
  return startOperationalWorker({ version, openSite: () =>
    openLocalSite(approved, Number(new URL(integratedOrigin).port), true) }, host);
}

export function startOperationalWorker(io, host) {
  host.signal?.throwIfAborted();
  const worker = runWebsiteWorker({ ...io, createController(control) {
    check(control.integrated, "Static site required");
    return integratedController({ ...control, intercept: io.intercept, now: io.now, wall: io.wall }, host);
  } });
  host.signal?.addEventListener("abort", () => worker.stop(), { once: true });
  return worker;
}

// The operational package selects this controller only after native binding.
export function integratedController({ version, send, stop, intercept, now, wall }, options) {
  // Route approvals through the existing sequenced, inherited control pipe.
  // Only the WinForms owner can send a decision. Never accept a page callback.
  let pending;
  const confirm = (prompt, signal) => new Promise(resolve => {
    signal.throwIfAborted();
    check(!pending, "Decision pending");
    const finish = allowed => {
      signal.removeEventListener("abort", cancel);
      pending = undefined;
      resolve(allowed && !signal.aborted ? prompt : null);
    };
    const cancel = () => finish(false);
    pending = { id: prompt.id, finish };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      send("operation-review", prompt.id, prompt.operation, prompt.nodeHash, prompt.cid ?? "-",
        prompt.account ?? prompt.publisher ?? "-", prompt.fingerprint ?? "-", prompt.retrieval ?? "cache",
        String(prompt.bytes ?? prompt.limits?.archiveBytes ?? 0), String(prompt.blocks ?? 0));
    } catch { cancel(); }
  });
  const controller = websiteController({ version, integrated: true, send, stop, intercept, now, wall,
    operations: operationHost({ ...options, confirm, release: () => send("release", randomBytes(16).toString("hex")) }) });
  return Object.freeze({ ...controller, async dispatch(command) {
    const match = /^decision (yes|no) ([0-9a-f]{64})$/.exec(command);
    if (!match) return controller.dispatch(command);
    // A cancellation can overtake a dialog already displayed on Windows.
    if (pending?.id === match[2]) pending.finish(match[1] === "yes");
  } });
}

// The private host selects the held Desktop process and separately scoped
// exports. The public worker never receives an RPC secret, profile or URL.
export function desktopSource({ epoch, authorize, localExport, retrieveExport, makeReader = reader }) {
  check(typeof authorize === "function" && typeof epoch === "function", "Missing Desktop binding");
  const trafficReader = () => makeReader(authorize);
  const read = (client, name, signal) => client.read(name, signal, { requireScoped: true });
  const pins = async (name, signal) => Buffer.from(JSON.stringify(await read(trafficReader(), name, signal)));
  const source = {
    epoch,
    async identity(signal) {
      const client = trafficReader();
      const { Version: version } = await read(client, "version", signal);
      const { ID } = await read(client, "identity", signal);
      return { ID, version };
    },
    recursivePins: signal => pins("roots", signal),
    directPins: signal => pins("direct", signal)
  };
  // A cache miss cannot silently invoke network retrieval.
  if (localExport) source.openLocalExport = localExport;
  if (retrieveExport && retrieveExport !== localExport) source.openExport = retrieveExport;
  return Object.freeze({ source: Object.freeze(source), trafficReader });
}

const exact = (command, ...keys) => check(command && Object.getPrototypeOf(command) === Object.prototype &&
  Object.keys(command).length === keys.length + 1 && Object.hasOwn(command, "action") &&
  keys.every(key => Object.hasOwn(command, key)), "Invalid operation");

export function operationHost(options) {
  const { expectedNode, source, ethereum, publication, journal, resources, writer, trafficReader } = options;
  const nodeHash = expectedNode.toString("hex");
  const capabilities = [];
  const cache = typeof source.openLocalExport === "function";
  const retrieve = cache && typeof source.openExport === "function" && source.openLocalExport !== source.openExport;
  const ownership = !!ethereum?.endpoint && typeof ethereum.fetcher === "function";
  const retained = journal?.retained === true && journal.nodeHash === nodeHash && journal.version === "0.43.1";
  const writable = retained && retrieve && typeof journal.reserve === "function" &&
    ["commit", "checkCapacity", "drained"].every(method => typeof writer?.[method] === "function");
  // Restricted owners explicitly opt into the evidence-bound readback path.
  const inspection = cache && (!options.ownerPolicy || retained && options.ownerPolicy.readback === true);
  const viewer = ownership && cache && (!options.ownerPolicy || retained && options.ownerPolicy.viewer === true);
  if (viewer) capabilities.push("cache");
  if (viewer && retrieve) capabilities.push("viewer");
  if (ownership && inspection && retained) capabilities.push("verify");
  if (ownership && writable) capabilities.push("personal");
  if (writable) capabilities.push("contribute");
  if (retained && inspection) capabilities.push("check-contribution");
  if (publication?.publisher && inspection) capabilities.push("publication");
  if (ownership && trafficReader) capabilities.push("traffic");
  if (ownership && trafficReader && resources?.sampleTraffic && resources?.diagnostics) capabilities.push("monitor");
  check(capabilities.length && typeof options.confirm === "function", "No operation scope");
  Object.freeze(capabilities);

  function bind(binding) {
    check(binding.current() && binding.nodeHash === nodeHash && binding.version === "0.43.1", "Wrong binding");
    const lease = Object.freeze({ origin: integratedOrigin, nodeHash, expiresAt: binding.expiresAt,
      signal: binding.signal, epoch: source.epoch() });
    let monitor, busy, selection;
    const host = createPreservationSession({ ...options, currentLease: () => binding.current() ? lease : null,
      currentWallet: () => {
        if (!selection) return;
        const { wallet, external, originalSignal } = selection;
        if (options.currentWallet && (options.currentWallet() !== external ||
            external.address !== wallet.address || external.signal !== originalSignal)) return;
        return wallet;
      } });
    function pause() {
      const old = monitor;
      monitor = undefined;
      if (old) {
        options.release?.();
        clearTimeout(old.timer);
        old.scope.signal.removeEventListener("abort", pause);
        old.controller.abort();
      }
    }
    function discardChallenge() {
      const old = selection;
      selection = null;
      old?.controller.abort();
      if (old?.message && options.ownerPolicy) options.release?.();
    }
    function reset() {
      const activeMonitor = !!monitor;
      pause();
      busy?.abort();
      if (!busy && !activeMonitor) discardChallenge();
      else {
        selection?.controller.abort();
        selection = null;
      }
    }
    binding.signal.addEventListener("abort", reset, { once: true });
    async function sample(entry) {
      const { controller, scope } = entry;
      check(monitor === entry && binding.current(), "Expired monitoring");
      const view = await scope.sample(controller.signal);
      controller.signal.throwIfAborted();
      check(monitor === entry && binding.current(), "Expired monitoring");
      entry.view = Object.freeze({ sampledAt: view.sampledAt, state: view.state,
        combined: view.combined, billingBytes: view.billingBytes, threshold: view.threshold });
      entry.timer = setTimeout(() => {
        if (monitor === entry) void sample(entry).catch(() => { if (monitor === entry) pause(); });
      }, scope.intervalMs);
      entry.timer.unref();
      return entry.view;
    }
    async function perform(command, signal) {
      const { action } = command;
      if (action === "challenge") {
        exact(command, "address");
        check(ownership && !monitor, "No ownership scope");
        selection?.controller.abort();
        const controller = new AbortController();
        const external = options.currentWallet?.();
        if (options.currentWallet) check(external?.address === command.address &&
          external.signal instanceof AbortSignal && !external.signal.aborted, "Wallet changed");
        const lifetime = external ? AbortSignal.any([controller.signal, external.signal]) : controller.signal;
        selection = { controller, external, originalSignal: external?.signal,
          wallet: Object.freeze({ address: command.address, signal: lifetime }) };
        const message = host.issueChallenge(await options.ownerPolicy?.challenge(signal));
        selection.message = message;
        return { message };
      }
      if (action === "monitor") {
        exact(command, "signature");
        host.acceptOwnership(command.signature);
        const scope = await host.startMonitoring(signal);
        signal.throwIfAborted();
        const entry = monitor = { scope, controller: new AbortController() };
        scope.signal.addEventListener("abort", pause, { once: true });
        const cancel = () => { if (monitor === entry) pause(); };
        signal.addEventListener("abort", cancel, { once: true });
        try { return await sample(entry); }
        catch (error) { cancel(); throw error; }
        finally { signal.removeEventListener("abort", cancel); }
      }
      if (action === "traffic") {
        exact(command, "signature");
        host.acceptOwnership(command.signature);
        const { at, incoming, outgoing } = await host.sampleTraffic(signal);
        return { at, incoming, outgoing };
      }
      if (action === "publication") {
        exact(command, "text", "cid", "feedId");
        if (options.ownerPolicy) await options.ownerPolicy.publication(command.text, signal);
        const result = await host.readPublication(command, signal);
        check(result.status === "verified-content" && result.preservation === "verified-recursive", "Unverified publication");
        return { status: "verified-publication", cid: command.cid, sequence: result.sequence };
      }
      const voluntary = action === "contribute" || action === "check-contribution";
      exact(command, "root", voluntary ? "volunteerRequest" : "signature");
      const root = reviewRoot(command.root);
      if (!voluntary) host.acceptOwnership(command.signature);
      if (options.ownerPolicy && ["personal", "contribute", "viewer", "cache", "verify", "check-contribution"].includes(action)) {
        await options.ownerPolicy.bind(voluntary ? command.volunteerRequest :
          JSON.stringify({ message: selection.message, signature: command.signature }), signal);
      }
      if (action === "check-contribution") {
        const result = await host.checkContribution({ root, retrieval: "cache",
          volunteerRequest: command.volunteerRequest }, signal);
        check(result.status === "verified-content" && result.preservation === "verified-recursive", "Check failed");
        return { status: result.reconciled ? "reconciled" : result.reconciliationRequired ? "observed-only" : "verified-recursive",
          contributionCredit: false };
      }
      if (action === "viewer" || action === "cache") {
        const result = action === "cache" ? await host.viewCache({ root, retrieval: "cache" }, signal) :
          await host.reviewViewerRetrieval({ root, retrieval: "retrieve" }, signal);
        try { return { cid: root, car: result.bytes.toString("base64") }; }
        finally { result.bytes.fill(0); }
      }
      if (action === "verify") {
        const result = await host.verifyRecord({ root, retrieval: "cache" }, signal);
        check(result.status === "verified-content" && result.preservation === "verified-recursive", "Verification failed");
        return { status: result.reconciled ? "reconciled" : result.reconciliationRequired ? "observed-only" : "verified-recursive",
          encodedBytes: result.verifiedBytes, contributionCredit: false };
      }
      check(voluntary || action === "personal", "Unavailable");
      const result = await host.preserve({ root, retrieval: "retrieve",
        volunteerRequest: voluntary ? command.volunteerRequest : undefined }, signal);
      return { status: result.reason === "journal-full" ? "allowance-full" : result.status,
        reconciliationRequired: result.reconciliationRequired === true ||
        result.reason === "reconciliation-required", contributionCredit: false };
    }
    async function run(command, signal) {
      signal.throwIfAborted();
      const action = command?.action;
      if (action === "stop" || action === "reset") {
        exact(command);
        reset();
        return { status: "stopped" };
      }
      check(binding.current(), "Inactive lease");
      if (action === "usage") {
        exact(command);
        check(monitor?.view && !monitor.scope.signal.aborted, "No sample");
        monitor.scope.checkCurrent();
        return monitor.view;
      }
      check(!busy && !monitor && (action === "challenge" || capabilities.includes(action)), "Unavailable");
      // A declined wallet prompt may leave an unused owner nonce. It must
      // never accompany a public readback, voluntary action or new challenge.
      if (["challenge", "publication", "contribute", "check-contribution"].includes(action)) discardChallenge();
      const task = busy = new AbortController();
      let keepChallenge = false;
      const active = AbortSignal.any([signal, binding.signal, task.signal]);
      try {
        const result = await perform(command, active);
        active.throwIfAborted();
        check(binding.current(), "Expired lease");
        keepChallenge = action === "challenge";
        return result;
      } finally {
        if (busy === task) busy = null;
        if (!keepChallenge && !monitor) {
          options.release?.();
          selection?.controller.abort();
          selection = null;
        }
      }
    }
    return Object.freeze({ capabilities, run });
  }
  return Object.freeze({ nodeHash, capabilities, bind });
}
