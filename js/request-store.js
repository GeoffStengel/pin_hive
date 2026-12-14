import { APP_CONFIG } from "./config.js";
import { parseCid } from "./cid.js";
import { parseUniqueJson } from "./json-input.js";
import {
  currentUnixTime, inspectSignedRequest, randomRequestId, requireValidSignature, signedRequestFingerprint
} from "./requests.js";

export const REQUEST_STORAGE_KEY = APP_CONFIG.requestStorageKey;
const storageLock = `${REQUEST_STORAGE_KEY}:write`;

/* START: Legacy catalog migration */
function migrateDraft(legacyEntry, index) {
  const originalCid = typeof legacyEntry?.cid === "string" ? legacyEntry.cid : "";
  let cid = originalCid;
  try {
    cid = parseCid(originalCid).cid;
  } catch {
    // Keep legacy entries that need CID correction.
  }
  const time = typeof legacyEntry?.addedAt === "string" ? Date.parse(legacyEntry.addedAt) : NaN;

  return {
    id: `legacy-${index}`,
    kind: "draft",
    title: typeof legacyEntry?.title === "string" ? legacyEntry.title : "Untitled draft",
    cid,
    originalCid,
    requester: typeof legacyEntry?.requestedBy === "string" ? legacyEntry.requestedBy : null,
    createdAt: Number.isFinite(time) ? Math.floor(time / 1000) : null,
    legacyEntry
  };
}
/* END: Legacy catalog migration */

/* START: Local request persistence */
function readArray(raw) {
  if (raw === null) return [];
  try {
    const entries = parseUniqueJson(raw);
    if (Array.isArray(entries)) return entries;
  } catch {
    // Preserve unreadable data so it can be recovered separately.
  }
  throw new Error("Saved request data could not be read. The original data is still in browser storage.");
}

export function createRequestStore(
  getStorage = () => globalThis.localStorage,
  lockManager = globalThis.navigator?.locks
) {
  function read(storage) {
    const current = storage.getItem(REQUEST_STORAGE_KEY);
    if (current !== null) return readArray(current);
    return readArray(storage.getItem(APP_CONFIG.catalogStorageKey)).map(migrateDraft);
  }

  function persist(storage, entries) {
    try {
      storage.setItem(REQUEST_STORAGE_KEY, JSON.stringify(entries));
    } catch {
      throw new Error("The browser could not save the request catalog. Check available storage and browser permissions.");
    }
  }

  async function write(operation) {
    const update = () => {
      const storage = getStorage();
      return operation(storage, read(storage));
    };
    return lockManager ? lockManager.request(storageLock, update) : update();
  }

  return {
    initialize: () => write((storage, entries) => {
      if (storage.getItem(REQUEST_STORAGE_KEY) === null &&
          storage.getItem(APP_CONFIG.catalogStorageKey) !== null) {
        persist(storage, entries);
      }
    }),
    list: () => read(getStorage()),
    saveDraft: (content, requester, draftId) => write((storage, entries) => {
      const existing = entries.find((entry) => entry?.kind === "draft" && entry.id === draftId);
      const draft = {
        ...existing,
        id: existing?.id ?? `draft-${randomRequestId()}`,
        kind: "draft",
        title: content.title,
        cid: content.cid,
        originalCid: content.original,
        requester: existing?.requester ?? requester,
        createdAt: existing?.createdAt ?? currentUnixTime()
      };
      persist(storage, [draft, ...entries.filter((entry) => entry !== existing)]);
      return draft;
    }),
    saveSigned: (envelope, { draftId, originalCid, preparation, sourceFeedId } = {}) => write((storage, entries) => {
      requireValidSignature(envelope);
      const id = envelope.request.requestId;
      const existing = entries.find((entry) => entry?.id === id || entry?.envelope?.request?.requestId === id);
      if (existing) {
        if (inspectSignedRequest(existing.envelope).signer &&
            signedRequestFingerprint(existing.envelope) !== signedRequestFingerprint(envelope)) {
          throw new Error("A different signed payload uses this identifier in Local Requests.");
        }
        throw new Error("A signed request with this identifier is already saved locally.");
      }
      const record = { id, kind: "signed", envelope, originalCid, preparation, sourceFeedId };
      const otherEntries = entries.filter((entry) => draftId == null || entry?.kind !== "draft" || entry.id !== draftId);
      persist(storage, [record, ...otherEntries]);
    }),
    remove: (id) => write((storage, entries) => {
      persist(storage, entries.filter((entry) => entry?.id !== id));
    })
  };
}
/* END: Local request persistence */
