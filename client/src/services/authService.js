import { api } from "./api.js";

export async function signUpPatient(data) {
  const response = await api.post("/auth/signup", data);
  return response.data;
}

export async function logIn(data) {
  const response = await api.post("/auth/login", data);
  return response.data;
}

export async function syncClerkSession(clerkToken, mode = "sign-in") {
  const response = await api.post(
    "/auth/clerk/sync",
    { mode },
    {
      headers: {
        Authorization: `Bearer ${clerkToken}`,
      },
    },
  );
  return response.data;
}

export async function requestPasswordReset(email) {
  const response = await api.post("/auth/forgot-password", { email });
  return response.data;
}

export async function resetPassword(data) {
  const response = await api.post("/auth/reset-password", data);
  return response.data;
}

export async function getCurrentUser() {
  const response = await api.get("/auth/me");
  return response.data;
}
