export const tiers = Object.freeze([
  Object.freeze({ mb: 100, cid: "bafybeibedlkzwr4dyfgw2zd7dul6mom4zyi7p2yg7z4x2pknfvpk2ru7zu", blocks: 563, files: 150, encodedBytes: 99643438, archiveBytes: 99665290 }),
  Object.freeze({ mb: 25, cid: "bafybeidzhlnovfwi5kyac5j3ct2jymylpckuf37qexeaeozmknujrepbtm", blocks: 181, files: 75, encodedBytes: 24917422, archiveBytes: 24924458 }),
  Object.freeze({ mb: 10, cid: "bafybeicfeuhuf7j4zsnkdyyijvre2geu5xx7s24zrajt3o6x7c3lonj65u", blocks: 104, files: 60, encodedBytes: 9972181, archiveBytes: 9976230 }),
]);
export const tierFor = cid => tiers.find(profile => profile.cid === cid);
// Bound by the page proof and journal serialization. Older records and
// smaller profiles retain their original single 30-second deadline.
const largeTiming = Object.freeze({ executionMs: 45000, importMs: 12000 });
export const siteTiming = cid => tierFor(cid)?.mb === 100 ? largeTiming : undefined;

export function validVerificationTime(intent, verifiedAt, executionStarted) {
  if (!Number.isSafeInteger(verifiedAt) || verifiedAt < intent.issued) return false;
  if (intent.executionMs === undefined) return executionStarted === undefined && verifiedAt < intent.expires;
  const timing = siteTiming(intent.cid);
  return timing && intent.executionMs === timing.executionMs && intent.importMs === timing.importMs &&
    Number.isSafeInteger(executionStarted) && executionStarted >= intent.issued && executionStarted < intent.expires &&
    verifiedAt >= executionStarted && verifiedAt - executionStarted < timing.executionMs;
}
