import { api } from "./api.js";

export async function syncSupabaseSession(accessToken, {
  mode = "sign-in", termsAccepted = false,
} = {}) {
  const response = await api.post("/auth/supabase/sync",
    { mode, termsAccepted },
    { headers: { Authorization: `Bearer ${accessToken}` } });
  return response.data;
}

export async function getCurrentUser() {
  const response = await api.get("/auth/me");
  return response.data;
}
