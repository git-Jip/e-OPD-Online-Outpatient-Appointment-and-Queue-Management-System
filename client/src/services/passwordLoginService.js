import { api } from "./api.js";

export async function signInWithPassword(email, password) {
  const { data } = await api.post("/auth/password-login", { email, password });
  return data.session;
}
