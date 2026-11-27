import { createFeed, MAX_FEED_BYTES, MAX_FEED_REQUESTS, normalizePublisherAddress, parseFeedJson } from "./feeds.js";
import { createFeedStore, FEED_STORAGE_KEY, readFeedFile } from "./community-store.js";
import { discoverFeed, feedBlockCid, parseRawFeedCid } from "./gateway.js";
import { cidIdentity, parseCidInput } from "./cid.js";
import { currentUnixTime, signedRequestFingerprint } from "./requests.js";
import { initializeFeedPublication } from "./feed-publication.js";
import { nextPublication } from "./publication-history.js";
import { formatStorageSize } from "./storage-size.js";
import {
  action, appendContentView, copyText, element, formatRequestDate, requestJsonFile,
  setRequestMetadata, showMessage
} from "./dashboard.js";

const get = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const recordLabels = {
  verified: "Signature verified", expired: "Expired request", duplicate: "Duplicate request",
  conflict: "Identifier conflict", invalid: "Invalid request"
};

function publicationStatus(report) {
  if (report.publication) return "Published to IPFS";
  if (report.source?.lastRefreshAt || report.source?.kind === "ipns") return "Discovered in a Pin Request Feed";
  return "Included in a saved Pin Request Feed";
}

/* START: Feed preview and verification reports */
function reportSummary(entries) {
  const valid = entries.filter(({ status }) => status === "verified").length;
  const expired = entries.filter(({ status }) => status === "expired").length;
  return `${valid} valid · ${expired} expired · ${entries.length - valid - expired} with issues`;
}

function badge(label, variation = "") {
  return element("span", label, `cid-status${variation ? ` ${variation}` : ""}`);
}

