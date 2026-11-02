import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../../services/api.js";
import { BrandMark } from "./BrandMark.jsx";
import { HospitalLogo } from "./HospitalLogo.jsx";
import { useRegisterSW } from "virtual:pwa-register/react";

const DASHBOARD_ROUTE_PATTERN =
  /^\/(?:patient|doctor|secretary|staff|admin|notifications)(?:\/|$)|^\/account\/security(?:\/|$)/;
function OfflineScreen({ onRetry }) {
  const [isChecking, setIsChecking] = useState(false);
  const [retryMessage, setRetryMessage] = useState("");

  async function retryConnection() {
    setIsChecking(true);
    setRetryMessage("");

    try {
      if (!await onRetry()) throw new Error("The e-OPD service is not reachable.");
    } catch {
      setRetryMessage(
        "The connection is still unavailable. Reconnect to the internet and try again.",
      );
      setIsChecking(false);
    }
  }

  return (
    <main className="grid min-h-[100svh] place-items-center bg-canvas-soft px-5 py-10">
      <section className="w-full max-w-lg rounded-3xl border border-hairline bg-white p-7 text-center sm:p-10">
        {/* No mx-auto: the card is text-center and the bare logo is
            inline-level, so it centres itself. */}
        <HospitalLogo plated={false} className="h-16" />
        <p className="mt-6 text-sm font-semibold text-accent-700">
          Connection required
        </p>
        <h1 className="mt-2 text-3xl font-semibold text-ink">
          Connection unavailable
        </h1>
        <p className="mt-4 text-sm leading-6 text-ink-soft sm:text-base">
          e-OPD needs an internet connection for live appointments, queues,
          payments, documents, and account access. Reconnect to continue.
          If you submitted an action before losing the connection, check its
          result after reconnecting before submitting it again.
        </p>
        <button
          className="primary-action mt-7 w-full rounded-xl px-5 py-3"
          disabled={isChecking}
          onClick={retryConnection}
          type="button"
        >
          {isChecking ? "Checking connection…" : "Try again"}
        </button>
        {retryMessage ? (
          <p
            aria-live="polite"
            className="mt-4 rounded-xl border border-pending-200 bg-pending-50 p-3 text-sm font-semibold text-pending-800"
          >
            {retryMessage}
          </p>
        ) : null}
      </section>
    </main>
  );
}

export function ConnectivityGate({ children }) {
  const [reachable, setReachable] = useState(null);

  async function checkConnection() {
    try {
      const response = await fetch(`${api.defaults.baseURL.replace(/\/$/, "")}/health`, {
        cache: "no-store", signal: AbortSignal.timeout(5000),
      });
      const body = response.ok && response.headers.get("content-type")?.includes("application/json")
        ? await response.json() : null;
      return body?.status === "ok" && body?.service === "e-OPD API";
    } catch { return false; }
  }

  useEffect(() => {
    let active = true;
    let checking = false;
    let generation = 0;
    const check = async () => {
      if (checking) return;
      checking = true;
      const requestGeneration = generation;
      const result = await checkConnection();
      if (active && generation === requestGeneration) setReachable(result);
      checking = false;
    };
    const handleOffline = () => { generation += 1; setReachable(false); };
    const handleOnline = () => { generation += 1; void check(); };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const timer = window.setInterval(check, 15000);
    void check();

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (reachable === null) return <main className="grid min-h-[100svh] place-items-center">Checking connection…</main>;
  return reachable ? children : <OfflineScreen onRetry={async () => {
    const result = await checkConnection();
    setReachable(result);
    return result;
  }} />;
}

export function PwaUpdatePrompt() {
  const { pathname } = useLocation();
  const [registration, setRegistration] = useState(null);
  const [updateError, setUpdateError] = useState("");
  const [updating, setUpdating] = useState(false);
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_serviceWorkerUrl, nextRegistration) {
      setRegistration(nextRegistration ?? null);
    },
    onRegisterError(error) {
      console.error("Unable to register the e-OPD service worker.", error);
    },
  });

  useEffect(() => {
    if (!registration) return undefined;
    let lastCheckAt = 0;
    const checkForUpdate = () => {
      if (!navigator.onLine || document.visibilityState === "hidden"
          || Date.now() - lastCheckAt < 60_000) return;
      lastCheckAt = Date.now();
      registration.update().catch(() => {});
    };
    const timer = window.setInterval(checkForUpdate, 5 * 60 * 1000);
    window.addEventListener("focus", checkForUpdate);
    window.addEventListener("online", checkForUpdate);
    document.addEventListener("visibilitychange", checkForUpdate);
    checkForUpdate();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkForUpdate);
      window.removeEventListener("online", checkForUpdate);
      document.removeEventListener("visibilitychange", checkForUpdate);
    };
  }, [registration]);

  // Updates are handled on the secretary's workspace, never over queue numbers.
  if (pathname === "/secretary/queue-display" || (!offlineReady && !needRefresh)) return null;

  const usesDashboardTabbar = DASHBOARD_ROUTE_PATTERN.test(pathname);

  const dismiss = () => {
    setOfflineReady(false);
    setNeedRefresh(false);
  };

  return (
    <aside
      aria-live="polite"
      className="fixed left-4 right-4 z-[100] rounded-2xl border border-hairline bg-white p-4 sm:left-auto sm:w-[24rem]"
      style={{
        bottom: usesDashboardTabbar
          ? "calc(var(--eopd-tabbar-total) + 1rem)"
          : "max(1rem, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="flex items-start gap-3">
        <BrandMark className="h-10 w-10" />
        <div className="min-w-0 flex-1">
          {/* Not "e-OPD update ready": the brand mark sits immediately to the
              left, so naming the app again in the title repeats it. */}
          <p className="font-semibold text-ink">
            {needRefresh ? "Update ready" : "App shell saved"}
          </p>
          <p className="mt-1 text-sm leading-5 text-ink-soft">
            {needRefresh
              ? "Update when it is safe to reload this page. Save any open form first."
              : "The app shell is ready. Appointments, queues, payments, and account access still require a connection."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {needRefresh ? (
              <button
                className="primary-action rounded-lg px-4 py-2 text-sm"
                disabled={updating}
                onClick={async () => {
                  setUpdating(true); setUpdateError("");
                  if (!navigator.onLine) {
                    setUpdateError("Reconnect to the e-OPD service before updating.");
                    setUpdating(false);
                    return;
                  }
                  try {
                    const response = await fetch(`${api.defaults.baseURL.replace(/\/$/, "")}/health`, {
                      cache: "no-store", signal: AbortSignal.timeout(5000),
                    });
                    const health = response.ok && response.headers.get("content-type")?.includes("application/json")
                      ? await response.json() : null;
                    if (health?.status !== "ok" || health?.service !== "e-OPD API") {
                      throw new Error("Reconnect to the e-OPD service before updating this open session.");
                    }
                    await updateServiceWorker(true);
                  }
                  catch (e) { setUpdateError(e.message); setUpdating(false); }
                }}
                type="button"
              >
                {updating ? "Updating…" : "Update now"}
              </button>
            ) : null}
            <button
              className="quiet-action rounded-lg px-4 py-2 text-sm"
              onClick={dismiss}
              type="button"
            >
              {needRefresh ? "Later" : "Dismiss"}
            </button>
          </div>
          {updateError && <p role="alert" className="mt-2 text-sm text-danger-700">{updateError}</p>}
        </div>
      </div>
    </aside>
  );
}
