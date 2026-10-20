let generation = 0;
const listeners = new Set();
const channel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("eopd-offline-lock-v1") : null;
export const vaultGeneration = () => generation;
export function onVaultLock(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function lockOfflineVaults({ broadcast = true } = {}) {
  generation++;
  for (const listener of listeners) listener();
  if (broadcast) channel?.postMessage({ type: "LOCK" });
}
if (channel) channel.onmessage = (event) => { if (event.data?.type === "LOCK") lockOfflineVaults({ broadcast: false }); };
