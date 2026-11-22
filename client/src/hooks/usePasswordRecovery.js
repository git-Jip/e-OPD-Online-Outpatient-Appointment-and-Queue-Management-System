import { useCallback, useEffect, useRef, useState } from "react";
import * as configuration from "../config/supabase.js";
import { createPasswordRecoveryClient } from "../utils/passwordRecoveryClient.js";

export function usePasswordRecovery({ legacyPkce = false } = {}) {
  const [client] = useState(() => configuration.supabase
    ? createPasswordRecoveryClient(configuration.supabaseUrl, configuration.supabasePublishableKey, { legacyPkce }) : null);
  const active = useRef(true);
  const discard = useCallback(async () => {
    if (!client) return;
    try {
      const { data } = await client.auth.getSession();
      if (data.session) await client.auth.signOut({ scope: "local" });
    } catch { /* An abandoned recovery session still cannot sign in the app. */ }
    finally { await client.auth.dispose?.(); }
  }, [client]);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      // React StrictMode immediately remounts effects; only discard on exit.
      queueMicrotask(() => { if (!active.current) void discard(); });
    };
  }, [discard]);

  return { auth: client?.auth, active, discard };
}
