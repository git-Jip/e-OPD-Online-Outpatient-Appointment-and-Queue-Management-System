import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth as useClerkAuth, useClerk } from "@clerk/react";
import { Link } from "react-router-dom";
import { OptionalClerkProvider } from "../components/common/OptionalClerkProvider.jsx";
import { isClerkConfigured } from "../config/clerk.js";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getApiError, personnelMfaRequiredEvent, sessionExpiredEvent, setApiAccessTokenProvider } from "../services/api.js";
import { syncClerkSession } from "../services/authService.js";
import { OfflineSyncStatus } from "./OfflineSyncStatus.jsx";
import { runOfflineSync } from "./offlineSyncEngine.js";

function SyncConnectionPrompt({ state, clerk, partition, manageApiToken }) {
  if (state.status === "wrong-account") return <div className="flex flex-wrap items-center gap-3">
    <button type="button" onClick={() => clerk.signOut()} className="quiet-action rounded-lg px-4 py-2">Sign out of this account</button>
    <Link target="_blank" rel="noreferrer" to="/login" className="font-semibold underline">Sign in to the original account</Link>
  </div>;
  if (state.status === "signin" || state.status === "mfa") return <Link target="_blank" rel="noreferrer" to="/login" className="mt-2 inline-block font-semibold underline">
    {state.status === "mfa" ? "Complete secure sign-in in another tab" : "Sign in to sync in another tab"}
  </Link>;
  if (state.status === "grant-expired") return <Link to={manageApiToken
    ? `/offline/prepare?drain=${encodeURIComponent(partition)}` : "/offline/review"} className="mt-2 inline-block font-semibold underline">
    Open saved work online
  </Link>;
  return null;
}

function mapSyncState(result) {
  if (result.state === "another-tab-syncing") return "another-tab-syncing";
  if (result.state === "grant-expired") return "grant-expired";
  if (result.state === "synced") return "synced";
  if (result.counts?.needsAttention > 0) return "attention";
  if (result.state === "pending") return "pending";
  if (result.state === "signin") return "signin";
  if (result.state === "mfa") return "mfa";
  if (result.state === "attention") return "attention";
  if (result.state === "offline") return "offline";
  return result.state === "paused" ? "pending" : "attention";
}

