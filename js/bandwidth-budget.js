const bytesPerGigabyte = 1_000_000_000n;
const maximumBudgetBytes = 1_000_000n * bytesPerGigabyte;
export const bandwidthThresholds = Object.freeze([50, 75, 90, 100]);
export const isBandwidthCounter = (value) => typeof value === "string" && /^(0|[1-9]\d{0,29})$/.test(value);

export function isBandwidthBudget(bytes) {
  return isBandwidthCounter(bytes) && bytes !== "0" && BigInt(bytes) <= maximumBudgetBytes;
}

export function budgetBytesFromGigabytes(input) {
  if (typeof input !== "string") return null;
  const amount = input.trim();
  if (!/^(?:\d{1,7}(?:\.\d{1,9})?|\.\d{1,9})$/.test(amount)) return null;
  const [whole, fraction = ""] = amount.split(".");
  const bytes = (BigInt(whole || "0") * bytesPerGigabyte + BigInt(fraction.padEnd(9, "0"))).toString();
  return isBandwidthBudget(bytes) ? bytes : null;
}

export function budgetGigabytesFromBytes(bytes) {
  if (!isBandwidthBudget(bytes)) return "";
  const padded = bytes.padStart(10, "0");
  const fraction = padded.slice(-9).replace(/0+$/, "");
  return fraction ? `${padded.slice(0, -9)}.${fraction}` : padded.slice(0, -9);
}

export function bandwidthBudgetUsage(usedBytes, budgetBytes) {
  if (!isBandwidthCounter(usedBytes) || !isBandwidthBudget(budgetBytes)) return null;
  const used = BigInt(usedBytes);
  const budget = BigInt(budgetBytes);
  const percent = used * 100n / budget;
  return {
    percent,
    remaining: (used < budget ? budget - used : 0n).toString(),
    overage: (used > budget ? used - budget : 0n).toString(),
    threshold: bandwidthThresholds.findLast((level) => percent >= BigInt(level)) ?? null
  };
}

const dayMs = 24 * 60 * 60 * 1000;

export function estimateBillingTraffic(billing, now, remaining) {
  const { from, to, endsAt, covered, combined } = billing ?? {};
  if (![from, to, endsAt, covered, now].every(Number.isSafeInteger) || !isBandwidthCounter(combined) ||
      from < 0 || to < from || endsAt - from > 31 * dayMs || now >= endsAt || now < to || now - to > 120_000 ||
      now - from < 7 * dayMs || covered > to - from || covered * 100 < (now - from) * 95) return null;
  const bytes = BigInt(combined);
  const denominator = BigInt(covered);
  const scale = (duration) => ((bytes * BigInt(duration) + denominator / 2n) / denominator).toString();
  return {
    daily: scale(dayMs),
    projected: scale(endsAt - from),
    budgetPace: isBandwidthCounter(remaining) ? Number(remaining) * 1000 / (endsAt - now) : null
  };
}
