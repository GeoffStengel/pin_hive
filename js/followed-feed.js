import { normalizePublisherAddress, parseFeedJson, SIGNED_FEED_VERSION } from "./feeds.js";
import { discoverFeed, feedBlockCid, parseIpnsName, parseRawFeedCid } from "./gateway.js";

const encoder = new TextEncoder();
const lookupLimit = 6_000;
const maximumAdvance = 4;

/* START: Publisher identity and snapshot continuity */
export async function verifyPublisherSnapshot(text, expectedPublisher) {
  const report = await parseFeedJson(text);
  if (report.feed.formatVersion !== SIGNED_FEED_VERSION || report.publisherAddress !== expectedPublisher) {
    throw new Error("This snapshot was not signed by the selected publisher.");
  }
  if (report.entries.some(({ status }) => status !== "verified" && status !== "expired")) {
    throw new Error("This publisher snapshot contains invalid or conflicting requests.");
  }
  return { ...report, cid: await feedBlockCid(encoder.encode(text)) };
}

export async function publisherCheckpoint(name, wallet, checkpoint, lookup = discoverFeed) {
  const address = parseIpnsName(name);
  const expectedPublisher = normalizePublisherAddress(wallet);
  const cid = parseRawFeedCid(checkpoint);
  const { text } = await lookup("ipfs", cid, { timeoutMs: lookupLimit });
  const report = await verifyPublisherSnapshot(text, expectedPublisher);
  if (report.cid !== cid) throw new Error("The snapshot bytes do not match your trusted checkpoint.");
  return { report, source: { kind: "publisher", address, expectedPublisher, cid, lastRefreshAt: Date.now() } };
}

export async function discoverPublisherUpdate(previous, lookup = discoverFeed) {
  const { address, cid, expectedPublisher } = previous.source;
  const baseline = previous.feed.sequence;
  const result = await lookup("ipns", address, { timeoutMs: lookupLimit });
  const latest = await verifyPublisherSnapshot(result.text, expectedPublisher);
  const advance = latest.feed.sequence - baseline;
  if (advance < 0 || (advance === 0 && latest.cid !== cid)) {
    throw new Error("The update would replace this subscription with an older or conflicting snapshot.");
  }
  if (advance > maximumAdvance) {
    throw new Error("This update is more than four snapshots ahead. Ask the publisher for the next verified checkpoint.");
  }
  let link = latest;
  for (let sequence = latest.feed.sequence; sequence > baseline; sequence--) {
    const parent = link.feed.previousSnapshotCid;
    if (sequence === baseline + 1) {
      if (parent !== cid) throw new Error("This update does not link to the last verified snapshot.");
    } else {
      if (!parent) throw new Error("This update is missing a link to an earlier snapshot.");
      const fetched = await lookup("ipfs", parent, { timeoutMs: lookupLimit });
      link = await verifyPublisherSnapshot(fetched.text, expectedPublisher);
      if (link.cid !== parent || link.feed.sequence !== sequence - 1) {
        throw new Error("The publisher's snapshot history could not be verified.");
      }
    }
  }
  return { report: latest, source: { ...previous.source, cid: latest.cid, lastRefreshAt: Date.now() } };
}
/* END: Publisher identity and snapshot continuity */
