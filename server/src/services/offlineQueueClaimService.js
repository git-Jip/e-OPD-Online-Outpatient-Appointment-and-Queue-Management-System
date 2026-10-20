import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";

const identitySchema = z.object({
  userId: z.uuid(), deviceId: z.uuid(), grantId: z.uuid(), queueSessionId: z.uuid(),
  now: z.date().optional(),
}).strict();

function deny(message, code, status = 403) {
  throw new AppError(message, status, { code });
}

async function lockQueue(tx, queueSessionId) {
  const rows = await tx.$queryRaw`
    SELECT "id" FROM "QueueSession" WHERE "id" = ${queueSessionId}::uuid FOR UPDATE
  `;
  if (!rows.length) deny("The clinic queue is unavailable.", "OFFLINE_QUEUE_UNAVAILABLE", 404);
  return tx.queueSession.findUniqueOrThrow({ where: { id: queueSessionId } });
}

async function authorizedContext(tx, input, queue) {
  // These locks also serialize role/assignment changes and grant/device
  // revocation with the final authorization check, not just competing claims.
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${input.userId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT r."id" FROM "Role" r JOIN "User" u ON u."roleId" = r."id"
    WHERE u."id" = ${input.userId}::uuid FOR SHARE OF r`;
  await tx.$queryRaw`SELECT "id" FROM "DoctorSecretaryProfile" WHERE "userId" = ${input.userId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT "id" FROM "OfflineAccessGrant" WHERE "id" = ${input.grantId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT "id" FROM "OfflineDevice" WHERE "id" = ${input.deviceId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT u."id" FROM "User" u JOIN "DoctorProfile" d ON d."userId" = u."id"
    JOIN "Role" r ON r."id" = u."roleId"
    WHERE d."id" = ${queue.doctorId}::uuid FOR SHARE OF u, d, r`;
  // A transaction uses one connection: keep its reads sequential.
  const user = await tx.user.findUnique({ where: { id: input.userId }, include: { role: true, doctorSecretary: true } });
  const grant = await tx.offlineAccessGrant.findUnique({ where: { id: input.grantId }, include: { device: true } });
  const doctor = await tx.doctor.findUnique({ where: { id: queue.doctorId }, include: { user: { include: { role: true } } } });
  if (!user || user.status !== "ACTIVE" || !user.role.isActive || user.role.code !== "DOCTOR_SECRETARY"
      || !user.doctorSecretary?.isActive || user.doctorSecretary.assignedDoctorId !== queue.doctorId
      || !doctor || doctor.user.status !== "ACTIVE" || !doctor.user.role.isActive || doctor.user.role.code !== "DOCTOR") {
    deny("Your current account cannot manage this clinic queue.", "OFFLINE_QUEUE_NOT_AUTHORIZED");
  }
  if (!grant || grant.ownerUserId !== user.id || grant.deviceId !== input.deviceId
      || grant.device.ownerUserId !== user.id || grant.roleCode !== user.role.code
      || grant.queueSessionId !== queue.id || grant.doctorId !== queue.doctorId
      || grant.clinicDate.getTime() !== queue.queueDate.getTime()
      || !grant.allowedActionKinds.includes("queue.history")) {
    deny("Offline authority does not match this device and clinic.", "OFFLINE_AUTHORITY_MISMATCH");
  }
  return grant;
}

// Callers must authenticate the real online user/MFA first. Prisma 7.10 nested
// transactions also let activation callers compose these helpers atomically.
// Always start a transaction, even if passed the top-level client by mistake.
export async function acquireOfflineQueueClaim(database, rawInput) {
  const input = identitySchema.parse(rawInput);
  return database.$transaction((tx) => acquireClaimInTransaction(tx, input));
}

async function acquireClaimInTransaction(tx, input) {
  const queue = await lockQueue(tx, input.queueSessionId);
  const grant = await authorizedContext(tx, input, queue);
  const now = input.now ?? new Date(); // Read after lock waits, not before them.
  if (queue.status !== "OPEN") {
    deny("This clinic queue is not open for offline work.", "OFFLINE_QUEUE_UNAVAILABLE", 409);
  }
  if (getBusinessDateText(now) !== grant.clinicDate.toISOString().slice(0, 10)) {
    deny("The prepared clinic day is unavailable.", "OFFLINE_CLINIC_DAY_ENDED", 409);
  }
  if (grant.formatVersion !== 1 || grant.device.publicKeyVersion !== 1
      || grant.device.revokedAt || grant.revokedAt || !grant.activatedAt
      || grant.activatedAt > now || grant.issuedAt > now || grant.expiresAt <= now) {
    deny("Prepare this device online before claiming the queue.", "OFFLINE_GRANT_UNAVAILABLE", 409);
  }
  const previousClaim = await tx.offlineQueueClaim.findUnique({ where: { grantId: grant.id } });
  if (previousClaim && (previousClaim.releasedAt || previousClaim.expiresAt <= now)) {
    deny("Prepare a new grant before reclaiming this queue.", "OFFLINE_GRANT_ALREADY_USED", 409);
  }
  const active = await tx.offlineQueueClaim.findFirst({ where: { queueSessionId: queue.id, releasedAt: null } });
  if (active && active.expiresAt > now) {
    if (active.grantId === grant.id && active.deviceId === input.deviceId && active.ownerUserId === input.userId) return active;
    deny("Another prepared device already holds this clinic queue.", "OFFLINE_QUEUE_ALREADY_CLAIMED", 409);
  }
  if (active) {
    await tx.offlineQueueClaim.update({ where: { id: active.id }, data: { releasedAt: now, releaseReason: "EXPIRED" } });
  }
  const predecessor = await tx.offlineQueueClaim.findFirst({
    where: { queueSessionId: queue.id, replacement: null }, orderBy: { acquiredAt: "desc" },
  });
  try {
    return await tx.offlineQueueClaim.create({ data: {
      grantId: grant.id, deviceId: input.deviceId, ownerUserId: input.userId,
      queueSessionId: queue.id, doctorId: queue.doctorId, clinicDate: queue.queueDate,
      acquiredAt: now, expiresAt: grant.expiresAt, supersedesClaimId: predecessor?.id ?? null,
    } });
  } catch (error) {
    if (error.code === "P2002") deny("Another device acquired this clinic queue.", "OFFLINE_QUEUE_ALREADY_CLAIMED", 409);
    throw error;
  }
}

export async function releaseOfflineQueueClaim(database, rawInput) {
  const input = identitySchema.extend({ claimId: z.uuid() }).parse(rawInput);
  return database.$transaction((tx) => releaseClaimInTransaction(tx, input));
}

async function releaseClaimInTransaction(tx, input) {
  const queue = await lockQueue(tx, input.queueSessionId);
  await authorizedContext(tx, input, queue);
  const claim = await tx.offlineQueueClaim.findUnique({ where: { id: input.claimId } });
  if (!claim || claim.grantId !== input.grantId || claim.ownerUserId !== input.userId
      || claim.deviceId !== input.deviceId || claim.queueSessionId !== queue.id) {
    deny("Only the original device owner can release this claim.", "OFFLINE_CLAIM_OWNER_MISMATCH");
  }
  if (claim.releasedAt) return claim;
  const now = input.now ?? new Date();
  // Only the later reconciliation transaction may set this durable marker,
  // after checking pending work. A caller's boolean is never sufficient.
  if (!claim.reconciledAt || claim.reconciledAt > now) {
    deny("Reconcile the device's pending work before returning the queue online.", "OFFLINE_RECONCILIATION_REQUIRED", 409);
  }
  return tx.offlineQueueClaim.update({ where: { id: claim.id }, data: {
    releasedAt: now, releaseReason: "RETURNED_ONLINE",
  } });
}
