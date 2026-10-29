export function getAuthSyncRetryAt(error, now = Date.now()) {
  if ((error.response?.status ?? error.status) !== 429) return 0;
  const headers = error.response?.headers;
  const retryAfter = headers?.get?.("retry-after") ?? headers?.["retry-after"] ?? headers?.["Retry-After"];
  if (retryAfter !== undefined && retryAfter !== null && retryAfter !== "") {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return now + Math.max(1_000, seconds * 1_000);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.max(now + 1_000, date);
  }
  const seconds = Number(error.response?.data?.details?.retryAfterSeconds);
  return now + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : 60_000);
}
