import { z } from "zod";
import { randomUUID } from "node:crypto";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { canonicalJson, offlineDigest, verifyInstallationProof } from "../security/offlineGrantCrypto.js";
import { proofSchema } from "./offlineDeviceService.js";
import { authorizeOfflinePersonnel, offlineAudit, offlineFailure, ownedOfflineDevice } from "./offlinePersonnelService.js";
import { acquireOfflineQueueClaim } from "./offlineQueueClaimService.js";
import { createSignedOfflineGrant, resolveOfflineGrantWindow } from "./offlineGrantService.js";
import { OFFLINE_SNAPSHOT_LIMITS } from "../../../shared/offlineSnapshotProtocol.js";

export const preparationSchema = z.object({
  preparationId: z.uuid(), deviceId: z.uuid(), vaultId: z.uuid(), recoveryEnvelopeId: z.uuid(),
  clinicWindowId: z.uuid().nullable().default(null), queueSessionId: z.uuid().nullable().default(null),
  patientIds: z.array(z.uuid()).max(OFFLINE_SNAPSHOT_LIMITS.selectedPatients).refine((ids) => new Set(ids).size === ids.length).default([]), signature: proofSchema,
}).strict();
export const activationSchema = z.object({ deviceId: z.uuid(), manifestHash: z.string().regex(/^[0-9a-f]{64}$/),
  formatVersion: z.literal(1), encryptedSnapshotSaved: z.literal(true), persistenceVerified: z.boolean(),
  signature: proofSchema }).strict();

const metadata = (grant) => ({ state: "PROVISIONAL", readyForOffline: false, preparationId: grant.preparationId,
  grantId: grant.id, manifestHash: grant.manifestHash, formatVersion: grant.formatVersion, scope: grant.scope,
  issuedAt: grant.issuedAt.toISOString(), expiresAt: grant.expiresAt.toISOString() });

