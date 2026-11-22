import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from "react";
import { isSupabaseConfigured, supabase } from "../config/supabase.js";
import { getCurrentUser, syncSupabaseSession } from "../services/authService.js";
import { revokeApplicationMfaSession } from "../services/applicationMfaService.js";
import {
  api, getApiError, isExpiredSessionError, personnelMfaRequiredEvent, sessionExpiredEvent,
  setApiAccessTokenProvider,
} from "../services/api.js";
import { clearPatientSignupChoice } from "../utils/patientSignupChoice.js";
import {
  clearPatientSignupDraft, getPatientSignupDraft, getPatientSignupDraftForUser,
  bindPatientSignupOAuth, reconcilePatientSignupDraft, setPatientSignupDraftEmail,
} from "../utils/patientSignupDraft.js";
import { getPatientSignupVerification } from "../utils/patientSignupVerification.js";
import { getUserHomePath } from "../utils/auth.js";
import { beginPatientInvitationSetup, getPatientInvitationSetup,
  rememberInvitedPatientAccount, rememberPatientInvitationPasswordSaved } from "../utils/patientInvitationSetup.js";
import { getAuthSyncRetryAt } from "./authSyncCooldown.js";
import { isPwaConnectionAvailable } from "../services/pwaActivity.js";
import {
  lockPwaOfflineUser, restorePwaOfflineUser, setPwaOfflineUser,
} from "../services/pwaOffline/index.js";

const AuthContext = createContext(null);
const authModeKey = "eopd_supabase_auth_mode";
const termsAcceptedKey = "eopd_signup_terms_accepted";
const retiredTokenKey = "eopd_access_token";

function isPatientPasswordSetup() {
  return window.location.pathname === "/patient/setup-password";
}

function isPasswordRecoveryPage() {
  return ["/forgot-password", "/reset-password"].includes(window.location.pathname);
}

function expiredSessionRedirect() {
  // External queue monitors must keep their number-only unavailable screen.
  return window.location.pathname === "/secretary/queue-display"
    ? "/secretary/queue-display" : "/login";
}

export function rememberAuthMode(mode, termsAccepted = false) {
  sessionStorage.setItem(authModeKey, mode);
  if (termsAccepted) sessionStorage.setItem(termsAcceptedKey, "true");
  else sessionStorage.removeItem(termsAcceptedKey);
}

