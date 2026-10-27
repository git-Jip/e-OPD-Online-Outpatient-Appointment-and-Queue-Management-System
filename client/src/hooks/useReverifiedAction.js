import { useCallback } from "react";
import { getApiError } from "../services/api.js";
import { retryAfterApplicationMfaStepUp } from "../utils/applicationMfaStepUp.js";

export function useReverifiedAction(action) {
  return useCallback((...args) => retryAfterApplicationMfaStepUp({
    action,
    args,
  }), [action]);
}

export function getSensitiveActionError(error) {
  return error?.message && !error.response ? error.message : getApiError(error);
}
