import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { api } from "../../services/api.js";
import { BrandMark } from "./BrandMark.jsx";
import { HospitalLogo } from "./HospitalLogo.jsx";
import { connectionRestoredEvent, setPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { applyPwaUpdate, getPwaUpdateBlocker } from "../../services/pwaUpdateSafety.js";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import {
  isPwaOfflineUsable, restorePwaOfflineUser, setPwaOfflineConnectionAvailable,
} from "../../services/pwaOffline/index.js";

const DASHBOARD_ROUTE_PATTERN =
  /^\/(?:patient|doctor|secretary|staff|admin|notifications)(?:\/|$)|^\/account\/security(?:\/|$)/;
async function checkConnection() {
  if (!navigator.onLine) return false;
  try {
    const response = await fetch(`${api.defaults.baseURL.replace(/\/$/, "")}/health`, {
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    const body = response.ok && response.headers.get("content-type")?.includes("application/json")
      ? await response.json() : null;
    return body?.status === "ok" && body?.service === "e-OPD API";
  } catch { return false; }
}

function OfflineScreen({ onRetry, hasOpenApp }) {
  const [isChecking, setIsChecking] = useState(false);
  const [retryMessage, setRetryMessage] = useState("");
  const screenRef = useRef(null);

  useEffect(() => {
    const screen = screenRef.current;
    const focused = document.activeElement;
    const previous = new Map();
    const isolate = (element) => {
      if (!(element instanceof HTMLElement) || element === screen || previous.has(element)) return;
      previous.set(element, { inert: element.inert, hidden: element.getAttribute("aria-hidden") });
      element.inert = true;
      element.setAttribute("aria-hidden", "true");
    };
    // Existing form dialogs are portals outside #root. Cover and isolate them
    // as well, without unmounting their in-memory form state.
    for (const element of document.body.children) isolate(element);
    const observer = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) isolate(node);
    });
    observer.observe(document.body, { childList: true });
    screen.focus();
    return () => {
      observer.disconnect();
      for (const [element, state] of previous) {
        element.inert = state.inert;
        if (state.hidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", state.hidden);
      }
      if (focused?.isConnected) focused.focus();
    };
  }, []);

  async function retryConnection() {
    setIsChecking(true);
    setRetryMessage("");

    try {
      if (!await onRetry()) throw new Error("The e-OPD service is not reachable.");
    } catch {
      setRetryMessage(
        "The connection is still unavailable. Please reconnect and try again.",
      );
      setIsChecking(false);
    }
  }

  return createPortal(
    <main ref={screenRef} role="dialog" aria-modal="true" aria-labelledby="connection-title" tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Tab") { event.preventDefault(); screenRef.current.querySelector("button")?.focus(); }
      }}
      className="fixed inset-0 z-[1000] grid min-h-[100svh] place-items-center overflow-y-auto bg-canvas-soft px-5 py-10 outline-none">
      <section className="w-full max-w-md rounded-2xl border border-hairline bg-white p-6 text-center sm:p-8">
        {/* No mx-auto: the card is text-center and the bare logo is
            inline-level, so it centres itself. */}
        <HospitalLogo plated={false} className="h-14" />
        <p className="mt-6 text-sm font-semibold text-accent-700">
          Connection required
        </p>
        <h1 id="connection-title" className="mt-2 text-3xl font-semibold text-ink">
          Connection unavailable
        </h1>
        <p className="mt-4 text-sm leading-6 text-ink-soft sm:text-base">
          {hasOpenApp ? "Your open form stays in this tab. Reconnect to continue." : "Reconnect to use e-OPD."}
        </p>
        <p className="mt-3 text-xs leading-5 text-ink-soft">
          If you submitted an action before losing the connection, check its result after reconnecting before trying again.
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
    </main>, document.body,
  );
}

