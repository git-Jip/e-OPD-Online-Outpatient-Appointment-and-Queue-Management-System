import { assertOfflineActionRole } from "./offlineClinicPolicy.js";
import { canonicalJson, offlineDigest, verifyInstallationProof } from "./offlineGrantCrypto.js";
import { verifyOfflineGrant } from "../../../client/src/offline/grant.js";
import { offlineGrantPayload } from "../services/offlineGrantService.js";
import { offlineFailure, ownedOfflineDevice } from "../services/offlinePersonnelService.js";

export async function verifyOfflineCaptureAuthority(tx, auth, action, signedGrant, signature, keys, now) {
  const device = await ownedOfflineDevice(tx, auth.userId, action.deviceId);
  // Serialize receipt ingestion with an owner's explicit abandonment of an
  // older device session. Otherwise a receipt could arrive after the discard
  // endpoint checked for an empty server history.
  await tx.$queryRaw`SELECT "id" FROM "OfflineAccessGrant" WHERE "id" = ${action.grantId}::uuid FOR SHARE`;
  const grant = await tx.offlineAccessGrant.findUnique({ where: { id: action.grantId }, include: { activation: true } });
  if (!grant || !grant.activation || grant.ownerUserId !== auth.userId || grant.deviceId !== device.id || grant.revokedAt
      || grant.roleCode !== auth.role || grant.doctorId !== auth.doctorId || grant.scope.datasetVersion !== 1) {
    offlineFailure("OFFLINE_CAPTURE_AUTHORITY_MISMATCH", "This capture does not match your current offline authority.");
  }
  assertOfflineActionRole(auth.role, action.kind);
  verifyInstallationProof(device.publicKey, { purpose: "eopd:offline:action", action }, signature);
  const trusted = Object.fromEntries(Object.entries(keys.signing?.keys ?? {}).map(([kid, key]) => [kid, key.jwk]));
  const expected = offlineGrantPayload(grant, device, grant.activation.claimId);
  let payload;
  try { payload = await verifyOfflineGrant(signedGrant, trusted, expected, { now, allowExpired: true }); }
  catch { offlineFailure("OFFLINE_GRANT_PROOF_INVALID", "The original signed grant cannot be verified."); }
  if (canonicalJson(payload) !== canonicalJson(expected) || canonicalJson(signedGrant) !== canonicalJson(grant.activation.signedGrant)) {
    offlineFailure("OFFLINE_GRANT_PROOF_INVALID", "The original signed grant does not match its activation.");
  }
  assertOfflinePreparedScope(grant, action.kind, action.payload);
  return grant;
}

export function assertOfflinePreparedScope(grant, kind, payload) {
  const scope = grant.scope;
  const requireId = (list, value) => {
    if (value !== null && value !== undefined && !(scope[list] ?? []).includes(value)) offlineFailure("OFFLINE_ENTITY_OUTSIDE_SCOPE", "The capture refers to an entity outside its prepared scope.");
  };
  if (kind === "patient.registration") return;
  if (payload.doctorId !== grant.doctorId) offlineFailure("OFFLINE_DOCTOR_SCOPE_MISMATCH", "The capture belongs to a different clinic.");
  requireId("patientIds", payload.patientId);
  requireId("appointmentIds", payload.appointmentId);
  requireId("queueEntryIds", payload.queueEntryId);
  requireId("paymentIds", payload.existingPaymentId);
  if (kind === "queue.history" && payload.clinicDate !== grant.clinicDate.toISOString().slice(0, 10)) offlineFailure("OFFLINE_CLINIC_DATE_MISMATCH", "The capture belongs to a different clinic day.");
  if (kind === "bill.draft" || (kind === "cash.capture" && !payload.existingPaymentId)) {
    const rate = payload.snapshot;
    requireId("rateRuleIds", rate.rateRuleId);
    const hash = offlineDigest({ rateRuleId: rate.rateRuleId, rateUpdatedAt: rate.rateUpdatedAt, rateAmountCentavos: rate.rateAmountCentavos });
    if (scope.rateEvidence?.[rate.rateRuleId] !== hash) offlineFailure("OFFLINE_RATE_EVIDENCE_MISMATCH", "The captured base rate does not match its prepared price evidence.");
  }
  if (kind === "cash.capture" && payload.existingPaymentId) {
    const bill = scope.billEvidence?.[payload.existingPaymentId];
    if (!bill || bill.billRevision !== payload.billRevision || bill.snapshotHash !== offlineDigest(payload.snapshot)) {
      offlineFailure("OFFLINE_BILL_EVIDENCE_MISMATCH", "The capture does not match its prepared bill revision.");
    }
  }
}

