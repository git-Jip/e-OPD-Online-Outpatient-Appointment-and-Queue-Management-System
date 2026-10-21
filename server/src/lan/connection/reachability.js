// Only transport failures of a previously authenticated cloud may qualify.
// Rejections, TLS errors, captive portals and malformed replies always pause.
export function createReachability({ monotonic, minimumSpacingMs = 2000, requiredFailures = 3, maxGapMs = 15000 }) {
  let failures = 0, last, trusted = false;
  return {
    observe(kind) {
      const at = monotonic();
      if (!Number.isFinite(at)) { failures = 0; trusted = false; last = undefined; return "PAUSED"; }
      if (last !== undefined && (at < last || at - last > maxGapMs)) { failures = 0; trusted = false; }
      if (kind === "AUTHENTICATED") { trusted = true; failures = 0; last = at; return "ONLINE"; }
      if (kind !== "TRANSPORT") { trusted = false; failures = 0; last = at; return "PAUSED"; }
      if (!trusted) { last = at; return "PAUSED"; }
      if (last !== undefined && at - last < minimumSpacingMs) return "RETRY";
      failures++; last = at;
      return failures >= requiredFailures ? "OUTAGE" : "RETRY";
    },
  };
}
