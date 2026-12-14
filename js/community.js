import { createFeed, decodeFeedBytes, MAX_FEED_BYTES, MAX_FEED_REQUESTS, normalizePublisherAddress, parseFeedJson } from "./feeds.js";
import {
  assertPreservationAuditAdvance, configuredPreservationAudit, createFeedStore, discoverConfiguredPreservationAudit,
  FEED_STORAGE_KEY, PRESERVATION_AUDIT_MAX_BYTES, readFeedFile, summarizePreservationAudit,
  verifyBundledPreservationAudit, verifyConfiguredPreservationAudit, verifyPreservationAudit
} from "./community-store.js";
import { discoverFeed, feedBlockCid, parseIpnsName, parseRawFeedCid } from "./gateway.js";
import { FOUNDING_PUBLICATION_SOURCE, PRESERVATION_AUDIT_SNAPSHOT, PRESERVATION_AUDIT_SOURCE } from "./config.js";
import { configuredPublisher, publisherCheckpoint } from "./followed-feed.js";
import { reportDiagnostic } from "./logger.js";
import { notify } from "./notifications.js";
import { cidIdentity, parseCid, parseCidInput } from "./cid.js";
import { describeLocalPin } from "./local-pinning.js";
import { currentUnixTime, signedRequestFingerprint } from "./requests.js";
import { initializeFeedPublication, verifySavedPublication } from "./feed-publication.js";
import { nextPublication } from "./publication-history.js";
import { formatStorageSize } from "./storage-size.js";
import { resetDisclosures } from "./workspaces.js";
import { browserRequestBudget, cooldownMessage, reservePublicationDiscovery } from "./resource-protection.js";
import { bindSearchToolbar, contentPreviewButton } from "./ui.js";
import { cardIconButton, compactAction, createContentCard, createContentCardGrid } from "./content-cards.js";
import {
  action, appendContentView, copyText, element, formatRequestDate, requestJsonFile,
  setRequestMetadata, showMessage
} from "./dashboard.js";

const get = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const reserveVerifyPin = browserRequestBudget("verify-pin", { cooldown: 15_000, limit: 20 });

