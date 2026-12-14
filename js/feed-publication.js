import { copyText, showMessage } from "./dashboard.js";
import { feedBlockCid, inspectFeedBlock } from "./gateway.js";
import { notify } from "./notifications.js";
import { dismissibleDialog } from "./workspaces.js";
import { reportDiagnostic } from "./logger.js";

const resultMessages = {
  "node-changed": "The connected IPFS node changed. Review the publication again before publishing.",
  "kubo-unavailable": "IPFS Desktop is unavailable. Check its connection and try again.",
  "verification-unavailable": "PinHive could not check whether this publication is already retained. Check IPFS Desktop and try again.",
  "publication-failed": "IPFS Desktop rejected the publication. Check the local node and try again.",
  "publication-timeout": "Publication timed out and its result is unknown. Retry the same snapshot to verify it.",
  "publication-unverified": "Publication could not be verified on the selected node. Retry the same snapshot to check it."
};

/* START: Read-only snapshot verification */
// An asynchronous check belongs to one saved snapshot and its evidence.
// Even an identical CID on another node must not inherit an earlier result.
function bindSnapshot(report) {
  const text = report.text, feedId = report.feed.feedId;
  const publication = report.publication;
  const { cid, nodeId, observedAt } = publication ?? {};
  return function checkSnapshot() {
    if (report.text !== text || report.feed.feedId !== feedId || report.publication !== publication ||
        publication?.cid !== cid || publication?.nodeId !== nodeId || publication?.observedAt !== observedAt) {
      throw new Error("The saved copy does not match its publication identity. Review it again.");
    }
    return text;
  };
}

export async function inspectPublicationSnapshot(report) {
  const current = bindSnapshot(report);
  const { feedId, ...snapshot } = await inspectFeedBlock(current());
  current();
  if (feedId !== report.feed.feedId || (report.publication && report.publication.cid !== snapshot.cid)) {
    throw new Error("The saved copy does not match its publication identity.");
  }
  return Object.freeze(snapshot);
}

export async function verifySavedPublication(report, readOffline) {
  const current = bindSnapshot(report);
  const { cid, signed, bytes: expectedSize } = await inspectPublicationSnapshot(report);
  current();
  if (!readOffline) return { local: "unchecked", signed };
  let bytes;
  try {
    bytes = await readOffline(cid);
  } catch (error) {
    current();
    return { local: error?.status === 404 ? "missing" : "unavailable", signed };
  }
  current();
  if (!(bytes instanceof Uint8Array)) return { local: "unavailable", signed };
  if (bytes.byteLength !== expectedSize) return { local: "mismatch", signed };
  const observed = await feedBlockCid(bytes);
  current();
  const local = observed === cid ? "verified" : "mismatch";
  return { local, signed };
}
/* END: Read-only snapshot verification */

