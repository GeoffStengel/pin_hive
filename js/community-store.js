import { cidIdentity, isKuboPeerId, parseCid } from "./cid.js";
import { decodeFeedBytes, isFeedId, MAX_FEED_BYTES, normalizePublisherAddress, parseFeedJson } from "./feeds.js";
import { feedBlockCid, parseIpnsName, parseRawFeedCid } from "./gateway.js";
import { discoverPublisherUpdate, publisherCheckpoint, verifyPublisherSnapshot } from "./followed-feed.js";

export const FEED_STORAGE_KEY = "pinhive-feeds-v1";
export const PIN_TRACKING_KEY = "pinhive-pin-tracking-v1";
export const PIN_CONTRIBUTIONS_KEY = "pinhive-pin-contributions-v2";
export const LEGACY_PIN_CONTRIBUTIONS_KEY = "pinhive-pin-contributions-v1";
export const CONTENT_NAMES_KEY = "pinhive-content-names-v1";
export const REMOTE_REPORTS_KEY = "pinhive-remote-reports-v1";
export const TRACKING_STATUSES = Object.freeze({
  interested: "Interested", planning: "Planning to pin", attempted: "Pinning attempted", pinned: "Self-reported pinned"
});
const encoder = new TextEncoder();

/* START: Versioned, bounded browser collections */
function localCollection(key, label, maxItems, maxBytes, getStorage, locks, { version = 1, readPrevious } = {}) {
  function read(storage) {
    const raw = storage.getItem(key);
    if (raw === null) return readPrevious?.(storage) ?? [];
    try {
      if (raw.length > maxBytes || encoder.encode(raw).length > maxBytes) throw new Error("Collection too large");
      const data = JSON.parse(raw);
      if (data?.version === version && Array.isArray(data.records) && data.records.length <= maxItems) return data.records;
    } catch {
      // Leave unrecognized data intact for recovery.
    }
    throw new Error(`Saved ${label} could not be read. The original browser data was kept.`);
  }

  function store(storage, records) {
    const text = JSON.stringify({ version, records });
    if (records.length > maxItems || encoder.encode(text).length > maxBytes) {
      throw new Error(`The ${label} storage limit was reached. Remove a saved entry and try again.`);
    }
    try {
      storage.setItem(key, text);
    } catch {
      throw new Error(`The browser could not save ${label}. Check its storage quota and permissions.`);
    }
  }

  return {
    read: () => read(getStorage()),
    async change(update) {
      const perform = () => {
        const storage = getStorage();
        store(storage, update(read(storage)));
      };
      return locks ? locks.request(`${key}:write`, perform) : perform();
    }
  };
}
/* END: Versioned, bounded browser collections */

/* START: Saved feeds and source evidence */
async function validateSource(source, { text, publisherAddress }) {
  if (["local", "imported"].includes(source?.kind)) return { kind: source.kind };
  if (source?.kind === "ipfs" && source.address === await feedBlockCid(encoder.encode(text))) {
    const validated = { kind: "ipfs", address: source.address };
    if (Object.hasOwn(source, "expectedPublisher")) {
      const expected = normalizePublisherAddress(source.expectedPublisher);
      if (publisherAddress !== expected) {
        throw new Error("The snapshot has no verified signature from your selected publisher.");
      }
      validated.expectedPublisher = expected;
    }
    for (const field of ["subscribedAt", "lastRefreshAt"]) {
      if (!Object.hasOwn(source, field)) continue;
      const time = source[field];
      if (!Number.isSafeInteger(time) || time < 1 || time > 8.64e15) {
        throw new Error("Saved feed timestamps are invalid.");
      }
      validated[field] = time;
    }
    return validated;
  }
  if (source?.kind === "ipns" && source.address === parseIpnsName(source.address)) {
    return { kind: "ipns", address: source.address };
  }
  if (source?.kind === "publisher" && source.address === parseIpnsName(source.address) &&
      Number.isSafeInteger(source.lastRefreshAt) && source.lastRefreshAt > 0 && source.lastRefreshAt <= 8.64e15) {
    const expectedPublisher = normalizePublisherAddress(source.expectedPublisher);
    const checked = await verifyPublisherSnapshot(text, expectedPublisher);
    if (checked.cid !== source.cid) throw new Error("Saved publisher snapshot bytes do not match its CID.");
    const checkpoint = source.checkpoint === undefined ? undefined : parseRawFeedCid(source.checkpoint);
    const lastNameCheckAt = source.lastNameCheckAt;
    if (lastNameCheckAt !== undefined && (!Number.isSafeInteger(lastNameCheckAt) || lastNameCheckAt < 1 ||
        lastNameCheckAt > source.lastRefreshAt)) throw new Error("Saved name check timestamp is invalid.");
    return { kind: "publisher", address: source.address, expectedPublisher, cid: checked.cid, lastRefreshAt: source.lastRefreshAt,
      ...(checkpoint ? { checkpoint } : {}), ...(lastNameCheckAt ? { lastNameCheckAt } : {}) };
  }
  throw new Error("Saved feed source information is invalid.");
}

