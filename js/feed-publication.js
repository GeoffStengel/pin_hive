import { showMessage } from "./dashboard.js";
import { feedBlockCid } from "./gateway.js";
import { notify } from "./notifications.js";
import { dismissibleDialog } from "./workspaces.js";

const encoder = new TextEncoder();
const resultMessages = {
  "node-changed": "The connected IPFS node changed. Review the feed again before publishing.",
  "kubo-unavailable": "IPFS Desktop is unavailable. Check its connection and try again.",
  "verification-unavailable": "PinHive could not check whether this feed is already retained. Check IPFS Desktop and try again.",
  "publication-failed": "IPFS Desktop rejected the publication. Check the local node and try again.",
  "publication-timeout": "Publication timed out and its result is unknown. Retry the same snapshot to verify it.",
  "publication-unverified": "Publication could not be verified on the selected node. Retry the same snapshot to check it."
};

/* START: Explicit review and verified publication feedback */
export function initializeFeedPublication(companion, onPublished) {
  const dialog = document.getElementById("feed-publication-dialog");
  const open = dismissibleDialog(dialog);
  const summary = document.getElementById("feed-publication-records");
  const cidDisplay = document.getElementById("feed-publication-cid");
  let active;
  let visibleReview;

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
    if (trigger.isConnected && !trigger.closest("[hidden]")) trigger.focus();
  }
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const closed = visibleReview;
    visibleReview = null;
    if (closed) cancelReview(closed);
  });

  document.getElementById("confirm-feed-publication").addEventListener("click", async () => {
    const operation = active;
    if (!dialog.open || !operation?.prepared || operation.approved) return;
    operation.approved = true;
    dialog.close();
    const { report, prepared, status, guard } = operation;
    showMessage(status, "Publishing and verifying the Pin Request Feed on your IPFS node…");
    const stop = notify("Publishing and verifying the Pin Request Feed…", { pending: true, key: "feed-publication", announce: false });
    async function publish() {
      await guard?.validate();
      const result = await companion.publishFeed(prepared);
      if (!["published", "already-published"].includes(result?.state)) {
        throw new Error(resultMessages[result?.state] ?? "PinHive could not verify publication.");
      }
      if (result.cid !== prepared.cid || result.nodeId !== prepared.nodeId) {
        throw new Error("PinHive could not verify publication because the reported CID or IPFS node changed.");
      }
      const message = result.state === "already-published" ?
        "This snapshot was already retained and verified on your IPFS node." : "Published to IPFS and verified on your local node.";
      let saveNote = "";
      try {
        await onPublished(report, { cid: result.cid, nodeId: result.nodeId, observedAt: Date.now() });
      } catch (error) {
        saveNote = ` ${error.message} Copy the CID or export the exact JSON to keep a record.`;
      }
      showMessage(status, message + saveNote);
      notify(message, { type: "success", key: "feed-published", announce: false });
    }
    try {
      if (guard?.publisher && navigator.locks) await navigator.locks.request(`pinhive-publication:${guard.publisher}`, publish);
      else await publish();
    } catch (error) {
      showMessage(status, error.message, true);
      notify(error.message, { type: "error", key: "feed-published", announce: false });
    } finally {
      stop();
      finish(operation);
    }
  });

  return {
    pending: () => Boolean(active),
    leaveWorkspace() {
      if (!active || active.approved) return;
      if (dialog.open) dialog.close();
      cancelReview();
    },
    async review(report, trigger, status, guard) {
      if (active) {
        showMessage(status, "Finish the current publication before starting another.", true);
        return;
      }
      const operation = { report, trigger, status, guard, approved: false };
      active = operation;
      trigger.disabled = true;
      showMessage(status, "Checking the snapshot and connected IPFS node…");
      try {
        await guard?.validate();
        if (active !== operation) return;
        const cid = await feedBlockCid(encoder.encode(report.text));
        if (active !== operation) return;
        const prepared = await companion.prepareFeed(report.text);
        if (active !== operation) return;
        if (prepared.cid !== cid) throw new Error("The local connection service calculated a different CID. Review the feed again.");
        operation.prepared = prepared;
        summary.textContent = `${report.entries.length} signed ${report.entries.length === 1 ? "request" : "requests"}`;
        cidDisplay.textContent = cid;
        showMessage(status, "");
        visibleReview = operation;
        open(trigger);
      } catch (error) {
        if (active !== operation) return;
        showMessage(status, error.message, true);
        finish(operation);
      }
    }
  };
}
/* END: Explicit review and verified publication feedback */
