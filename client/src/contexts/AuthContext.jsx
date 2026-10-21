import {
  useAuth as useClerkAuth,
  useClerk,
  useSession,
  useSignUp,
} from "@clerk/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { clerkPaths, isClerkConfigured } from "../config/clerk.js";
import { isApplicationMfaClientEnabled } from "../config/applicationMfa.js";
import { isAuthConnectionFailure, watchAuthConnectionRecovery } from "./authConnectionRetry.js";
import { revokeApplicationMfaSession } from "../services/applicationMfaService.js";
import { clearPatientSignupChoice } from "../utils/patientSignupChoice.js";
import {
  clearPatientSignupDraft,
  getPatientSignupDraft,
  isCurrentClerkSignup,
  reconcilePatientSignupDraft,
} from "../utils/patientSignupDraft.js";
import { getCurrentUser, syncClerkSession } from "../services/authService.js";
import {
  api,
  getApiError,
  personnelMfaRequiredEvent,
  sessionExpiredEvent,
  setApiAccessTokenProvider,
} from "../services/api.js";

const AuthContext = createContext(null);
const retiredTokenKey = "eopd_access_token";
let sessionSyncCache = null;

function getRequestedAuthMode() {
  const queryMode = new URLSearchParams(window.location.search).get("mode");

  if (queryMode === "sign-up" || queryMode === "sign-in") {
    return queryMode;
  }

  return window.location.pathname.startsWith("/signup")
    ? "sign-up"
    : "sign-in";
}

function getSessionSync(key, createRequest) {
  if (sessionSyncCache?.key === key) {
    return sessionSyncCache.promise;
  }

  const promise = createRequest();
  sessionSyncCache = { key, promise };
  return promise;
}

function clearSessionSync() {
  sessionSyncCache = null;
}

