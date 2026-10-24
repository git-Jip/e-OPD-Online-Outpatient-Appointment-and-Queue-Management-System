import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from "react";
import { isSupabaseConfigured, supabase } from "../config/supabase.js";
import { getCurrentUser, syncSupabaseSession } from "../services/authService.js";
import { revokeApplicationMfaSession } from "../services/applicationMfaService.js";
import {
  api, getApiError, personnelMfaRequiredEvent, sessionExpiredEvent,
  setApiAccessTokenProvider,
} from "../services/api.js";
import { clearPatientSignupChoice } from "../utils/patientSignupChoice.js";
import {
  clearPatientSignupDraft, getPatientSignupDraft,
  reconcilePatientSignupDraft,
} from "../utils/patientSignupDraft.js";

const AuthContext = createContext(null);
const authModeKey = "eopd_supabase_auth_mode";
const termsAcceptedKey = "eopd_signup_terms_accepted";
const retiredTokenKey = "eopd_access_token";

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
  const [signedIn, setSignedIn] = useState(false);
  const epoch = useRef(0);
  const sessionSync = useRef(null);
  const synchronizedAccessToken = useRef(null);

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

  const synchronize = useCallback(async (mode = requestedMode()) => {
    if (!supabase) throw new Error("Supabase authentication is not configured.");
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error("Your secure session is not ready. Please sign in again.");
    const key = `${data.session.access_token}:${mode}`;
    if (sessionSync.current?.key === key) return sessionSync.current.promise;
    const promise = syncSupabaseSession(data.session.access_token, {
      mode, termsAccepted: sessionStorage.getItem(termsAcceptedKey) === "true",
    });
    sessionSync.current = { key, promise };
    try {
      const result = await promise;
      if (mode === "sign-up") {
        reconcilePatientSignupDraft(result.user, result.createdDuringSync);
      }
      sessionStorage.removeItem(authModeKey);
      sessionStorage.removeItem(termsAcceptedKey);
      if (sessionSync.current?.promise === promise) {
        synchronizedAccessToken.current = data.session.access_token;
      }
      return result;
    } finally {
      // MFA can change without a new token, so share only an in-flight sync.
      if (sessionSync.current?.promise === promise) sessionSync.current = null;
    }
  }, []);

  const completeSupabaseSession = useCallback(async (mode = requestedMode()) => {
    const currentEpoch = ++epoch.current;
    setLoading(true);
    setAuthError("");
    try {
      const result = await synchronize(mode);
      if (epoch.current === currentEpoch) {
        setUser(result.user);
        setSignedIn(true);
      }
      return result;
    } catch (error) {
      if (epoch.current === currentEpoch) {
        synchronizedAccessToken.current = null;
        setUser(null);
        setAuthError(getApiError(error));
      }
      throw error;
    } finally {
      if (epoch.current === currentEpoch) setLoading(false);
    }
  }, [synchronize]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return undefined; }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSignedIn(Boolean(data.session));
      if (data.session && synchronizedAccessToken.current !== data.session.access_token) {
        void completeSupabaseSession().catch(() => {});
      } else if (!data.session) {
        setLoading(false);
      }
    }).catch(() => { if (active) setLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT") {
        epoch.current += 1;
        sessionSync.current = null;
        synchronizedAccessToken.current = null;
        setUser(null);
        setSignedIn(false);
        setLoading(false);
      } else if (event === "SIGNED_IN" && session) {
        setSignedIn(true);
        window.setTimeout(() => {
          // Supabase also emits SIGNED_IN when an unchanged tab regains focus.
          if (active && synchronizedAccessToken.current !== session.access_token) {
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
      clearPatientSignupDraft();
      clearPatientSignupChoice();
      void supabase?.auth.signOut({ scope: "local" });
    };
    const onMfaRequired = () => {
      sessionSync.current = null;
      void completeSupabaseSession("sign-in").catch(() => {}).finally(() => {
        window.location.assign("/account/mfa-enrollment");
      });
    };
    window.addEventListener(sessionExpiredEvent, onExpired);
    window.addEventListener(personnelMfaRequiredEvent, onMfaRequired);
    return () => {
      window.removeEventListener(sessionExpiredEvent, onExpired);
      window.removeEventListener(personnelMfaRequiredEvent, onMfaRequired);
    };
  }, [completeSupabaseSession]);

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
    setUser((current) => ({
      ...result.user,
      ...(result.user.mfa || !current?.mfa ? {} : { mfa: current.mfa }),
    }));
    return result.user;
  }, []);

  const retryAuthSync = useCallback(async () => {
    sessionSync.current = null;
    return completeSupabaseSession();
  }, [completeSupabaseSession]);

  const logout = useCallback(async (redirectUrl = "/login") => {
    clearPatientSignupChoice();
    clearPatientSignupDraft();
    if (signedIn) {
      try { await revokeApplicationMfaSession(); } catch { /* May not be enrolled. */ }
      try { await api.post("/auth/session/revoke"); } catch { /* Provider sign-out still follows. */ }
    }
    epoch.current += 1;
    sessionSync.current = null;
    synchronizedAccessToken.current = null;
    setUser(null);
    setSignedIn(false);
    await supabase?.auth.signOut({ scope: "local" });
    window.location.assign(redirectUrl);
  }, [signedIn]);

  const value = useMemo(() => ({
    user, loading, authError,
    authenticationConfigured: isSupabaseConfigured,
    supabaseSignedIn: signedIn,
    completeSupabaseSession, refreshUser, retryAuthSync, logout,
  }), [user, loading, authError, signedIn, completeSupabaseSession,
    refreshUser, retryAuthSync, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