// Application is an internal server continuation of the original capture. It
// rechecks that author's current role/assignment without inventing a live Clerk
// session or requiring the doctor's browser to remain open for cash progress.
export async function revalidateOfflineApplicationAuthority(tx, receipt) {
  await tx.$queryRaw`SELECT "id" FROM "OfflineAccessGrant" WHERE "id"=${receipt.grantId}::uuid FOR SHARE`;
  const grant = await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: receipt.grantId } });
  const device = await ownedOfflineDevice(tx, receipt.ownerUserId, receipt.deviceId);
  await tx.$queryRaw`SELECT u."id" FROM "User" u JOIN "Role" r ON r."id"=u."roleId"
    WHERE u."id"=${receipt.ownerUserId}::uuid FOR SHARE OF u,r`;
  await tx.$queryRaw`SELECT rp."roleId" FROM "RolePermission" rp JOIN "User" u ON u."roleId"=rp."roleId"
    WHERE u."id"=${receipt.ownerUserId}::uuid FOR SHARE OF rp`;
  const profileTable = { OPD_STAFF: "StaffProfile", DOCTOR: "DoctorProfile", DOCTOR_SECRETARY: "DoctorSecretaryProfile" }[grant.roleCode];
  await tx.$queryRawUnsafe(`SELECT "id" FROM "${profileTable}" WHERE "userId"=$1::uuid FOR SHARE`, receipt.ownerUserId);
  const user = await tx.user.findUnique({ where: { id: receipt.ownerUserId }, include: {
    role: { include: { permissions: { include: { permission: true } } } }, doctor: true, doctorSecretary: true, opdStaff: true,
  } });
  const permission = grant.roleCode === "OPD_STAFF" ? "OPD_OPERATIONS_ACCESS" : "DOCTOR_MODULE_ACCESS";
  const doctorId = user?.role.code === "DOCTOR" ? user.doctor?.id : user?.role.code === "DOCTOR_SECRETARY" && user.doctorSecretary?.isActive ? user.doctorSecretary.assignedDoctorId : null;
  if (!user || user.status !== "ACTIVE" || !user.role.isActive || user.role.code !== grant.roleCode || grant.revokedAt || device.revokedAt
      || !user.role.permissions.some((p) => p.permission.code === permission) || doctorId !== grant.doctorId
      || (grant.roleCode === "OPD_STAFF" && !user.opdStaff?.isActive)) offlineFailure("OFFLINE_APPLICATION_AUTHORITY_CHANGED", "The original author's current offline authority changed.");
  assertOfflineActionRole(user.role.code, receipt.kind);
  if (doctorId) {
    await tx.$queryRaw`SELECT u."id" FROM "User" u JOIN "DoctorProfile" d ON d."userId"=u."id"
      JOIN "Role" r ON r."id"=u."roleId" WHERE d."id"=${doctorId}::uuid FOR SHARE OF u,d,r`;
    const doctor = await tx.doctor.findUnique({ where: { id: doctorId }, include: { user: { include: { role: true } } } });
    if (!doctor || doctor.user.status !== "ACTIVE" || !doctor.user.role.isActive || doctor.user.role.code !== "DOCTOR") offlineFailure("OFFLINE_APPLICATION_AUTHORITY_CHANGED", "The original clinic is no longer active.");
  }
  return grant;
}
