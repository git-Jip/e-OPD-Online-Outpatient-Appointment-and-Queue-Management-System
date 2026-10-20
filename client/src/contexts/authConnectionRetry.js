const INITIAL_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 60_000;
const HEALTH_TIMEOUT_MS = 5_000;

export function isAuthConnectionFailure(error) {
  return Boolean(error?.request && !error?.response);
}

export function watchAuthConnectionRecovery({ healthUrl, onRecovered,
  fetchHealth = globalThis.fetch, setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout, windowTarget = globalThis.window,
  documentTarget = globalThis.document }) {
  let active = true;
  let checking = false;
  let failedProbes = 0;
  let retryTimer = null;
  let probeController = null;

  const schedule = () => {
    if (!active) return;
    const delay = Math.min(MAX_RETRY_DELAY_MS, INITIAL_RETRY_DELAY_MS * (2 ** failedProbes));
    retryTimer = setTimer(() => { void check(); }, delay);
  };

  const check = async () => {
    if (!active || checking) return;
    checking = true;
    clearTimer(retryTimer);
    retryTimer = null;
    const controller = new AbortController();
    probeController = controller;
    const timeout = setTimer(() => controller.abort(), HEALTH_TIMEOUT_MS);
    try {
      const response = await fetchHealth(healthUrl, { cache: "no-store", signal: controller.signal,
        headers: { Accept: "application/json" } });
      if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
        const body = await response.json();
        if (active && body.status === "ok" && body.service === "e-OPD API") {
          active = false;
          onRecovered();
          return;
        }
      }
    } catch {
      // A failed probe remains a connection problem; try again with backoff.
    } finally {
      clearTimer(timeout);
      probeController = null;
      checking = false;
      if (active) {
        failedProbes += 1;
        schedule();
      }
    }
  };

  const wake = () => { if (!documentTarget.hidden) void check(); };
  const online = () => { void check(); };
  windowTarget.addEventListener("online", online);
  windowTarget.addEventListener("focus", wake);
  documentTarget.addEventListener("visibilitychange", wake);
  schedule();

  return () => {
    active = false;
    clearTimer(retryTimer);
    probeController?.abort();
    windowTarget.removeEventListener("online", online);
    windowTarget.removeEventListener("focus", wake);
    documentTarget.removeEventListener("visibilitychange", wake);
  };
}
