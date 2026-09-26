import { useEffect, useState } from "react";
import { isBreachCheckEnabled, minPasswordLength } from "../config/passwordPolicy.js";
import { countPasswordBreaches } from "../utils/pwnedPasswords.js";

const DEBOUNCE_MS = 450;

/* Live breach status for a candidate password.
 *
 * "unavailable" means the check could not run (offline, blocked, or no
 * crypto.subtle). It is not a failure the patient caused or can fix, so
 * callers render it neutrally and never block submission on it. */
export function usePasswordBreachCheck(password) {
  const [status, setStatus] = useState("idle");

  useEffect(() => {
    if (!isBreachCheckEnabled || password.length < minPasswordLength) {
      setStatus("idle");
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("pending");

      const count = await countPasswordBreaches(password, {
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return;
      }

      if (count === null) {
        setStatus("unavailable");
      } else {
        setStatus(count > 0 ? "breached" : "clear");
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [password]);

  return status;
}
