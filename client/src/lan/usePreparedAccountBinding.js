import { useEffect, useState } from "react";
import { bindPreparedAccount } from "./device.js";

// Mount at the prepared entry's account boundary in Plan10. A null account
// is an explicit logout, never permission to reuse the previous identity.
export function usePreparedAccountBinding(accountId) {
  const [bound, setBound] = useState(null);
  useEffect(() => {
    let active = true;
    void bindPreparedAccount(accountId).then(() => { if (active) setBound(accountId ?? null); })
      .catch(() => { if (active) setBound(null); });
    return () => { active = false; };
  }, [accountId]);
  return Boolean(accountId && bound === accountId);
}