function UnconfiguredAuthProvider({ children }) {
  useEffect(() => {
    localStorage.removeItem(retiredTokenKey);
    setApiAccessTokenProvider(null);
  }, []);

  const value = useMemo(
    () => ({
      user: null,
      loading: false,
      authError: "",
      authenticationConfigured: false,
      clerkSignedIn: false,
      async completeClerkSession() {
        throw new Error("Clerk authentication is not configured.");
      },
      async refreshUser() {
        return null;
      },
      async retryAuthSync() {
        return null;
      },
      async logout() {},
    }),
    [],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function ClerkAuthProvider({ children }) {
  const clerk = useClerk();
  const { signUp } = useSignUp();
  const clerkSignUpStatus = signUp?.status;
  const clerkSignUpUserId = signUp?.createdUserId;
  const clerkSignUpSessionId = signUp?.createdSessionId;
  const {
    getToken,
    isLoaded: isClerkLoaded,
    isSignedIn,
    sessionId,
    userId: clerkUserId,
  } = useClerkAuth();
  const { session } = useSession();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const refreshEpochRef = useRef(0);

  useEffect(() => {
    localStorage.removeItem(retiredTokenKey);
    setApiAccessTokenProvider(() => getToken());

    return () => setApiAccessTokenProvider(null);
  }, [getToken]);

  const synchronizeSession = useCallback(
    async (mode = getRequestedAuthMode(), suppliedToken) => {
      const clerkToken = suppliedToken ?? (await getToken());

      if (!clerkToken) {
        throw new Error("Your secure session is not ready. Please try again.");
      }

      try {
        const result = await syncClerkSession(clerkToken, mode);
        if (mode === "sign-up") {
          reconcilePatientSignupDraft(
            result.user,
            result.createdDuringSync,
            isCurrentClerkSignup({
              status: clerkSignUpStatus,
              createdUserId: clerkSignUpUserId,
              createdSessionId: clerkSignUpSessionId,
            }, clerkUserId, sessionId),
          );
        }
        return result;
      } catch (error) {
        const isExistingAccount =
          mode === "sign-up" &&
          error.response?.status === 409 &&
          /already has an account|already exists|sign in instead/i.test(
            error.response?.data?.message ?? "",
          );

        if (isExistingAccount) {
          clearPatientSignupDraft();
          clearPatientSignupChoice();
          return syncClerkSession(clerkToken, "sign-in");
        }

        throw error;
      }
    },
    [clerkSignUpSessionId, clerkSignUpStatus, clerkSignUpUserId, clerkUserId, getToken, sessionId],
  );

  useEffect(() => {
    let active = true;
    let stopConnectionRetry = null;

    if (!isClerkLoaded) {
      setLoading(true);
      return () => {
        active = false;
      };
    }

    if (!isSignedIn || !sessionId) {
      refreshEpochRef.current += 1;
      if (getPatientSignupDraft()?.boundUserId || getPatientSignupDraft()?.recoveryUserId) {
        clearPatientSignupDraft();
        clearPatientSignupChoice();
      }
      clearSessionSync();
      setUser(null);
      setAuthError("");
      setLoading(false);
      return () => {
        active = false;
      };
    }

    if (session?.currentTask) {
      refreshEpochRef.current += 1;
      setUser(null);
      setAuthError("");
      setLoading(false);
      return () => {
        active = false;
      };
    }

    const mode = getRequestedAuthMode();
    const syncKey = `${sessionId}:${mode}:${retryCount}`;
    setLoading(true);
    setAuthError("");

    getSessionSync(syncKey, () => synchronizeSession(mode))
      .then((result) => {
        if (active) {
          setUser(result.user);
        }
      })
      .catch((error) => {
        if (active) {
          setUser(null);
          setAuthError(getApiError(error));
          if (isAuthConnectionFailure(error)) {
            const baseUrl = String(api.defaults.baseURL ?? "").replace(/\/$/, "");
            stopConnectionRetry = watchAuthConnectionRecovery({
              healthUrl: `${baseUrl}/health`,
              onRecovered: () => {
                if (!active) return;
                clearSessionSync();
                setRetryCount((current) => current + 1);
              },
            });
          }
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      stopConnectionRetry?.();
    };
  }, [
    isClerkLoaded,
    isSignedIn,
    retryCount,
    session?.currentTask,
    sessionId,
    synchronizeSession,
  ]);

  useEffect(() => {
    const clearExpiredSession = () => {
      refreshEpochRef.current += 1;
      clearPatientSignupDraft();
      clearPatientSignupChoice();
      clearSessionSync();
      setUser(null);
      setAuthError("Your secure session expired. Please sign in again.");
      void clerk.signOut({ redirectUrl: clerkPaths.signIn });
    };

    window.addEventListener(sessionExpiredEvent, clearExpiredSession);
    return () =>
      window.removeEventListener(sessionExpiredEvent, clearExpiredSession);
  }, [clerk]);

  useEffect(() => {
    let active = true;
    let redirecting = false;

    const redirectToPersonnelMfa = async () => {
      if (redirecting) {
        return;
      }
      redirecting = true;
      refreshEpochRef.current += 1;
      clearSessionSync();
      setLoading(true);
      setAuthError("");

      try {
        const result = await synchronizeSession("sign-in");
        if (active) {
          setUser(result.user);
        }
      } catch (error) {
        if (active) {
          setAuthError(getApiError(error));
        }
      } finally {
        if (active) {
          setLoading(false);
          if (
            window.location.pathname !== clerkPaths.personnelMfaEnrollment
          ) {
            window.location.assign(clerkPaths.personnelMfaEnrollment);
          }
        }
      }
    };

    window.addEventListener(
      personnelMfaRequiredEvent,
      redirectToPersonnelMfa,
    );
    return () => {
      active = false;
      window.removeEventListener(
        personnelMfaRequiredEvent,
        redirectToPersonnelMfa,
      );
    };
  }, [synchronizeSession]);

  const completeClerkSession = useCallback(
    async (clerkToken, mode = getRequestedAuthMode()) => {
      refreshEpochRef.current += 1;
      setLoading(true);
      setAuthError("");

      try {
        const result = await synchronizeSession(mode, clerkToken);
        setUser(result.user);
        return result;
      } catch (error) {
        setUser(null);
        setAuthError(getApiError(error));
        throw error;
      } finally {
        setLoading(false);
      }
    },
    [synchronizeSession],
  );

  const refreshUser = useCallback(async () => {
    const expectedSessionId = clerk.session?.id ?? sessionId;
    const epoch = refreshEpochRef.current;
    if (!expectedSessionId) {
      throw new Error("Your secure session is not ready. Please try again.");
    }
    const result = await getCurrentUser();
    if (refreshEpochRef.current !== epoch || clerk.session?.id !== expectedSessionId) {
      throw new Error("Your sign-in changed while checking account status.");
    }
    setUser((currentUser) => {
      if (refreshEpochRef.current !== epoch || clerk.session?.id !== expectedSessionId) {
        return currentUser;
      }
      return {
        ...result.user,
        ...(result.user.mfa || !currentUser?.mfa
          ? {}
          : { mfa: currentUser.mfa }),
      };
    });
    if (refreshEpochRef.current !== epoch || clerk.session?.id !== expectedSessionId) {
      throw new Error("Your sign-in changed while checking account status.");
    }
    return result.user;
  }, [clerk, sessionId]);

  const retryAuthSync = useCallback(async () => {
    refreshEpochRef.current += 1;
    clearSessionSync();
    setRetryCount((current) => current + 1);
  }, []);

  const logout = useCallback(async (redirectUrl = clerkPaths.signIn) => {
    if (document.querySelector('meta[name="eopd-runtime"]')?.content === "lan") {
      const { bindPreparedAccount } = await import("../lan/device.js");
      await bindPreparedAccount(null);
    }
    clearPatientSignupChoice();
    clearPatientSignupDraft();
    if (isApplicationMfaClientEnabled && clerk.session?.id) {
      await revokeApplicationMfaSession();
    }
    refreshEpochRef.current += 1;
    clearSessionSync();
    setUser(null);
    setAuthError("");
    await clerk.signOut({ redirectUrl });
  }, [clerk]);

  const value = useMemo(
    () => ({
      user,
      loading,
      authError,
      authenticationConfigured: true,
      clerkSignedIn: Boolean(isSignedIn),
      completeClerkSession,
      refreshUser,
      retryAuthSync,
      logout,
    }),
    [
      authError,
      completeClerkSession,
      isSignedIn,
      loading,
      logout,
      refreshUser,
      retryAuthSync,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function AuthProvider({ children }) {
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

  if (!isClerkConfigured) {
    return <UnconfiguredAuthProvider>{children}</UnconfiguredAuthProvider>;
  }

  return <ClerkAuthProvider>{children}</ClerkAuthProvider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
}
