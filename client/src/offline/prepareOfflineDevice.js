import { offlineService } from "../services/offlineService.js";
import { checkVaultReadiness } from "./vaultDatabase.js";
import { createSealedVault, getOfflineVault, resumeOfflinePreparation, resumeOpenSessionPreparation } from "./vault.js";
import { createInstallationKey, importInstallationKey, signOfflineMessage } from "./vaultCrypto.js";

export async function prepareOfflineDevice({ ownerUserId, phrase, selection, resumeKey, keepOpen = false, accessStyle = "passphrase",
  onProgress = () => {}, onVaultSaved = () => {} }) {
  let session;
  let retained = false;
  try {
    if (!resumeKey) {
      onProgress("Checking online permission and local storage…");
      const policy = await offlineService.policy();
      if (!policy.preparationAvailable) throw new Error("Offline preparation is not enabled on the server yet.");
      if (!selection) throw new Error("Choose the clinic scope before preparing this device.");
    } else {
      onProgress("Checking the saved preparation and local storage…");
    }
    const readiness = await checkVaultReadiness();
    let header;
    if (resumeKey) {
      header = await getOfflineVault(resumeKey);
      if (header?.identity.ownerUserId !== ownerUserId) throw new Error("Sign in to the original account to resume this vault.");
      session = accessStyle === "open-session"
        ? await resumeOpenSessionPreparation(resumeKey) : await resumeOfflinePreparation(resumeKey, phrase);
    } else {
      onProgress("Registering this installation…");
      const keys = await offlineService.publicKeys();
      const pair = await createInstallationKey();
      const installationId = crypto.randomUUID();
      const challenge = await offlineService.deviceChallenge({ installationId, publicKey: pair.publicKey });
      const installationKey = await importInstallationKey(pair.privateJwk);
      const device = await offlineService.enrollDevice({ challengeId: challenge.challengeId, signature: await signOfflineMessage(installationKey, challenge) });
      const material = await createSealedVault({ identity: { ownerUserId, deviceId: device.deviceId, vaultId: crypto.randomUUID() },
        installationId, publicKey: pair.publicKey, privateJwk: pair.privateJwk, keyThumbprint: device.keyThumbprint,
        phrase, trustedKeys: keys.signing, recovery: keys.recovery, accessStyle });
      header = material.header; session = material.session;
    }
    onVaultSaved(header.key);
    const intent = await session.preparationIntent(selection ? { preparationId: crypto.randomUUID(), ...selection } : undefined);
    onProgress("Saving the sealed recovery key…");
    const escrowBody = { deviceId: header.identity.deviceId, vaultId: header.identity.vaultId, envelopeVersion: 1, envelope: header.escrow };
    const escrow = await offlineService.saveEscrow({ ...escrowBody, signature: await session.sign({ purpose: "eopd:offline:escrow", ...escrowBody }) });
    let prepared = header;
    if (!header.manifestHash) {
      onProgress("Downloading and verifying the complete daily dataset…");
      const input = { ...intent, deviceId: header.identity.deviceId, vaultId: header.identity.vaultId, recoveryEnvelopeId: escrow.recoveryEnvelopeId };
      prepared = await offlineService.prepare({ ...input, signature: await session.sign({ purpose: "eopd:offline:prepare", ...input }) });
      onProgress("Encrypting and checking the saved snapshot…");
      await session.savePreparedSnapshot(prepared);
    }
    onProgress("Activating this preparation and saving its signed grant…");
    const activationBody = { deviceId: header.identity.deviceId, manifestHash: prepared.manifestHash, formatVersion: 1,
      encryptedSnapshotSaved: true, persistenceVerified: readiness.persistent };
    const result = await offlineService.activate(prepared.preparationId, { ...activationBody,
      signature: await session.sign({ purpose: "eopd:offline:activate", preparationId: prepared.preparationId, ...activationBody }) });
    const saved = await session.activate(result, escrow);
    const snapshot = keepOpen ? await session.snapshot() : null;
    retained = keepOpen;
    return { ...saved, partition: header.key, persistenceVerified: readiness.persistent,
      ...(keepOpen ? { session, snapshot } : {}) };
  } finally { if (!retained) session?.lock(); }
}
