import { canonicalJson } from "../../../shared/offlineProtocol.js";
import { offlineService } from "../services/offlineService.js";
import { getOfflineVault } from "./vault.js";
import { vaultGet, vaultTransaction, settleVaultTransactions } from "./vaultDatabase.js";
import { decryptVaultRecord, importDataKey, openRecoveryKey, signOfflineMessage, unwrapVaultKey, wrapVaultKey } from "./vaultCrypto.js";
import { lockOfflineVaults } from "./vaultLock.js";

export async function recoverOfflineVault(partition, newPhrase) {
  const header = await getOfflineVault(partition);
  if (!header?.grant || !header.recoveryEnvelopeId) throw new Error("Finish the original preparation before recovering this vault.");
  const stored = await vaultGet("deviceKeys", partition);
  if (!stored?.credential || stored.credential.extractable || stored.credential.type !== "private") throw new Error("This device's recovery credential is unavailable. Preserve this vault and its passphrase; no stored work has been erased.");
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const responsePublicKey = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  const challenge = await offlineService.recoveryChallenge(header.identity.vaultId, {
    deviceId: header.identity.deviceId, grantId: header.grantId, responsePublicKey,
  });
  if (challenge.ownerUserId !== header.identity.ownerUserId || challenge.binding.deviceId !== header.identity.deviceId
      || challenge.binding.vaultId !== header.identity.vaultId || canonicalJson(challenge.binding.responsePublicKey) !== canonicalJson(responsePublicKey)) throw new Error("The recovery identity does not match this vault.");
  const response = await offlineService.recover(header.identity.vaultId, {
    challengeId: challenge.challengeId, signature: await signOfflineMessage(stored.credential, challenge),
  });
  const binding = { purpose: "eopd:offline-vault-recovery:v1", challengeId: challenge.challengeId,
    ownerUserId: challenge.ownerUserId, ...challenge.binding };
  if (canonicalJson(response.binding) !== canonicalJson(binding) || response.recoveryEnvelopeId !== header.recoveryEnvelopeId
      || response.drainOnly !== true) throw new Error("The recovery response does not match the saved vault. Original work is preserved.");
  const rawKey = await openRecoveryKey(response.sealedKey, pair.privateKey, binding);
  try {
    const key = await importDataKey(rawKey);
    const record = await vaultGet("records", `${partition}:installation-key`);
    const recovered = await decryptVaultRecord(key, header.identity, "installation-key", "installation", record.envelope);
    if (recovered.x !== header.publicKey.x || recovered.y !== header.publicKey.y) throw new Error("The recovered key does not match this installation.");
    const wrapper = await wrapVaultKey(rawKey, newPhrase, header.identity);
    const checked = await unwrapVaultKey(wrapper, newPhrase, header.identity);
    checked.fill(0);
    lockOfflineVaults();
    await settleVaultTransactions();
    await vaultTransaction(["vaults"], "readwrite", ({ vaults }, _result, tx) => {
      const request = vaults.get(partition);
      request.onsuccess = () => {
        const current = request.result;
        if (!current || current.grantId !== header.grantId || current.recoveryEnvelopeId !== header.recoveryEnvelopeId) { tx.abort(); return; }
        vaults.put({ ...current, wrapper });
      };
    });
    return { drainOnly: true, readyForOffline: false, vaultId: header.identity.vaultId };
  } finally { rawKey.fill(0); }
}
