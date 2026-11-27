import { APP_CONFIG } from "./config.js";

const bytesPerMb = 1_000_000n;
const maximumPlan = 10_000_000n * bytesPerMb;

/* START: Planning arithmetic and backwards-compatible preferences */
export function parsePlanMegabytes(value) {
  const parts = /^(\d{1,8})(?:\.(\d{1,6}))?$/.exec(value);
  if (!parts) return null;
  const bytes = BigInt(parts[1]) * bytesPerMb + BigInt((parts[2] ?? "").padEnd(6, "0"));
  return bytes <= maximumPlan ? bytes : null;
}

export function planMegabytes(bytes) {
  const fraction = String(bytes % bytesPerMb).padStart(6, "0").replace(/0+$/, "");
  return `${bytes / bytesPerMb}${fraction ? `.${fraction}` : ""}`;
}

export function readStoragePreference(storage) {
  const current = storage.getItem(APP_CONFIG.preferencesStorageKey);
  if (current !== null) {
    const preference = JSON.parse(current);
    if (preference?.version !== 2 || typeof preference.planBytes !== "string" ||
        !/^(0|[1-9]\d{0,13})$/.test(preference.planBytes) || BigInt(preference.planBytes) > maximumPlan) {
      throw new Error("The saved contribution plan could not be read.");
    }
    return { bytes: BigInt(preference.planBytes), custom: preference.custom === true };
  }
  const legacy = storage.getItem(APP_CONFIG.legacyPreferencesStorageKey);
  if (legacy === null) return { bytes: BigInt(APP_CONFIG.defaultStorageMb) * bytesPerMb, custom: false };
  const preference = JSON.parse(legacy);
  const storageMb = preference?.storageMb;
  const reserve = preference?.spareCapacityPercent ?? 50;
  if (!Number.isInteger(storageMb) || storageMb < 0 || storageMb > 10_000_000 ||
      ![30, 40, 50, "30", "40", "50"].includes(reserve)) {
    throw new Error("The previous contribution plan could not be migrated.");
  }
  return { bytes: BigInt(storageMb) * bytesPerMb * BigInt(100 - Number(reserve)) / 100n, custom: preference.custom === true };
}

export function calculateStoragePlan(capacity, measuredBytes = 0n) {
  if (capacity === null) return null;
  const withinPlan = measuredBytes > capacity ? capacity : measuredBytes;
  return {
    capacity, withinPlan,
    remaining: capacity - withinPlan,
    overage: measuredBytes - withinPlan
  };
}
/* END: Planning arithmetic and backwards-compatible preferences */
