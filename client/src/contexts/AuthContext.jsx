import { createContext, useContext, useEffect, useState } from "react";
import {
  getCurrentUser,
  logIn as logInRequest,
  signUpPatient,
  syncClerkSession,
} from "../services/authService.js";
import {
  isExpiredSessionError,
  sessionExpiredEvent,
} from "../services/api.js";

const AuthContext = createContext(null);
const tokenKey = "eopd_access_token";

function clearLocalSession(setUser) {
  localStorage.removeItem(tokenKey);
  setUser(null);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const clearSession = () => {
      clearLocalSession(setUser);
    };
    window.addEventListener(sessionExpiredEvent, clearSession);

    const token = localStorage.getItem(tokenKey);

    if (!token) {
      setLoading(false);
      return () => window.removeEventListener(sessionExpiredEvent, clearSession);
    }

    getCurrentUser()
      .then((result) => setUser(result.user))
      .catch((error) => {
        if (isExpiredSessionError(error)) {
          clearSession();
        }
      })
      .finally(() => setLoading(false));

    return () => window.removeEventListener(sessionExpiredEvent, clearSession);
  }, []);

  function storeSession(result) {
    localStorage.setItem(tokenKey, result.accessToken);
    setUser(result.user);
    return result;
  }

  async function login(credentials) {
    return storeSession(await logInRequest(credentials));
  }

  async function signup(details) {
    return storeSession(await signUpPatient(details));
  }

  async function completeClerkSession(clerkToken, mode) {
    return storeSession(await syncClerkSession(clerkToken, mode));
  }

  async function refreshUser() {
    const result = await getCurrentUser();
    setUser(result.user);
    return result.user;
  }

  async function logout() {
    try {
      if (window.Clerk?.loaded && window.Clerk.user) {
        await window.Clerk.signOut();
      }
    } finally {
      clearLocalSession(setUser);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        signup,
        completeClerkSession,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
}