export function createOfflinePreparationService({ database, keys, requirePreparation, projectDataset, clock = () => new Date() }) {
  return {
    async prepare(auth, body) {
      requirePreparation();
      const { signature, ...input } = preparationSchema.parse(body);
      return runSerializableTransaction(database, async (tx) => {
        // Serialize retries, including two requests with the same preparation ID.
        await tx.$queryRaw`SELECT "id" FROM "OfflineDevice" WHERE "id" = ${input.deviceId}::uuid FOR UPDATE`;
        const now = clock();
        const context = await authorizeOfflinePersonnel(tx, auth, now);
        const device = await ownedOfflineDevice(tx, auth.userId, input.deviceId);
        verifyInstallationProof(device.publicKey, { purpose: "eopd:offline:prepare", ...input }, signature);
        const recovery = await tx.offlineVaultRecoveryEnvelope.findUnique({ where: { id: input.recoveryEnvelopeId } });
        if (!recovery || recovery.deviceId !== device.id || recovery.ownerUserId !== auth.userId || recovery.vaultId !== input.vaultId
            || recovery.envelopeVersion !== 1 || !keys.recovery?.keys[recovery.recoveryKeyId]?.privateKey) {
          offlineFailure("OFFLINE_ESCROW_REQUIRED", "Save a supported recovery envelope before preparing offline work.", 409);
        }
        const window = await resolveOfflineGrantWindow(tx, context, input, now);
        // Plan 5 owns clinical projections. Never accept a browser-built scope
        // or sign a placeholder manifest while that projector is unavailable.
        if (!projectDataset) offlineFailure("OFFLINE_DATASET_NOT_AVAILABLE", "Offline daily data preparation is not available yet.", 503);
        const existing = await tx.offlineAccessGrant.findUnique({ where: { preparationId: input.preparationId } });
        const requestHash = offlineDigest(input);
        if (existing && (existing.deviceId !== device.id || existing.ownerUserId !== auth.userId || existing.scope.requestHash !== requestHash
            || existing.roleCode !== context.role || existing.doctorId !== context.doctorId || existing.revokedAt || existing.expiresAt <= now)) {
          offlineFailure("OFFLINE_PREPARATION_CHANGED", "The preparation changed. Prepare a new snapshot.", 409);
        }
        const grantId = existing?.id ?? randomUUID();
        const generatedAt = existing?.issuedAt ?? now;
        const projection = await projectDataset(tx, { context, selection: input, clinicDate: window.clinicDate, now, generatedAt, grantId });
        if (!projection?.dataset || !projection.scope || canonicalJson(projection.scope).length > 220000
            || Buffer.byteLength(canonicalJson(projection.dataset), "utf8") > OFFLINE_SNAPSHOT_LIMITS.bytes) offlineFailure("OFFLINE_DATASET_INVALID", "The prepared dataset is incomplete or too large.", 503);
        const manifestHash = offlineDigest(projection.dataset);
        if (existing) {
          if (existing.manifestHash !== manifestHash) offlineFailure("OFFLINE_PREPARATION_CHANGED", "The daily dataset changed. Prepare a new snapshot.", 409);
          return { ...metadata(existing), dataset: projection.dataset };
        }
        const grant = await tx.offlineAccessGrant.create({ data: {
          id: grantId, preparationId: input.preparationId, deviceId: device.id, ownerUserId: auth.userId,
          vaultId: input.vaultId, recoveryEnvelopeId: recovery.id, roleCode: context.role, doctorId: context.doctorId,
          queueSessionId: input.queueSessionId, clinicDate: new Date(`${window.clinicDate}T00:00:00Z`),
          allowedActionKinds: context.actions, scope: { ...projection.scope, requestHash, selection: input },
          manifestHash, signingKeyId: keys.signing.activeKid, issuedAt: now, expiresAt: window.expiresAt,
        } });
        await offlineAudit(tx, auth, "OFFLINE_PREPARATION_CREATED", "OFFLINE_GRANT", grant.id, {
          deviceId: device.id, preparationId: grant.preparationId, manifestHash, role: context.role, expiresAt: grant.expiresAt.toISOString(),
          sectionCounts: projection.scope.sectionCounts ?? {},
        });
        return { ...metadata(grant), dataset: projection.dataset };
      });
    },
    async activate(auth, preparationId, body) {
      z.uuid().parse(preparationId);
      const { signature, ...input } = activationSchema.parse(body);
      return runSerializableTransaction(database, async (tx) => {
        const candidate = await tx.offlineAccessGrant.findUnique({ where: { preparationId } });
        if (!candidate || candidate.deviceId !== input.deviceId || candidate.ownerUserId !== auth.userId) offlineFailure("OFFLINE_PREPARATION_UNAVAILABLE", "This preparation is unavailable.", 404);
        // Same lock order as the queue-claim helper, including different grants.
        if (candidate.queueSessionId) await tx.$queryRaw`SELECT "id" FROM "QueueSession" WHERE "id" = ${candidate.queueSessionId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "OfflineAccessGrant" WHERE "id" = ${candidate.id}::uuid FOR UPDATE`;
        const now = clock();
        const context = await authorizeOfflinePersonnel(tx, auth, now);
        const device = await ownedOfflineDevice(tx, auth.userId, input.deviceId);
        verifyInstallationProof(device.publicKey, { purpose: "eopd:offline:activate", preparationId, ...input }, signature);
        const grant = await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: candidate.id }, include: { activation: true, recoveryEnvelope: true } });
        if (grant.revokedAt || grant.expiresAt <= now || grant.issuedAt > now || grant.roleCode !== context.role || grant.doctorId !== context.doctorId
            || grant.manifestHash !== input.manifestHash || grant.formatVersion !== input.formatVersion) {
          offlineFailure("OFFLINE_PREPARATION_CHANGED", "This snapshot no longer matches current offline authority.", 409);
        }
        if (grant.activation) {
          if (grant.activation.claimId) {
            const claim = await tx.offlineQueueClaim.findUniqueOrThrow({ where: { id: grant.activation.claimId } });
            if (claim.releasedAt || claim.expiresAt <= now) offlineFailure("OFFLINE_GRANT_ALREADY_USED", "Prepare a new grant before reclaiming this queue.", 409);
          }
          // The activation bytes and queue claim are already durable. Returning
          // those exact bytes is an idempotent retry, not new authority; keep it
          // available after a release switch or schedule change so a lost
          // response cannot strand the device after the claim has been taken.
          return activationResult(grant.activation);
        }
        requirePreparation();
        if (!keys.recovery?.keys[grant.recoveryEnvelope.recoveryKeyId]?.privateKey) {
          offlineFailure("OFFLINE_RECOVERY_KEY_UNAVAILABLE", "The vault recovery key is unavailable. Prepare after the key is restored.", 503);
        }
        const window = await resolveOfflineGrantWindow(tx, context, grant.scope.selection, now);
        if (window.expiresAt < grant.expiresAt) offlineFailure("OFFLINE_CLINIC_WINDOW_CHANGED", "The clinic window changed. Prepare a new snapshot.", 409);
        if (!projectDataset) offlineFailure("OFFLINE_DATASET_NOT_AVAILABLE", "Offline daily data preparation is not available yet.", 503);
        const fresh = await projectDataset(tx, { context, selection: grant.scope.selection,
          clinicDate: grant.clinicDate.toISOString().slice(0, 10), generatedAt: grant.issuedAt, grantId: grant.id, now });
        if (offlineDigest(fresh.dataset) !== grant.manifestHash) offlineFailure("OFFLINE_SNAPSHOT_STALE", "The roster, clinic or pricing changed. Refresh this offline snapshot before activation.", 409);
        if (!keys.signing?.keys[grant.signingKeyId]?.privateKey) offlineFailure("OFFLINE_SIGNING_KEY_UNAVAILABLE", "The preparation signing key is unavailable.", 503);
        await tx.offlineAccessGrant.update({ where: { id: grant.id }, data: { activatedAt: now } });
        const claim = context.role === "DOCTOR_SECRETARY" ? await acquireOfflineQueueClaim(tx, {
          userId: auth.userId, deviceId: device.id, grantId: grant.id, queueSessionId: grant.queueSessionId, now,
        }) : null;
        const token = createSignedOfflineGrant(grant, device, claim?.id ?? null, keys.signing);
        const activation = await tx.offlineGrantActivation.create({ data: { grantId: grant.id, claimId: claim?.id ?? null,
          signedGrant: token, persistenceVerified: input.persistenceVerified, createdAt: now } });
        await offlineAudit(tx, auth, "OFFLINE_GRANT_ACTIVATED", "OFFLINE_GRANT", grant.id, { deviceId: device.id,
          claimId: activation.claimId, signingKeyId: grant.signingKeyId, persistenceVerified: activation.persistenceVerified });
        return activationResult(activation);
      });
    },
  };
}

function activationResult(row) {
  return { state: "ACTIVATED", readyForOffline: false, requiresLocalGrantSave: true,
    grantId: row.grantId, claimId: row.claimId, grant: row.signedGrant,
    persistenceVerified: row.persistenceVerified };
}