function initializePreservationAudits() {
  const form = get("preservation-audit-form");
  const fingerprint = get("preservation-audit-fingerprint");
  const fileInput = get("preservation-audit-file");
  const submit = get("preservation-audit-submit");
  const status = get("preservation-audit-status");
  const note = get("community-storage-evidence-note");
  const hiveNote = get("hive-audit-scope");
  const manualHeadKey = "pinhive-preservation-audit-head-v1";
  const cacheKey = "pinhive-configured-audit-v1";
  const attemptKey = "pinhive-configured-audit-attempt-v1";
  const interval = 60 * 60_000;
  let source;
  const liveDiscovery = PRESERVATION_AUDIT_SOURCE !== null;
  const configured = PRESERVATION_AUDIT_SOURCE ?? PRESERVATION_AUDIT_SNAPSHOT;
  if (configured !== null) {
    try { source = configuredPreservationAudit(configured); }
    catch { reportDiagnostic({ severity: "warning", component: "discovery", operation: "configure-audit-source",
      stage: "compatibility", code: "invalid-publication" }); }
  }
  const scope = source && JSON.stringify({ name: source.name, fingerprint: source.fingerprint, schema: source.schema });
  function matchesScope(saved) {
    if (saved === scope) return true;
    if (typeof saved !== "string" || saved.length > 1024) return false;
    try {
      const prior = JSON.parse(saved);
      return prior.name === source.name && prior.fingerprint === source.fingerprint &&
        (prior.schema ?? "pinhive-preservation-audit-v1") === source.schema;
    } catch { return false; }
  }
  let accepted;
  let head;
  let lastGood;
  let active = false;
  let refreshFailed = false;
  let pending;
  let nextAttempt = 0;
  let refreshTimer;
  let expiryTimer;
  if (source) {
    fingerprint.value = source.fingerprint;
    fingerprint.readOnly = true;
    try {
      const saved = sessionStorage.getItem(attemptKey);
      if (saved?.length < 1024) {
        const last = JSON.parse(saved);
        if (matchesScope(last.scope) && Number.isSafeInteger(last.at) && last.at <= Date.now() &&
            Date.now() - last.at < interval) nextAttempt = last.at + interval;
      }
    } catch { /* Rate limiting still works in memory. */ }
  } else try {
    const saved = sessionStorage.getItem(manualHeadKey);
    if (saved?.length <= 512) {
      const record = JSON.parse(saved);
      if (Number.isSafeInteger(record.sequence) && record.sequence > 0 &&
          Number.isSafeInteger(record.issuedAt) && record.issuedAt > 0 &&
          /^[0-9a-f]{64}$/.test(record.fingerprint) && /^[0-9a-f]{64}$/.test(record.digest)) {
        head = record;
        fingerprint.value = head.fingerprint;
      }
    }
  } catch { /* If session storage is unavailable, the current tab still guards updates in memory. */ }

  function render() {
    clearTimeout(expiryTimer);
    const summary = summarizePreservationAudit(accepted);
    const historical = (!summary?.verifiedCopies && lastGood) ?
      summarizePreservationAudit(lastGood.audit, lastGood.audit.issuedAt) : null;
    const shown = summary ?? (historical?.verifiedCopies ? historical : null);
    const values = {
      "audit-nodes": shown?.nodes, "audit-roots": shown?.roots,
      "audit-bytes": shown && formatStorageSize(shown.replicatedBytes),
      "audit-copies": shown?.minimumCopies == null ? null :
        shown.minimumCopies + (shown.minimumCopies === 1 ? " copy" : " copies"),
      "hive-audit-nodes": shown?.nodes, "hive-audit-copies": shown?.verifiedCopies
    };
    for (const [id, value] of Object.entries(values)) {
      const field = get(id);
      field.textContent = value ?? "—";
      const historicalValue = !summary && value != null;
      field.toggleAttribute("data-historical-audit", historicalValue);
      if (value == null) field.setAttribute("aria-label", "Unavailable");
      else if (historicalValue) field.setAttribute("aria-label", value + ", historical");
      else field.removeAttribute("aria-label");
    }
    const lastCheck = summary?.lastCheck || accepted?.copies.reduce((latest, copy) => Math.max(latest, copy.observedAt), 0);
    for (const target of [note, hiveNote]) {
      if (!summary) target.textContent = accepted ? !accepted.copies.length && !accepted.complete ?
        "The audit covered only part of the pilot and verified no recent copies." :
        "No recent observations." :
        source ? "Current preservation audit unavailable." : "No public preservation audit is configured. You can still browse signed preservation requests without a wallet.";
      else target.textContent = (refreshFailed ? "Refresh unavailable. " : "") + "Recently verified pilot sample. " +
        (accepted.complete ? "" : "Some enrolled nodes could not be checked. ") + formatStorageSize(summary.uniqueBytes) + " of unique content. " + (target === note ?
          "Storage sums copies and excludes physical disk usage. Redundancy shows the fewest verified copies per CID. Contributions are unverified." :
          "Nodes and copies count only the verified sample.");
      if (lastCheck && !historical) {
        const date = new Date(lastCheck * 1000);
        const time = element("time", date.toLocaleString());
        time.dateTime = date.toISOString();
        target.append(" Last observed ", time, ". Current availability is unknown.");
      }
      if (historical?.verifiedCopies) {
        const date = new Date(historical.lastCheck * 1000);
        const time = element("time", date.toLocaleString());
        time.dateTime = date.toISOString();
        target.append(` Historical only · ${historical.nodes} ${historical.nodes === 1 ? "node" : "nodes"} · ${historical.roots} ${historical.roots === 1 ? "CID" : "CIDs"} · ${historical.verifiedCopies} ${historical.verifiedCopies === 1 ? "copy" : "copies"} · ${formatStorageSize(historical.replicatedBytes)} replicated · last observed `, time, ". Current availability is unknown.");
      }
    }
    if (summary) expiryTimer = setTimeout(render, Math.max(0, summary.expiresAt * 1000 - Date.now()));
  }

  function install(audit, text, historical) {
    assertPreservationAuditAdvance(head, audit);
    accepted = audit;
    head = { fingerprint: audit.fingerprint, sequence: audit.sequence, issuedAt: audit.issuedAt, digest: audit.digest, schema: audit.schema };
    if (audit.copies.length) lastGood = { audit, text };
    else if (historical && (!lastGood || historical.audit.sequence > lastGood.audit.sequence)) lastGood = historical;
    refreshFailed = false;
    render();
  }

  async function readCache(storage) {
    try {
      const saved = storage.getItem(cacheKey);
      if (saved?.length <= 4 * PRESERVATION_AUDIT_MAX_BYTES + 1024) {
        const record = JSON.parse(saved);
        if (matchesScope(record.scope) && typeof record.text === "string") {
          const audit = await verifyConfiguredPreservationAudit(record.text, source, { allowExpired: true });
          let historical;
          if (!audit.copies.length && typeof record.historical === "string") {
            try {
              const prior = await verifyConfiguredPreservationAudit(record.historical, source, { allowExpired: true });
              assertPreservationAuditAdvance(prior, audit);
              if (prior.copies.length) historical = { audit: prior, text: record.historical };
            } catch { /* A bad historical entry must not discard a valid head. */ }
          }
          return { audit, text: record.text, historical };
        }
      }
    } catch { /* A cached file must be reauthenticated before display. */ }
  }

  async function restoreCache(storage) {
    try {
      const saved = await readCache(storage());
      if (saved && (!head || saved.audit.sequence > head.sequence)) install(saved.audit, saved.text, saved.historical);
    } catch { /* Storage may be blocked or the saved head may conflict. */ }
  }

  async function accept(audit, text, signal) {
    async function commit(durable) {
      if (durable) await restoreCache(() => localStorage);
      signal?.throwIfAborted();
      install(audit, text);
      if (source) {
        const record = JSON.stringify({ scope, text, historical: audit.copies.length ? undefined : lastGood?.text });
        if (durable) try { localStorage.setItem(cacheKey, record); } catch { /* Fall back to the tab. */ }
        try { sessionStorage.setItem(cacheKey, record); } catch { /* Keep the authenticated head in memory. */ }
      } else try { sessionStorage.setItem(manualHeadKey, JSON.stringify(head)); }
      catch { /* Keep the authenticated head in memory. */ }
    }
    if (source && navigator.locks) {
      let acquired = false;
      try {
        return await navigator.locks.request(cacheKey, signal ? { signal } : {}, async () => {
          acquired = true;
          await commit(true);
        });
      } catch (error) {
        if (acquired) throw error;
      }
    }
    await commit(false);
  }

  const restored = source && (async () => {
    if (navigator.locks) await restoreCache(() => localStorage);
    await restoreCache(() => sessionStorage);
    if (!head && PRESERVATION_AUDIT_SNAPSHOT !== null) {
      try {
        const text = PRESERVATION_AUDIT_SNAPSHOT.text;
        const audit = await verifyBundledPreservationAudit(text, source);
        await accept(audit, text);
      } catch {
        reportDiagnostic({ severity: "warning", component: "discovery", operation: "read-audit-checkpoint",
          stage: "compatibility", code: "invalid-publication" });
      }
    }
  })();

  async function refresh() {
    const controller = new AbortController();
    pending = controller;
    await restored;
    try {
      controller.signal.throwIfAborted();
      const at = Date.now();
      nextAttempt = at + interval;
      try { sessionStorage.setItem(attemptKey, JSON.stringify({ scope, at })); }
      catch { /* Keep the next attempt in memory. */ }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(18_000)]);
      const result = await discoverConfiguredPreservationAudit(source, head, { signal });
      signal.throwIfAborted();
      await accept(result.audit, result.text, signal);
    } catch {
      if (!controller.signal.aborted) {
        refreshFailed = true;
        if (accepted) reportDiagnostic({ severity: "warning", component: "discovery", operation: "retrieve-publication",
          stage: "response", code: "verified-publication-retained" });
        render();
      }
    } finally {
      pending = undefined;
      schedule();
    }
  }

  function schedule() {
    clearTimeout(refreshTimer);
    if (!liveDiscovery || !source || !active || document.hidden || !navigator.onLine) {
      pending?.abort();
      return;
    }
    if (pending) return;
    const wait = nextAttempt - Date.now();
    if (wait > 0) refreshTimer = setTimeout(schedule, Math.min(wait, interval));
    else void refresh();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const file = fileInput.files[0];
    if (!file || file.size > PRESERVATION_AUDIT_MAX_BYTES) {
      showMessage(status, "Choose a signed audit file of at most 32 KiB.", true);
      return;
    }
    const expected = fingerprint.value.trim().toLowerCase();
    submit.disabled = true;
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      await restored;
      const audit = source ? await verifyConfiguredPreservationAudit(text, source) : await verifyPreservationAudit(text, expected);
      await accept(audit, text);
      fingerprint.value = audit.fingerprint;
      showMessage(status, "Audit signature verified.");
    } catch (error) {
      showMessage(status, error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) render();
    schedule();
  });
  window.addEventListener("pageshow", render);
  window.addEventListener("online", schedule);
  window.addEventListener("offline", schedule);
  render();
  return (visible) => {
    active = visible;
    schedule();
  };
}
const recordLabels = {
  verified: "Signature verified", expired: "Expired request", duplicate: "Duplicate request",
  conflict: "Identifier conflict", invalid: "Invalid request"
};

function publicationStatus(report) {
  if (report.publication) return "Published to IPFS";
  if (report.source?.lastRefreshAt || report.source?.kind === "ipns") return "Discovered in published Pin Requests";
  return "Included in a saved collection";
}

/* START: Feed preview and verification reports */
function publicationRequestCounts(entries, now = currentUnixTime()) {
  const active = entries.filter(({ status, envelope }) => status === "verified" && envelope.request.expiresAt > now).length;
  const expired = entries.filter(({ status, envelope }) => status === "expired" ||
    (status === "verified" && envelope.request.expiresAt <= now)).length;
  return { active, expired };
}

function reportSummary(entries, { compact = false } = {}) {
  const { active, expired } = publicationRequestCounts(entries);
  const issues = entries.length - active - expired;
  return `${active} ${compact ? "active" : "valid"} · ${expired} expired${issues || !compact ? ` · ${issues} with issues` : ""}`;
}

function badge(label, variation = "") {
  return element("span", label, `cid-status${variation ? ` ${variation}` : ""}`);
}

function publicationCid(report) {
  return report.publication?.cid ?? feedBlockCid(encoder.encode(report.text));
}

async function sharePublication(title, cid, trigger) {
  const link = `ipfs://${cid}`;
  if (!navigator.share) return copyText(link, "Publication link", trigger);
  try {
    await navigator.share({ title, text: link });
  } catch (error) {
    if (error.name !== "AbortError") await copyText(link, "Publication link", trigger);
  }
}