export function ConnectivityGate({ children }) {
  const [connection, setConnection] = useState({ reachable: null, opened: false });
  const [restored, setRestored] = useState(false);
  usePwaOfflineStatus();
  const reachableRef = useRef(null);
  function commitConnection(reachable) {
    const previous = reachableRef.current;
    reachableRef.current = reachable;
    setPwaConnectionAvailable(reachable);
    setPwaOfflineConnectionAvailable(reachable);
    setConnection((current) => ({ reachable, opened: current.opened || reachable }));
    if (reachable && previous === false) window.dispatchEvent(new Event(connectionRestoredEvent));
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
      if (active && generation === requestGeneration) commitConnection(result);
      checking = false;
      if (active && generation !== requestGeneration && navigator.onLine) void check();
    };
    const handleOffline = () => { generation += 1; commitConnection(false); };
    const handleOnline = () => { generation += 1; void check(); };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const timer = window.setInterval(check, 15000);
    void restorePwaOfflineUser().catch(() => null).finally(() => {
      if (active) setRestored(true);
    });
    void check();

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (connection.reachable === null || !restored) return <main className="grid min-h-[100svh] place-items-center">Checking connection…</main>;
  const available = connection.reachable || isPwaOfflineUsable();
  return <>
    {connection.opened || available ? <div hidden={!available} inert={!available}>{children}</div> : null}
    {!available ? <OfflineScreen hasOpenApp={connection.opened} onRetry={async () => {
      const result = await checkConnection();
      commitConnection(result);
      return result;
    }} /> : null}
  </>;
}

export function PwaUpdatePrompt() {
  const { pathname } = useLocation();
  const [registration, setRegistration] = useState(null);
  const [updateError, setUpdateError] = useState("");
  const [updating, setUpdating] = useState(false);
  const [needRefresh, setNeedRefresh] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return undefined;
    let active = true;
    const cleanup = [];
    let controller = navigator.serviceWorker.controller;
    const changed = () => {
      // Another tab may activate an update. Offer it here without forcing reload.
      if (controller && active) setNeedRefresh(true);
      controller = navigator.serviceWorker.controller;
    };
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: "none" })
      .then((nextRegistration) => {
        if (!active) return;
        setRegistration(nextRegistration);
        const waiting = () => {
          if (active && nextRegistration.waiting && navigator.serviceWorker.controller) setNeedRefresh(true);
        };
        const installing = () => {
          const worker = nextRegistration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", waiting);
          cleanup.push(() => worker.removeEventListener("statechange", waiting));
        };
        nextRegistration.addEventListener("updatefound", installing);
        cleanup.push(() => nextRegistration.removeEventListener("updatefound", installing));
        installing(); waiting();
      }).catch((error) => console.error("Unable to register the e-OPD service worker.", error));
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      for (const dispose of cleanup) dispose();
    };
  }, []);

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
  if (pathname.replace(/\/+$/, "") === "/secretary/queue-display" || !needRefresh) return null;

  const usesDashboardTabbar = DASHBOARD_ROUTE_PATTERN.test(pathname);

  const dismiss = () => {
    setNeedRefresh(false);
    setUpdateError("");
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
            Update ready
          </p>
          <p className="mt-1 text-sm leading-5 text-ink-soft">
            A new version is available. Update when you have finished your current work.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
              <button
                className="primary-action rounded-lg px-4 py-2 text-sm"
                disabled={updating}
                onClick={async () => {
                  setUpdating(true); setUpdateError("");
                  try {
                    const blocker = getPwaUpdateBlocker(document, pathname);
                    if (blocker) throw new Error(blocker);
                    if (!await checkConnection()) {
                      throw new Error("Reconnect before updating.");
                    }
                    await applyPwaUpdate(registration, {
                      serviceWorker: navigator.serviceWorker,
                      canReload: () => getPwaUpdateBlocker(document, window.location.pathname),
                      reload: () => window.location.reload(),
                    });
                  }
                  catch (e) { setUpdateError(e.message); setUpdating(false); }
                }}
                type="button"
              >
                {updating ? "Updating…" : "Update now"}
              </button>
            <button
              className="quiet-action rounded-lg px-4 py-2 text-sm"
              onClick={dismiss}
              type="button"
            >
              Later
            </button>
          </div>
          {updateError && <p role="alert" className="mt-2 text-sm text-danger-700">{updateError}</p>}
        </div>
      </div>
    </aside>
  );
}
