import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { canonicalPatientId, patientRecordIds } from "./patientDirectoryRecordsService.js";

const day = 24 * 60 * 60 * 1000;
const reopeningTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", dateStyle: "long", timeStyle: "short",
});

async function patientScope(database, patientId, lock = false) {
  const id = await canonicalPatientId(patientId, database);
  if (!id) throw new AppError("Patient record not found.", 404);
  const patient = await database.patient.findUniqueOrThrow({ where: { id }, select: { id: true, userId: true } });
  if (lock) {
    await lockUserForUpdate(database, patient.userId);
    // Booking locks this same account. A write makes concurrent serializable
    // snapshots retry before accepting a booking against an older policy state.
    await database.user.update({ where: { id: patient.userId }, data: { updatedAt: new Date() } });
  }
  return { ...patient, patientIds: await patientRecordIds(id, database) };
}

async function activeRestriction(database, patientIds, now) {
  return database.patientBookingRestriction.findFirst({
    where: { patientId: { in: patientIds }, startsAt: { lte: now }, endsAt: { gt: now }, liftedAt: null },
    orderBy: [{ endsAt: "desc" }, { id: "desc" }],
  });
}

function restrictionSummary(restriction) {
  return restriction ? {
    id: restriction.id, startsAt: restriction.startsAt.toISOString(), endsAt: restriction.endsAt.toISOString(),
  } : null;
}

async function notify(database, scope, { key, title, message, now, appointmentId }) {
  await database.notification.create({ data: {
    userId: scope.userId, appointmentId, type: "GENERAL", channel: "IN_APP", status: "SENT",
    title, message, sentAt: now, deduplicationKey: key,
  } });
}

export async function getPatientBookingRestriction(database, patientId, now = new Date()) {
  const scope = await patientScope(database, patientId);
  return restrictionSummary(await activeRestriction(database, scope.patientIds, now));
}

export async function assertPatientBookingAllowed(database, patientId) {
  const restriction = await getPatientBookingRestriction(database, patientId);
  if (restriction) throw new AppError(
    `Online booking reopens on ${reopeningTime.format(new Date(restriction.endsAt))} Manila time. Contact the OPD counter for assistance.`,
    409, { code: "PATIENT_BOOKING_RESTRICTED", bookingRestriction: restriction },
  );
}

export async function recordPatientNoShow(database, {
  appointmentId, reason, occurredAt, actorUserId, now = new Date(),
}) {
  const visit = await database.appointment.findUnique({ where: { id: appointmentId }, include: { queue: true } });
  if (!visit || visit.source !== "ONLINE" || visit.status !== "NO_SHOW") return null;
  if (reason === "ARRIVAL_GRACE_EXPIRED") {
    if (visit.bookingPath !== "APPOINTMENT" || visit.checkedInAt || visit.queue) return null;
  } else if (reason === "QUEUE_ABSENCE_CONFIRMED") {
    if (visit.bookingPath !== "SCHEDULE" || visit.queue?.status !== "SKIPPED" ||
        !visit.queue.calledAt || visit.queue.serviceStartedAt) return null;
  } else throw new AppError("Invalid no-show reason.", 400);

  const happenedAt = new Date(occurredAt);
  if (!Number.isFinite(happenedAt.getTime()) || happenedAt > now) throw new AppError("Invalid no-show time.", 400);
  const policy = await database.patientAttendancePolicy.findUniqueOrThrow({ where: { id: 1 } });
  if (happenedAt < policy.activatedAt) return null;
  const unavailable = await database.scheduleException.findFirst({ where: {
    doctorId: visit.doctorId, exceptionDate: visit.appointmentDate, type: "UNAVAILABLE",
    OR: [ { startTime: null, endTime: null }, { startTime: { lt: visit.endTime }, endTime: { gt: visit.startTime } } ],
  }, select: { id: true } });
  if (unavailable) return null;

  const scope = await patientScope(database, visit.patientId, true);
  const existing = await database.patientNoShowStrike.findUnique({ where: { appointmentId } });
  if (existing) return existing;
  const active = await activeRestriction(database, scope.patientIds, now);
  const cycles = await database.patientBookingRestriction.findMany({ where: { patientId: { in: scope.patientIds } } });
  const previousEnd = cycles.filter(cycle => cycle.id !== active?.id)
    .reduce((latest, cycle) => Math.max(latest, (cycle.liftedAt ?? cycle.endsAt).getTime()), 0);
  const activeCutoff = active && Math.max(active.startsAt.getTime() - 90 * day, previousEnd);
  const strike = await database.patientNoShowStrike.create({ data: {
    appointmentId, patientId: visit.patientId, reason, occurredAt: happenedAt,
    restrictionId: active && happenedAt.getTime() >= activeCutoff ? active.id : null,
  } });
  await writeAuditTrail({ database, actorUserId, action: "PATIENT_NO_SHOW_COUNTED", entityType: "APPOINTMENT",
    entityId: appointmentId, reason, newValues: { occurredAt: happenedAt.toISOString(), patientId: scope.id } });
  if (active) return strike;
  const strikes = await database.patientNoShowStrike.findMany({ where: {
    patientId: { in: scope.patientIds }, excusedAt: null, restrictionId: null,
    occurredAt: { gte: new Date(Math.max(now.getTime() - 90 * day, previousEnd)), lte: now },
  }, orderBy: [{ occurredAt: "asc" }, { appointmentId: "asc" }], take: 3 });
  if (strikes.length === 2 && strikes.some(item => item.appointmentId === appointmentId)) {
    await notify(database, scope, { key: `attendance:warning:${appointmentId}`, now, appointmentId,
      title: "Two missed visits recorded",
      message: "You have two confirmed no-shows within 90 days. One more qualifying absence will pause new online bookings for seven days. Contact the OPD counter if a missed visit was recorded incorrectly.",
    });
  }
  if (strikes.length === 3) {
    const restriction = await database.patientBookingRestriction.create({ data: {
      patientId: scope.id, startsAt: now, endsAt: new Date(now.getTime() + 7 * day),
    } });
    await database.patientNoShowStrike.updateMany({
      where: { appointmentId: { in: strikes.map(item => item.appointmentId) }, restrictionId: null },
      data: { restrictionId: restriction.id },
    });
    await notify(database, scope, { key: `attendance:restriction:${restriction.id}`, now,
      title: "Online booking paused for seven days",
      message: `Three confirmed no-shows within 90 days paused new online bookings. Booking reopens on ${reopeningTime.format(restriction.endsAt)} Manila time. Existing visits and payments remain available. Contact the OPD counter for help arranging care or reviewing an absence.`,
    });
    await writeAuditTrail({ database, actorUserId, action: "PATIENT_BOOKING_RESTRICTED", entityType: "PATIENT",
      entityId: scope.id, newValues: { ...restrictionSummary(restriction), appointmentIds: strikes.map(item => item.appointmentId) } });
  }
  return strike;
}

