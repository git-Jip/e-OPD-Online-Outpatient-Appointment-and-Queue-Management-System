import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { isClerkConfigured } from "../config/clerk.js";
import { setClinicConnectionUnavailable } from "../services/api.js";
import { shouldUseOfflineDashboard, useOfflineSyncReachability } from "./useOfflineSync.js";
import { useOpenDashboardOffline } from "./useOpenDashboardOffline.js";
import { OpenDashboardOfflineContext } from "./openDashboardOfflineContext.js";

const unavailable = { offline: { status: "unavailable", detail: "Secure sign-in is not configured.", session: null, snapshot: null,
  retry: () => {}, recoverPrevious: () => {} }, offlineNow: false,
apiReachability: { reachable: false, checking: false, lastSuccessfulCheck: null, sequence: 0,
  consecutiveFailures: 0, retry: () => {} } };

function OfflineSessionScope({ children, user, offlineNow, apiReachability, onPersonnelDashboard }) {
  const offline = useOpenDashboardOffline(user, { ...apiReachability,
    reachable: apiReachability.reachable && onPersonnelDashboard });
  useLayoutEffect(() => {
    setClinicConnectionUnavailable(offlineNow && Boolean(user?.id));
    return () => setClinicConnectionUnavailable(false);
  }, [offlineNow, user?.id]);
  return <OpenDashboardOfflineContext.Provider value={{ offline, offlineNow, apiReachability }}>
    {children}
  </OpenDashboardOfflineContext.Provider>;
}

function ConfiguredOpenDashboardOfflineProvider({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const reachability = useOfflineSyncReachability();
  const apiReachability = reachability;
  const offlineNow = shouldUseOfflineDashboard(reachability);
  const onPersonnelDashboard = /^\/(?:staff|secretary|doctor)(?:\/|$)/.test(pathname)
    || pathname === "/offline/review" || pathname === "/offline/prepare";
  const sessionKey = `${user?.id ?? "signed-out"}:${user?.role ?? "none"}`;
  return <OfflineSessionScope key={sessionKey} user={user} offlineNow={offlineNow}
    apiReachability={apiReachability} onPersonnelDashboard={onPersonnelDashboard}>
    {children}
  </OfflineSessionScope>;
}

export function OpenDashboardOfflineProvider({ children }) {
  if (!isClerkConfigured) return <OpenDashboardOfflineContext.Provider value={unavailable}>{children}</OpenDashboardOfflineContext.Provider>;
  return <ConfiguredOpenDashboardOfflineProvider>{children}</ConfiguredOpenDashboardOfflineProvider>;
}