function reportCard(report, {
  preview = false, expanded = false, onSave, onRemove, onRefresh, onPublish, openRequests, status, reportConflict,
  sizeBadge, admissionSize, openExport, inspectPublication, returnToPublications, continuity, publishedInSession = false,
  inPublicationPanel = false
}) {
  const { feed, source, entries, text, publisherAddress, publication } = report;
  const card = element(inPublicationPanel ? "div" : "article", null,
    inPublicationPanel ? "publication-card-content" : "cid-card feed-card");
  card.dataset.feedId = feed.feedId;
  const heading = feed.publisher?.name || "Pin Request collection";
  const badges = element("div", null, "request-statuses");
  const localState = publication ? "Published to IPFS" : preview && onSave ? "Publication prepared" :
    source.kind === "local" ? "Saved locally" : source.kind === "publisher" ? "Followed publisher" : "Imported Pin Requests";
  const state = element("span", localState, "publication-state");
  state.dataset.verified = String(Boolean(publication));
  badges.append(state);
  if (!publication) badges.append(element("span", "Publication not confirmed", "record-note muted-note"));
  if (preview && publication) card.append(element("p", `Publication successful · ${entries.length} ${entries.length === 1 ? "request" : "requests"} included.`,
    "publication-success"));
  const facts = [
    feed.sequence ? `Revision ${feed.sequence}` : "Unversioned",
    reportSummary(entries, { compact: true }), formatRequestDate(feed.createdAt)
  ];
  if (!inPublicationPanel) card.append(element("h4", heading), badges,
    element("p", facts.join(" · "), "record-note muted-note"));
  if (source.kind === "ipfs") card.append(element("p", "CID bytes verified", "record-note muted-note"));
  if (source.kind === "ipns") card.append(element("p", "Network source unverified", "record-note muted-note"));
  if (source.expectedPublisher) card.append(element("p", "Matches your selected publisher", "record-note muted-note"));
  if (preview) {
    const overview = element("dl", null, "request-metadata publication-overview");
    setRequestMetadata(overview, [
      ["Requests included", String(entries.length)],
      ["Publication size", formatStorageSize(encoder.encode(text).byteLength, { exact: true })],
      ["Publisher signature", publisherAddress ? "Pin Request Publisher signature verified" : "Unsigned"],
      ["Revision continuity", continuity],
      ...(publication ? [["Local verification", publishedInSession ? "Verified on the publishing node during this session" :
        "Saved verification receipt"], ["Public reachability", "Unverified"]] : [])
    ]);
    card.append(overview);
    if (!publication) card.append(element("p", "Reviewing this snapshot leaves it unpublished. Publishing requires confirmation.",
      "record-note muted-note"));
  }

  const details = element("details", null, "request-card-details");
  details.open = expanded;
  const metadata = element("dl", null, "request-metadata");
  const fields = [["Pin Request Feed ID", feed.feedId], ["Format version", String(feed.formatVersion)],
    ["Requester eligibility", "MOOP balance and Founding Hive acceptance are unverified by this publication."]];
  if (!preview) fields.push(["Publisher signature", publisherAddress ? "Verified" : "Unsigned"],
    ["Publication size", formatStorageSize(encoder.encode(text).byteLength, { exact: true })]);
  if (feed.publisher?.name) fields.push(["Publisher display name (self-reported)", feed.publisher.name]);
  if (publisherAddress) fields.push(["Publisher wallet", publisherAddress], ["Publication Version", String(feed.sequence)]);
  if (feed.previousFeedId) fields.push(["Previous Pin Request Feed ID", feed.previousFeedId]);
  if (feed.previousSnapshotCid) fields.push(["Previous Publication CID", feed.previousSnapshotCid]);
  if (source.address) fields.push([source.kind === "ipfs" ? "Publication CID" : "Source IPNS name", source.address]);
  if (source.kind === "publisher") fields.push(["Verified Publication CID", source.cid]);
  if (source.kind === "publisher" || source.kind === "ipns") fields.push(["IPNS record authenticity", "Unverified"]);
  if (source.kind === "ipfs" || source.kind === "publisher") fields.push(["Last verified publication check", source.lastRefreshAt
    ? new Date(source.lastRefreshAt).toLocaleString() : "Unavailable"]);
  if (publication) fields.push(["Local publication verified", new Date(publication.observedAt).toLocaleString()],
    ["Publishing node ID", publication.nodeId], ["Public reachability", "Unverified"]);
  const records = element("ol", null, "feed-report-list");
  for (const entry of entries) {
    const title = entry.envelope?.request.title ?? entry.id;
    const row = element("li");
    const message = entry.message || reportConflict(entry);
    row.append(element("strong", `${entry.position}. ${recordLabels[entry.status === "verified" &&
      entry.envelope.request.expiresAt <= currentUnixTime() ? "expired" : entry.status]}`));
    if (title) row.append(element("div", title));
    if (message) row.append(element("div", message, "muted-note"));
    if (entry.envelope) {
      const { request } = entry.envelope;
      const admitted = admissionSize?.(entry.envelope);
      row.append(admitted == null ? sizeBadge(request.cid) :
        element("p", `${formatStorageSize(admitted)} measured at admission`, "record-note muted-note"));
      if (preview) {
        fields.push([`Request ${entry.position} Content CID`, request.cid], [`Request ${entry.position} wallet`, request.requester]);
      } else if (entry.status !== "duplicate") {
        const link = element("a", "Inspect request", "content-gateway-link");
        link.href = `#feed-request-${entry.id}-${entry.fingerprint.slice(2)}`;
        row.append(link);
      }
    }
    records.append(row);
  }
  setRequestMetadata(metadata, fields);
  details.append(element("summary", "Publication details"), metadata);
  if (preview && !publication) card.append(records);
  else details.append(records);
  card.append(details);

  const controls = element("div", null, "cid-actions compact-toolbar");
  if (onPublish) {
    const publish = action(document.documentElement.dataset.localPinInterface === "native" ?
      "Review publication" : publication ? "Republish" : "Publish Pin Requests to IPFS", onPublish);
    if (!publication) publish.classList.replace("button-outline", "button-primary");
    if (preview && !publication) {
      const next = element("div", null, "request-actions");
      next.append(publish);
      card.insertBefore(next, badges);
    } else controls.append(publish);
  }
  if (onSave) controls.append(action("Save publication draft", onSave));
  function copyReference(label, asLink) {
    return action(label, async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const cid = await publicationCid(report);
        await copyText(asLink ? `ipfs://${cid}` : cid, asLink ? "Publication link" : "Publication CID", button);
      } catch (error) {
        showMessage(status, error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }
  if (!inPublicationPanel) controls.append(compactAction(copyReference("Copy Publication CID", false), "copy", "Copy CID"));
  controls.append(compactAction(copyReference("Copy publication link", true), "copy", "Copy link"));
  if (publication) {
    if (!inPublicationPanel) {
      card.append(element("p", "Publication CID", "record-note muted-note"), element("code", publication.cid, "cid-value raw-feed-cid"));
      if (!preview) card.append(element("p", "Saved local verification receipt. Public reachability unverified.", "record-note muted-note"));
      controls.append(compactAction(action("View publication details", () => {
        details.open = true;
        details.querySelector("summary").focus();
      }), "request", "Details"));
    }
    if (returnToPublications) {
      const share = action("Share publication", (event) => void sharePublication(heading, publication.cid, event.currentTarget));
      const done = action("Return to Publications", returnToPublications);
      done.classList.replace("button-outline", "button-primary");
      card.append(done);
      controls.prepend(compactAction(share, "share", "Share"));
    }
  }
  if (inspectPublication) {
    const metadataActions = element("div", null, "request-actions");
    const inspect = action("Inspect publication metadata", (event) => inspectPublication(report, event.currentTarget));
    inspect.setAttribute("aria-expanded", "false");
    metadataActions.append(inspect);
    details.append(metadataActions);
  }
  if (openRequests) controls.append(action("Return to My Requests", openRequests));
  if (onRefresh) controls.append(action("Check for New Pin Requests", onRefresh));
  controls.append(compactAction(action("Publication JSON and recovery", () => openExport({
    title: heading, text, feed: true, clipboardLabel: "Feed JSON", copyLabel: "Copy exact JSON",
    downloadLabel: "Export Pin Request Feed", filename: `community-feed-${feed.feedId.slice(7)}.json`
  })), "request", "JSON"));
  if (onRemove) controls.append(action("Remove saved copy", onRemove));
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

function requestCardId(entry) {
  return `feed-request-${entry.id}-${entry.fingerprint.slice(2)}`;
}

function communityRequestCard(entry, local, savedState, identity, status, volunteer, addRequest, openExport) {
  const { request } = entry.envelope;
  const card = element("article", null, "cid-card community-request-card");
  card.id = requestCardId(entry);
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
    ["Current MOOP eligibility", "Unverified here. Founding Hive checks the balance at admission."],
    ["Founding Hive acceptance", "Unverified by this publication."]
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
  viewContent.append(contentPreviewButton(request.cid));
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
    requester: request.requester, fingerprint: entry.fingerprint, fromExplore: true, envelope: entry.envelope
  }), action("Copy Content CID", (event) => void copyText(request.cid, "CID", event.currentTarget)));
    if (!entry.expired && !entry.conflict) volunteer.connectContribution?.(primary, request.cid, entry.envelope);
    card.append(primary, details);
  return card;
}
/* END: Browse and add verified community requests */

