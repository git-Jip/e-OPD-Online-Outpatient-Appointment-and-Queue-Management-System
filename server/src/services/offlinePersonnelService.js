import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { getOfflineRolePolicy } from "../security/offlineClinicPolicy.js";
import { hasCurrentClerkFactor, hasRecentClerkFactor } from "../security/offlineMfaAssurance.js";

export function offlineFailure(code, message, status = 403) { throw new AppError(message, status, { code }); }

// Called inside the authority transaction, after live Clerk middleware. Re-read
// current permissions, assignment and session assurance at the write boundary.
export async function authorizeOfflinePersonnel(tx, rawAuth, now, { recovery = false } = {}) {
  const auth = z.object({ userId: z.uuid(), role: z.string(), clerkUserId: z.string().min(1).max(120),
    clerkSessionId: z.string().regex(/^sess_[A-Za-z0-9_-]{10,120}$/) }).parse({
    // Clerk keeps req.auth callable and attaches the verified local fields.
    userId: rawAuth?.userId, role: rawAuth?.role, clerkUserId: rawAuth?.clerkUserId, clerkSessionId: rawAuth?.clerkSessionId,
  });
  getOfflineRolePolicy(auth.role);
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${auth.userId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT r."id" FROM "Role" r JOIN "User" u ON u."roleId" = r."id"
    WHERE u."id" = ${auth.userId}::uuid FOR SHARE OF r`;
  await tx.$queryRaw`SELECT rp."roleId" FROM "RolePermission" rp JOIN "User" u ON u."roleId" = rp."roleId"
    WHERE u."id" = ${auth.userId}::uuid FOR SHARE OF rp`;
  const user = await tx.user.findUnique({ where: { id: auth.userId }, include: {
    role: { include: { permissions: { include: { permission: true } } } }, opdStaff: true, doctor: true, doctorSecretary: true,
  } });
  const permission = auth.role === "OPD_STAFF" ? "OPD_OPERATIONS_ACCESS" : "DOCTOR_MODULE_ACCESS";
  if (!user || user.status !== "ACTIVE" || user.firebaseUid !== `clerk:${auth.clerkUserId}`
      || user.role.code !== auth.role || !user.role.isActive
      || !user.role.permissions.some((p) => p.permission.code === permission)) {
    offlineFailure("OFFLINE_PERSONNEL_NOT_AUTHORIZED", "Your current account cannot prepare or recover offline work.");
  }
  if (hasCurrentClerkFactor(rawAuth, auth.clerkSessionId)) {
    if (recovery && !hasRecentClerkFactor(rawAuth, auth.clerkSessionId)) {
      offlineFailure("OFFLINE_MFA_REQUIRED", "Verify your authenticator online before continuing.");
    }
  } else {
    await tx.$queryRaw`SELECT "userId" FROM "UserMfaFactor" WHERE "userId" = ${user.id}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT "id" FROM "UserMfaSession"
      WHERE "userId" = ${user.id}::uuid AND "clerkSessionId" = ${auth.clerkSessionId} FOR SHARE`;
    const factor = await tx.userMfaFactor.findUnique({ where: { userId: user.id } });
    const session = await tx.userMfaSession.findUnique({ where: { userId_clerkSessionId: { userId: user.id, clerkSessionId: auth.clerkSessionId } } });
    if (!factor?.confirmedAt || factor.confirmedAt > now || !session || session.factorVersion !== factor.version || session.revokedAt || session.expiresAt <= now
        || session.verifiedAt > now || (recovery && (!session.stepUpAt || session.stepUpAt > now || session.stepUpAt <= new Date(now.getTime() - 600_000)))) {
      offlineFailure("OFFLINE_MFA_REQUIRED", "Verify your authenticator online before continuing.");
    }
  }
  const profileTable = { OPD_STAFF: "StaffProfile", DOCTOR: "DoctorProfile", DOCTOR_SECRETARY: "DoctorSecretaryProfile" }[auth.role];
  // The identifier is selected solely from the fixed server role map.
  await tx.$queryRawUnsafe(`SELECT "id" FROM "${profileTable}" WHERE "userId" = $1::uuid FOR SHARE`, user.id);
  const profile = auth.role === "OPD_STAFF" ? await tx.oPDStaff.findUnique({ where: { userId: user.id } })
    : auth.role === "DOCTOR_SECRETARY" ? await tx.doctorSecretary.findUnique({ where: { userId: user.id } }) : user.doctor;
  if (!profile || (auth.role !== "DOCTOR" && !profile.isActive)) offlineFailure("OFFLINE_PROFILE_INACTIVE", "Your personnel profile is inactive.");
  const doctorId = auth.role === "DOCTOR" ? profile.id : auth.role === "DOCTOR_SECRETARY" ? profile.assignedDoctorId : null;
  if (doctorId) {
    await tx.$queryRaw`SELECT u."id" FROM "User" u JOIN "DoctorProfile" d ON d."userId" = u."id"
      JOIN "Role" r ON r."id" = u."roleId" WHERE d."id" = ${doctorId}::uuid FOR SHARE OF u, d, r`;
    const doctor = await tx.doctor.findUnique({ where: { id: doctorId }, include: { user: { include: { role: true } } } });
    if (!doctor || doctor.user.status !== "ACTIVE" || !doctor.user.role.isActive || doctor.user.role.code !== "DOCTOR") {
      offlineFailure("OFFLINE_DOCTOR_UNAVAILABLE", "Your assigned doctor is unavailable.");
    }
  }
  return { ...auth, doctorId, actions: getOfflineRolePolicy(auth.role).supportedActionKinds };
}

export async function ownedOfflineDevice(tx, userId, deviceId) {
  await tx.$queryRaw`SELECT "id" FROM "OfflineDevice" WHERE "id" = ${deviceId}::uuid FOR SHARE`;
  const device = await tx.offlineDevice.findUnique({ where: { id: deviceId } });
  if (!device || device.ownerUserId !== userId || device.revokedAt || device.publicKeyVersion !== 1) {
    offlineFailure("OFFLINE_DEVICE_UNAVAILABLE", "This installation is unavailable for your account.");
  }
  return device;
}

export function offlineAudit(tx, auth, action, entityType, entityId, metadata) {
  return tx.auditTrail.create({ data: { actorUserId: auth.userId, action, entityType, entityId,
    newValues: metadata } });
}
