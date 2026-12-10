const hour = 60 * 60_000;

export function createRequestBudget({ cooldown, limit, automaticLimit = limit, storage, key, now = () => Date.now() }) {
  let memory = [];
  return ({ automatic = false, scope = "" } = {}) => {
    const at = now();
    let entries = memory;
    try {
      const saved = storage?.getItem(key);
      if (saved?.length <= 8192) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length <= limit && parsed.every(row =>
          Number.isSafeInteger(row?.at) && row.at >= 0 && typeof row.automatic === "boolean" &&
          typeof row.scope === "string" && row.scope.length <= 128)) entries = parsed;
      }
    } catch { storage = undefined; }
    entries = entries.filter(row => row.at > at - hour && row.at <= at).sort((a, b) => a.at - b.at);
    const latest = entries.findLast(row => row.scope === scope);
    const background = automatic ? entries.filter(row => row.automatic) : [];
    const nextAt = Math.max(latest ? latest.at + cooldown : at,
      entries.length >= limit ? entries[0].at + hour : at,
      background.length >= automaticLimit ? background[0].at + hour : at);
    if (nextAt > at) return nextAt;
    memory = [...entries, { at, automatic, scope }];
    try { storage?.setItem(key, JSON.stringify(memory)); } catch { storage = undefined; }
    return null;
  };
}

export function cooldownMessage(nextAt, at = Date.now()) {
  const seconds = Math.max(1, Math.ceil((nextAt - at) / 1000));
  return `Cooling down. Try again in ${seconds < 60 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`}.`;
}

export function browserRequestBudget(name, policy) {
  const key = `pinhive-resource-${name}-v1`;
  let storage;
  try { storage = globalThis.localStorage; } catch { /* Keep a per-tab budget. */ }
  const reserve = createRequestBudget({ ...policy, key, storage });
  return async (options, signal) => {
    const take = () => { signal?.throwIfAborted(); return reserve(options); };
    if (globalThis.navigator?.locks) {
      try { return await navigator.locks.request(key, signal ? { signal } : {}, take); }
      catch (error) { if (error.name !== "SecurityError" && error.name !== "NotSupportedError") throw error; }
    }
    return take();
  };
}

export const reservePublicationDiscovery = browserRequestBudget("publication-discovery", {
  cooldown: 60_000, limit: 6, automaticLimit: 4
});
