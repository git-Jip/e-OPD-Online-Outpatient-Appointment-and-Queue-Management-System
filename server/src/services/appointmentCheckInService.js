import { operationNow } from "../config/operationContext.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../common/utils/date.js";
import { assignQueueEntry } from "./queueService.js";
import { restorePatient } from "./patientArchiveService.js";
import { APPOINTMENT_CHECK_IN_GRACE_MINUTES, appointmentTimeToMinutes } from "./appointmentIntervals.js";

export const APPOINTMENT_CHECK_IN_EARLY_MINUTES = 30;
export { APPOINTMENT_CHECK_IN_GRACE_MINUTES };

function dateText(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

function minutesToTime(value) {
  const normalized = ((value % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60,
  ).padStart(2, "0")}`;
}

/**
 * Enforces the hospital-local arrival window for a reserved appointment.
 * Same-day clinic-list and already-recorded check-ins are recovery paths and
 * do not use the reserved-time window.
 */
export function assertAppointmentCanCheckIn(appointment, now = operationNow(), { allowFlexibleCall = false } = {}) {
  if (dateText(appointment.appointmentDate) !== getBusinessDateText(now)) {
    throw new AppError("Only today's appointments can be checked in.", 409);
  }

  if (
    appointment.bookingPath !== "APPOINTMENT" ||
    appointment.status === "CHECKED_IN" ||
    appointment.checkedInAt
  ) {
    return;
  }

  const currentMinutes = appointmentTimeToMinutes(getBusinessTimeText(now));
  const startMinutes = appointmentTimeToMinutes(appointment.startTime);
  const opensAt = startMinutes - APPOINTMENT_CHECK_IN_EARLY_MINUTES;
  const closesAt = startMinutes + APPOINTMENT_CHECK_IN_GRACE_MINUTES;

  if (!allowFlexibleCall && currentMinutes < opensAt) {
    throw new AppError(
      `Check-in opens at ${minutesToTime(opensAt)}, 30 minutes before the appointment.`,
      409,
    );
  }

  if (currentMinutes > closesAt) {
    throw new AppError(
      "The 15-minute appointment check-in grace period has ended. Register the patient as a walk-in for the next available position.",
      409,
    );
  }
}

/** Records arrival and issues the queue number as one database transaction. */
export async function checkInAppointmentToQueue(
  transaction,
  actorUserId,
  appointment,
  now = operationNow(),
  { notifyPatient = true, allowFlexibleCall = false } = {},
) {
  if (!["CONFIRMED", "CHECKED_IN"].includes(appointment.status)) {
    throw new AppError("Only confirmed appointments can be checked in.", 409);
  }

  assertAppointmentCanCheckIn(appointment, now, { allowFlexibleCall });
  await restorePatient({ actorUserId }, appointment.patientId, {
    automatic: true,
    database: transaction,
    missingIsError: false,
  });
  const checkedInAt = appointment.checkedInAt ?? now;
  const transition = await transaction.appointment.updateMany({
    where: {
      id: appointment.id,
      status: appointment.status,
      queue: { is: null },
    },
    data: {
      status: "CHECKED_IN",
      checkedInAt,
    },
  });

  if (transition.count !== 1) {
    throw new AppError(
      "This appointment changed while the patient was being checked in. Refresh the appointment list.",
      409,
    );
  }

  return assignQueueEntry(
    transaction,
    actorUserId,
    { ...appointment, status: "CHECKED_IN", checkedInAt },
    null,
    { notifyPatient },
  );
}