export function createFeedStore(
  getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks
) {
  const collection = localCollection(FEED_STORAGE_KEY, "community feeds", 12, 1536 * 1024, getStorage, locks);
  async function validatePublication(value, text) {
    if (value === undefined) return undefined;
    if (!isKuboPeerId(value?.nodeId) || !Number.isSafeInteger(value?.observedAt) ||
        value.observedAt < 1 || value.observedAt > 8.64e15 || value.cid !== await feedBlockCid(encoder.encode(text))) {
      throw new Error("The saved publication evidence is invalid.");
    }
    return { cid: value.cid, nodeId: value.nodeId, observedAt: value.observedAt };
  }
  return {
    async list() {
      return Promise.all(collection.read().map(async (record) => {
        try {
          const report = await parseFeedJson(record?.text);
          if (record.id !== report.feed.feedId) throw new Error("Saved feed identifier does not match.");
          const source = await validateSource(record.source, report);
          const publication = await validatePublication(record.publication, record.text).catch(() => undefined);
          return { ...report, source, ...(publication ? { publication } : {}) };
        } catch (error) {
          const id = isFeedId(record?.id) ? record.id : null;
          return { id, error: error.message };
        }
      }));
    },
    async save(text, source, { signal } = {}) {
      const report = await parseFeedJson(text);
      const verifiedSource = await validateSource(source, report);
      const id = report.feed.feedId;
      await collection.change((records) => {
        signal?.throwIfAborted();
        const index = records.findIndex((record) => record?.id === id);
        if (index < 0) return [{ id, text, source: verifiedSource }, ...records];
        const existing = records[index];
        if (verifiedSource.kind !== "ipfs" || existing.text !== text ||
            existing.source?.kind === "publisher" || (existing.source?.kind === "ipfs" && existing.source.subscribedAt)) {
          throw new Error("This feed is already saved locally.");
        }
        return records.map((record, position) => position === index ? { ...record, source: verifiedSource } : record);
      });
      return { ...report, source: verifiedSource };
    },
    async recordPublication(text, evidence) {
      const { feed } = await parseFeedJson(text);
      const publication = await validatePublication(evidence, text);
      const id = feed.feedId;
      await collection.change((records) => {
        const existing = records.find((record) => record?.id === id);
        if (!existing) return [{ id, text, source: { kind: "local" }, publication }, ...records];
        if (existing.text !== text) throw new Error("This browser saved a different byte representation of this feed.");
        return records.map((record) => record === existing ? { ...record, publication } : record);
      });
    },
    async follow(name, wallet, checkpoint, lookup, { configured = false, signal } = {}) {
      const { report, source } = await publisherCheckpoint(name, wallet, checkpoint, lookup);
      if (configured) source.checkpoint = source.cid;
      const id = report.feed.feedId;
      await collection.change((records) => {
        signal?.throwIfAborted();
        const subscription = records.find((record) => record.source?.kind === "publisher" &&
          record.source.address === source.address && record.source.expectedPublisher === source.expectedPublisher);
        if (subscription) {
          if (configured && subscription.id === id && subscription.text === report.text && !subscription.source.checkpoint) {
            Object.assign(source, subscription.source, { checkpoint: source.cid });
            return records.map((record) => record === subscription ? { ...record, source } : record);
          }
          throw new Error("You already follow this publisher at that name.");
        }
        const existing = records.find((record) => record.id === id);
        if (configured && existing?.text === report.text && existing.source?.kind !== "publisher") {
          return records.map((record) => record === existing ? { ...record, source } : record);
        }
        if (records.some((record) => record.id === id)) throw new Error("This checkpoint is already saved. Remove the duplicate before following.");
        return [{ id, text: report.text, source }, ...records];
      });
      return { ...report, source };
    },
    async refreshPublisher(previous, lookup, { signal } = {}) {
      if (previous.source.kind !== "publisher") throw new Error("Choose a followed publisher.");
      const { report, source } = await discoverPublisherUpdate(previous, lookup);
      const id = report.feed.feedId;
      await collection.change((records) => {
        signal?.throwIfAborted();
        const prior = records.find((record) => record.id === previous.feed.feedId && record.text === previous.text &&
          record.source?.kind === "publisher" && record.source.address === previous.source.address &&
          record.source.expectedPublisher === previous.source.expectedPublisher &&
          record.source.lastRefreshAt === previous.source.lastRefreshAt);
        if (!prior) throw new Error("This followed publisher changed while it was being checked. Try again.");
        const existing = records.find((record) => record !== prior && record.id === id);
        if (existing && (existing.source?.kind !== "local" || !existing.publication || existing.text !== report.text)) {
          throw new Error("The new snapshot is already saved elsewhere in this browser. PinHive still follows this publisher.");
        }
        return records.flatMap((record) => {
          if (record === existing) return [];
          if (record !== prior) return [record];
          const updated = { ...existing, id, text: report.text, source };
          if (!record.publication) return [updated];
          if (id === record.id) return [{ ...updated, publication: record.publication }];
          return [updated, { ...record, source: { kind: "local" } }];
        });
      });
      return { ...report, source };
    },
    async refresh(previous, text, source, now = Date.now(), { signal } = {}) {
      if (previous.source.kind !== "ipfs" || source.kind !== "ipfs" || source.address !== previous.source.address ||
          text !== previous.text) {
        throw new Error("The refreshed bytes do not match this immutable feed.");
      }
      const report = await parseFeedJson(text);
      const verifiedSource = await validateSource({ ...previous.source, lastRefreshAt: now }, report);
      await collection.change((records) => {
        signal?.throwIfAborted();
        const index = records.findIndex((record) => record?.id === report.feed.feedId &&
          record.source?.kind === "ipfs" && record.source.address === source.address &&
          record.source.subscribedAt === previous.source.subscribedAt && record.text === text);
        if (index < 0) throw new Error("This saved source changed. Refresh the list and try again.");
        const latest = records[index].source.lastRefreshAt;
        if (latest && latest > now) return records;
        return records.map((record, position) => position === index ? { ...record, source: verifiedSource } : record);
      });
      return { ...report, source: verifiedSource };
    },
    remove: (id, scope) => collection.change((records) => records.flatMap((record) => {
      if (record?.id !== id) return [record];
      if (record.publication && record.source?.kind !== "local") {
        if (scope === "source") return [{ ...record, source: { kind: "local" } }];
        if (scope === "publication") {
          const { publication, ...subscription } = record;
          return [subscription];
        }
      }
      return [];
    }))
  };
}

