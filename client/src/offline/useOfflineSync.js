import { useEffect, useRef, useState } from "react";
import { api } from "../services/api.js";

const MIN_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 60_000;
const HEALTH_INTERVAL_MS = 30_000;

export function shouldUseOfflineDashboard({ reachable, consecutiveFailures, browserOffline = false }) {
  return browserOffline || (!reachable && consecutiveFailures >= 2);
}

async function probeOfflineApi() {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const baseUrl = String(api.defaults.baseURL ?? "").replace(/\/$/, "");
    const response = await fetch(`${baseUrl}/health`, { cache: "no-store", signal: controller.signal,
      headers: { Accept: "application/json" } });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return false;
    const body = await response.json();
    return body.status === "ok" && body.service === "e-OPD API";
  } catch { return false; }
  finally { clearTimeout(timeout); }
}

export function useOfflineSyncReachability() {
  const [state, setState] = useState({ reachable: false, checking: false, lastSuccessfulCheck: null,
    sequence: 0, consecutiveFailures: 0, browserOffline: navigator.onLine === false });
  const checkRef = useRef(null);
  useEffect(() => {
    let active = true;
    let timer;
    let failures = 0;
    let checking = false;

    const schedule = (delay) => { clearTimeout(timer); timer = window.setTimeout(check, delay); };
    const check = async () => {
      if (!active || checking) return;
      checking = true;
      setState((current) => ({ ...current, checking: true }));
      const reachable = await probeOfflineApi();
      checking = false;
      if (!active) return;
      if (reachable) failures = 0;
      else failures += 1;
      setState((current) => ({ reachable, checking: false, browserOffline: navigator.onLine === false,
        lastSuccessfulCheck: reachable ? new Date().toISOString() : current.lastSuccessfulCheck,
        sequence: current.sequence + 1, consecutiveFailures: failures }));
      const backoff = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * (2 ** Math.min(failures, 4)));
      const delay = reachable ? HEALTH_INTERVAL_MS : Math.round(backoff * (0.8 + Math.random() * 0.4));
      schedule(delay);
    };
    const wake = () => { if (!document.hidden) void check(); };
    const online = () => { setState((current) => ({ ...current, browserOffline: false })); void check(); };
    const offline = () => {
      // A real browser disconnect should open prepared work immediately. A
      // successful API probe can still overturn a mistaken OS offline signal.
      failures = Math.max(failures, 2);
      setState((current) => ({ ...current, reachable: false,
        browserOffline: true, consecutiveFailures: Math.max(current.consecutiveFailures, 2) }));
      void check();
    };
    const visibility = () => { if (!document.hidden) wake(); };
    checkRef.current = check;
    void check();
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", visibility);
    return () => { active = false; checkRef.current = null; clearTimeout(timer); window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", wake); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  return { ...state, retry: () => checkRef.current?.() };
}
