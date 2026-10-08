import { AppError } from "../common/utils/AppError.js";

/** The caller holds the claimant, target and pairing locks in a serializable transaction. */
export async function transferCounterPatient({
  transaction, pairing, claimant, target, now, context, audit,
  mode, staff = null, note = null,
}) {
  const competing = await transaction.patientRecordClaim.findFirst({
    where: {
      targetPatientId: target.id, status: "PENDING",
      claimantUserId: { not: claimant.id },
    },
    select: { id: true },
  });
  if (competing) {
    throw new AppError("A competing record request needs OPD staff resolution.", 409);
  }

  const consumed = await transaction.patientAccountPairing.updateMany({
    where: {
      id: pairing.id, claimantUserId: claimant.id, consumedAt: null,
      cancelledAt: null, expiresAt: { gt: now },
    },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) {
    throw new AppError("This counter connection is no longer available. Start a new pairing.", 409);
  }

  await transaction.patient.update({ where: { id: target.id }, data: { userId: claimant.id } });
  await transaction.notification.updateMany({
    where: { userId: target.userId }, data: { userId: claimant.id },
  });
  await transaction.userSession.deleteMany({ where: { userId: target.userId } });
  await transaction.user.update({
    where: { id: target.userId }, data: { status: "ARCHIVED", deletedAt: now },
  });
  await transaction.user.update({ where: { id: claimant.id }, data: { claimedAt: now } });

  let decisionClaimId = pairing.legacyClaimId;
  if (mode === "STAFF_ID_CHECKED") {
    if (decisionClaimId) {
      await transaction.patientRecordClaim.update({
        where: { id: decisionClaimId },
        data: {
          status: "APPROVED", reviewedById: staff.id, reviewedAt: now,
          reviewNote: note, resolvedAt: now, previousPatientUserId: target.userId,
        },
      });
    } else {
      const prior = await transaction.patientRecordClaim.findUnique({
        where: { claimantUserId_targetPatientId: {
          claimantUserId: claimant.id, targetPatientId: target.id,
        } },
      });
      if (!prior) {
        const completed = await transaction.patientRecordClaim.create({
          data: {
            claimantUserId: claimant.id, targetPatientId: target.id,
            status: "APPROVED", submittedAt: now,
            reviewedById: staff.id, reviewedAt: now, reviewNote: note,
            resolvedAt: now, previousPatientUserId: target.userId,
          },
        });
        decisionClaimId = completed.id;
      }
    }
  }

  await transaction.notification.create({
    data: {
      userId: claimant.id, type: "GENERAL", channel: "IN_APP", status: "SENT",
      title: "Hospital record linked",
      message: mode === "SAME_REGISTRATION_CODE"
        ? "Your new hospital visit is now available in your account."
        : "OPD staff confirmed your identity. Your existing hospital record and visit history are now available in your account.",
      sentAt: now,
    },
  });
  await audit({
    database: transaction,
    actorUserId: context.actorUserId, ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    action: "PATIENT_ACCOUNT_CONNECTED", entityType: "PATIENT_ACCOUNT_PAIRING",
    entityId: pairing.id,
    oldValues: { patientUserId: target.userId },
    newValues: {
      patientId: target.id, patientUserId: claimant.id,
      legacyClaimId: decisionClaimId, connectionMode: mode,
      physicalIdChecked: mode === "STAFF_ID_CHECKED",
      ...(mode === "STAFF_ID_CHECKED"
        ? { physicalIdCheckedAt: now.toISOString(), note }
        : { registrationAppointmentId: pairing.registrationAppointmentId }),
    },
  });
  return { patientId: target.id, status: "CONSUMED" };
}
