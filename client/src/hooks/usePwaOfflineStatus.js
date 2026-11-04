import { useEffect, useState } from "react";
import { getPwaOfflineStatus, subscribePwaOfflineStatus } from "../services/pwaOffline/index.js";

export function usePwaOfflineStatus() {
  const [status, setStatus] = useState(getPwaOfflineStatus);
  useEffect(() => subscribePwaOfflineStatus(() => setStatus(getPwaOfflineStatus())), []);
  return status;
}
