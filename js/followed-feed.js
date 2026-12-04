import { normalizePublisherAddress, parseFeedJson, SIGNED_FEED_VERSION } from "./feeds.js";
import { discoverFeed, feedBlockCid, parseIpnsName, parseRawFeedCid, PUBLICATION_DEADLINE_MS } from "./gateway.js";
import { reportDiagnostic } from "./logger.js";

const encoder = new TextEncoder();
const maximumAdvance = 4;

/* START: Publisher identity and snapshot continuity */
export function configuredPublisher({ name, wallet, checkpoint }) {
  return { name: parseIpnsName(name), wallet: normalizePublisherAddress(wallet), checkpoint: parseRawFeedCid(checkpoint) };
}

function publisherFailure(message, code = "publisher-continuity-failed") {
  reportDiagnostic({ component: "discovery", operation: "retrieve-publication", stage: "response", code });
  return Object.assign(new Error(message), { code });
}

export async function verifyPublisherSnapshot(text, expectedPublisher) {
  const report = await parseFeedJson(text);
  if (report.feed.formatVersion !== SIGNED_FEED_VERSION || report.publisherAddress !== expectedPublisher) {
    throw publisherFailure("This snapshot was not signed by the selected publisher.", "signature-verification-failed");
  }
  if (report.entries.some(({ status }) => status !== "verified" && status !== "expired")) {
    throw publisherFailure("This publisher snapshot contains invalid or conflicting requests.", "signature-verification-failed");
  }
  return { ...report, cid: await feedBlockCid(encoder.encode(text)) };
}

export async function publisherCheckpoint(name, wallet, checkpoint, lookup = discoverFeed) {
  const address = parseIpnsName(name);
  const expectedPublisher = normalizePublisherAddress(wallet);
  const cid = parseRawFeedCid(checkpoint);
  const { text } = await lookup("ipfs", cid, { timeoutMs: PUBLICATION_DEADLINE_MS, reuseSaved: true });
  const report = await verifyPublisherSnapshot(text, expectedPublisher);
  if (report.cid !== cid) throw publisherFailure("The snapshot bytes do not match your trusted checkpoint.", "publication-cid-mismatch");
  return { report, source: { kind: "publisher", address, expectedPublisher, cid, lastRefreshAt: Date.now() } };
}

export async function discoverPublisherUpdate(previous, lookup = discoverFeed) {
  const { address, cid, expectedPublisher } = previous.source;
  const baseline = previous.feed.sequence;
  const result = await lookup("ipns", address, { timeoutMs: PUBLICATION_DEADLINE_MS, knownCid: cid });
  if (result.unchangedCid && result.unchangedCid !== cid) throw publisherFailure("The returned publication hint is inconsistent.");
  const latest = await verifyPublisherSnapshot(result.unchangedCid ? previous.text : result.text, expectedPublisher);
  if (result.unchangedCid && latest.cid !== cid) throw publisherFailure("The saved publication bytes do not match its CID.", "publication-cid-mismatch");
  const advance = latest.feed.sequence - baseline;
  if (advance < 0 || (advance === 0 && latest.cid !== cid)) {
    throw publisherFailure("The update would replace the followed publication with an older or conflicting snapshot.");
  }
  if (advance > maximumAdvance) {
    throw publisherFailure("This update is more than four snapshots ahead. Ask the publisher for the next verified checkpoint.");
  }
  let link = latest;
  for (let sequence = latest.feed.sequence; sequence > baseline; sequence--) {
    const parentCid = link.feed.previousSnapshotCid;
    let parent = previous;
    if (sequence === baseline + 1) {
      if (parentCid !== cid) throw publisherFailure("This update does not link to the last verified snapshot.");
    } else {
      if (!parentCid) throw publisherFailure("This update is missing a link to an earlier snapshot.");
      const fetched = await lookup("ipfs", parentCid, { timeoutMs: PUBLICATION_DEADLINE_MS, reuseSaved: true });
      parent = await verifyPublisherSnapshot(fetched.text, expectedPublisher);
      if (parent.cid !== parentCid || parent.feed.sequence !== sequence - 1) {
        throw publisherFailure("The publisher's snapshot history could not be verified.");
      }
    }
    if (link.feed.previousFeedId && link.feed.previousFeedId !== parent.feed.feedId) {
      throw publisherFailure("The update's previous feed ID does not match the verified predecessor.");
    }
    link = parent;
  }
  const now = Date.now();
  return { report: latest, source: { ...previous.source, cid: latest.cid, lastRefreshAt: now, lastNameCheckAt: now } };
}
/* END: Publisher identity and snapshot continuity */
