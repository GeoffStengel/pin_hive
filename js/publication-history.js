/* START: Browser-local publication continuity */
export function nextPublication(reports, publisherAddress) {
  const manual = (message) => ({ manual: true, message });
  if (reports.some(({ error }) => error)) return manual("Some saved publication history could not be read.");
  const signed = reports.filter((report) => report.publisherAddress === publisherAddress);
  const retained = signed.filter(({ publication }) => publication);
  const imported = signed.filter(({ source, publication }) => !publication && source.kind !== "local");
  if (!retained.length) {
    return imported.length ? manual("This wallet has imported publications but no verified local publication history.") :
      { sequence: 1, previousSnapshotCid: "", previousFeedId: "" };
  }

  const byCid = new Map(retained.map((report) => [report.publication.cid, report]));
  const predecessors = new Set();
  for (const report of retained) {
    const parent = byCid.get(report.feed.previousSnapshotCid);
    if (parent && report.feed.sequence === parent.feed.sequence + 1 &&
        (!report.feed.previousFeedId || report.feed.previousFeedId === parent.feed.feedId)) {
      predecessors.add(parent);
    }
  }
  const heads = retained.filter((report) => !predecessors.has(report));
  if (heads.length !== 1) return manual("This wallet has more than one verified publication history.");
  const head = heads[0];
  if (imported.some(({ feed }) => feed.sequence >= head.feed.sequence && feed.feedId !== head.feed.feedId)) {
    return manual("An imported publication may conflict with the latest verified local version.");
  }
  if (head.feed.sequence >= Number.MAX_SAFE_INTEGER) return manual("This publication history has reached the version limit.");
  return { sequence: head.feed.sequence + 1, previousSnapshotCid: head.publication.cid, previousFeedId: head.feed.feedId };
}
/* END: Browser-local publication continuity */
