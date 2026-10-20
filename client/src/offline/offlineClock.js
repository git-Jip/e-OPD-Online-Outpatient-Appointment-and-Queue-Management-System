const rollbackAllowanceMs = 60_000;
const driftAllowanceMs = 120_000;

export function createOfflineClock({ issuedAt, expiresAt, lastObservedAt = issuedAt }, { wall = Date.now(), monotonic = performance.now() } = {}) {
  const start = Date.parse(issuedAt);
  const end = Date.parse(expiresAt);
  let highWater = Date.parse(lastObservedAt);
  if (![start, end, highWater, wall, monotonic].every(Number.isFinite) || end <= start) throw new Error("Offline time verification failed. Reconnect before unlocking.");
  return {
    observe({ wall: nextWall = Date.now(), monotonic: nextMonotonic = performance.now() } = {}) {
      if (!Number.isFinite(nextWall) || !Number.isFinite(nextMonotonic) || nextWall + rollbackAllowanceMs < Math.max(start, highWater)
          || nextMonotonic < monotonic || Math.abs((nextWall - wall) - (nextMonotonic - monotonic)) > driftAllowanceMs) {
        throw new Error("The device clock changed. Reconnect to verify access. Saved work has been preserved.");
      }
      highWater = Math.max(highWater, nextWall);
      if (highWater >= end) throw new Error("Offline access has expired. Reconnect to sync or recover saved work.");
      return new Date(highWater).toISOString();
    },
  };
}