export async function readFeedFile(file) {
  if (file.size > MAX_FEED_BYTES) throw new Error("Feed JSON must be 256 KiB or smaller.");
  return decodeFeedBytes(new Uint8Array(await file.arrayBuffer()));
}
/* END: Saved feeds and source evidence */

/* START: Personal pin tracking */
export function pinCommands(input) {
  const { cid } = parseCid(input);
  return [`ipfs pin add ${cid}`, `ipfs pin ls ${cid}`, "ipfs pin verify"];
}

export function createPinTrackingStore(
  getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks
) {
  const collection = localCollection(PIN_TRACKING_KEY, "personal pin statuses", 300, 224 * 1024, getStorage, locks);

  function validated(records) {
    const statuses = new Map();
    try {
      for (const record of records) {
        if (record?.cid !== cidIdentity(record?.cid) || !Object.hasOwn(TRACKING_STATUSES, record.status) || statuses.has(record.cid)) {
          throw new Error("Invalid tracking record");
        }
        statuses.set(record.cid, record.status);
      }
    } catch {
      throw new Error("Saved pin statuses could not be read. The original browser data was kept.");
    }
    return statuses;
  }

  return {
    list: () => [...validated(collection.read())].map(([cid, status]) => ({ cid, status })),
    statusFor: (input) => validated(collection.read()).get(cidIdentity(input)) ?? "",
    countPinned: () => [...validated(collection.read()).values()].filter((status) => status === "pinned").length,
    set(input, status) {
      const cid = cidIdentity(input);
      if (status !== "" && !Object.hasOwn(TRACKING_STATUSES, status)) throw new Error("Choose a valid personal pin status.");
      return collection.change((records) => {
        validated(records);
        const updated = records.filter((record) => record.cid !== cid);
        return status ? [...updated, { cid, status }] : updated;
      });
    }
  };
}
/* END: Personal pin tracking */

