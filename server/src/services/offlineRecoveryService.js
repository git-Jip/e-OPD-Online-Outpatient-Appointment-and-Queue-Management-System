import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { canonicalJson, offlineDigest, verifyInstallationProof } from "../security/offlineGrantCrypto.js";
import { escrowBinding, openOfflineDataKey, recoveryEnvelopeSchema, sealOfflineDataKey } from "../security/offlineRecoveryCrypto.js";
import { challengeMessage, createOfflineChallenge, finishChallengeSchema, lockedOfflineChallenge, proofSchema, publicKeySchema } from "./offlineDeviceService.js";
import { authorizeOfflinePersonnel, offlineAudit, offlineFailure, ownedOfflineDevice } from "./offlinePersonnelService.js";

const escrowSchema = z.object({ deviceId: z.uuid(), vaultId: z.uuid(), envelopeVersion: z.literal(1),
  envelope: recoveryEnvelopeSchema, signature: proofSchema }).strict();
const recoveryChallengeSchema = z.object({ deviceId: z.uuid(), grantId: z.uuid(),
  responsePublicKey: publicKeySchema }).strict();

export function recoveryResponseBinding(message) {
  return { purpose: "eopd:offline-vault-recovery:v1", challengeId: message.challengeId,
    ownerUserId: message.ownerUserId, ...message.binding };
}

async function ownedRecoveryProvenance(tx, auth, deviceId, vaultId, grantId) {
  const device = await ownedOfflineDevice(tx, auth.userId, deviceId);
  const grant = await tx.offlineAccessGrant.findUnique({ where: { id: grantId }, include: { recoveryEnvelope: true } });
  if (!grant || grant.ownerUserId !== auth.userId || grant.deviceId !== device.id || grant.vaultId !== vaultId
      || grant.formatVersion !== 1 || !grant.activatedAt) offlineFailure("OFFLINE_VAULT_UNAVAILABLE", "This vault is unavailable for your account.", 404);
  return { device, grant, envelope: grant.recoveryEnvelope };
}

