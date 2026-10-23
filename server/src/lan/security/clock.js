import { performance } from "node:perf_hooks";

export function createAccessClock({ wall = Date.now, monotonic = () => performance.now() } = {}) {
  let anchor;
  return {
    anchor(serverTime, roundTripMs) {
      if (!Number.isSafeInteger(serverTime) || !Number.isFinite(roundTripMs) || roundTripMs < 0 || roundTripMs > 2000 ||
          Math.abs(wall() - serverTime) > 2000) throw new Error("Online clock confidence is insufficient.");
      anchor = { serverTime, uncertainty: roundTripMs + 1, mono: monotonic(), wall: wall(), last: monotonic() };
    },
    now() {
      if (!anchor) throw new Error("Online clock revalidation required.");
      const elapsed = monotonic() - anchor.mono, gap = monotonic() - anchor.last;
      if (elapsed < 0 || gap < 0 || gap > 5000 || Math.abs((wall() - anchor.wall) - elapsed) > 2000) {
        anchor = undefined; throw new Error("Online clock revalidation required.");
      }
      anchor.last = monotonic();
      return { earliest: anchor.serverTime + elapsed, latest: anchor.serverTime + elapsed + anchor.uncertainty };
    },
    invalidate() { anchor = undefined; },
  };
}

export function clinicAccessBounds(now) {
  const clinicDate = new Date(now + 28800000).toISOString().slice(0, 10);
  const midnight = Date.parse(`${clinicDate}T00:00:00+08:00`) + 86400000;
  return { clinicDate, expiresAt: Math.min(now + 43200000, midnight) };
}
