import { listOfflineVaults } from "./vault.js";
import { lockOfflineVaults } from "./vaultLock.js";
import { settleVaultTransactions } from "./vaultDatabase.js";

export async function prepareOfflineAppUpdate() {
  await settleVaultTransactions();
  const headers = await listOfflineVaults();
  if (headers.some((v) => v.v !== 1)) throw new Error("A saved vault needs a compatible reader. Keep this app version and reconnect for recovery before updating.");
  lockOfflineVaults();
  await settleVaultTransactions();
  return { encryptedVaultsPreserved: headers.length };
}
