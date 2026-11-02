import axios from "axios";
import { beginPwaWrite, finishPwaWrite } from "./pwaActivity.js";

export const sessionExpiredEvent = "eopd:session-expired";
export const personnelMfaRequiredEvent = "eopd:personnel-mfa-required";
const expiredSessionMessage = "Your session is invalid or expired.";
let accessTokenProvider = null;

export function setApiAccessTokenProvider(provider) {
  accessTokenProvider = typeof provider === "function" ? provider : null;
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:4000/api",
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(async (config) => {
  beginPwaWrite(config);
  try {
    const token = await accessTokenProvider?.();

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
  (response) => { finishPwaWrite(response.config); return response; },
  (error) => {
    finishPwaWrite(error.config);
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

    const isExpiredSession =
      error.response?.status === 401 &&
      [
        expiredSessionMessage,
        "Authentication is required.",
      ].includes(error.response?.data?.message);

    if (isExpiredSession && isAuthenticatedRequest && !isPublicAuthRequest) {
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

export function isExpiredSessionError(error) {
  return (
    error.response?.status === 401 &&
    error.response?.data?.message === expiredSessionMessage
  );
}

export function getApiError(error) {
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