function requireReason(reason) {
  if (typeof reason !== "string" || reason.trim().length < 3 || reason.trim().length > 500) {
    throw new AppError("Provide a reason between 3 and 500 characters.", 400);
  }
  return reason.trim();
}

async function releaseRestriction(database, scope, restriction, { reason, actorUserId, now }) {
  const result = await database.patientBookingRestriction.updateMany({
    where: { id: restriction.id, liftedAt: null, endsAt: { gt: now } },
    data: { liftedAt: now, liftReason: reason },
  });
  if (!result.count) return;
  await notify(database, scope, { key: `attendance:lifted:${restriction.id}`, now,
    title: "Online booking restored",
    message: "Your online booking restriction has been lifted. You can book a new visit or join today's clinic queue.",
  });
  await writeAuditTrail({ database, actorUserId, action: "PATIENT_BOOKING_RESTRICTION_LIFTED", entityType: "PATIENT",
    entityId: scope.id, reason, newValues: { restrictionId: restriction.id, liftedAt: now.toISOString() } });
}

export async function excusePatientNoShow(database, { appointmentId, patientId, reason, actorUserId, now = new Date() }) {
  const note = requireReason(reason);
  const strike = await database.patientNoShowStrike.findUnique({ where: { appointmentId } });
  if (!strike) return null;
  const scope = await patientScope(database, patientId ?? strike.patientId, true);
  if (!scope.patientIds.includes(strike.patientId)) throw new AppError("No-show record not found.", 404);
  const result = await database.patientNoShowStrike.updateMany({ where: { appointmentId, excusedAt: null },
    data: { excusedAt: now, excuseReason: note } });
  if (!result.count) return strike;
  await writeAuditTrail({ database, actorUserId, action: "PATIENT_NO_SHOW_CORRECTED", entityType: "APPOINTMENT",
    entityId: appointmentId, reason: note, newValues: { excusedAt: now.toISOString(), patientId: scope.id } });
  if (strike.restrictionId) {
    const restriction = await database.patientBookingRestriction.findUnique({ where: { id: strike.restrictionId } });
    const remaining = await database.patientNoShowStrike.count({ where: { restrictionId: strike.restrictionId, excusedAt: null } });
    if (restriction && remaining < 3) await releaseRestriction(database, scope, restriction, { reason: note, actorUserId, now });
  }
  return { ...strike, excusedAt: now, excuseReason: note };
}

export async function liftPatientBookingRestriction(database, { patientId, restrictionId, reason, actorUserId, now = new Date() }) {
  const note = requireReason(reason);
  const scope = await patientScope(database, patientId, true);
  const restriction = await database.patientBookingRestriction.findUnique({ where: { id: restrictionId } });
  if (!restriction || !scope.patientIds.includes(restriction.patientId)) throw new AppError("Booking restriction not found.", 404);
  if (!restriction.liftedAt && restriction.endsAt <= now) throw new AppError("This booking restriction has already ended.", 409);
  await releaseRestriction(database, scope, restriction, { reason: note, actorUserId, now });
}

export async function getPatientAttendanceReview(database, patientId, now = new Date()) {
  const scope = await patientScope(database, patientId);
  const restriction = await activeRestriction(database, scope.patientIds, now);
  const strikes = await database.patientNoShowStrike.findMany({ where: {
    patientId: { in: scope.patientIds },
    OR: [{ occurredAt: { gte: new Date(now.getTime() - 90 * day) } }, ...(restriction ? [{ restrictionId: restriction.id }] : [])],
  }, include: { appointment: { include: { doctor: true } } }, orderBy: [{ occurredAt: "desc" }, { appointmentId: "desc" }] });
  return {
    restriction: restrictionSummary(restriction),
    strikes: strikes.map(strike => ({
      appointmentId: strike.appointmentId, occurredAt: strike.occurredAt.toISOString(), reason: strike.reason,
      excusedAt: strike.excusedAt?.toISOString() ?? null, excuseReason: strike.excuseReason,
      triggeredRestriction: Boolean(restriction && strike.restrictionId === restriction.id),
      appointmentDate: strike.appointment.appointmentDate.toISOString().slice(0, 10),
      startTime: strike.appointment.startTime, bookingPath: strike.appointment.bookingPath,
      doctorName: [strike.appointment.doctor.firstName, strike.appointment.doctor.middleName,
        strike.appointment.doctor.lastName, strike.appointment.doctor.suffix].filter(Boolean).join(" "),
    })),
  };
}
