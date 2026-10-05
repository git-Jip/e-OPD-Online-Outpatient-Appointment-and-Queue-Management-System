import { api } from "./api.js";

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

export async function getCurrentUser() {
  const response = await api.get("/auth/me");
  return response.data;
}