function requestedMode() {
  return sessionStorage.getItem(authModeKey) ??
    (window.location.pathname.startsWith("/signup") ? "sign-up" : "sign-in");
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [authError, setAuthError] = useState("");
  const [authErrorCode, setAuthErrorCode] = useState("");
  const [authErrorStatus, setAuthErrorStatus] = useState(0);
  const [authRetryAt, setAuthRetryAt] = useState(0);
  const [signedIn, setSignedIn] = useState(false);
  const epoch = useRef(0);
  const sessionSync = useRef(null);
  const synchronizedAccessToken = useRef(null);
  const syncCooldown = useRef(null);
  const logoutInProgress = useRef(false);
  const sessionRole = useRef(null);

  useEffect(() => {
    localStorage.removeItem(retiredTokenKey);
    if (!supabase) {
      setApiAccessTokenProvider(null);
      return undefined;
    }
    setApiAccessTokenProvider(async () => {
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
    });
    return () => setApiAccessTokenProvider(null);
  }, []);

  const synchronize = useCallback(async (mode = requestedMode(), { signupCallbackCompleted = false } = {}) => {
    if (!supabase) throw new Error("Supabase authentication is not configured.");
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error("Your secure session is not ready. Please sign in again.");
    const accessToken = data.session.access_token;
    if (syncCooldown.current?.accessToken === accessToken && syncCooldown.current.retryAt > Date.now()) {
      throw syncCooldown.current.error;
    }
    syncCooldown.current = null;
    const key = `${accessToken}:${mode}`;
    if (sessionSync.current?.key === key) return sessionSync.current.promise;
    const flow = { key, promise: null };
    const assertCurrentFlow = async () => {
      const { data: current } = await supabase.auth.getSession();
      if (sessionSync.current !== flow || current.session?.access_token !== accessToken) {
        throw new Error("Your sign-in changed.");
      }
    };
    const promise = (async () => {
      // A restored email-verification tab still identifies the exact draft's
      // intended account, even if the first sync response was lost.
      const verification = mode === "sign-up" && !isPatientPasswordSetup() ? getPatientSignupVerification() : null;
      const sessionEmail = data.session.user?.email?.trim().toLowerCase();
      if (verification) setPatientSignupDraftEmail(verification.email);
      bindPatientSignupOAuth(data.session.user, mode === "sign-up" && signupCallbackCompleted);
      const signupDraft = mode === "sign-up" ? getPatientSignupDraft() : null;
      const signupEmail = signupDraft?.intendedEmail;
      const canPersistSignup = signupEmail && !signupDraft.boundUserId && !signupDraft.recoveryUserId &&
        (!signupDraft.intendedAuthUserId || signupDraft.intendedAuthUserId === data.session.user?.id) &&
        signupEmail === sessionEmail;
      const termsAccepted = verification
        ? verification.email === sessionEmail && verification.termsAccepted === true
        : sessionStorage.getItem(termsAcceptedKey) === "true";
      let result = await syncSupabaseSession(accessToken, {
        mode, termsAccepted,
        ...(canPersistSignup ? {
          signupEmail,
          signupProfile: { ...signupDraft.details, isExistingHospitalPatient: signupDraft.choice === "old" },
        } : {}),
      });
      await assertCurrentFlow();
      if (mode === "sign-up") {
        reconcilePatientSignupDraft(result.user, result.createdDuringSync);
        const draft = getPatientSignupDraftForUser(result.user.id);
        if (draft && result.user.role === "PATIENT" && !result.user.profileComplete) {
          const authorization = { headers: { Authorization: `Bearer ${accessToken}` } };
          let profileSaved = false;
          try {
            await api.put("/patient/profile", {
              ...draft.details,
              needsCompletion: true,
              isExistingHospitalPatient: draft.choice === "old",
            }, authorization);
            profileSaved = true;
          } catch (error) {
            // Existing profile setup owns validation and hospital-record conflicts.
            if (![400, 409].includes(error.response?.status)) throw error;
            if (error.response?.data?.details?.code === "PATIENT_PROFILE_SETUP_STALE") {
              profileSaved = true;
            }
          }
          await assertCurrentFlow();
          if (profileSaved) {
            const { data: refreshed } = await api.get("/auth/me", authorization);
            await assertCurrentFlow();
            if (refreshed.user?.id !== result.user.id || refreshed.user?.role !== result.user.role) {
              throw new Error("Your sign-in changed.");
            }
            const nextUser = {
              ...refreshed.user,
              ...(refreshed.user.mfa || !result.user.mfa ? {} : { mfa: result.user.mfa }),
            };
            result = { ...result, user: nextUser, redirectPath: getUserHomePath(nextUser) };
            if (nextUser.profileComplete &&
                getPatientSignupDraftForUser(nextUser.id)?.createdAt === draft.createdAt) {
              clearPatientSignupDraft();
              clearPatientSignupChoice();
            }
          }
        }
      }
      await assertCurrentFlow();
      // A later sign-in can resume an invited patient's counter connection,
      // even after the original tab's short-lived setup marker has expired.
      // The provider invitation flag is only a routing hint, never record access.
      if (result.user.role === "PATIENT" && !result.user.profileComplete && data.session.user?.invited_at &&
          getPatientInvitationSetup(data.session.user.id)?.localUserId !== result.user.id) {
        beginPatientInvitationSetup(data.session.user);
        rememberInvitedPatientAccount(data.session.user.id, result.user.id);
      }
      if (mode === "sign-in" && result.user.role === "PATIENT" &&
          getPatientInvitationSetup(data.session.user.id)?.localUserId === result.user.id) {
        rememberPatientInvitationPasswordSaved(data.session.user.id);
      }
      sessionStorage.removeItem(authModeKey);
      sessionStorage.removeItem(termsAcceptedKey);
      synchronizedAccessToken.current = accessToken;
      sessionRole.current = result.user.role;
      return result;
    })().catch((error) => {
      const retryAt = getAuthSyncRetryAt(error);
      if (retryAt && sessionSync.current === flow) {
        syncCooldown.current = { accessToken, retryAt, error };
      }
      throw error;
    });
    flow.promise = promise;
    sessionSync.current = flow;
    try {
      return await promise;
    } finally {
      // Share the full signup completion, including its single profile save.
      if (sessionSync.current === flow) sessionSync.current = null;
    }
  }, []);

  const logout = useCallback(async (redirectUrl = "/login") => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    const signingOutRole = sessionRole.current;
    sessionRole.current = null;
    epoch.current += 1;
    sessionSync.current = null;
    synchronizedAccessToken.current = null;
    syncCooldown.current = null;
    setAuthRetryAt(0);
    setAuthErrorCode("");
    setAuthErrorStatus(0);
    setUser(null);
    setSignedIn(false);
    setLoading(false);
    clearPatientSignupChoice();
    clearPatientSignupDraft();
    await lockPwaOfflineUser().catch(() => {});
    if (supabase && isPwaConnectionAvailable()) {
      if (signingOutRole && signingOutRole !== "PATIENT") {
        try { await revokeApplicationMfaSession(); } catch { /* May already be expired. */ }
      }
      try { await api.post("/auth/session/revoke"); } catch { /* Provider sign-out still follows. */ }
    }
    try {
      if (isPwaConnectionAvailable()) await supabase?.auth.signOut({ scope: "local" });
      else void supabase?.auth.signOut({ scope: "local" }).catch(() => {});
    } finally {
      window.location.replace(redirectUrl);
    }
  }, []);

  const completeSupabaseSession = useCallback(async (mode = requestedMode(), options) => {
    if (logoutInProgress.current) throw new Error("Sign-out is in progress.");
    const currentEpoch = ++epoch.current;
    setLoading(true);
    setAuthError("");
    setAuthErrorCode("");
    setAuthErrorStatus(0);
    setAuthRetryAt(0);
    try {
      const result = await synchronize(mode, options);
      if (epoch.current === currentEpoch) {
        if (result.user.role !== "PATIENT" && result.user.mfa?.sessionExpired) {
          await logout(expiredSessionRedirect());
          throw new Error("Your personnel session expired. Please sign in again.");
        }
        await setPwaOfflineUser(result.user);
        if (epoch.current === currentEpoch) {
          setUser(result.user);
          setSignedIn(true);
        }
      }
      return result;
    } catch (error) {
      if (epoch.current === currentEpoch && isExpiredSessionError(error)) {
        setAuthError(getApiError(error));
        await logout(expiredSessionRedirect());
      }
      if (epoch.current === currentEpoch) {
        synchronizedAccessToken.current = null;
        setUser(null);
        setAuthError(getApiError(error));
        setAuthErrorCode(error.response?.data?.details?.code ?? "");
        setAuthErrorStatus(error.response?.status ?? error.status ?? 0);
        setAuthRetryAt(syncCooldown.current?.error === error ? syncCooldown.current.retryAt : 0);
      }
      throw error;
    } finally {
      if (epoch.current === currentEpoch) setLoading(false);
    }
  }, [synchronize, logout]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return undefined; }
    let active = true;
    const resumeSession = async () => {
      if (!isPwaConnectionAvailable()) {
        const resumeEpoch = epoch.current;
        const restored = await restorePwaOfflineUser();
        if (active && epoch.current === resumeEpoch) {
          sessionRole.current = restored?.role ?? null;
          setUser(restored);
          setSignedIn(Boolean(restored));
          setLoading(false);
        }
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (!active || logoutInProgress.current) return;
      // The callback page must exchange its code or fragment before a restored
      // session can be used. It owns the explicit completion on this route.
      if (window.location.pathname === "/auth/complete") return;
      setSignedIn(Boolean(data.session));
      // Invitation and recovery pages complete their own credential steps
      // before ordinary application-session synchronization.
      if (isPatientPasswordSetup() || isPasswordRecoveryPage()) { setLoading(false); return; }
      if (data.session && synchronizedAccessToken.current !== data.session.access_token) {
        void completeSupabaseSession().catch(() => {});
      } else if (!data.session) {
        await lockPwaOfflineUser();
        sessionRole.current = null;
        setUser(null);
        setLoading(false);
      }
    };
    void resumeSession().catch(() => { if (active) setLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || (logoutInProgress.current && event !== "SIGNED_OUT")) return;
      if (event === "SIGNED_OUT") {
        void lockPwaOfflineUser();
        epoch.current += 1;
        sessionSync.current = null;
        synchronizedAccessToken.current = null;
        syncCooldown.current = null;
        sessionRole.current = null;
        setUser(null);
        setSignedIn(false);
        setLoading(false);
        setAuthRetryAt(0);
        setAuthErrorCode("");
        setAuthErrorStatus(0);
      } else if (event === "SIGNED_IN" && session) {
        if (!isPwaConnectionAvailable()) return;
        if (window.location.pathname === "/auth/complete") return;
        setSignedIn(true);
        if (isPatientPasswordSetup() || isPasswordRecoveryPage()) return;
        window.setTimeout(() => {
          // Supabase also emits SIGNED_IN when an unchanged tab regains focus.
          const coolingDown = syncCooldown.current?.accessToken === session.access_token &&
            syncCooldown.current.retryAt > Date.now();
          if (active && window.location.pathname !== "/auth/complete" && !isPatientPasswordSetup() && !isPasswordRecoveryPage() && !coolingDown &&
              synchronizedAccessToken.current !== session.access_token) {
            void completeSupabaseSession().catch(() => {});
          }
        }, 0);
      }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [completeSupabaseSession]);

  useEffect(() => {
    const onExpired = () => {
      setAuthError("Your secure session expired. Please sign in again.");
      void logout(expiredSessionRedirect()).catch(() => {});
    };
    const onMfaRequired = () => {
      // Fresh sign-ins use the normal MFA gate. Losing an existing personnel
      // session must also remove its first-factor identity from the browser.
      void logout(expiredSessionRedirect()).catch(() => {});
    };
    window.addEventListener(sessionExpiredEvent, onExpired);
    window.addEventListener(personnelMfaRequiredEvent, onMfaRequired);
    return () => {
      window.removeEventListener(sessionExpiredEvent, onExpired);
      window.removeEventListener(personnelMfaRequiredEvent, onMfaRequired);
    };
  }, [logout]);

  useEffect(() => {
    const recheckDraft = () => getPatientSignupDraft();
    recheckDraft();
    window.addEventListener("focus", recheckDraft);
    document.addEventListener("visibilitychange", recheckDraft);
    return () => {
      window.removeEventListener("focus", recheckDraft);
      document.removeEventListener("visibilitychange", recheckDraft);
    };
  }, []);

  const refreshUser = useCallback(async () => {
    const currentEpoch = epoch.current;
    const result = await getCurrentUser();
    if (epoch.current !== currentEpoch) throw new Error("Your sign-in changed.");
    if (result.user.role === "DOCTOR") await setPwaOfflineUser(result.user);
    if (epoch.current !== currentEpoch) throw new Error("Your sign-in changed.");
    sessionRole.current = result.user.role;
    setUser((current) => ({
      ...result.user,
      ...(result.user.mfa || !current?.mfa ? {} : { mfa: current.mfa }),
    }));
    return result.user;
  }, []);

  const retryAuthSync = useCallback(async () => {
    return completeSupabaseSession();
  }, [completeSupabaseSession]);

  const value = useMemo(() => ({
    user, loading, authError, authErrorCode, authErrorStatus, authRetryAt,
    authenticationConfigured: isSupabaseConfigured,
    supabaseSignedIn: signedIn,
    completeSupabaseSession, refreshUser, retryAuthSync, logout,
  }), [user, loading, authError, authErrorCode, authErrorStatus, authRetryAt, signedIn, completeSupabaseSession,
    refreshUser, retryAuthSync, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
