import { api } from "./api.js";
import { isApplicationMfaClientEnabled } from "../config/applicationMfa.js";
import { assertMatchingMfaMode } from "../utils/mfaMode.js";

export async function syncClerkSession(clerkToken, mode = "sign-in") {
  const mfaMode = isApplicationMfaClientEnabled ? "application" : "clerk";
  const response = await api.post(
    "/auth/clerk/sync",
    { mode },
    {
      headers: {
        Authorization: `Bearer ${clerkToken}`,
        "X-EOPD-MFA-Mode": mfaMode,
      },
    },
  );
  assertMatchingMfaMode(response.data.mfaMode, mfaMode);
  return response.data;
}

export async function getCurrentUser() {
  const response = await api.get("/auth/me");
  return response.data;
}