function AuthenticatedOfflineSyncBridge({ session, reachability, onStatus, captureRevision, manageApiToken, dashboardAuth, storageBestEffort }) {
  const clerk = useClerk();
  const { getToken, isLoaded, isSignedIn, sessionId, userId } = useClerkAuth();
  const { user: workspaceUser, loading: workspaceLoading, authError: workspaceAuthError } = dashboardAuth ?? {};
  const [authState, setAuthState] = useState({ status: "checking-auth", user: null, detail: "" });
  const [syncState, setSyncState] = useState({ status: "checking-auth", pendingCount: 0, waitingCount: 0, needsAttention: 0, detail: "" });
  const syncStateRef = useRef(syncState);
  const report = useCallback((next) => { syncStateRef.current = next; setSyncState(next); onStatus?.(next); }, [onStatus]);
  const authGeneration = useRef(0);

  useEffect(() => {
    if (!manageApiToken) return undefined;
    if (!isLoaded || !isSignedIn) { setApiAccessTokenProvider(null); return undefined; }
    setApiAccessTokenProvider(() => getToken());
    return () => setApiAccessTokenProvider(null);
  }, [getToken, isLoaded, isSignedIn, manageApiToken]);

  useEffect(() => {
    const generation = ++authGeneration.current;
    let active = true;
    if (!isLoaded) { setAuthState({ status: "checking-auth", user: null, detail: "" }); return () => { active = false; }; }
    if (!isSignedIn || !userId) { setAuthState({ status: "signin", user: null, detail: "Sign in with the account that prepared this device." }); return () => { active = false; }; }
    if (!reachability.reachable) { setAuthState({ status: "offline", user: null, detail: "The e-OPD API is not reachable yet." }); return () => { active = false; }; }
    if (!manageApiToken) {
      // The dashboard's AuthContext already resolved this exact Clerk session.
      // Repeating the sign-in sync can fail independently and strand an open
      // vault even though the session and clinic API are healthy. Each action
      // still receives the live Clerk token and is authorized by the server.
      if (workspaceLoading) {
        setAuthState({ status: "checking-auth", user: null, detail: "" });
      } else if (!workspaceUser) {
        setAuthState({ status: "attention", user: null, detail: workspaceAuthError || "Your e-OPD account could not be checked." });
      } else if (workspaceUser.id !== session.identity.ownerUserId) {
        setAuthState({ status: "wrong-account", user: null, detail: "This browser is signed in to a different e-OPD account. Saved work has not been shared." });
      } else if (workspaceUser.role !== session.role || workspaceUser.status !== "ACTIVE") {
        setAuthState({ status: "authority-changed", user: null, detail: "The current account role or access no longer matches this prepared workspace. Contact hospital support." });
      } else if (session.role !== "PATIENT" && (workspaceUser.mfa?.accessBlocked !== false || workspaceUser.mfa?.sessionVerified !== true)) {
        setAuthState({ status: "mfa", user: null, detail: "Complete authenticator verification for this personnel account before syncing." });
      } else {
        setAuthState({ status: "ready", user: workspaceUser, detail: "" });
      }
      return () => { active = false; };
    }
    setAuthState({ status: "checking-auth", user: null, detail: "" });
    getToken().then((token) => {
      if (!token) throw Object.assign(new Error("Your secure sign-in is not ready."), { code: "OFFLINE_SYNC_SIGNIN_REQUIRED" });
      return syncClerkSession(token, "sign-in");
    }).then((result) => {
      if (!active || generation !== authGeneration.current) return;
      const user = result.user;
      if (user?.id !== session.identity.ownerUserId) {
        setAuthState({ status: "wrong-account", user: null, detail: "This browser is signed in to a different e-OPD account. Saved work has not been shared." });
      } else if (user.role !== session.role || user.status !== "ACTIVE") {
        setAuthState({ status: "authority-changed", user: null, detail: "The current account role or access no longer matches this prepared workspace. Contact hospital support." });
      } else if (session.role !== "PATIENT" && (user.mfa?.accessBlocked !== false || user.mfa?.sessionVerified !== true)) {
        setAuthState({ status: "mfa", user: null, detail: "Complete authenticator verification for this personnel account before syncing." });
      } else setAuthState({ status: "ready", user, detail: "" });
    }).catch((error) => {
      if (!active || generation !== authGeneration.current) return;
      const code = error?.response?.data?.details?.code;
      const status = error?.response?.status;
      const nextStatus = status === 401 || error.code === "OFFLINE_SYNC_SIGNIN_REQUIRED" ? "signin"
        : status === 403 && code === "PERSONNEL_MFA_REQUIRED" ? "mfa" : "attention";
      setAuthState({ status: nextStatus, user: null, detail: getApiError(error) });
    });
    return () => { active = false; };
  }, [getToken, isLoaded, isSignedIn, manageApiToken, reachability.reachable, session.identity.ownerUserId, session.role,
    sessionId, userId, workspaceAuthError, workspaceLoading, workspaceUser]);

  useEffect(() => {
    const pauseForAuth = () => { setAuthState({ status: "signin", user: null, detail: "Sign in again before syncing saved work." });
      report({ ...syncStateRef.current, status: "signin", detail: "Sign in again before syncing saved work." }); };
    const pauseForMfa = () => { setAuthState({ status: "mfa", user: null, detail: "Complete personnel authenticator verification before syncing." });
      report({ ...syncStateRef.current, status: "mfa", detail: "Complete personnel authenticator verification before syncing." }); };
    window.addEventListener(sessionExpiredEvent, pauseForAuth);
    window.addEventListener(personnelMfaRequiredEvent, pauseForMfa);
    return () => { window.removeEventListener(sessionExpiredEvent, pauseForAuth); window.removeEventListener(personnelMfaRequiredEvent, pauseForMfa); };
  }, [report]);

  useEffect(() => {
    if (!reachability.reachable || authState.status !== "ready" || !authState.user) {
      report({ ...syncStateRef.current, status: authState.status === "ready" ? "offline" : authState.status,
        detail: authState.status === "ready" ? "The e-OPD API is not reachable yet." : authState.detail });
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    report({ ...syncStateRef.current, status: "syncing", detail: "" });
    runOfflineSync({ session, onlineUser: authState.user, signal: controller.signal }).then((result) => {
      if (!active) return;
      const status = mapSyncState(result);
      report({ status, pendingCount: result.counts?.pending ?? syncStateRef.current.pendingCount,
        waitingCount: result.counts?.waiting ?? syncStateRef.current.waitingCount,
        needsAttention: result.counts?.needsAttention ?? syncStateRef.current.needsAttention,
        waitingReasons: result.counts?.reasons?.filter((reason) => reason.kind === "waiting") ?? [],
        attentionReasons: result.counts?.reasons?.filter((reason) => reason.kind === "attention") ?? [],
        detail: status === "attention" ? "Some saved work needs review by the authorized clinic role. The encrypted copy remains on this device." :
          result.counts?.serverReceived ? "A server receipt means the evidence was received, not that the clinic action was completed." : "" });
    }).catch((error) => {
      if (!active || controller.signal.aborted) return;
      const code = error?.response?.data?.details?.code ?? error.code;
      const status = code === "OFFLINE_SYNC_ACCOUNT_MISMATCH" ? "wrong-account"
        : code === "OFFLINE_SYNC_AUTHORITY_CHANGED" ? "authority-changed"
          : code === "OFFLINE_SYNC_MFA_REQUIRED" || error?.response?.data?.details?.code === "PERSONNEL_MFA_REQUIRED" ? "mfa"
            : error?.response?.status === 401 ? "signin"
              : !error?.response || error?.response?.status >= 500 ? "offline" : "attention";
      report({ ...syncStateRef.current, status, detail: error?.message ?? "Saved work could not be checked." });
    });
    return () => { active = false; controller.abort(); };
  }, [authState, reachability.reachable, reachability.sequence, report, session, captureRevision]);

  return manageApiToken || reachability.reachable ? <OfflineSyncStatus {...syncState}
    lastSuccessfulCheck={reachability.lastSuccessfulCheck} storageBestEffort={storageBestEffort}>
    <SyncConnectionPrompt state={syncState.status === "checking-auth" ? authState : syncState} clerk={clerk}
      partition={session.partition} manageApiToken={manageApiToken} />
  </OfflineSyncStatus> : null;
}

function DashboardOfflineSyncBridge(props) {
  const dashboardAuth = useAuth();
  return <AuthenticatedOfflineSyncBridge {...props} dashboardAuth={dashboardAuth} />;
}

export function OfflineOnlineSyncBridge({ session, reachability, onStatus, initialPendingCount = 0, captureRevision = 0,
  manageApiToken = true, storageBestEffort = false }) {
  if (!isClerkConfigured) return <OfflineSyncStatus status="unconfigured" pendingCount={initialPendingCount} detail="A configured e-OPD sign-in is required to sync saved work." />;
  const props = { session, reachability, onStatus, captureRevision, manageApiToken, storageBestEffort };
  return manageApiToken
    ? <OptionalClerkProvider><AuthenticatedOfflineSyncBridge {...props} /></OptionalClerkProvider>
    : <DashboardOfflineSyncBridge {...props} />;
}
