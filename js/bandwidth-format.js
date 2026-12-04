const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const largeRateFormat = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 2 });

export function formatBandwidthRate(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond < 0) return "—";
  if (bytesPerSecond === 0) return "0 B/s";
  if (bytesPerSecond < 0.01) return "<0.01 B/s";
  const [scale, unit] = bytesPerSecond >= 1e9 ? [1e9, "GB/s"] :
    bytesPerSecond >= 1e6 ? [1e6, "MB/s"] : bytesPerSecond >= 1e3 ? [1e3, "kB/s"] : [1, "B/s"];
  const value = bytesPerSecond / scale;
  return `${(value >= 1000 ? largeRateFormat : rateFormat).format(value)} ${unit}`;
}
