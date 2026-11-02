import { api } from "./api.js";

export async function syncSupabaseSession(accessToken, {
  mode = "sign-in", termsAccepted = false, signupEmail, signupProfile,
} = {}) {
  const response = await api.post("/auth/supabase/sync",
    { mode, termsAccepted, ...(signupEmail && signupProfile ? { signupEmail, signupProfile } : {}) },
    { headers: { Authorization: `Bearer ${accessToken}` } });
  return response.data;
}

export async function getCurrentUser() {
  const response = await api.get("/auth/me");
  return response.data;
}
