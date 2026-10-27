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
  clearPatientSignupDraft, getPatientSignupDraft, getPatientSignupDraftForUser,
  reconcilePatientSignupDraft,
} from "../utils/patientSignupDraft.js";
import { getUserHomePath } from "../utils/auth.js";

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
    const accessToken = data.session.access_token;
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
      let result = await syncSupabaseSession(accessToken, {
        mode, termsAccepted: sessionStorage.getItem(termsAcceptedKey) === "true",
      });
      await assertCurrentFlow();
      if (mode === "sign-up") {
        reconcilePatientSignupDraft(result.user, result.createdDuringSync);
        const draft = getPatientSignupDraftForUser(result.user.id);
        if (draft && result.user.role === "PATIENT" && !result.user.profileComplete &&
            !result.user.pendingRecordClaim && !result.user.mfa?.accessBlocked) {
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
      sessionStorage.removeItem(authModeKey);
      sessionStorage.removeItem(termsAcceptedKey);
      synchronizedAccessToken.current = accessToken;
      return result;
    })();
    flow.promise = promise;
    sessionSync.current = flow;
    try {
      return await promise;
    } finally {
      // Share the full signup completion, including its single profile save.
      if (sessionSync.current === flow) sessionSync.current = null;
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
