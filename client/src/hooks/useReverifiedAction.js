import { useCallback } from "react";
import { useReverification } from "@clerk/react";
import { isReverificationCancelledError } from "@clerk/react/errors";
import { getApiError } from "../services/api.js";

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

  return useReverification(axiosCompatibleAction);
}

export function getSensitiveActionError(error) {
  return isReverificationCancelledError(error)
    ? cancellationMessage
    : getApiError(error);
}