/* START: Browser-local names shared by canonical CID */
function validDisplayName(value) {
  return typeof value === "string" && value.trim().length <= 80 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value);
}

export function createContentNameStore(getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks) {
  const collection = localCollection(CONTENT_NAMES_KEY, "content names", 1000, 512 * 1024, getStorage, locks);
  function readNames(records) {
    try {
      const names = new Map();
      for (const { cid, name } of records) {
        if (cid !== cidIdentity(cid) || names.has(cid) ||
            (name !== null && (!validDisplayName(name) || !name || name.trim() !== name))) throw new Error();
        names.set(cid, name);
      }
      return names;
    } catch {
      throw new Error("Saved content names could not be read. The original browser data was kept.");
    }
  }
  return {
    list: () => readNames(collection.read()),
    async save(input, value, { suppressLegacy = false } = {}) {
      const cid = cidIdentity(input);
      if (!validDisplayName(value)) return false;
      const name = value.trim();
      await collection.change((records) => {
        const names = readNames(records);
        if (name || suppressLegacy) names.set(cid, name || null);
        else names.delete(cid);
        return [...names].map(([cid, name]) => ({ cid, name }));
      });
      return true;
    }
  };
}
/* END: Browser-local names shared by canonical CID */

/* START: Browser records of confirmed companion writes */
export function createPinContributionStore(
  getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks
) {
  const validBytes = (bytes) => typeof bytes === "string" && /^(0|[1-9][0-9]{0,19})$/.test(bytes) &&
    BigInt(bytes) <= 2n ** 64n - 1n;
  function cleanLabel(value) {
    if (!validDisplayName(value)) {
      throw new Error("Enter a label of up to 80 characters without control characters.");
    }
    return value.trim();
  }

  function validate(records) {
    const seen = new Set();
    try {
      for (const { cid, nodeId, confirmedAt, bytes, label, title } of records) {
        const key = `${nodeId ?? ""}/${cid}`;
        if (cid !== cidIdentity(cid) || (nodeId !== null && !isKuboPeerId(nodeId)) || seen.has(key) ||
            !Number.isSafeInteger(confirmedAt) || confirmedAt <= 0 || confirmedAt > 8.64e15 ||
            (bytes !== null && !validBytes(bytes)) || cleanLabel(label) !== label || cleanLabel(title) !== title) throw new Error();
        seen.add(key);
      }
      return records;
    } catch {
      throw new Error("Saved PinHive contributions could not be read. The original browser data was kept.");
    }
  }

  const legacy = localCollection(LEGACY_PIN_CONTRIBUTIONS_KEY, "PinHive contributions", 500, 320 * 1024, getStorage, locks);
  const collection = localCollection(PIN_CONTRIBUTIONS_KEY, "PinHive contributions", 500, 512 * 1024, getStorage, locks, {
    version: 2,
    readPrevious: () => validate(legacy.read().map((entry) => ({
      cid: entry?.cid, nodeId: null, confirmedAt: entry?.confirmedAt, bytes: entry?.bytes, label: "", title: ""
    })))
  });

  const matches = (cid, nodeId) => (entry) => entry.cid === cid && entry.nodeId === nodeId;
  return {
    list: () => validate(collection.read()),
    record(input, { nodeId, title = "", bytes }) {
      if (!isKuboPeerId(nodeId)) throw new Error("PinHive needs a verified IPFS node before it can record this contribution.");
      const cid = cidIdentity(input);
      const match = matches(cid, nodeId);
      return collection.change((records) => {
        const entries = validate(records);
        const previous = entries.find(match);
        return [{ cid, nodeId, confirmedAt: Date.now(), bytes: validBytes(bytes) ? bytes : previous?.bytes ?? null, label: previous?.label ?? "",
          title: cleanLabel(title) || previous?.title || "" }, ...entries.filter((entry) => !match(entry))];
      });
    },
    async measure(input, nodeId, bytes) {
      if (!isKuboPeerId(nodeId) || !validBytes(bytes)) return;
      const match = matches(cidIdentity(input), nodeId);
      if (!validate(collection.read()).some(match)) return;
      await collection.change((records) => validate(records).map((entry) => match(entry) ? { ...entry, bytes } : entry));
    },
    setLabel(input, nodeId, value) {
      const label = cleanLabel(value);
      const match = matches(cidIdentity(input), nodeId);
      return collection.change((records) => validate(records).map((entry) => match(entry) ? { ...entry, label } : entry));
    }
  };
}
/* END: Browser records of confirmed companion writes */

