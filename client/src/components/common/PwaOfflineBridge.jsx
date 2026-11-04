import { useEffect } from "react";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { connectionLostEvent, connectionRestoredEvent, isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import {
  authorizePwaOffline, getPwaOfflineStatus, syncPwaOffline,
} from "../../services/pwaOffline/index.js";

// Preparation follows the already-authorized session; there is no second login
// or preparation button. The journal is replayed before replacing its snapshot.
export function PwaOfflineBridge() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user?.id || user.mfa?.accessBlocked || user.personnelPasswordSetupRequired ||
        !["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"].includes(user.role)) return undefined;
    let stopped = false;
    let preparing = false;
    let reconnectPending = false;
    let timer;
    let retryDelay = 5000;
    const refreshDelay = 5 * 60 * 1000;
    const prepare = async () => {
      if (stopped || preparing || !isPwaConnectionAvailable()) return;
      window.clearTimeout(timer);
      preparing = true;
      let nextDelay = refreshDelay;
      try {
        await syncPwaOffline();
        if (!stopped && isPwaConnectionAvailable() && !getPwaOfflineStatus().pendingCount) {
          await authorizePwaOffline(user);
        }
        retryDelay = 5000;
        const status = getPwaOfflineStatus();
        if (status.pendingCount > status.conflicts.length) nextDelay = retryDelay;
      } catch (failure) {
        // Retry only temporary failures. The engine keeps the original action
        // ID/body, and leaves rejected clinical changes untouched for review.
        const code = failure.response?.status;
        if ((!failure.response && (failure.request || ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(failure.code))) ||
            [408, 429].includes(code) || code >= 500) {
          const retryAfter = failure.response?.headers?.["retry-after"];
          const wait = Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
          nextDelay = Math.max(retryDelay, Number.isFinite(wait) ? wait : 0);
          retryDelay = Math.min(retryDelay * 2, 60000);
        }
      } finally {
        preparing = false;
        if (!stopped && isPwaConnectionAvailable()) timer = window.setTimeout(prepare, reconnectPending ? 0 : nextDelay);
        reconnectPending = false;
      }
    };
    const reconnect = () => {
      retryDelay = 5000;
      if (preparing) reconnectPending = true;
      else void prepare();
    };
    const disconnect = () => { window.clearTimeout(timer); };
    void prepare();
    window.addEventListener(connectionRestoredEvent, reconnect);
    window.addEventListener(connectionLostEvent, disconnect);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener(connectionRestoredEvent, reconnect);
      window.removeEventListener(connectionLostEvent, disconnect);
    };
  }, [user]);
  return null;
}
