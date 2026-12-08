import { copyText, showMessage } from "./dashboard.js";
import { feedBlockCid } from "./gateway.js";
import { parseFeedJson } from "./feeds.js";
import { notify } from "./notifications.js";
import { dismissibleDialog } from "./workspaces.js";
import { reportDiagnostic } from "./logger.js";

const encoder = new TextEncoder();
const resultMessages = {
  "node-changed": "The connected IPFS node changed. Review the publication again before publishing.",
  "kubo-unavailable": "IPFS Desktop is unavailable. Check its connection and try again.",
  "verification-unavailable": "PinHive could not check whether this publication is already retained. Check IPFS Desktop and try again.",
  "publication-failed": "IPFS Desktop rejected the publication. Check the local node and try again.",
  "publication-timeout": "Publication timed out and its result is unknown. Retry the same snapshot to verify it.",
  "publication-unverified": "Publication could not be verified on the selected node. Retry the same snapshot to check it."
};

/* START: Read-only snapshot verification */
export async function verifySavedPublication(report, readOffline) {
  const parsed = await parseFeedJson(report.text);
  if (parsed.entries.some(({ status }) => status !== "verified" && status !== "expired")) {
    throw new Error("The saved copy contains invalid or conflicting signed requests.");
  }
  const cid = await feedBlockCid(encoder.encode(report.text));
  if (parsed.feed.feedId !== report.feed.feedId || (report.publication && report.publication.cid !== cid)) {
    throw new Error("The saved copy does not match its publication identity.");
  }
  if (!readOffline) return { local: "unchecked", signed: Boolean(parsed.publisherAddress) };
  let bytes;
  try {
    bytes = await readOffline(cid);
  } catch (error) {
    return { local: error.status === 404 ? "missing" : "unavailable", signed: Boolean(parsed.publisherAddress) };
  }
  const local = !bytes ? "unavailable" : (await feedBlockCid(bytes)) === cid ? "verified" : "mismatch";
  return { local, signed: Boolean(parsed.publisherAddress) };
}
/* END: Read-only snapshot verification */

/* START: Explicit review and verified publication feedback */
export function initializeFeedPublication(companion, onPublished, onPhase) {
  const dialog = document.getElementById("feed-publication-dialog");
  const workspace = document.getElementById("my-publications");
  const open = dismissibleDialog(dialog);
  const summary = document.getElementById("feed-publication-records");
  const cidDisplay = document.getElementById("feed-publication-cid");
  const heading = document.getElementById("feed-publication-heading");
  const step = document.getElementById("feed-publication-review-step");
  const confirm = document.getElementById("confirm-feed-publication");
  let active;
  let visibleReview;

  const copyCid = document.getElementById("copy-feed-publication-cid");
  copyCid.addEventListener("click", () => {
    if (dialog.open && active?.prepared) void copyText(active.prepared.cid, "Publication CID", copyCid);
  });

  function finish(operation) {
    if (active !== operation) return;
    active = null;
    operation.trigger.disabled = false;
  }

  function cancelReview(operation = active) {
    if (!operation || active !== operation || operation.approved) return;
    const { status, trigger } = operation;
    showMessage(status, "Publication review cancelled. Your preview is still available.");
    finish(active);
    onPhase("review");
    if (trigger.isConnected && !trigger.closest("[hidden]")) trigger.focus();
  }
  function presentReview() {
    if (!active?.prepared || active.approved || workspace.closest("[hidden]") || dialog.open) return;
    visibleReview = active;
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
    if (!dialog.open || !operation?.prepared || operation.approved) return;
    operation.approved = true;
    dialog.close();
    onPhase("publish");
    const { report, prepared, status, guard } = operation;
    showMessage(status, "Publishing and verifying the Pin Request Feed on your IPFS node…");
    const stop = notify("Publishing and verifying the Pin Request Feed…", { pending: true, key: "feed-publication", announce: false });
    async function publish() {
      await guard?.validate();
      const result = await companion.publishFeed(prepared);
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
      const operation = { report, trigger, status, guard, approved: false };
      active = operation;
      onPhase("publish");
      trigger.disabled = true;
      showMessage(status, "Checking the snapshot and connected IPFS node…");
      try {
        await guard?.validate();
        if (active !== operation) return;
        const cid = await feedBlockCid(encoder.encode(report.text));
        if (active !== operation) return;
        const prepared = await companion.prepareFeed(report.text);
        if (active !== operation) return;
        if (prepared.cid !== cid) {
          reportDiagnostic({ component: "feed-publication", operation: "prepare-feed", stage: "prepared-feed",
            code: "prepared-cid-mismatch", reason: "cid-mismatch", expected: "prepared-cid", observed: "cid-changed" });
          throw new Error("The local connection service calculated a different Publication CID. Review it again.");
        }
        operation.prepared = prepared;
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
