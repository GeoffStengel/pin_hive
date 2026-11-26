/* START: Planning arithmetic in exact decimal bytes */
export function calculateStoragePlan(storageMb, reservePercent, measuredBytes = 0n) {
  if (storageMb === null) return null;
  const allowance = BigInt(storageMb) * 1_000_000n;
  const reserve = allowance * BigInt(reservePercent) / 100n;
  const capacity = allowance - reserve;
  const withinPlan = measuredBytes > capacity ? capacity : measuredBytes;
  return {
    allowance, reserve, capacity, withinPlan,
    remaining: capacity - withinPlan,
    overage: measuredBytes - withinPlan
  };
}
/* END: Planning arithmetic in exact decimal bytes */
