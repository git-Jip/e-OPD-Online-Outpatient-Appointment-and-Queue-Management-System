import axios from "axios";
import { supabase } from "../config/supabase.js";
import { beginPwaWrite, finishPwaWrite, isPwaConnectionAvailable } from "./pwaActivity.js";
import {
  cachePwaResponse, handlePwaOfflineRequest, initializePwaOffline,
} from "./pwaOffline/index.js";

export const sessionExpiredEvent = "eopd:session-expired";
export const personnelMfaRequiredEvent = "eopd:personnel-mfa-required";
const expiredSessionMessage = "Your session is invalid or expired.";
let accessTokenProvider = null;

export function setApiAccessTokenProvider(provider) {
  accessTokenProvider = typeof provider === "function" ? provider : null;
}

async function getApiAccessToken() {
  if (accessTokenProvider) return accessTokenProvider();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:4000/api",
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(async (config) => {
  try {
    if (!config.pwaBypass && !isPwaConnectionAvailable()) {
      // Only a known outage enters the durable local journal. A lost response
      // from an online write is ambiguous and must never be queued twice.
      const response = await handlePwaOfflineRequest(config);
      if (response) {
        config.adapter = async () => ({ ...response, config });
        return config;
      }
    }
    beginPwaWrite(config);
    const token = await getApiAccessToken();

    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  } catch (error) {
    finishPwaWrite(config);
    throw error;
  }
});

api.interceptors.response.use(
  async (response) => {
    finishPwaWrite(response.config);
    if (!response.config.pwaBypass && isPwaConnectionAvailable()) {
      // A full/offline-disabled device must not turn a successful online
      // action into a failure merely because its cache cannot be updated.
      await cachePwaResponse(response.config, response.data).catch(() => {});
    }
    return response;
  },
  (error) => {
    finishPwaWrite(error.config);
    if (error.response?.status === 503 && error.response?.data?.details?.code === "SYSTEM_MAINTENANCE") {
      window.dispatchEvent(new Event("eopd:hospital-maintenance"));
    }
    const requestUrl = error.config?.url ?? "";
    const publicAuthPaths = [
      "/auth/signup",
      "/auth/login",
      "/auth/password-login",
      "/auth/supabase/sync",
      "/auth/forgot-password",
      "/auth/reset-password",
    ];
    const authorization =
      typeof error.config?.headers?.get === "function"
        ? error.config.headers.get("Authorization")
        : error.config?.headers?.Authorization;
    const isAuthenticatedRequest =
      typeof authorization === "string" && authorization.startsWith("Bearer ");
    const isPublicAuthRequest = publicAuthPaths.some((path) =>
      requestUrl.startsWith(path),
    );

    const isExpiredSession = isExpiredSessionError(error);

    if (isExpiredSession && !isPublicAuthRequest) {
      window.dispatchEvent(new Event(sessionExpiredEvent));
    }

    const requiresPersonnelMfa =
      error.response?.status === 403 &&
      error.response?.data?.details?.code === "PERSONNEL_MFA_REQUIRED";

    if (requiresPersonnelMfa && isAuthenticatedRequest && !isPublicAuthRequest) {
      window.dispatchEvent(new Event(personnelMfaRequiredEvent));
    }

    return Promise.reject(error);
  },
);

initializePwaOffline({ transport: (config) => api.request({ ...config, pwaBypass: true }) });

export function isExpiredSessionError(error) {
  const status = error.response?.status;
  const message = error.response?.data?.message;
  if (status === 403 && [
    "Your account is not active yet. Please contact the hospital administrator or OPD staff.",
    "This account role is not active.",
  ].includes(message)) return true;
  return (
    status === 401 &&
    [
      expiredSessionMessage,
      "Authentication is required.",
      "Your account is unavailable or has not been linked to e-OPD.",
      "User account is unavailable.",
    ].includes(message)
  );
}

export function getApiError(error) {
  if (error.code?.startsWith("EOPD_PWA_")) return error.message;
  if (error.code === "EOPD_CONNECTION_REQUIRED") return error.message;
  if (error.code === "MFA_MODE_MISMATCH") {
    return error.message;
  }
  const response = error.response?.data;

  if (response?.errors?.length) {
    return response.errors
      .map((item) => `${item.field || "Field"}: ${item.message}`)
      .join(" ");
  }
  if (response?.message) {
    return response.message;
  }

  return error.request
    ? "Unable to connect to the server."
    : "The request could not be completed.";
}