export function createOfflineRecoveryService({ database, keys, requirePreparation, clock = () => new Date() }) {
  const service = {
    async escrow(auth, body) {
      const { signature, ...input } = escrowSchema.parse(body);
      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "OfflineDevice" WHERE "id" = ${input.deviceId}::uuid FOR UPDATE`;
        const now = clock();
        await authorizeOfflinePersonnel(tx, auth, now);
        const device = await ownedOfflineDevice(tx, auth.userId, input.deviceId);
        verifyInstallationProof(device.publicKey, { purpose: "eopd:offline:escrow", ...input }, signature);
        const existing = await tx.offlineVaultRecoveryEnvelope.findUnique({ where: { deviceId_vaultId_envelopeVersion: {
          deviceId: device.id, vaultId: input.vaultId, envelopeVersion: input.envelopeVersion,
        } } });
        // A response-lost retry may retrieve the acknowledgement for the exact
        // immutable envelope already stored. It does not create or replace
        // recovery authority, so it remains safe while new preparation is off.
        if (existing && canonicalJson(JSON.parse(existing.encryptedKeyEnvelope)) === canonicalJson(input.envelope)) {
          return escrowResult(existing);
        }
        requirePreparation();
        if (input.envelope.kid !== keys.recovery?.activeKid) offlineFailure("OFFLINE_RECOVERY_KEY_CHANGED", "Refresh the server recovery public key before sealing this vault.", 409);
        const binding = escrowBinding({ ownerUserId: auth.userId, ...input });
        const plaintext = openOfflineDataKey(input.envelope, keys.recovery, binding);
        try {
          if (existing) {
            const previousKey = openOfflineDataKey(JSON.parse(existing.encryptedKeyEnvelope), keys.recovery, binding);
            try {
              if (!timingSafeEqual(previousKey, plaintext)) offlineFailure("OFFLINE_VAULT_KEY_CONFLICT", "This vault already has a different recovery key. Existing work has been preserved.", 409);
            } finally { previousKey.fill(0); }
            return escrowResult(existing);
          }
          const envelope = await tx.offlineVaultRecoveryEnvelope.create({ data: {
            deviceId: device.id, ownerUserId: auth.userId, vaultId: input.vaultId,
            envelopeVersion: input.envelopeVersion, recoveryKeyId: input.envelope.kid,
            encryptedKeyEnvelope: canonicalJson(input.envelope), createdAt: now,
          } });
          await offlineAudit(tx, auth, "OFFLINE_VAULT_ESCROW_SAVED", "OFFLINE_VAULT", input.vaultId, {
            deviceId: device.id, envelopeId: envelope.id, envelopeVersion: envelope.envelopeVersion, recoveryKeyId: envelope.recoveryKeyId,
          });
          return escrowResult(envelope);
        } finally { plaintext.fill(0); }
      });
    },
    async challenge(auth, vaultId, body) {
      z.uuid().parse(vaultId);
      const input = recoveryChallengeSchema.parse(body);
      return database.$transaction(async (tx) => {
        const now = clock();
        await authorizeOfflinePersonnel(tx, auth, now, { recovery: true });
        const { device, envelope } = await ownedRecoveryProvenance(tx, auth, input.deviceId, vaultId, input.grantId);
        if (!keys.recovery?.keys[envelope.recoveryKeyId]?.privateKey) offlineFailure("OFFLINE_RECOVERY_KEY_UNAVAILABLE", "The vault recovery key is unavailable. Existing work has been preserved.", 503);
        if (offlineDigest(device.publicKey) === offlineDigest(input.responsePublicKey)) offlineFailure("OFFLINE_RESPONSE_KEY_INVALID", "Use a separate temporary key for the recovery response.", 400);
        const { createPublicKey } = await import("node:crypto");
        try { createPublicKey({ key: input.responsePublicKey, format: "jwk" }); }
        catch { offlineFailure("OFFLINE_RESPONSE_KEY_INVALID", "The temporary recovery key is invalid.", 400); }
        return createOfflineChallenge(tx, auth, "RECOVER", { ...input, vaultId, recoveryEnvelopeId: envelope.id }, now);
      });
    },
    async recover(auth, vaultId, body) {
      z.uuid().parse(vaultId);
      const input = finishChallengeSchema.parse(body);
      try {
        return await database.$transaction(async (tx) => {
          const challenge = await lockedOfflineChallenge(tx, auth, input.challengeId, "RECOVER", clock());
          const now = clock();
          await authorizeOfflinePersonnel(tx, auth, now, { recovery: true });
          if (challenge.binding.vaultId !== vaultId) offlineFailure("OFFLINE_VAULT_UNAVAILABLE", "This recovery challenge is for a different vault.", 403);
          const { device, envelope } = await ownedRecoveryProvenance(tx, auth, challenge.binding.deviceId, vaultId, challenge.binding.grantId);
          if (envelope.id !== challenge.binding.recoveryEnvelopeId || envelope.envelopeVersion !== 1) offlineFailure("OFFLINE_RECOVERY_VERSION_UNSUPPORTED", "The vault recovery format is unsupported. Existing work has been preserved.", 409);
          const message = challengeMessage(challenge);
          verifyInstallationProof(device.publicKey, message, input.signature);
          const plaintext = openOfflineDataKey(JSON.parse(envelope.encryptedKeyEnvelope), keys.recovery,
            escrowBinding({ ownerUserId: auth.userId, deviceId: device.id, vaultId, envelopeVersion: envelope.envelopeVersion }));
          try {
            const binding = recoveryResponseBinding(message);
            const sealedKey = sealOfflineDataKey(plaintext, challenge.binding.responsePublicKey, challenge.id, binding);
            await tx.offlineAuthorityChallenge.update({ where: { id: challenge.id }, data: { consumedAt: now } });
            await offlineAudit(tx, auth, "OFFLINE_VAULT_RECOVERED", "OFFLINE_VAULT", vaultId, {
              deviceId: device.id, challengeId: challenge.id, recoveryKeyId: envelope.recoveryKeyId,
              envelopeVersion: envelope.envelopeVersion, result: "SEALED_KEY_ISSUED",
            });
            return { vaultId, deviceId: device.id, recoveryEnvelopeId: envelope.id, envelopeVersion: envelope.envelopeVersion,
              drainOnly: true, readyForOffline: false, binding, sealedKey };
          } finally { plaintext.fill(0); }
        });
      } catch (error) {
        await offlineAudit(database, auth, "OFFLINE_VAULT_RECOVERY_DENIED", "OFFLINE_VAULT", vaultId, {
          challengeId: input.challengeId, result: "DENIED",
        });
        throw error;
      }
    },
  };
  return service;
}

function escrowResult(envelope) {
  return { recoveryEnvelopeId: envelope.id, vaultId: envelope.vaultId, envelopeVersion: envelope.envelopeVersion,
    recoveryKeyId: envelope.recoveryKeyId, readyForOffline: false };
}
