import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { assertPublicP256 } from "../../../shared/offlineProtocol.js";
import { canonicalJson, offlineDigest, verifyInstallationProof } from "../security/offlineGrantCrypto.js";
import { authorizeOfflinePersonnel, offlineAudit, offlineFailure, ownedOfflineDevice } from "./offlinePersonnelService.js";

export const publicKeySchema = z.object({ kty: z.literal("EC"), crv: z.literal("P-256"),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/), y: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
export const proofSchema = z.string().regex(/^[A-Za-z0-9_-]{86}$/);
export const finishChallengeSchema = z.object({ challengeId: z.uuid(), signature: proofSchema }).strict();

export function challengeMessage(challenge) {
  return { v: 1, purpose: `eopd:offline:${challenge.purpose.toLowerCase()}`, challengeId: challenge.id,
    ownerUserId: challenge.ownerUserId, clerkSessionId: challenge.clerkSessionId, nonce: challenge.nonce,
    expiresAt: challenge.expiresAt.toISOString(), binding: challenge.binding };
}

export async function createOfflineChallenge(tx, auth, purpose, binding, now) {
  const challenge = await tx.offlineAuthorityChallenge.create({ data: {
    ownerUserId: auth.userId, clerkSessionId: auth.clerkSessionId, purpose,
    nonce: randomBytes(32).toString("base64url"), binding, createdAt: now,
    expiresAt: new Date(now.getTime() + 300_000),
  } });
  return challengeMessage(challenge);
}

export async function lockedOfflineChallenge(tx, auth, id, purpose, now, allowConsumed = false) {
  await tx.$queryRaw`SELECT "id" FROM "OfflineAuthorityChallenge" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const challenge = await tx.offlineAuthorityChallenge.findUnique({ where: { id } });
  if (!challenge || challenge.ownerUserId !== auth.userId || challenge.clerkSessionId !== auth.clerkSessionId
      || challenge.purpose !== purpose || challenge.createdAt > now
      || (!allowConsumed && challenge.consumedAt) || (!challenge.consumedAt && challenge.expiresAt <= now)) {
    offlineFailure("OFFLINE_CHALLENGE_UNAVAILABLE", "Request a new installation proof challenge.", 409);
  }
  return challenge;
}

export function createOfflineDeviceService({ database, requirePreparation, clock = () => new Date() }) {
  return {
    async challenge(auth, body) {
      requirePreparation();
      const input = z.object({ installationId: z.uuid(), publicKey: publicKeySchema }).strict().parse(body);
      // Importing also rejects points that are not on the curve.
      const { createPublicKey } = await import("node:crypto");
      try { createPublicKey({ key: assertPublicP256(input.publicKey), format: "jwk" }); }
      catch { offlineFailure("OFFLINE_DEVICE_KEY_INVALID", "The installation public key is invalid.", 400); }
      return database.$transaction(async (tx) => {
        const now = clock();
        await authorizeOfflinePersonnel(tx, auth, now);
        const existing = await tx.offlineDevice.findUnique({ where: { installationId: input.installationId } });
        if (existing && (existing.ownerUserId !== auth.userId || existing.revokedAt
            || canonicalJson(existing.publicKey) !== canonicalJson(input.publicKey))) {
          offlineFailure("OFFLINE_INSTALLATION_CONFLICT", "This installation is already registered to a different identity.", 409);
        }
        return createOfflineChallenge(tx, auth, "ENROLL", { ...input, deviceId: existing?.id ?? randomUUID() }, now);
      });
    },
    async enroll(auth, body) {
      requirePreparation();
      const input = finishChallengeSchema.parse(body);
      return database.$transaction(async (tx) => {
        const challenge = await lockedOfflineChallenge(tx, auth, input.challengeId, "ENROLL", clock(), true);
        const now = clock();
        await authorizeOfflinePersonnel(tx, auth, now);
        verifyInstallationProof(challenge.binding.publicKey, challengeMessage(challenge), input.signature);
        const existing = await tx.offlineDevice.findUnique({ where: { installationId: challenge.binding.installationId } });
        if (existing && (existing.ownerUserId !== auth.userId || existing.id !== challenge.binding.deviceId
            || existing.revokedAt || offlineDigest(existing.publicKey) !== offlineDigest(challenge.binding.publicKey))) {
          offlineFailure("OFFLINE_INSTALLATION_CONFLICT", "The installation identity changed. Request a new challenge.", 409);
        }
        const device = existing ?? await tx.offlineDevice.create({ data: {
          id: challenge.binding.deviceId, installationId: challenge.binding.installationId,
          ownerUserId: auth.userId, publicKey: challenge.binding.publicKey,
          publicKeyId: offlineDigest(challenge.binding.publicKey), createdAt: now,
        } });
        if (!challenge.consumedAt) {
          await tx.offlineAuthorityChallenge.update({ where: { id: challenge.id }, data: { consumedAt: now } });
          await offlineAudit(tx, auth, "OFFLINE_DEVICE_ENROLLED", "OFFLINE_DEVICE", device.id, { installationId: device.installationId, publicKeyId: device.publicKeyId });
        }
        return { deviceId: device.id, installationId: device.installationId, keyThumbprint: device.publicKeyId,
          ownerUserId: device.ownerUserId, serverNow: clock().toISOString(), readyForOffline: false };
      }).catch((error) => {
        if (error.code === "P2002") offlineFailure("OFFLINE_INSTALLATION_CONFLICT", "This installation was enrolled concurrently. Request a new challenge.", 409);
        throw error;
      });
    },
    async status(auth, deviceId, { recovery = false } = {}) {
      z.uuid().parse(deviceId);
      return database.$transaction(async (tx) => {
        await authorizeOfflinePersonnel(tx, auth, clock(), { recovery });
        const device = await ownedOfflineDevice(tx, auth.userId, deviceId);
        return { deviceId: device.id, installationId: device.installationId, keyThumbprint: device.publicKeyId,
          ownerUserId: device.ownerUserId, serverNow: clock().toISOString(), readyForOffline: false };
      });
    },
    async abandon(auth, vaultId, body) {
      const input = z.object({ deviceId: z.uuid(), grantId: z.uuid(), signature: proofSchema }).strict().parse(body);
      z.uuid().parse(vaultId);
      return database.$transaction(async (tx) => {
        const now = clock();
        const before = await tx.offlineAccessGrant.findUnique({ where: { id: input.grantId },
          select: { queueSessionId: true } });
        if (before?.queueSessionId) {
          await tx.$queryRaw`SELECT "id" FROM "QueueSession" WHERE "id" = ${before.queueSessionId}::uuid FOR UPDATE`;
        }
        await tx.$queryRaw`SELECT "id" FROM "OfflineAccessGrant" WHERE "id" = ${input.grantId}::uuid FOR UPDATE`;
        const person = await authorizeOfflinePersonnel(tx, auth, now);
        const device = await ownedOfflineDevice(tx, auth.userId, input.deviceId);
        verifyInstallationProof(device.publicKey, { purpose: "eopd:offline:abandon",
          deviceId: input.deviceId, vaultId, grantId: input.grantId }, input.signature);
        const grant = await tx.offlineAccessGrant.findUnique({ where: { id: input.grantId } });
        if (!grant || grant.ownerUserId !== person.userId || grant.deviceId !== device.id
            || grant.vaultId !== vaultId || grant.roleCode !== person.role || grant.doctorId !== person.doctorId
            || grant.queueSessionId !== before?.queueSessionId) {
          offlineFailure("OFFLINE_ABANDON_AUTHORITY_MISMATCH", "This saved workspace belongs to another clinic authority.");
        }
        const receipt = await tx.offlineActionReceipt.findFirst({ where: { grantId: grant.id }, select: { id: true } });
        if (receipt) {
          offlineFailure("OFFLINE_ABANDON_HAS_RECEIPTS", "This workspace has server-received work. Review it before discarding the local copy.", 409);
        }
        if (!grant.revokedAt) {
          await tx.offlineAccessGrant.update({ where: { id: grant.id }, data: {
            revokedAt: now, revocationReason: "Older device session discarded by its signed-in owner",
          } });
        }
        const claim = await tx.offlineQueueClaim.findUnique({ where: { grantId: grant.id } });
        const releasedClaim = Boolean(claim && !claim.releasedAt);
        if (releasedClaim) {
          await tx.offlineQueueClaim.update({ where: { id: claim.id }, data: {
            releasedAt: now, releaseReason: "ABANDONED",
          } });
        }
        if (!grant.revokedAt || releasedClaim) {
          await offlineAudit(tx, auth, "OFFLINE_SESSION_ABANDONED", "OFFLINE_ACCESS_GRANT", grant.id,
            { vaultId, deviceId: device.id, queueClaimId: claim?.id ?? null, serverReceipts: 0 });
        }
        return { abandoned: true, serverNow: now.toISOString() };
      });
    },
  };
}
