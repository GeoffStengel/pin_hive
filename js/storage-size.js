/* START: Decimal storage sizes */
const exactBytes = new Intl.NumberFormat();
const compactSize = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const smallSize = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

export function formatStorageSize(value, { exact = false, useKilobytes = false } = {}) {
  const valid = typeof value === "bigint" || Number.isSafeInteger(value) ||
    (typeof value === "string" && /^\d{1,24}$/.test(value));
  if (!valid) return "Unavailable";
  const bytes = BigInt(value);
  if (bytes < 0n) return "Unavailable";
  if (exact || ((bytes > 0n || useKilobytes) && bytes < 1_000n)) {
    return `${exactBytes.format(bytes)} ${bytes === 1n ? "byte" : "bytes"}`;
  }
  if (useKilobytes && bytes < 1_000_000n) return `${compactSize.format(Number(bytes) / 1_000)} kB`;
  if (bytes >= 1_000_000_000n) return `${compactSize.format(Number(bytes) / 1_000_000_000)} GB`;
  const formatter = bytes < 100_000n ? smallSize : compactSize;
  return `${formatter.format(Number(bytes) / 1_000_000)} MB`;
}
/* END: Decimal storage sizes */
