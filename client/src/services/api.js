import axios from "axios";

export const sessionExpiredEvent = "eopd:session-expired";
const expiredSessionMessage = "Your session is invalid or expired.";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:4000/api",
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("eopd_access_token");

  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const requestUrl = error.config?.url ?? "";
    const publicAuthPaths = [
      "/auth/signup",
      "/auth/login",
      "/auth/clerk/sync",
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
      error.response?.data?.message === expiredSessionMessage;

    if (isExpiredSession && isAuthenticatedRequest && !isPublicAuthRequest) {
      localStorage.removeItem("eopd_access_token");
      window.dispatchEvent(new Event(sessionExpiredEvent));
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