/* START: Explicit review and verified publication feedback */
export function initializeFeedPublication(companion, onPublished, onPhase) {
  if (companion.publicOnly) return { pending: () => false, resumeReview() {} };
  const dialog = document.getElementById("feed-publication-dialog");
  const workspace = document.getElementById("my-publications");
  const open = dismissibleDialog(dialog);
  const summary = document.getElementById("feed-publication-records");
  const cidDisplay = document.getElementById("feed-publication-cid");
  const heading = document.getElementById("feed-publication-heading");
  const step = document.getElementById("feed-publication-review-step");
  const confirm = document.getElementById("confirm-feed-publication");
  const localReview = document.documentElement.dataset.localPinInterface === "native";
  let active;
  let visibleReview;

  const copyCid = document.getElementById("copy-feed-publication-cid");
  copyCid.addEventListener("click", () => {
    if (dialog.open && active?.prepared) void copyText(active.prepared.cid, "Publication CID", copyCid);
  });

  function finish(operation) {
    if (active !== operation) return;
    if (!localReview && operation.prepared) companion.discardFeed?.(operation.prepared);
    active = null;
    operation.trigger.disabled = false;
  }

  function cancelReview(operation = active) {
    if (!operation || active !== operation || operation.approved) return;
    const { status, trigger } = operation;
    showMessage(status, localReview ? "Snapshot checked locally. No publication was sent." :
      "Publication review cancelled. Your preview is still available.");
    finish(active);
    onPhase("review");
    if (trigger.isConnected && !trigger.closest("[hidden]")) trigger.focus();
  }
  function presentReview() {
    if (!active?.prepared || active.approved || workspace.closest("[hidden]") || dialog.open) return;
    visibleReview = active;
    if (localReview) {
      heading.textContent = "Review publication";
      step.textContent = "Local check only. Publishing to IPFS is unavailable in Connect.";
      confirm.hidden = true;
      confirm.disabled = true;
      dialog.querySelector("#feed-publication-form button[value=cancel]").textContent = "Done";
      open(active.trigger.isConnected ? active.trigger : document.activeElement);
      return;
    }
    const republish = Boolean(active.report.publication);
    heading.textContent = republish ? "Republish this exact snapshot to IPFS?" : "Publish these Pin Requests to IPFS?";
    step.textContent = republish ? "Review the saved publication" : "Step 4 of 5 · Confirm and publish to IPFS";
    confirm.textContent = republish ? "Confirm republishing" : "Confirm publication";
    open(active.trigger.isConnected ? active.trigger : document.activeElement);
  }
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const closed = visibleReview;
    visibleReview = null;
    if (closed) cancelReview(closed);
  });

  confirm.addEventListener("click", async () => {
    const operation = active;
    if (localReview || !dialog.open || !operation?.prepared || operation.approved) return;
    operation.approved = true;
    dialog.close();
    onPhase("publish");
    const { report, prepared, status, guard } = operation;
    showMessage(status, "Publishing and verifying the Pin Request Feed on your IPFS node…");
    const stop = notify("Publishing and verifying the Pin Request Feed…", { pending: true, key: "feed-publication", announce: false });
    async function publish() {
      await guard?.validate();
      operation.checkSnapshot();
      const result = await companion.publishFeed(prepared);
      operation.checkSnapshot();
      if (!["published", "already-published"].includes(result?.state)) {
        const state = result?.state;
        const message = typeof state === "string" && Object.hasOwn(resultMessages, state) ? resultMessages[state] : null;
        if (!message) {
          reportDiagnostic({ component: "feed-publication", operation: "publish-feed", stage: "verified-result",
            code: "unexpected-response", expected: "valid-response", observed: "malformed" });
          throw new Error("Publication result is unknown. Retry the same snapshot to check it.");
        }
        if (result.state === "publication-unverified" && result.diagnostic?.observed === "node-changed") {
          throw new Error("The IPFS node changed during verification. Retry the same snapshot on the original node to check publication.");
        }
        throw new Error(message);
      }
      if (result.cid !== prepared.cid || result.nodeId !== prepared.nodeId) {
        reportDiagnostic({ component: "feed-publication", operation: "publish-feed", stage: "verified-result",
          code: "published-evidence-mismatch", expected: result.cid !== prepared.cid ? "prepared-cid" : "same-node",
          observed: result.cid !== prepared.cid ? "cid-changed" : "node-changed" });
        throw new Error("PinHive could not verify publication because the reported CID or IPFS node changed.");
      }
      const message = result.state === "already-published" ?
        "This snapshot was already retained and verified on your IPFS node." : "Published to IPFS and verified on your local node.";
      let saveNote = "";
      try {
        await onPublished(report, { cid: result.cid, nodeId: result.nodeId, observedAt: Date.now() });
      } catch (error) {
        reportDiagnostic({ severity: "warning", component: "feed-publication", operation: "publish-feed",
          stage: "save-result", code: "storage-failed" });
        saveNote = ` ${error.message} Copy the CID or export the exact JSON to keep a record.`;
      }
      showMessage(status, message + saveNote);
      onPhase("result");
      notify(message, { type: "success", duration: 5000, key: "feed-published" });
    }
    try {
      if (guard?.publisher && navigator.locks) await navigator.locks.request(`pinhive-publication:${guard.publisher}`, publish);
      else await publish();
    } catch (error) {
      showMessage(status, error.message, true);
      onPhase("review");
      notify(error.message, { type: "error", key: "feed-published", announce: false });
    } finally {
      stop();
      finish(operation);
    }
  });

  return {
    pending: () => Boolean(active),
    resumeReview: presentReview,
    async review(report, trigger, status, guard) {
      if (active) {
        showMessage(status, "Finish the current publication before starting another.", true);
        return;
      }
      const operation = { report, trigger, status, guard, approved: false, checkSnapshot: bindSnapshot(report) };
      active = operation;
      onPhase("publish");
      trigger.disabled = true;
      showMessage(status, localReview ? "Checking the snapshot and signatures…" : "Checking the snapshot and connected IPFS node…");
      try {
        await guard?.validate();
        if (active !== operation) return;
        operation.checkSnapshot();
        if (localReview) {
          const checked = await inspectPublicationSnapshot(report);
          await guard?.validate();
          if (active !== operation) return;
          operation.checkSnapshot();
          operation.prepared = checked;
          summary.textContent = [checked.count + (checked.count === 1 ? " signed request" : " signed requests"),
            checked.expired + " expired", checked.signed ? "Publisher signature verified" : "No publisher signature",
            checked.bytes + " bytes"].join(" · ");
          cidDisplay.textContent = checked.cid;
          showMessage(status, "");
          presentReview();
          return;
        }
        const { cid } = await inspectPublicationSnapshot(report);
        if (active !== operation) return;
        const prepared = await companion.prepareFeed(operation.checkSnapshot());
        if (active !== operation) {
          companion.discardFeed?.(prepared);
          return;
        }
        operation.prepared = prepared;
        operation.checkSnapshot();
        if (prepared.cid !== cid) {
          reportDiagnostic({ component: "feed-publication", operation: "prepare-feed", stage: "prepared-feed",
            code: "prepared-cid-mismatch", reason: "cid-mismatch", expected: "prepared-cid", observed: "cid-changed" });
          throw new Error("The local connection service calculated a different Publication CID. Review it again.");
        }
        summary.textContent = `${report.entries.length} signed ${report.entries.length === 1 ? "request" : "requests"}`;
        cidDisplay.textContent = cid;
        showMessage(status, "");
        presentReview();
      } catch (error) {
        if (active !== operation) return;
        showMessage(status, error.message, true);
        finish(operation);
        onPhase("review");
      }
    }
  };
}
/* END: Explicit review and verified publication feedback */