function reportCard(report, {
  preview = false, expanded = false, onSave, onRemove, onRefresh, onPublish, openRequests, status, reportConflict, sizeBadge, openExport
}) {
  const { feed, source, entries, text, publisherAddress, publication } = report;
  const card = element("article", null, "cid-card feed-card");
  card.dataset.feedId = feed.feedId;
  const heading = preview ? "Pin Request Preview" : feed.publisher?.name || "Pin Request Feed";
  const badges = element("div", null, "request-statuses");
  badges.append(badge(preview && onSave ? "Publication prepared" : source.kind === "local" ? "Saved locally" : "Imported Pin Request Feed"));
  badges.append(publication ? badge("Published to IPFS", "status-verified") : badge("Publication not confirmed"));
  if (source.kind === "ipfs") badges.append(badge("CID bytes verified"), badge("Publication subscription"));
  if (source.kind === "ipns") badges.append(badge("Network source unverified"));
  if (source.kind === "publisher") badges.append(badge("Followed publisher"), badge("Name lookup unverified"));
  if (publisherAddress) badges.append(badge("Pin Request Publisher signature verified", "status-verified"));
  if (source.expectedPublisher) badges.append(badge("Matches your selected publisher"));
  card.append(element("h4", heading), badges, element("p", reportSummary(entries), "record-note muted-note"),
    element("p", formatRequestDate(feed.createdAt), "record-note muted-note"));

  const details = element("details", null, "request-card-details");
  details.open = expanded;
  const metadata = element("dl", null, "request-metadata");
  const fields = [["Pin Request Feed ID", feed.feedId], ["Format version", String(feed.formatVersion)]];
  if (feed.publisher?.name) fields.push(["Publisher display name (self-reported)", feed.publisher.name]);
  if (publisherAddress) fields.push(["Publisher wallet", publisherAddress], ["Publication Version", String(feed.sequence)]);
  if (feed.previousFeedId) fields.push(["Previous Pin Request Feed ID", feed.previousFeedId]);
  if (feed.previousSnapshotCid) fields.push(["Previous Publication CID", feed.previousSnapshotCid]);
  if (source.address) fields.push([source.kind === "ipfs" ? "Source CID" : "Source IPNS name", source.address]);
  if (source.kind === "publisher") fields.push(["Verified snapshot CID", source.cid]);
  if (source.kind === "ipfs" || source.kind === "publisher") fields.push(["Last successful gateway check", source.lastRefreshAt
    ? new Date(source.lastRefreshAt).toLocaleString() : "Unavailable"]);
  if (publication) fields.push(["Local publication verified", new Date(publication.observedAt).toLocaleString()],
    ["Publishing node ID", publication.nodeId]);
  const records = element("ol", null, "feed-report-list");
  for (const entry of entries) {
    const title = entry.envelope?.request.title ?? entry.id;
    const row = element("li");
    const message = entry.message || reportConflict(entry);
    row.append(element("strong", `${entry.position}. ${recordLabels[entry.status]}`));
    if (title) row.append(element("div", title));
    if (message) row.append(element("div", message, "muted-note"));
    if (entry.envelope) {
      const { request } = entry.envelope;
      row.append(sizeBadge(request.cid));
      if (preview) {
        fields.push([`Request ${entry.position} CID`, request.cid], [`Request ${entry.position} wallet`, request.requester]);
      } else if (entry.status !== "duplicate") {
        const link = element("a", "Inspect request", "content-gateway-link");
        link.href = `#feed-request-${entry.id}-${entry.fingerprint.slice(2)}`;
        row.append(link);
      }
    }
    records.append(row);
  }
  setRequestMetadata(metadata, fields);
  details.append(element("summary", "Pin Request Feed details"), metadata);
  if (preview && !publication) card.append(records);
  else details.append(records);
  card.append(details);

  const controls = element("div", null, "cid-actions");
  if (onPublish) {
    const publish = action(publication ? "Verify or republish" : "Publish Pin Requests to IPFS", onPublish);
    if (!publication) publish.classList.replace("button-outline", "button-primary");
    controls.append(publish);
  }
  if (onSave) controls.append(action("Save Pin Request Feed", onSave));
  function copyReference(label, asLink) {
    return action(label, async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const cid = await feedBlockCid(encoder.encode(text));
        await copyText(asLink ? `ipfs://${cid}` : cid, asLink ? "Feed share link" : "Raw feed CID", status);
        if (!card.querySelector(".raw-feed-cid")) {
          card.insertBefore(element("code", cid, "cid-value raw-feed-cid"), controls);
        }
      } catch (error) {
        showMessage(status, error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }
  controls.append(copyReference(publication ? "Copy CID" : "Copy raw feed CID", false),
    copyReference(publication ? "Copy share link" : "Copy IPFS link", true));
  if (publication) {
    card.append(element("code", publication.cid, "cid-value raw-feed-cid"),
      element("p", "Verified on the publishing node. Public discovery depends on network reachability.", "record-note muted-note"));
    controls.append(action("View Pin Request Feed", () => {
      details.open = true;
      details.querySelector("summary").focus();
    }));
  }
  if (openRequests) controls.append(action("Return to My Pin Requests", openRequests));
  if (onRefresh) controls.append(action("Check for New Pin Requests", onRefresh));
  controls.append(action("Feed JSON and recovery", () => openExport({
    title: heading, text, feed: true, clipboardLabel: "Feed JSON", copyLabel: "Copy exact JSON",
    downloadLabel: "Export Pin Request Feed", filename: `community-feed-${feed.feedId.slice(7)}.json`
  })));
  if (onRemove) controls.append(action("Remove Pin Request Feed", onRemove));
  card.append(controls);
  return card;
}
/* END: Feed preview and verification reports */

/* START: Browse and add verified community requests */
function groupCommunityRequests(reports) {
  const ids = new Map();
  for (const report of reports) {
    for (const entry of report.entries ?? []) {
      if (!entry.envelope || entry.status === "duplicate") continue;
      if (!ids.has(entry.id)) ids.set(entry.id, new Map());
      const variants = ids.get(entry.id);
      if (!variants.has(entry.fingerprint)) variants.set(entry.fingerprint, { ...entry, sources: [] });
      variants.get(entry.fingerprint).sources.push(report);
    }
  }
  const candidates = [];
  for (const variants of ids.values()) {
    for (const entry of variants.values()) candidates.push({ ...entry, conflict: variants.size > 1 });
  }
  return candidates;
}

function invalidRequestCards(reports, term) {
  return reports.flatMap((report) => (report.entries ?? [])
    .filter((entry) => entry.status === "invalid" &&
      (!term || [entry.id, report.feed.publisher?.name, report.feed.feedId]
        .some((value) => value?.toLowerCase().includes(term))))
    .map((entry) => {
      const card = element("article", null, "cid-card");
      card.append(element("h4", `Invalid record ${entry.position}`),
        element("p", entry.message, "record-note"),
        element("p", `Source feed ${report.feed.feedId}`, "record-note muted-note"));
      if (entry.id) card.append(element("code", entry.id, "cid-value"));
      return card;
    }));
}

function requesterEns(entry, local, identity) {
  if (identity.address?.toLowerCase() === entry.envelope.request.requester.toLowerCase()) return identity.ens;
  return local?.fingerprint === entry.fingerprint ? local.preparation?.ens : null;
}

function communityRequestCard(entry, local, savedState, identity, status, volunteer, addRequest, openExport) {
  const { request } = entry.envelope;
  const card = element("article", null, "cid-card community-request-card");
  card.id = `feed-request-${entry.id}-${entry.fingerprint.slice(2)}`;
  card.dataset.fingerprint = entry.fingerprint;
  const title = element("h4", request.title);
  title.dir = "auto";
  const statuses = element("div", null, "request-statuses");
  if (entry.expired) statuses.append(badge("Expired request", "status-expired"));
  if (entry.conflict) statuses.append(badge("Identifier conflict", "status-expired"));
  if (savedState === "Saved locally") statuses.append(badge(savedState));
  if (entry.sources.some(({ publication }) => publication)) statuses.append(badge("Published to IPFS"));
  const ens = requesterEns(entry, local, identity);
  const shortAddress = `${request.requester.slice(0, 6)}…${request.requester.slice(-4)}`;
  const requester = element("p", `Requested by ${typeof ens === "string" && ens ? ens.slice(0, 255) : shortAddress}`, "record-note muted-note");
  requester.title = request.requester;
  const measures = element("div", null, "request-card-measures");
  measures.append(volunteer.sizeBadge(request.cid, "Size not measured"), volunteer.evidenceBadge(request.cid, "Local status unknown"));
  card.append(title, requester, statuses, measures);
  if (entry.sameContent > 1) card.append(element("p", `${entry.sameContent} active requests for this CID`, "record-note muted-note"));

  const details = element("details", null, "request-card-details");
  const list = element("dl", null, "request-metadata");
  const fields = [
    ["Requester wallet", request.requester], ["Created", formatRequestDate(request.createdAt)],
    ["Expires", formatRequestDate(request.expiresAt)], ["Request ID", request.requestId],
    ["Request signature", "Verified"], ...(savedState === "Saved locally" ? [] : [["Browser record", savedState]]),
    ["Independent preservation", "Unverified"],
    ["MOOP eligibility", "PinHive checks MOOP before signing. Feed verification checks the signed chain and token contract. Balance is unverified here."]
  ];
  if (identity.ens && identity.address?.toLowerCase() === request.requester.toLowerCase()) {
    fields.splice(1, 0, ["Verified ENS", identity.ens]);
  } else if (local?.fingerprint === entry.fingerprint && typeof local.preparation?.ens === "string") {
    fields.splice(1, 0, ["ENS at local preparation", local.preparation.ens.slice(0, 255)]);
  }
  for (const { feed, source } of entry.sources) {
    const label = source.kind === "ipfs" ? "Source feed · CID bytes verified" :
      source.kind === "publisher" ? "Source feed · verified publisher" :
        source.kind === "ipns" ? "Source feed · IPNS unverified" : "Source feed";
    fields.push([label, `${feed.publisher?.name ? `${feed.publisher.name} · ` : ""}${feed.feedId}`]);
  }
  setRequestMetadata(list, fields);
  const viewContent = element("div", null, "pin-content-view");
  appendContentView(viewContent, request.cid);
  details.append(element("summary", "Request details and gateway link"), element("code", request.cid, "cid-value"), list,
    viewContent, volunteer.cardActions(request.cid, request.title));

  const controls = element("div", null, "cid-actions");
  controls.append(action("How to pin", () => volunteer.openInstructions(request.cid, request.title)));
  if (savedState === "Feed only" && !entry.expired && !entry.conflict) {
    controls.append(action("Add to Local Requests", addRequest));
  }
  controls.append(action("Request JSON tools", () => openExport(requestJsonFile(entry.envelope, entry.id, request.title,
    { copyLabel: "Copy verified request JSON" }))));
  details.append(controls);
  const primary = element("div", null, "request-actions");
  primary.append(volunteer.primaryAction(request.cid, request.title, {
    requester: request.requester, fingerprint: entry.fingerprint, fromExplore: true
  }), action("Copy CID", () => void copyText(request.cid, "CID", status)));
  card.append(primary, details);
  return card;
}
/* END: Browse and add verified community requests */

/* START: Community dashboard events and local state */
export function initializeCommunityFeeds(
  requestStore, reloadLocalRequests, volunteer, {
    companion, hive, openPublications, openRequests, preparePublisherSignature, onFeedMembership, openExport, openPublisherTools
  }
) {
  const store = createFeedStore();
  const createForm = get("feed-create-form");
  const choices = get("feed-create-choices");
  const preview = get("feed-preview");
  const createStatus = get("feed-create-message");
  const importStatus = get("feed-import-message");
  const discoverStatus = get("feed-discover-message");
  const storageStatus = get("feed-storage-message");
  const requestStatus = get("feed-request-message");
  const savedFeedList = get("saved-feed-list");
  const publicationList = get("my-publication-list");
  const publicationStatusMessage = get("publication-history-message");
  const sourceTools = get("feed-management");
  const exploreEmpty = get("explore-empty");
  const exploreEmptyAction = get("explore-empty-action");
  const sourceSelect = get("feed-request-source");
  const nextStage = get("feed-next-stage");
  const resumePreview = get("view-prepared-publication");
  const stages = {
    selection: get("feed-selection-stage"), identity: get("feed-identity-stage"), review: get("feed-review-stage")
  };
  const requestList = get("feed-request-list");
  const search = get("feed-request-search");
  const filter = get("feed-request-filter");
  const sort = get("feed-request-sort");
  const signPublisher = get("sign-feed-publisher");
  const signingOptions = get("feed-signing-options");
  const manualVersion = get("feed-manual-version");
  const publisherTools = get("feed-advanced");
  const versionSummary = get("feed-version-summary");
  const publisherName = get("feed-publisher");
  const sequenceInput = get("feed-sequence");
  const previousCid = get("feed-previous-cid");
  const previousId = get("feed-previous");
  const loadAccepted = get("load-hive-accepted");
  const selectionSummary = get("feed-selection-summary");
  const selections = new Map();
  const discoveryKind = get("feed-discover-kind");
  const importCid = get("feed-import-cid");
  const importPublisher = get("feed-import-publisher");
  const pendingActions = new WeakSet();
  let reports = [];
  let candidates = [];
  let conflictingIds = new Set();
  let localRecords = new Map();
  let publisherRecords = null;
  let sourceRevision = 0;
  let sourceLoading = false;
  let composerRevision = 0;
  let currentStage = "selection";
  let activeContent = new Map();
  let localReadable = true;
  let identity = {};
  let revision = 0;
  let expirationTimer;
  let gatewayBusy = false;
  let previewReport;
  let previewContext;
  let previewSaved = false;
  let latestPublication;
  let historyReadable = true;
  try { publisherName.value = (localStorage.getItem("pinhive-publisher-display-name") ?? "").slice(0, 80); }
  catch { /* Publisher names can still be used without browser storage. */ }
  const publication = initializeFeedPublication(companion, async (report, evidence) => {
    latestPublication = { text: report.text, evidence };
    if (previewReport?.text === report.text && previewContext.revision === composerRevision) {
      selections.clear();
      renderFeedChoices();
    }
    try {
      await store.recordPublication(report.text, evidence);
      if (previewReport?.text === report.text) previewSaved = true;
    } finally {
      if (previewReport?.text === report.text) renderPreview();
      renderFeeds();
    }
    await reload();
  });

  function currentPublication(report) {
    return latestPublication?.text === report.text ? { ...report, publication: latestPublication.evidence } : report;
  }

  function publishAction(report, status, context) {
    return (event) => void publication.review(report, event.currentTarget, status, context ? {
      publisher: context.publisher,
      validate: () => validatePrepared(context)
    } : undefined);
  }

  function samePlan(left, right) {
    return left?.sequence === right.sequence && left?.previousSnapshotCid === right.previousSnapshotCid &&
      left?.previousFeedId === right.previousFeedId;
  }

  async function readPublicationPlan(address) {
    try { return nextPublication(await store.list(), address); }
    catch { return { manual: true, message: "Saved publication history could not be read." }; }
  }

  async function validatePrepared(context) {
    if (context.revision !== composerRevision) throw new Error("The publication choices changed. Prepare a new preview.");
    if (context.acceptedExpiry <= currentUnixTime()) {
      throw new Error("An accepted Founding Hive request expired. Refresh the accepted requests and prepare a new preview.");
    }
    if (!context.plan) return;
    const plan = await readPublicationPlan(context.publisher);
    if (context.revision !== composerRevision || plan.manual || !samePlan(context.plan, plan)) {
      throw new Error("Publication history changed. Prepare a new preview before publishing.");
    }
  }

  function localConflict(entry) {
    const local = localRecords.get(entry.id);
    return local && entry.fingerprint && local.fingerprint && entry.fingerprint !== local.fingerprint
      ? "A different signed payload uses this ID in Local Requests." : "";
  }

  function reportConflict(entry) {
    return localConflict(entry) || (conflictingIds.has(entry.id) && entry.status === "verified"
      ? "Another saved feed uses this ID for a different signed payload." : "");
  }

  async function addRequest(entry, event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await requestStore.saveSigned(entry.envelope, { sourceFeedId: entry.sources[0].feed.feedId });
      reloadLocalRequests();
      showMessage(requestStatus, "Verified request saved to Local Requests.");
    } catch (error) {
      showMessage(requestStatus, error.message, true);
      button.disabled = false;
    }
  }

  function renderHiveLocalStats() {
    let measured = 0n;
    let unknown = 0;
    let pinned = 0;
    let pinnedSize = 0n;
    let unmeasuredPins = 0;
    let checked = 0;
    let lastCheck = 0;
    for (const cid of activeContent.keys()) {
      const size = volunteer.measuredSize(cid);
      const pin = volunteer.observedPin(cid);
      if (["pinned", "not-pinned", "direct", "indirect"].includes(pin?.state)) {
        checked++;
        lastCheck = Math.max(lastCheck, pin.checkedAt);
      }
      if (size == null) unknown++;
      else measured += BigInt(size);
      if (pin?.state === "pinned") {
        pinned++;
        if (size == null) unmeasuredPins++;
        else pinnedSize += BigInt(size);
      }
    }
    const total = activeContent.size;
    const sizeDescription = total === unknown ? "size unknown" :
      `${formatStorageSize(measured)} measured${unknown ? ` · ${unknown} unmeasured` : ""}`;
    const pinDescription = checked ? `${pinned} of ${checked} checked${pinned > unmeasuredPins ?
      ` · ${formatStorageSize(pinnedSize)} measured` : ""}${unmeasuredPins ? ` · ${unmeasuredPins} size unknown` : ""}` : "Not checked";
    setRequestMetadata(get("hive-local-stats"), [
      ["Unique requested content in saved feeds", total ? `${total} · ${sizeDescription}` : "No active requests in saved feeds"],
      ["Verified pins on the connected node", pinDescription],
      ...(lastCheck ? [["Most recent local check", formatRequestDate(Math.floor(lastCheck / 1_000))]] : []),
      ["Independent copies and replicated size", "Unverified"]
    ]);
  }

  function renderRequests() {
    const expanded = new Set([...requestList.querySelectorAll(".request-card-details[open]")].map((details) => details.parentElement.dataset.fingerprint));
    const focused = document.activeElement?.closest(".community-request-card");
    const focusedText = focused ? document.activeElement.textContent : null;
    const input = search.value.trim();
    const term = input.toLowerCase();
    let requestedCid;
    if (input) {
      try { requestedCid = cidIdentity(parseCidInput(input).cid); } catch { /* Treat partial CIDs as text. */ }
    }
    const now = currentUnixTime();
    const cards = filter.value === "invalid" ? invalidRequestCards(reports, term) : [];
    const activeByContent = new Map();
    let activeDiscovered = 0;
    const entries = candidates.map((entry) => {
      const request = entry.envelope.request;
      const normalized = cidIdentity(request.cid);
      const local = localRecords.get(entry.id);
      const conflict = entry.conflict || Boolean(localConflict(entry));
      const expired = request.expiresAt <= now;
      if (!conflict && !expired) {
        activeByContent.set(normalized, (activeByContent.get(normalized) ?? 0) + 1);
        if (entry.sources.some(({ source }) => source.kind !== "local")) activeDiscovered++;
      }
      const size = sort.value === "newest" ? null : volunteer.measuredSize(request.cid);
      const discovered = entry.sources.some((report) => publicationStatus(report) !== "Included in a saved Pin Request Feed");
      return { entry, request, normalized, conflict, expired, local, discovered, size: size == null ? null : BigInt(size) };
    });
    entries.sort((a, b) => {
      if (sort.value === "newest" && a.discovered !== b.discovered) return Number(b.discovered) - Number(a.discovered);
      if (a.size === null && b.size !== null) return 1;
      if (b.size === null && a.size !== null) return -1;
      if (a.size !== b.size) {
        const bySize = a.size < b.size ? -1 : 1;
        return sort.value === "largest" ? -bySize : bySize;
      }
      return b.request.createdAt - a.request.createdAt || a.entry.fingerprint.localeCompare(b.entry.fingerprint);
    });
    for (const { entry, request, normalized, conflict, expired, local } of entries) {
      if (normalized !== requestedCid && ![request.title, request.cid, normalized, request.requester, requesterEns(entry, local, identity)]
        .some((value) => typeof value === "string" && value.toLowerCase().includes(term))) continue;
      if (filter.value === "invalid" || (filter.value === "verified" && (conflict || expired)) ||
          (filter.value === "needs-pin" && (conflict || expired || volunteer.observedPin(normalized)?.state === "pinned")) ||
          (filter.value === "conflict" && !conflict) || (filter.value === "expired" && !expired)) continue;
      const localState = !localReadable ? "Local catalog unavailable" :
        local?.fingerprint === entry.fingerprint ? "Saved locally" : local ? "ID used locally" : "Feed only";
      const card = communityRequestCard({ ...entry, conflict, expired, sameContent: activeByContent.get(normalized) }, local, localState,
        identity, requestStatus, volunteer, (event) => void addRequest(entry, event), openExport);
      card.querySelector(".request-card-details").open = expanded.has(entry.fingerprint);
      cards.push(card);
    }
    requestList.replaceChildren(...cards);
    if (focused) {
      const replacement = cards.find((card) => card.dataset.fingerprint === focused.dataset.fingerprint);
      const control = [...(replacement?.querySelectorAll("button, a, summary") ?? [])].find((node) => node.textContent === focusedText);
      (control ?? replacement?.querySelector("summary") ?? search).focus({ preventScroll: true });
    }
    get("active-discovered-count").textContent = String(activeDiscovered);
    activeContent = activeByContent;
    renderHiveLocalStats();
    get("feed-request-count").textContent = `${cards.length} ${cards.length === 1 ? "request" : "requests"}`;
    exploreEmpty.hidden = cards.length > 0;
    if (!exploreEmpty.hidden) {
      const filtering = Boolean(input || filter.value !== "all");
      get("explore-empty-heading").textContent = filtering ? "No matching Pin Requests" : "No published Pin Requests discovered";
      get("explore-empty-message").textContent = filtering ? "Try another search or clear your filters." :
        "Discover a feed by CID or IPNS, import a file, or follow a publisher.";
      exploreEmptyAction.textContent = filtering ? "Clear filters" : "Find Pin Request Feeds";
    }
  }

  function renderFeeds() {
    renderFeedList(savedFeedList, reports.filter((report) => report.source?.kind !== "local"),
      storageStatus, get("saved-feeds-panel").querySelector("summary"), "No sources saved in this browser.", false);
    renderFeedList(publicationList, reports.filter((report) => report.source?.kind === "local" || report.publication),
      publicationStatusMessage, get("publication-composer").querySelector("summary"), "No publications saved in this browser.", true);
  }

  function renderFeedList(list, visibleReports, message, fallback, emptyText, author) {
    const expanded = new Set([...list.querySelectorAll(".request-card-details[open]")].map((details) => details.parentElement.dataset.feedId));
    const focused = document.activeElement;
    const focusedFeed = list.contains(focused) ? focused.closest(".feed-card") : null;
    const cards = visibleReports.map((report) => {
      async function remove() {
        await store.remove(report.feed?.feedId ?? report.id, author ? "publication" : "source");
        await reload();
        showMessage(message, "Pin Request Feed removed from this browser.");
      }
      const onRemove = (event) => void runAction(event, message, remove);
      if (report.error) {
        const card = element("article", null, "cid-card");
        card.append(element("h4", "Unreadable saved Pin Request Feed"), element("p", report.error, "record-note"));
        if (report.id) card.append(action("Remove Pin Request Feed", onRemove));
        return card;
      }
      const onRefresh = !author && ["ipfs", "publisher"].includes(report.source.kind) ? (event) => void runAction(event, message, async () => {
        await gatewayLookup(async () => {
          showMessage(message, "Checking for pin requests at ipfs.io…");
          if (report.source.kind === "publisher") {
            const updated = await store.refreshPublisher(report);
            await reload();
            showMessage(message, `Publisher checked · publication version ${updated.feed.sequence}.`);
            return;
          }
          const { text, source } = await discoverFeed("ipfs", report.source.address);
          await store.refresh(report, text, source);
          await reload();
          showMessage(message, "Publication checked. CID bytes and signatures verified.");
        });
      }) : null;
      const displayed = currentPublication(report);
      return reportCard(displayed, {
        expanded: expanded.has(report.feed.feedId),
        onRemove, onRefresh, status: message, reportConflict, sizeBadge: volunteer.sizeBadge, openExport,
        onPublish: author ? publishAction(report, message) : undefined,
        openRequests: displayed.publication ? openRequests : undefined
      });
    });
    list.replaceChildren(...cards);
    if (!cards.length) list.append(element("p", emptyText, "record-note muted-note"));
    if (focusedFeed) {
      const replacement = cards.find((card) => card.dataset.feedId === focusedFeed.dataset.feedId);
      const control = [...(replacement?.querySelectorAll("button, summary") ?? [])]
        .find((node) => node.textContent === focused.textContent);
      (control ?? fallback).focus({ preventScroll: true });
    }
  }

  async function reload() {
    const expected = ++revision;
    clearTimeout(expirationTimer);
    let loaded;
    let readError;
    try {
      loaded = await store.list();
    } catch (error) {
      loaded = [];
      readError = error.message;
    }
    if (expected !== revision) return;
    reports = loaded;
    historyReadable = !readError;
    updatePublicationVersion();
    candidates = groupCommunityRequests(reports);
    conflictingIds = new Set(candidates.filter(({ conflict }) => conflict).map(({ id }) => id));
    onFeedMembership(new Map(candidates.map(({ fingerprint, sources }) => {
      const best = sources.find(({ publication }) => publication) ??
        sources.find(({ source }) => source.lastRefreshAt || source.kind === "ipns") ?? sources[0];
      return [fingerprint, publicationStatus(best)];
    })));
    get("imported-feed-count").textContent = readError ? "Unavailable" :
      String(reports.filter((report) => report.source && report.source.kind !== "local").length);
    showMessage(storageStatus, readError ?? "", Boolean(readError));
    if (readError) showMessage(publicationStatusMessage, readError, true);
    renderFeeds();
    renderRequests();
    const now = currentUnixTime();
    const next = candidates.reduce((earliest, { envelope }) => envelope.request.expiresAt > now
      ? Math.min(earliest, envelope.request.expiresAt) : earliest, Infinity);
    if (Number.isFinite(next)) {
      const delay = Math.min(2_147_483_647, Math.max(0, next * 1000 - Date.now()));
      expirationTimer = setTimeout(() => void reload(), delay);
    }
  }

  async function runAction(event, message, perform) {
    const target = event.currentTarget;
    const control = target instanceof HTMLFormElement
      ? event.submitter ?? target.querySelector('button[type="submit"]') : target;
    if (control.disabled || pendingActions.has(target)) return;
    pendingActions.add(target);
    const expectedComposer = composerRevision;
    control.disabled = true;
    showMessage(message, "");
    try {
      await perform();
    } catch (error) {
      if (target !== createForm || expectedComposer === composerRevision) showMessage(message, error.message, true);
    } finally {
      pendingActions.delete(target);
      control.disabled = target === createForm && !choices.querySelector("input");
    }
  }

  function submit(form, message, perform) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void runAction(event, message, perform);
    });
  }

  async function gatewayLookup(perform) {
    if (gatewayBusy) throw new Error("A feed lookup is already running.");
    gatewayBusy = true;
    try { await perform(); } finally { gatewayBusy = false; }
  }

  function updatePublicationVersion({ reset = false } = {}) {
    const signed = signPublisher.checked;
    const manual = signed && manualVersion.checked;
    signingOptions.hidden = !signed;
    signingOptions.disabled = !manual;
    get("feed-manual-label").hidden = !signed;
    previousId.disabled = signed && !manual;
    versionSummary.hidden = !signed;
    get("feed-create-button").textContent = signed ? "Sign and Preview Pin Requests" : "Preview Pin Requests";
    const plan = !identity.address ? null : historyReadable ? nextPublication(reports, identity.address) :
      { manual: true, message: "Saved publication history could not be read." };
    const parentName = plan?.previousFeedId && reports.find((report) => report.feed?.feedId === plan.previousFeedId)?.feed.publisher?.name;
    if (reset || !manual) {
      sequenceInput.value = String(plan?.sequence ?? 1);
      previousCid.value = plan?.previousSnapshotCid ?? "";
      if (signed || reset) previousId.value = signed ? plan?.previousFeedId ?? "" : "";
    }
    if (signed) showMessage(versionSummary, manual ? "Using the publication history from Advanced Publishing Details." :
      !plan ? "Connect the publisher wallet to check publication history." : plan.manual ?
        `${plan.message} Review Advanced Publishing Details.` :
        `Publication version ${plan.sequence}${plan.sequence === 1 ? " · first known publication for this wallet" :
          ` · continues version ${plan.sequence - 1}${parentName ? ` from ${parentName}` : ""}`}.`);
  }

  function composerChanged() {
    const wasCurrent = previewContext?.revision === composerRevision;
    composerRevision++;
    showMessage(createStatus, "");
    if (wasCurrent && previewReport && !currentPublication(previewReport).publication) renderPreview();
  }

  createForm.addEventListener("input", (event) => {
    const input = event.target;
    if (choices.contains(input)) {
      const record = (publisherRecords ?? localRecords).get(input.value);
      if (input.checked && record?.fingerprint) selections.set(input.value, record.fingerprint);
      else selections.delete(input.value);
      renderSelectionSummary();
    }
    if (input === signPublisher) {
      updatePublicationVersion({ reset: true });
    }
    composerChanged();
  });
  publisherTools.addEventListener("input", (event) => {
    if (event.target === manualVersion) updatePublicationVersion({ reset: true });
    composerChanged();
  });
  for (const input of [sequenceInput, previousCid, previousId]) {
    input.addEventListener("invalid", () => openPublisherTools());
  }
  discoveryKind.addEventListener("change", () => {
    const enabled = discoveryKind.value === "ipfs";
    get("feed-publisher-preference").hidden = !enabled;
    get("feed-expected-publisher").disabled = !enabled;
  });
  function openComposer(requestId) {
    openPublications();
    const composer = createForm.closest("details");
    composer.open = true;
    if (publication.pending()) return;
    if (publisherRecords || sourceLoading) selectLocal();
    showComposerStage("selection");
    const record = localRecords.get(requestId);
    if (record?.fingerprint && selections.get(requestId) !== record.fingerprint) {
      selections.set(requestId, record.fingerprint);
      composerChanged();
      renderFeedChoices();
    }
    const checkbox = [...choices.querySelectorAll("input")].find(({ value }) => value === requestId);
    if (checkbox) checkbox.checked = true;
    (checkbox ?? composer.querySelector("summary")).focus();
  }
  get("share-community-feed").addEventListener("click", () => openComposer());

  function showComposerStage(stage, focus = true) {
    currentStage = stage;
    for (const [name, region] of Object.entries(stages)) region.hidden = stage !== name;
    resumePreview.hidden = !previewReport;
    if (focus && !get("my-publications").closest("[hidden]")) {
      get("main-content").scrollTop = 0;
      stages[stage].querySelector("h3").focus({ preventScroll: true });
    }
  }

  function validateSelection() {
    renderFeedChoices();
    if (selections.size >= 1 && selections.size <= MAX_FEED_REQUESTS) return true;
    showMessage(createStatus, `Select 1 to ${MAX_FEED_REQUESTS} ${publisherRecords ? "accepted Founding Hive pin requests" : "of your signed pin requests"}.`, true);
    return false;
  }

  nextStage.addEventListener("click", () => {
    if (sourceLoading || !validateSelection()) return;
    showMessage(createStatus, "");
    showComposerStage("identity");
  });
  resumePreview.addEventListener("click", () => {
    if (previewReport) showComposerStage("review");
  });
  for (const id of ["edit-publication-selection", "edit-publication-preview"]) {
    get(id).addEventListener("click", () => {
      if (publication.pending() || pendingActions.has(createForm)) return;
      showMessage(createStatus, "");
      showComposerStage("selection");
    });
  }

  function selectLocal() {
    const changedSource = publisherRecords !== null;
    const cancelledLoad = sourceLoading;
    sourceRevision++;
    sourceLoading = false;
    publisherRecords = null;
    sourceSelect.value = "local";
    if (changedSource) {
      selections.clear();
      composerChanged();
      renderFeedChoices();
    } else if (cancelledLoad) showMessage(createStatus, "");
  }
  async function reviewAccepted() {
    if (sourceLoading) return;
    if (publisherRecords === null) {
      publisherRecords = new Map();
      selections.clear();
      composerChanged();
    }
    const expected = ++sourceRevision;
    sourceLoading = true;
    renderFeedChoices();
    showMessage(createStatus, "Loading accepted Founding Hive pin requests…");
    try {
      const text = await hive.getAcceptedFeed();
      const report = text ? await parseFeedJson(text) : null;
      if (expected !== sourceRevision) return;
      publisherRecords = new Map((report?.entries ?? []).filter(({ status }) => status === "verified")
        .map(({ id, envelope, fingerprint }) => [id, { id, envelope, fingerprint, expired: false }]));
      composerChanged();
      renderFeedChoices();
    } catch (error) {
      if (expected === sourceRevision) showMessage(createStatus, error.message, true);
    } finally {
      if (expected === sourceRevision) {
        sourceLoading = false;
        renderFeedChoices();
      }
    }
  }
  loadAccepted.addEventListener("click", () => void reviewAccepted());
  sourceSelect.addEventListener("change", () => {
    if (sourceSelect.value === "founding") void reviewAccepted();
    else selectLocal();
  });

  function renderSelectionSummary() {
    const available = publisherRecords ?? localRecords;
    const unique = new Map();
    for (const [id] of selections) {
      const request = available.get(id)?.envelope.request;
      if (!request) continue;
      const root = cidIdentity(request.cid);
      const size = volunteer.measuredSize(root) ?? (publisherRecords ? hive.measuredRequestSize(request) : null);
      if (!unique.has(root) || unique.get(root) == null) unique.set(root, size);
    }
    let measured = 0n;
    let known = 0;
    for (const size of unique.values()) {
      if (size == null) continue;
      known++;
      measured += BigInt(size);
    }
    const unknown = unique.size - known;
    selectionSummary.textContent = [
      `${selections.size} selected`, known ? `${formatStorageSize(measured)} measured` : null,
      unknown ? `${unknown} ${unknown === 1 ? "size" : "sizes"} unknown` : null
    ].filter(Boolean).join(" · ");
  }

  function renderFeedChoices() {
    const available = publisherRecords ?? localRecords;
    const focusedId = choices.contains(document.activeElement) ? document.activeElement.value : null;
    const now = currentUnixTime();
    let selectionChanged = false;
    for (const [id, fingerprint] of selections) {
      if (available.get(id)?.fingerprint === fingerprint && (!publisherRecords || available.get(id).envelope.request.expiresAt > now)) continue;
      selections.delete(id);
      selectionChanged = true;
    }
    const options = [...available.values()].filter(({ fingerprint, envelope }) =>
      fingerprint && (!publisherRecords || envelope.request.expiresAt > now)).map((record) => {
      const label = element("label", null, "feed-choice");
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.value = record.id;
      checkbox.checked = selections.has(record.id);
      label.append(checkbox, element("span", `${record.envelope.request.title}${record.expired ? " (expired)" : ""}`));
      return label;
    });
    get("feed-create-source").textContent = publisherRecords ? "Accepted by the Founding Hive" : "My signed pin requests";
    loadAccepted.hidden = !publisherRecords;
    loadAccepted.disabled = sourceLoading;
    nextStage.disabled = sourceLoading;
    choices.replaceChildren(...options);
    if (focusedId) options.find((option) => option.firstChild.value === focusedId)?.firstChild.focus({ preventScroll: true });
    if (!options.length && !sourceLoading) choices.append(element("p", publisherRecords ? "The Founding Hive has no accepted, active pin requests." :
      "Save a signed pin request to start a publication.", "record-note muted-note"));
    get("feed-create-button").disabled = !options.length || pendingActions.has(createForm);
    renderSelectionSummary();
    if (selectionChanged) composerChanged();
  }
  function renderPreview() {
    const report = currentPublication(previewReport);
    const previousCard = preview.querySelector(".feed-card");
    const samePreview = previousCard?.dataset.feedId === report.feed.feedId;
    const stale = !report.publication && previewContext.revision !== composerRevision;
    const onSave = previewSaved ? undefined : (event) => void runAction(event, createStatus, async () => {
      await store.save(report.text, { kind: "local" });
      previewSaved = true;
      renderPreview();
      await reload();
      showMessage(createStatus, "Pin Request Feed saved in this browser.");
    });
    preview.replaceChildren(reportCard(report, {
      preview: true, expanded: samePreview && previousCard.querySelector(".request-card-details").open,
      onSave, openExport,
      onPublish: stale ? undefined : publishAction(report, createStatus, report.publication ? undefined : previewContext),
      openRequests, status: createStatus, reportConflict, sizeBadge: volunteer.sizeBadge
    }));
    if (stale) preview.prepend(element("p", "This preview uses earlier choices. Save or export it, or prepare a new preview.", "record-note muted-note"));
    if (!previewSaved && !report.publication) preview.append(action("Discard preview", () => {
      if (publication.pending()) return;
      previewReport = previewContext = null;
      preview.replaceChildren();
      preview.hidden = true;
      showMessage(createStatus, "Preview discarded.");
      showComposerStage("identity");
    }));
    preview.hidden = false;
    resumePreview.hidden = false;
    get("feed-review-heading").textContent = report.publication ? "Publication complete" : "Review publication";
    get("edit-publication-preview").textContent = report.publication ? "Start another publication" : "Back to selection";
    resumePreview.textContent = report.publication ? "View last result" : "Return to preview";
  }

  submit(createForm, createStatus, async () => {
    if (currentStage !== "identity") return;
    if (publication.pending()) throw new Error("Finish the current publication before preparing another snapshot.");
    if (previewReport && !previewSaved) throw new Error("Save or discard the current preview before preparing another one.");
    if (!validateSelection()) return;
    const expected = composerRevision;
    const ids = [...selections.keys()];
    const publisher = signPublisher.checked ? preparePublisherSignature() : {};
    const records = publisherRecords ?? localRecords;
    const envelopes = ids.map((id) => records.get(id).envelope);
    const acceptedExpiry = publisherRecords ? Math.min(...envelopes.map(({ request }) => request.expiresAt)) : Infinity;
    const name = publisherName.value;
    let options = { previousFeedId: previousId.value };
    let plan;
    if (publisher.publisherAddress) {
      if (manualVersion.checked) {
        const sequence = sequenceInput.valueAsNumber;
        const previous = previousCid.value.trim();
        const prior = previous ? parseRawFeedCid(previous) : "";
        const priorId = previousId.value.trim();
        if (!Number.isSafeInteger(sequence) || sequence < 1 || (sequence === 1 && (prior || priorId)) ||
            (sequence > 1 && !prior)) {
          throw new Error("Use version 1 with no previous identifiers, or enter the preceding publication CID for a later version.");
        }
        const known = prior ? reports.find(({ source, publication }) => publication?.cid === prior ||
          (source?.kind === "ipfs" && source.address === prior) || (source?.kind === "publisher" && source.cid === prior)) : undefined;
        if (known && (known.publisherAddress !== publisher.publisherAddress || known.feed.sequence + 1 !== sequence ||
            (priorId && priorId !== known.feed.feedId))) {
          throw new Error("The preceding publication does not match this wallet, version, or Pin Request Feed ID.");
        }
        options = { sequence, previousSnapshotCid: prior, previousFeedId: priorId || known?.feed.feedId || "" };
      } else {
        plan = await readPublicationPlan(publisher.publisherAddress);
        if (expected !== composerRevision) return;
        if (plan.manual) throw new Error(`${plan.message} Open Advanced Publishing Details to select a history.`);
        options = plan;
      }
      showMessage(createStatus, "Approve the Pin Request Publisher signature in your wallet…");
    }
    const context = { revision: expected, publisher: publisher.publisherAddress, plan, acceptedExpiry };
    const report = await createFeed(envelopes, {
      publisherName: name, ...options,
      ...publisher
    });
    if (expected !== composerRevision) {
      if (!previewReport || previewSaved) {
        previewReport = { ...report, source: { kind: "local" } };
        previewContext = context;
        previewSaved = false;
        renderPreview();
      }
      return;
    }
    previewReport = { ...report, source: { kind: "local" } };
    previewContext = context;
    previewSaved = false;
    try { localStorage.setItem("pinhive-publisher-display-name", name.trim()); }
    catch { /* A browser preference is optional. */ }
    renderPreview();
    showComposerStage("review");
    showMessage(createStatus, "Pin Request preview ready.");
  });

  const importForm = get("feed-import-form");
  function updateImportOptions() {
    const hasCid = Boolean(importCid.value.trim());
    get("feed-import-publisher-preference").hidden = importPublisher.disabled = !hasCid;
  }
  importCid.addEventListener("input", updateImportOptions);
  submit(importForm, importStatus, async () => {
    const file = get("feed-import-file").files[0];
    const text = get("feed-import-text").value;
    if (Boolean(file) === Boolean(text.trim())) throw new Error("Paste feed JSON or choose one feed file.");
    const expectedCid = importCid.value.trim();
    const source = expectedCid ? { kind: "ipfs", address: parseRawFeedCid(expectedCid), subscribedAt: Date.now() } : { kind: "imported" };
    if (expectedCid && importPublisher.value.trim()) source.expectedPublisher = normalizePublisherAddress(importPublisher.value);
    const imported = file ? await readFeedFile(file) : text;
    if (imported.length > MAX_FEED_BYTES) throw new Error("Feed JSON must be 256 KiB or smaller.");
    if (expectedCid) {
      const bytes = encoder.encode(imported);
      if (bytes.byteLength > MAX_FEED_BYTES) throw new Error("Feed JSON must be 256 KiB or smaller.");
      if (await feedBlockCid(bytes) !== source.address) {
        throw new Error("The JSON bytes do not match the expected CID. Import the original file without reformatting it.");
      }
    }
    const report = await store.save(imported, source);
    importForm.reset();
    updateImportOptions();
    await reload();
    showMessage(importStatus, `Pin Request Feed imported locally. ${expectedCid ? "CID bytes verified. " : ""}${reportSummary(report.entries)}.`);
  });

  submit(get("feed-discover-form"), discoverStatus, async () => {
    const kind = discoveryKind.value;
    const expected = kind === "ipfs" ? get("feed-expected-publisher").value.trim() : "";
    const expectedPublisher = expected ? normalizePublisherAddress(expected) : null;
    await gatewayLookup(async () => {
      showMessage(discoverStatus, "Requesting feed bytes from ipfs.io…");
      const { text, source } = await discoverFeed(kind, get("feed-discover-address").value);
      if (source.kind === "ipfs") {
        source.lastRefreshAt = source.subscribedAt = Date.now();
        if (expectedPublisher) source.expectedPublisher = expectedPublisher;
      }
      const report = await store.save(text, source);
      await reload();
      const evidence = source.kind === "ipfs" ? "CID bytes verified." : "Network source unverified.";
      showMessage(discoverStatus, `Pin Request Feed fetched and saved locally. ${evidence} ${reportSummary(report.entries)}.`);
    });
  });
  const followForm = get("feed-follow-form");
  const followStatus = get("feed-follow-message");
  submit(followForm, followStatus, async () => {
    await gatewayLookup(async () => {
      showMessage(followStatus, "Verifying your publisher checkpoint…");
      const saved = await store.follow(get("feed-follow-name").value, get("feed-follow-wallet").value,
        get("feed-follow-checkpoint").value);
      followForm.reset();
      await reload();
      showMessage(followStatus, `Following publisher from verified sequence ${saved.feed.sequence}.`);
    });
  });

  savedFeedList.addEventListener("click", inspectFromFeed);
  publicationList.addEventListener("click", inspectFromFeed);
  preview.addEventListener("click", inspectFromFeed);
  function inspectFromFeed(event) {
    const link = event.target.closest('a[href^="#feed-request-"]');
    if (!link) return;
    event.preventDefault();
    sourceTools.open = false;
    get("explore-tab").click();
    search.value = "";
    filter.value = "all";
    renderRequests();
    const target = get(link.hash.slice(1)) ?? requestList;
    target.scrollIntoView({ block: "start" });
    const details = target.querySelector("details");
    if (details) {
      details.open = true;
      details.querySelector("summary").focus({ preventScroll: true });
    } else {
      search.focus({ preventScroll: true });
    }
  }

  sourceTools.addEventListener("toggle", () => {
    if (!sourceTools.closest("[hidden]") && (sourceTools.open || sourceTools.contains(document.activeElement))) {
      get("main-content").scrollTop = 0;
    }
  });
  get("explore-tab").addEventListener("click", () => { sourceTools.open = false; });

  exploreEmptyAction.addEventListener("click", () => {
    if (search.value.trim() || filter.value !== "all") {
      search.value = "";
      filter.value = "all";
      renderRequests();
      search.focus();
    } else {
      sourceTools.open = true;
      sourceTools.querySelector("summary").focus();
    }
  });

  search.addEventListener("input", renderRequests);
  filter.addEventListener("change", renderRequests);
  sort.addEventListener("change", renderRequests);
  get("show-unverified-pins").addEventListener("click", () => {
    filter.value = "needs-pin";
    renderRequests();
    filter.focus();
  });
  window.addEventListener("storage", ({ key }) => {
    if (key === FEED_STORAGE_KEY || key === null) void reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void reload();
  });
  void reload();

  return {
    openComposer,
    leavePublications: () => publication.leaveWorkspace(),
    needsRecovery: () => publication.pending() || Boolean(previewReport && !previewSaved),
    focusRequest(fingerprint) {
      sourceTools.open = false;
      const card = [...requestList.querySelectorAll(".community-request-card")]
        .find(({ dataset }) => dataset.fingerprint === fingerprint);
      (card?.querySelector(".request-actions button") ?? search).focus();
    },
    refreshSizeOrder() {
      renderSelectionSummary();
      if (sort.value !== "newest" || filter.value === "needs-pin") renderRequests();
      else renderHiveLocalStats();
    },
    setIdentity(address, ens) {
      if (identity.address === address && identity.ens === ens) return;
      const walletChanged = identity.address !== address;
      identity = { address, ens };
      if (walletChanged) {
        if (signPublisher.checked) composerChanged();
        manualVersion.checked = false;
        updatePublicationVersion({ reset: signPublisher.checked });
      }
      renderRequests();
    },
    setLocalRecords(views, readable) {
      localReadable = readable;
      localRecords = new Map(views.filter(({ signed }) => signed).map(({ record, verification }) => [record.id, {
        ...record, expired: verification.expired,
        fingerprint: verification.signer ? signedRequestFingerprint(record.envelope) : null
      }]));
      if (!publisherRecords) renderFeedChoices();
      renderFeeds();
      renderRequests();
    }
  };
}
/* END: Community dashboard events and local state */
