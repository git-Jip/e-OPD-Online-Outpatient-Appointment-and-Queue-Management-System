import { useCallback } from "react";
import { getApiError } from "../services/api.js";
import { stepUpApplicationMfa } from "../services/applicationMfaService.js";
import { retryAfterApplicationMfaStepUp } from "../utils/applicationMfaStepUp.js";

export function useReverifiedAction(action) {
  return useCallback((...args) => retryAfterApplicationMfaStepUp({
    action,
    args,
    requestCode: () => window.prompt(
      "Enter the current six-digit code from your authenticator app to complete this action:",
    ),
    verifyCode: stepUpApplicationMfa,
  }), [action]);
}

export function getSensitiveActionError(error) {
  if (error?.code === "APPLICATION_MFA_CANCELLED") {
    return "Verification was cancelled. The action was not completed.";
  }
  return error?.message && !error.response ? error.message : getApiError(error);
}