/* START: Community dashboard events and local state */
export function initializeCommunityFeeds(
  requestStore, reloadLocalRequests, volunteer, {
    companion, hive, openPublications, openRequests, preparePublisherSignature, onFeedMembership, onDiscoveredTitles,
    openExport, openPublisherTools, inspectPublication
  }
) {
  const setAuditActive = initializePreservationAudits();
  const store = createFeedStore();
  const createForm = get("feed-create-form");
  const composer = get("publication-composer");
  const newPublication = get("new-publication");
  const publicationHistory = get("publication-history");
  const choices = get("feed-create-choices");
  const preview = get("feed-preview");
  const createStatus = get("feed-create-message");
  const importStatus = get("feed-import-message");
  const discoverStatus = get("feed-discover-message");
  const storageStatus = get("feed-storage-message");
  const requestStatus = get("feed-request-message");
  const savedFeedList = get("saved-feed-list");
  const publicationList = get("my-publication-list");
  const publicationCards = createContentCardGrid(publicationList, newPublication);
  const publicationStatusMessage = get("publication-history-message");
  const sourceTools = get("feed-management");
  const exploreEmpty = get("explore-empty");
  const exploreEmptyAction = get("explore-empty-action");
  const retrieval = get("publication-retrieval");
  const retrievalProgress = get("publication-retrieval-progress");
  const cancelLookup = get("cancel-publication-retrieval");
  const foundingDiscovery = get("founding-publication-discovery");
  const foundingStatus = get("founding-publication-status");
  const refreshFounding = get("refresh-founding-publication");
  const refreshCommunity = get("refresh-community-publication");
  const communityStatus = get("community-refresh-status");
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
  const stageScroll = new Map();
  let activeContent = new Map();
  let localReadable = true;
  let identity = {};
  let revision = 0;
  let expirationTimer;
  let gatewayOperation;
  let automaticFoundingCheck;
  let automaticLookupAttempted = false;
  let foundingSource;
  let foundingRefreshFailed = false;
  let acceptedCount;
  let previewReport;
  let previewContext;
  let previewSaved = false;
  let latestPublication;
  let historyReadable = true;
  let inspectedRequest;
  let bundledCommunityReport;
  let communityCheckpointChecked = false;
  let communityExpirationTimer;
  let localCheck;
  const localCheckForm = get("community-local-check");
  const localCheckButton = get("community-local-submit");
  const localCheckMessage = get("community-local-message");
  try { publisherName.value = (localStorage.getItem("pinhive-publisher-display-name") ?? "").slice(0, 80); }
  catch { /* Publisher names can still be used without browser storage. */ }
  if (FOUNDING_PUBLICATION_SOURCE !== null) {
    foundingDiscovery.hidden = false;
    try {
      foundingSource = configuredPublisher(FOUNDING_PUBLICATION_SOURCE);
      refreshCommunity.hidden = false;
    }
    catch {
      showMessage(foundingStatus, "The site’s trusted Founding Hive source could not be validated.", true);
      refreshFounding.hidden = true;
      reportDiagnostic({ component: "discovery", operation: "configure-publisher-source", stage: "compatibility", code: "invalid-publication" });
    }
  }
  hive.onOverview((accepted) => {
    acceptedCount = accepted;
    updateExploreEmpty();
  });

  function savedFoundingPublication() {
    return foundingSource && reports.find(({ source }) => source?.kind === "publisher" &&
      source.address === foundingSource.name && source.expectedPublisher === foundingSource.wallet &&
      source.checkpoint === foundingSource.checkpoint);
  }

  function renderLocalEvidence() {
    if (get("community-storage").closest("[hidden]")) return;
    const evidence = companion.localPreservationSummary();
    const status = get("community-local-status");
    status.textContent = !evidence ? "Connect IPFS Desktop in your local PinHive session to see recent checks." : evidence.checked ?
      `Checked ${evidence.checked} distinct ${evidence.checked === 1 ? "root" : "roots"} on this node in the past minute.` :
      "No current checks on this node. Check a CID below or open My Pins.";
    get("community-local-pins").textContent = evidence?.checked ? String(evidence.pinned) : "—";
    get("community-local-size").textContent = evidence?.sized ? formatStorageSize(evidence.bytes) : "—";
    get("community-local-contributions").textContent = evidence?.recorded ?? "—";
    const checkedAt = get("community-local-time");
    checkedAt.hidden = !evidence?.lastCheck;
    if (!checkedAt.hidden) {
      const date = new Date(evidence.lastCheck);
      const time = element("time", date.toLocaleString());
      time.dateTime = date.toISOString();
      checkedAt.replaceChildren("Last verified pin check ", time);
    }
    const coverage = get("community-local-coverage");
    coverage.hidden = !evidence?.pinned;
    coverage.textContent = evidence?.pinned ?
      `${evidence.sized} of ${evidence.pinned} recursive pins measured. Shared blocks may be counted for each root.` : "";
    localCheckForm.hidden = !evidence;
    localCheckButton.disabled = !evidence || Boolean(localCheck);
  }

  localCheckForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (localCheck || localCheckForm.hidden) return;
    const input = get("community-local-cid");
    let cid;
    try { cid = parseCid(input.value).cid; }
    catch (error) {
      showMessage(localCheckMessage, error.message, true);
      return;
    }
    const controller = new AbortController();
    localCheck = controller;
    renderLocalEvidence();
    localCheckForm.setAttribute("aria-busy", "true");
    showMessage(localCheckMessage, "Checking this node offline…");
    try {
      const nextAt = await reserveVerifyPin({ scope: cidIdentity(cid) }, controller.signal);
      if (nextAt) {
        showMessage(localCheckMessage, cooldownMessage(nextAt));
        return;
      }
      const state = await companion.checkLocalPreservation(cid, controller.signal);
      if (!controller.signal.aborted) showMessage(localCheckMessage, `Last result · ${describeLocalPin(state)}`);
    } catch (error) {
      if (!controller.signal.aborted) showMessage(localCheckMessage, error.message, true);
    } finally {
      if (localCheck === controller) {
        localCheck = undefined;
        localCheckForm.removeAttribute("aria-busy");
        renderLocalEvidence();
      }
    }
  });

  function renderCommunityRequestHistory(entries) {
    const daySeconds = 86400;
    const counts = new Map();
    for (const { envelope, status } of entries) {
      if (status !== "verified" && status !== "expired") continue;
      const day = Math.floor(envelope.request.createdAt / daySeconds);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    const history = get("community-request-history");
    history.hidden = counts.size === 0;
    if (history.hidden) return;
    const last = Math.max(...counts.keys());
    const days = Array.from({ length: 7 }, (_, index) => last - 6 + index);
    const maximum = Math.max(...days.map((day) => counts.get(day) ?? 0));
    const formatDay = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "short", day: "numeric" });
    get("community-request-days").replaceChildren(...days.map((day) => {
      const label = formatDay.format(day * daySeconds * 1000);
      const count = counts.get(day) ?? 0;
      const item = element("li");
      const bar = element("span", "", "community-request-bar");
      bar.setAttribute("aria-hidden", "true");
      bar.style.setProperty("--request-share", (count / maximum * 100) + "%");
      item.append(element("span", String(count), "community-request-count"), bar, element("span", label));
      return item;
    }));
  }

  function renderCommunityStorage() {
    clearTimeout(communityExpirationTimer);
    if (get("community-storage").closest("[hidden]")) return;
    const report = savedFoundingPublication() ?? bundledCommunityReport;
    const checked = get("community-storage-verified");
    const mix = get("community-storage-request-mix");
    const activeCount = get("community-storage-active");
    if (!report) {
      activeCount.textContent = "—";
      activeCount.setAttribute("aria-label", "Unavailable");
      get("community-storage-publication").textContent = "No verified Founding Hive publication available.";
      checked.textContent = "—";
      checked.setAttribute("aria-label", "Unavailable");
      mix.hidden = true;
      get("community-request-history").hidden = true;
      return;
    }
    const now = currentUnixTime();
    const { active, expired } = publicationRequestCounts(report.entries, now);
    activeCount.textContent = String(active);
    activeCount.removeAttribute("aria-label");
    get("community-storage-publication").textContent = "Founding Hive · verified revision " + report.feed.sequence +
      (report.source.lastNameCheckAt ? "" : " · trusted checkpoint");
    const verifiedAt = new Date(report.source.lastRefreshAt);
    const time = element("time", verifiedAt.toLocaleString());
    time.dateTime = verifiedAt.toISOString();
    checked.replaceChildren(time);
    checked.removeAttribute("aria-label");
    const total = active + expired;
    mix.hidden = total === 0;
    const share = get("community-storage-request-share");
    share.max = Math.max(1, total);
    share.value = active;
    get("community-storage-request-counts").textContent = active + " active · " + expired + " expired";
    renderCommunityRequestHistory(report.entries);
    const expiry = report.entries.reduce((next, { envelope }) => envelope.request.expiresAt > now ?
      Math.min(next, envelope.request.expiresAt) : next, Infinity);
    if (Number.isFinite(expiry)) {
      communityExpirationTimer = setTimeout(renderCommunityStorage, Math.min(2_147_483_647, expiry * 1000 - Date.now()));
    }
  }

  async function enterCommunityStorage() {
    renderLocalEvidence();
    renderCommunityStorage();
    if (!foundingSource || savedFoundingPublication() || communityCheckpointChecked) return;
    communityCheckpointChecked = true;
    try {
      // Storage can verify the exact bundled checkpoint without saving a subscription or contacting a gateway.
      const asset = await import("./founding-checkpoint.js");
      if (asset.checkpointCid !== foundingSource.checkpoint) return;
      const { name, wallet, checkpoint } = foundingSource;
      const { report, source } = await publisherCheckpoint(name, wallet, checkpoint,
        async () => ({ text: decodeFeedBytes(asset.checkpointBytes) }));
      bundledCommunityReport = { ...report, source };
      renderCommunityStorage();
    } catch {
      reportDiagnostic({ severity: "warning", component: "discovery", operation: "read-publisher-checkpoint",
        stage: "compatibility", code: "invalid-publication" });
    }
  }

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
  }, setPublicationStep);

  function currentPublication(report) {
    return report && latestPublication?.text === report.text ? { ...report, publication: latestPublication.evidence } : report;
  }

  function publishAction(report, status, context) {
    if (companion.publicOnly) return;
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
      const discovered = entry.sources.some((report) => publicationStatus(report) !== "Included in a saved collection");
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
      const linked = inspectedRequest === requestCardId(entry);
      if (!linked && normalized !== requestedCid && ![request.title, request.cid, normalized, request.requester, requesterEns(entry, local, identity)]
          .some((value) => typeof value === "string" && value.toLowerCase().includes(term))) continue;
      if (!linked && (filter.value === "invalid" || (filter.value === "verified" && (conflict || expired)) ||
          (filter.value === "needs-pin" && (conflict || expired || volunteer.observedPin(normalized)?.state === "pinned")) ||
          (filter.value === "conflict" && !conflict) || (filter.value === "expired" && !expired))) continue;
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
    updateExploreEmpty();
  }

  function updateExploreEmpty() {
    if (!exploreEmpty.hidden) {
      const activeOnly = filter.value === "verified" && !search.value.trim() && candidates.length > 0;
      const filtering = Boolean(search.value.trim() || !["all", "verified"].includes(filter.value));
      get("explore-empty-heading").textContent = activeOnly ? "No active community requests" :
        filtering ? "No matching Pin Requests" : "No published Pin Requests discovered";
      get("explore-empty-message").textContent = activeOnly ? "Open All requests to see publication history." :
        filtering ? "Try another search or clear your filters." :
        acceptedCount > 0 ? "Founding Hive has accepted requests. This list shows requests included in a discovered publication." :
          foundingSource ? "Use the Founding Hive check above to look for a verified publication." :
            "Use Manage Sources to find a publication, import a file, or follow a publisher.";
      exploreEmptyAction.textContent = activeOnly ? "Show all requests" : filtering ? "Clear filters" : "Find Published Pin Requests";
    }
  }

  function renderFeeds() {
    renderFeedList(savedFeedList, reports.filter((report) => report.source?.kind !== "local"),
      storageStatus, get("saved-feeds-panel").querySelector("summary"), "No sources saved in this browser.");
    const saved = reports.filter((report) => report.source?.kind === "local" || report.publication);
    const count = saved.filter((report) => currentPublication(report).publication).length;
    const readable = historyReadable && !reports.some(({ error }) => error);
    get("hive-publications-count").textContent = readable ? String(count) : "—";
    get("hive-publications-count-description").textContent = readable ?
      count + " publications verified on a local node" : "Confirmed publication count unavailable";
    publicationCards.render(saved.map((report) => savedPublicationCard(currentPublication(report))));
    if (!saved.length) publicationList.replaceChildren(element("p", "No publications saved in this browser.", "record-note muted-note"));
  }

  function savedPublicationCard(report) {
    const { feed, publication, publisherAddress, entries } = report;
    const title = feed.publisher?.name || "Pin Request collection";
    const revision = feed.sequence ? `Revision ${feed.sequence}` : "Unversioned";
    const message = element("p", "", "form-message publication-verification-message");
    message.setAttribute("role", "status");
    const copy = cardIconButton("copy", "Copy Publication CID",
      (event) => void runAction(event, publicationStatusMessage, async () => {
        await copyText(await publicationCid(report), "Publication CID", copy);
      }));
    const share = cardIconButton("share", "Share publication",
      (event) => void runAction(event, publicationStatusMessage, async () => {
        await sharePublication(title, await publicationCid(report), share);
      }));
    const card = createContentCard({ key: feed.feedId, title, detailsLabel: "Publication details", referenceActions: [copy, share] });
    card.header.classList.add("publication-card");
    card.panel.classList.add("publication-card-panel");
    card.titleLine.append(element("span", revision, "publication-revision"));
    const state = element("span", publication ? "Published to IPFS" :
      publisherAddress ? "Saved signed draft" : "Saved unsigned draft", "publication-state");
    state.dataset.verified = String(Boolean(publication));
    card.summary.before(state);
    card.summary.textContent = `${reportSummary(entries, { compact: true })} · ${formatRequestDate(feed.createdAt)}`;

    card.onExpand = () => {
      const reference = element("code", "", "cid-value raw-feed-cid");
      void Promise.resolve(publicationCid(report)).then((cid) => {
        reference.textContent = cid;
      }).catch(() => { reference.textContent = "Publication CID unavailable"; });
      const verify = action("Verify publication", (event) => void runAction(event, message, async () => {
        showMessage(message, "Verifying the exact saved snapshot…");
        const result = await verifySavedPublication(report, companion.canReadOffline ? companion.readPublication : undefined);
        const localNotes = {
          unchecked: "IPFS Desktop block unchecked", unavailable: "Offline block check unavailable",
          missing: "Offline block unavailable on IPFS Desktop", mismatch: "Offline block did not match the publication CID",
          verified: "Matching bytes read from IPFS Desktop’s offline block store"
        };
        showMessage(message, `Browser copy verified · ${result.signed ? "publisher and request signatures verified" :
          "request signatures verified, publisher unsigned"}. ${localNotes[result.local]}. Public availability unverified.`,
        result.local === "mismatch");
      }));
      const details = reportCard(report, {
        onRemove: (event) => void runAction(event, publicationStatusMessage, async () => {
          await store.remove(feed.feedId, "publication");
          await reload();
          showMessage(publicationStatusMessage, "Saved copy removed from this browser.");
        }),
        status: publicationStatusMessage, reportConflict, sizeBadge: volunteer.sizeBadge, openExport,
        onPublish: publishAction(report, publicationStatusMessage), inspectPublication, inPublicationPanel: true
      });
      card.panel.append(element("p", "Publication CID", "record-note muted-note"), reference);
      if (publication) card.panel.append(element("p", "Saved local verification receipt · Public reachability unverified", "record-note muted-note"));
    card.panel.append(verify, message, details);
    if (publisherAddress) volunteer.connectPublication?.(card.panel, report, () => publicationCid(report));
      card.onExpand = undefined;
    };
    return card;
  }

  function renderFeedList(list, visibleReports, message, fallback, emptyText) {
    const expanded = new Set([...list.querySelectorAll(".request-card-details[open]")].map((details) => details.parentElement.dataset.feedId));
    const focused = document.activeElement;
    const focusedFeed = list.contains(focused) ? focused.closest(".feed-card") : null;
    const cards = visibleReports.map((report) => {
      async function remove() {
        await store.remove(report.feed?.feedId ?? report.id, "source");
        await reload();
        showMessage(message, "Saved copy removed from this browser.");
      }
      const onRemove = (event) => void runAction(event, message, remove);
      if (report.error) {
        const card = element("article", null, "cid-card");
        card.append(element("h4", "Unreadable saved copy"), element("p", report.error, "record-note"));
        if (report.id) card.append(action("Remove saved copy", onRemove));
        return card;
      }
      const onRefresh = ["ipfs", "publisher"].includes(report.source.kind) ? (event) => void runAction(event, message, async () => {
        await gatewayLookup(async (lookup, signal) => {
          showMessage(message, "Checking for published Pin Requests…");
          if (report.source.kind === "publisher") {
            const updated = await store.refreshPublisher(report, lookup, { signal });
            await reload();
            showMessage(message, `Publisher checked · publication version ${updated.feed.sequence}.`);
            return;
          }
          const { text, source } = await lookup("ipfs", report.source.address);
          await store.refresh(report, text, source, Date.now(), { signal });
          await reload();
          showMessage(message, "Publication checked. CID bytes and signatures verified.");
        });
      }) : null;
      const displayed = currentPublication(report);
      return reportCard(displayed, {
        expanded: expanded.has(report.feed.feedId),
        onRemove, onRefresh, status: message, reportConflict, sizeBadge: volunteer.sizeBadge, openExport,
        inspectPublication,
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
    renderCommunityStorage();
    historyReadable = !readError;
    updatePublicationVersion();
    candidates = groupCommunityRequests(reports);
    conflictingIds = new Set(candidates.filter(({ conflict }) => conflict).map(({ id }) => id));
    onDiscoveredTitles(new Map(candidates.filter(({ conflict, status }) => !conflict && ["verified", "expired"].includes(status))
      .map(({ envelope: { request } }) => [cidIdentity(request.cid), request.title])));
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
      control.disabled = target === createForm && !selections.size;
    }
  }

  function submit(form, message, perform) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void runAction(event, message, perform);
    });
  }

  async function gatewayLookup(perform, { automatic = false } = {}) {
    if (gatewayOperation) throw new Error("A publication lookup is already running.");
    const controller = new AbortController();
    const deadline = AbortSignal.timeout(55_000);
    const signal = AbortSignal.any([controller.signal, deadline]);
    gatewayOperation = controller;
    if (automatic) automaticFoundingCheck = controller;
    const opener = document.activeElement;
    refreshFounding.disabled = true;
    refreshCommunity.disabled = true;
    showMessage(retrievalProgress, "Checking publication sources…");
    retrieval.hidden = false;
    const lookup = (kind, input, { reuseSaved = false, knownCid, timeoutMs } = {}) => discoverFeed(kind, input, { signal, knownCid, timeoutMs,
      configuredName: foundingSource?.name,
      readLocal: reuseSaved ? async (cid, cancellation) => {
        const saved = reports.find(({ source, publication }) =>
          source?.cid === cid || (source?.kind === "ipfs" && source.address === cid) || publication?.cid === cid);
        if (saved) return encoder.encode(saved.text);
        if (cid === foundingSource?.checkpoint) {
          const asset = await import("./founding-checkpoint.js").catch(() => null);
          cancellation.throwIfAborted();
          if (asset?.checkpointCid === cid) return asset.checkpointBytes;
        }
        return companion.canReadOffline ? companion.readPublication(cid, cancellation) : null;
      } : companion.canReadOffline ? companion.readPublication : undefined,
      onProgress: (message) => showMessage(retrievalProgress, message) });
    try {
      const nextAt = await reservePublicationDiscovery({ automatic }, signal);
      if (nextAt) throw Object.assign(new Error(cooldownMessage(nextAt)), { code: "resource-cooldown" });
      return await perform(lookup, signal);
    } catch (error) {
      if (controller.signal.aborted) throw new DOMException("Publication lookup cancelled.", "AbortError");
      if (deadline.aborted) {
        reportDiagnostic({ severity: "warning", component: "discovery", operation: "retrieve-publication", stage: "response", code: "gateway-timeout" });
        throw new Error("Publication lookup timed out.");
      }
      throw error;
    } finally {
      const restoreFocus = document.activeElement === cancelLookup;
      retrieval.hidden = true;
      refreshFounding.disabled = refreshCommunity.disabled = discovering;
      gatewayOperation = null;
      if (automaticFoundingCheck === controller) automaticFoundingCheck = null;
      if (restoreFocus) requestAnimationFrame(() => {
        if (document.activeElement !== document.body && document.activeElement !== cancelLookup) return;
        const available = (control) => control?.isConnected && control.getClientRects().length && !control.disabled;
        (available(opener) ? opener : available(refreshFounding) ? refreshFounding : sourceTools.querySelector("summary")).focus();
      });
    }
  }
  cancelLookup.addEventListener("click", () => gatewayOperation?.abort());

  function showVerifiedFoundingStatus(report) {
    const active = report.entries.some(({ envelope }) => envelope.request.expiresAt > currentUnixTime());
    showMessage(foundingStatus, `Founding Hive publication verified · version ${report.feed.sequence}.${active ? "" : " No active Founding Hive requests."}`);
  }

  let discovering = false;
  async function discoverFoundingPublication(force = false) {
    if (!foundingSource || discovering || gatewayOperation || (!force && (automaticLookupAttempted || document.hidden))) return;
    discovering = true;
    refreshFounding.disabled = refreshCommunity.disabled = true;
    communityStatus.hidden = false;
    showMessage(communityStatus, "Checking the signed request publication…");
    automaticLookupAttempted = true;
    const { name, wallet, checkpoint } = foundingSource;
    let trusted = savedFoundingPublication();
    try {
      trusted ??= (await store.list()).find(({ source }) => source?.kind === "publisher" &&
        source.address === name && source.expectedPublisher === wallet && source.checkpoint === checkpoint);
      if (!force && trusted) {
        const elapsed = Date.now() - trusted.source.lastNameCheckAt;
        if (elapsed >= 0 && elapsed < 15 * 60_000) {
          showFoundingEvidence(trusted);
          showVerifiedFoundingStatus(trusted);
          return;
        }
      }
      if (!force && document.hidden) return;
      showMessage(foundingStatus, "Discovering community publications…");
      await gatewayLookup(async (lookup, signal) => {
        showFoundingEvidence(trusted);
        if (!trusted) {
          trusted = await store.follow(name, wallet, checkpoint, lookup, { configured: true, signal });
          showFoundingEvidence(trusted);
          await reload();
        }
        showMessage(foundingStatus, `Loading the latest publication. Showing verified version ${trusted.feed.sequence} meanwhile.`);
        trusted = await store.refreshPublisher(trusted, lookup, { signal });
        showFoundingEvidence(trusted);
        await reload();
        if (foundingRefreshFailed) {
          foundingRefreshFailed = false;
          reportDiagnostic({ severity: "information", component: "discovery", operation: "refresh-publisher",
            stage: "verified-result", code: "publisher-refresh-recovered" });
        }
      }, { automatic: !force });
      showVerifiedFoundingStatus(trusted);
    } catch (error) {
      if (error.code === "resource-cooldown") {
        showMessage(foundingStatus, trusted ? `Showing the last verified Founding Hive publication. ${error.message}` : error.message);
        return;
      }
      if (trusted && error.name !== "AbortError") {
        foundingRefreshFailed = true;
        reportDiagnostic({ severity: "warning", component: "discovery", operation: "refresh-publisher",
          stage: "response", code: "verified-publication-retained" });
      }
      const invalid = ["invalid-publication", "publication-cid-mismatch", "signature-verification-failed",
        "publisher-continuity-failed", "response-too-large"].includes(error.code);
      const unavailable = error.code === "gateway-rate-limited" ? "Latest publication unavailable. Try again after the gateway cooldown." :
        error.code ? "Latest publication unavailable." : `Latest publication unavailable. ${error.message}`;
      const outcome = error.name === "AbortError" ? error.message : invalid ? `Publication verification failed. ${error.message}` : unavailable;
      showMessage(foundingStatus, trusted ? `Showing the last verified Founding Hive publication. ${outcome}` : outcome,
        error.name !== "AbortError");
    } finally {
      discovering = false;
      refreshFounding.disabled = refreshCommunity.disabled = Boolean(gatewayOperation);
      showMessage(communityStatus, foundingStatus.textContent, foundingStatus.classList.contains("error"));
    }
  }
  function showFoundingEvidence(report) {
    const evidence = get("founding-publication-evidence");
    evidence.hidden = !report;
    evidence.textContent = report ? `Displayed revision ${report.feed.sequence} · verified ${formatRequestDate(
      Math.floor(report.source.lastRefreshAt / 1000))}` : "";
  }
  refreshFounding.addEventListener("click", () => void discoverFoundingPublication(true));
  refreshCommunity.addEventListener("click", () => void discoverFoundingPublication(true));

  function updatePublicationVersion({ reset = false } = {}) {
    const signed = Boolean(signPublisher?.checked);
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
    composer.open = true;
    if (publication.pending()) return;
    if (!requestId && previewReport && !previewSaved && previewContext?.revision === composerRevision) {
      showComposerStage("review");
      return;
    }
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
  newPublication.addEventListener("click", () => openComposer());
  composer.addEventListener("toggle", () => {
    newPublication.setAttribute("aria-expanded", String(composer.open));
    resetDisclosures(composer.open ? publicationHistory : composer);
    if (!composer.open && composer.contains(document.activeElement)) newPublication.focus({ preventScroll: true });
  });


  function showComposerStage(stage, focus = true) {
    const main = get("main-content");
    const changed = currentStage !== stage;
    if (changed) {
      stageScroll.set(currentStage, main.scrollTop);
      resetDisclosures(stages[currentStage]);
    }
    currentStage = stage;
    setPublicationStep(stage === "review" && currentPublication(previewReport)?.publication ? "result" : stage);
    for (const [name, region] of Object.entries(stages)) region.hidden = stage !== name;
    resumePreview.hidden = !previewReport;
    if (focus && composer.open && !composer.closest("[hidden]")) {
      if (changed) main.scrollTop = stageScroll.get(stage) ?? 0;
      stages[stage].querySelector("h3").focus({ preventScroll: true });
    }
  }

  function setPublicationStep(stage) {
    const steps = {
      selection: [1, "Select Pin Requests"], identity: [2, signPublisher ? "Identify publisher and sign" : "Identify the publisher"],
      review: [3, "Review publication"], publish: [4, "Confirm and publish to IPFS"], result: [5, "Publication result"]
    };
    const [value, label] = steps[stage];
    const total = companion.publicOnly ? 3 : 5;
    get("publication-step-progress").max = total;
    get("publication-step-progress").value = value;
    showMessage(get("publication-step-label"), `Step ${value} of ${total} · ${label}`);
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
      const envelope = available.get(id)?.envelope;
      if (!envelope) continue;
      const root = cidIdentity(envelope.request.cid);
      const size = volunteer.measuredSize(root) ?? (publisherRecords ? hive.measuredRequestSize(envelope) : null);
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
    nextStage.disabled = sourceLoading || selections.size < 1 || selections.size > MAX_FEED_REQUESTS;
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
    choices.replaceChildren(...options);
    if (focusedId) options.find((option) => option.firstChild.value === focusedId)?.firstChild.focus({ preventScroll: true });
    if (!options.length && !sourceLoading) choices.append(element("p", publisherRecords ? "The Founding Hive has no accepted, active pin requests." :
      "Save a signed pin request to start a publication.", "record-note muted-note"));
    get("feed-create-button").disabled = !selections.size || pendingActions.has(createForm);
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
      onSave, openExport, inspectPublication, continuity: previewContext.continuity,
      publishedInSession: latestPublication?.text === report.text,
      admissionSize: hive.measuredRequestSize,
      onPublish: stale || report.publication ? undefined : publishAction(report, createStatus, previewContext),
      returnToPublications: report.publication ? () => {
        composer.open = false;
        newPublication.focus();
      } : undefined,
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
    if (previewReport && previewContext?.revision === composerRevision && !currentPublication(previewReport).publication) {
      showComposerStage("review");
      return;
    }
    if (previewReport && !previewSaved) throw new Error("Save or discard the current preview before preparing another one.");
    if (!validateSelection()) return;
    const expected = composerRevision;
    const ids = [...selections.keys()];
    let publisher = {};
    /* WALLET ONLY */
    if (signPublisher?.checked) publisher = preparePublisherSignature();
    /* END WALLET ONLY */
    if (!publisher.publisherAddress && get("sign-feed-publisher")?.checked) {
      throw new Error("Publisher signing is unavailable here.");
    }
    const records = publisherRecords ?? localRecords;
    const envelopes = ids.map((id) => records.get(id).envelope);
    const acceptedExpiry = publisherRecords ? Math.min(...envelopes.map(({ request }) => request.expiresAt)) : Infinity;
    const name = publisherName.value;
    let options = { previousFeedId: previousId.value };
    let plan;
    let continuity = "Unsigned snapshot";
    /* WALLET ONLY */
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
        continuity = sequence === 1 ? "First revision" : known ? "Verified against saved predecessor" : "Predecessor specified · continuity unverified";
      } else {
        plan = await readPublicationPlan(publisher.publisherAddress);
        if (expected !== composerRevision) return;
        if (plan.manual) throw new Error(`${plan.message} Open Advanced Publishing Details to select a history.`);
        options = plan;
        continuity = plan.sequence === 1 ? "First revision" : "Verified against saved publication history";
      }
      showMessage(createStatus, "Approve the Pin Request Publisher signature in your wallet…");
    }
    /* END WALLET ONLY */
    const context = { revision: expected, publisher: publisher.publisherAddress, plan, acceptedExpiry, continuity };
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
    showMessage(createStatus, publisher.publisherAddress ?
      "Publisher signature verified. Review the publication, then confirm it separately." : "Pin Request preview ready. Publishing requires confirmation.");
    if (publisher.publisherAddress) notify("Publisher signature verified.", { type: "success", duration: 4000, key: "publication-signature", announce: false });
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
    const input = get("feed-discover-address").value;
    const target = kind === "ipfs" ? parseRawFeedCid(input) : parseIpnsName(input);
    const expected = kind === "ipfs" ? get("feed-expected-publisher").value.trim() : "";
    const expectedPublisher = expected ? normalizePublisherAddress(expected) : null;
    await gatewayLookup(async (lookup, signal) => {
      showMessage(discoverStatus, "Looking for the publication…");
      const { text, source } = await lookup(kind, target);
      if (source.kind === "ipfs") {
        source.lastRefreshAt = source.subscribedAt = Date.now();
        if (expectedPublisher) source.expectedPublisher = expectedPublisher;
      }
      const report = await store.save(text, source, { signal });
      await reload();
      const evidence = source.kind === "ipfs" ? "CID bytes verified." : "Network source unverified.";
      showMessage(discoverStatus, `Pin Request Feed fetched and saved locally. ${evidence} ${reportSummary(report.entries)}.`);
    });
  });
  const followForm = get("feed-follow-form");
  const followStatus = get("feed-follow-message");
  submit(followForm, followStatus, async () => {
    const { name, wallet, checkpoint } = configuredPublisher({ name: get("feed-follow-name").value,
      wallet: get("feed-follow-wallet").value, checkpoint: get("feed-follow-checkpoint").value });
    await gatewayLookup(async (lookup, signal) => {
      showMessage(followStatus, "Verifying your publisher checkpoint…");
      const saved = await store.follow(name, wallet, checkpoint, lookup, { signal });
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
    inspectedRequest = link.hash.slice(1);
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
    resetDisclosures(sourceTools.open ? get("explore-discovery") : sourceTools);
    if (!sourceTools.closest("[hidden]") && (sourceTools.open || sourceTools.contains(document.activeElement))) {
      get("main-content").scrollTop = 0;
    }
  });
  get("explore-tab").addEventListener("click", () => { sourceTools.open = false; });

  exploreEmptyAction.addEventListener("click", () => {
    if (search.value.trim() || !["all", "verified"].includes(filter.value) || (filter.value === "verified" && candidates.length)) {
      const showHistory = filter.value === "verified" && !search.value.trim();
      search.value = "";
      filter.value = showHistory ? "all" : "verified";
      renderRequests();
      search.focus();
    } else {
      sourceTools.open = true;
      sourceTools.querySelector("summary").focus();
    }
  });

  function applyFilters() {
    inspectedRequest = undefined;
    renderRequests();
  }
  bindSearchToolbar(search, filter, applyFilters);
  sort.addEventListener("change", renderRequests);
  get("show-unverified-pins").addEventListener("click", () => {
    filter.value = "needs-pin";
    applyFilters();
    filter.focus();
  });
  window.addEventListener("storage", ({ key }) => {
    if (key === FEED_STORAGE_KEY || key === null) void reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void reload();
      if (!get("community-feeds").hidden) void discoverFoundingPublication();
    } else automaticFoundingCheck?.abort();
  });
  void reload();

  return {
    openComposer,
    setAuditActive,
    enterCommunityStorage,
    leaveCommunityStorage() {
      clearTimeout(communityExpirationTimer);
      localCheck?.abort();
      localCheck = undefined;
      localCheckForm.removeAttribute("aria-busy");
      showMessage(localCheckMessage, "");
    },
    refreshLocalEvidence: renderLocalEvidence,
    enterExplore: () => void discoverFoundingPublication(),
    async refreshPublicPublication() {
      if (!foundingSource) return "Public publication discovery is unavailable.";
      if (gatewayOperation) return "A publication lookup is already running.";
      await discoverFoundingPublication(true);
      return foundingStatus.textContent;
    },
    resumePublicationReview: publication.resumeReview,
    leaveExplore() {
      automaticFoundingCheck?.abort();
      if (inspectedRequest) applyFilters();
    },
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
        if (signPublisher?.checked) composerChanged();
        manualVersion.checked = false;
        updatePublicationVersion({ reset: Boolean(signPublisher?.checked) });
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