/* START: Locally recorded, self-reported remote pins */
function operatorLabel(value) {
  const label = typeof value === "string" ? value.trim() : "";
  if (!label || label.length > 80 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(label)) {
    throw new Error("Enter an operator label of up to 80 characters.");
  }
  return label;
}

export function createRemoteReportStore(getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks) {
  const collection = localCollection(REMOTE_REPORTS_KEY, "remote pin reports", 100, 80 * 1024, getStorage, locks);
  function validate(records) {
    try {
      if (records.some((record) => record.cid !== cidIdentity(record.cid) || record.operator !== operatorLabel(record.operator) ||
        !Number.isSafeInteger(record.savedAt) || record.savedAt < 1 || record.savedAt > 8_640_000_000_000)) throw new Error();
      return records;
    } catch {
      throw new Error("Saved remote pin reports could not be read. The original browser data was kept.");
    }
  }
  return {
    list(input) {
      const expected = cidIdentity(input);
      return validate(collection.read()).filter(({ cid }) => cid === expected);
    },
    save(input, label) {
      const cid = cidIdentity(input);
      const operator = operatorLabel(label);
      return collection.change((records) => {
        const others = validate(records).filter((report) =>
          report.cid !== cid || report.operator.toLowerCase() !== operator.toLowerCase());
        return [{ cid, operator, savedAt: Math.floor(Date.now() / 1000) }, ...others];
      });
    },
    remove(input, operator) {
      const cid = cidIdentity(input);
      return collection.change((records) => validate(records).filter((report) => report.cid !== cid || report.operator !== operator));
    }
  };
}
/* END: Locally recorded, self-reported remote pins */
