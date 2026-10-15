import { useCallback } from "react";
import { useReverification } from "@clerk/react";
import { isReverificationCancelledError } from "@clerk/react/errors";
import { getApiError } from "../services/api.js";
import { isApplicationMfaClientEnabled } from "../config/applicationMfa.js";
import { stepUpApplicationMfa } from "../services/applicationMfaService.js";
import { retryAfterApplicationMfaStepUp } from "../utils/applicationMfaStepUp.js";

const cancellationMessage =
  "Verification was cancelled. The action was not completed.";

function isReverificationHint(value) {
  return (
    value?.clerk_error?.type === "forbidden" &&
    value.clerk_error.reason === "reverification-error"
  );
}

async function getReverificationHint(error) {
  if (error?.response?.status !== 403) {
    return null;
  }

  let data = error.response.data;

  if (typeof Blob !== "undefined" && data instanceof Blob) {
    try {
      data = JSON.parse(await data.text());
    } catch {
      return null;
    }
  } else if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }

  return isReverificationHint(data) ? data : null;
}

export function useReverifiedAction(action) {
  const axiosCompatibleAction = useCallback(
    async (...args) => {
      try {
        return await action(...args);
      } catch (error) {
        const hint = await getReverificationHint(error);

        if (hint) {
          return hint;
        }

        throw error;
      }
    },
    [action],
  );

  const clerkReverifiedAction = useReverification(axiosCompatibleAction);
  return useCallback(async (...args) => {
    if (!isApplicationMfaClientEnabled) {
      return clerkReverifiedAction(...args);
    }
    return retryAfterApplicationMfaStepUp({
      action: clerkReverifiedAction,
      args,
      requestCode: () => window.prompt(
        "Enter the current six-digit code from your authenticator app to complete this action:",
      ),
      verifyCode: stepUpApplicationMfa,
    });
  }, [clerkReverifiedAction]);
}

export function getSensitiveActionError(error) {
  if (isReverificationCancelledError(error) ||
      error?.code === "APPLICATION_MFA_CANCELLED") {
    return cancellationMessage;
  }
  return error?.message && !error.response ? error.message : getApiError(error);
}
