import { afterOperationCommit, operationNow } from "../config/operationContext.js";
import { patientAccountUserId } from "./patientRecordAccessService.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { prisma } from "../config/prisma.js";
import { publishDataChanged } from "../realtime.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";
import { recordPatientNoShow } from "./patientAttendanceService.js";
import {
  APPOINTMENT_CHECK_IN_GRACE_MINUTES,
  appointmentMinutesToTime,
  appointmentTimeToMinutes,
} from "./appointmentIntervals.js";

const unfinishedAppointmentStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
];
const unservedQueueStatuses = ["WAITING", "CALLED"];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

function missedAppointmentArrival(appointment, priorDate, arrivalCutoff) {
  if (appointment.bookingPath !== "APPOINTMENT" || appointment.status !== "CONFIRMED" ||
      appointment.checkedInAt || appointment.queue) return false;
  return priorDate || appointment.startTime < arrivalCutoff;
}

/**
 * Resolves unarrived booked visits after their arrival grace period and other
 * unfinished visits at final clinic end, including overdue visits after downtime.
 */
export async function expirePastAppointments(scope = {}) {
  const now = scope.now ?? operationNow();
  const currentDateText = scope.currentDateText ?? getBusinessDateText(now);
  const currentTimeText = scope.currentTimeText ?? getBusinessTimeText(now);
  // Arrival remains valid throughout the last minute of the check-in window.
  const arrivalCutoff = appointmentMinutesToTime(
    Math.max(0, appointmentTimeToMinutes(currentTimeText) - APPOINTMENT_CHECK_IN_GRACE_MINUTES),
  );
  const queueSession = scope.queueSessionId
    ? await prisma.queueSession.findUnique({
        where: { id: scope.queueSessionId },
        select: { doctorId: true, queueDate: true },
      })
    : null;
  if (
    scope.queueSessionId &&
    (!queueSession ||
      queueSession.queueDate.toISOString().slice(0, 10) > currentDateText ||
      (scope.doctorId && scope.doctorId !== queueSession.doctorId))
  ) return 0;

  const candidateWhere = {
    appointmentDate: queueSession?.queueDate ?? { lte: toDatabaseDate(currentDateText) },
    status: { in: unfinishedAppointmentStatuses },
    ...(scope.patientId ? { patientId: scope.patientId } : {}),
    ...(scope.doctorId ? { doctorId: scope.doctorId } : {}),
    ...(scope.appointmentId ? { id: scope.appointmentId } : {}),
    ...(queueSession ? { doctorId: queueSession.doctorId } : {}),
  };
  const candidates = await prisma.appointment.findMany({
    where: candidateWhere,
    select: { doctorId: true, appointmentDate: true },
    distinct: ["doctorId", "appointmentDate"],
    orderBy: [{ doctorId: "asc" }, { appointmentDate: "asc" }],
  });
  let noShowCount = 0;

  for (const candidate of candidates) {
    noShowCount += await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const appointmentDateText = candidate.appointmentDate.toISOString().slice(0, 10);
        const priorDate = appointmentDateText < currentDateText;
        let clinicEnded = priorDate;
        if (!clinicEnded) {
          const clinicEndTime = await resolveClinicEndTime(
            { doctorId: candidate.doctorId, clinicDate: candidate.appointmentDate },
            transaction,
          );
          clinicEnded = Boolean(clinicEndTime && currentTimeText >= clinicEndTime);
        }

        const appointments = await transaction.appointment.findMany({
          where: {
            ...candidateWhere,
            doctorId: candidate.doctorId,
            appointmentDate: candidate.appointmentDate,
            ...(!clinicEnded ? {
              bookingPath: "APPOINTMENT", status: "CONFIRMED", checkedInAt: null, queue: { is: null },
              startTime: { lt: arrivalCutoff },
            } : {}),
          },
          select: { id: true },
          orderBy: { id: "asc" },
        });
        let updatedCount = 0;

        for (const { id } of appointments) {
          // Manual queue changes lock/write queue first, then appointment.
          await transaction.$queryRaw`
            SELECT "id" FROM "QueueEntry"
            WHERE "appointmentId" = ${id}::uuid FOR UPDATE
          `;
          await transaction.$queryRaw`
            SELECT "id" FROM "Appointment"
            WHERE "id" = ${id}::uuid FOR UPDATE
          `;
          const appointment = await transaction.appointment.findUnique({
            where: { id },
            select: {
              status: true,
              bookingPath: true,
              startTime: true,
              checkedInAt: true,
              patient: { select: { userId: true } },
              queue: {
                select: {
                  id: true,
                  status: true,
                  queueNumber: true,
                  queueSessionId: true,
                },
              },
            },
          });
          if (
            !appointment ||
            !unfinishedAppointmentStatuses.includes(appointment.status) ||
            appointment.queue?.status === "SERVING"
          ) continue;
          const missedArrival = missedAppointmentArrival(appointment, priorDate, arrivalCutoff);
          if (!clinicEnded && !missedArrival) continue;

          const updated = await transaction.appointment.updateMany({
            where: {
              id,
              ...(missedArrival ? {
                bookingPath: "APPOINTMENT", status: "CONFIRMED", checkedInAt: null, queue: { is: null },
              } : {
                status: { in: unfinishedAppointmentStatuses },
                OR: [
                  { queue: { is: null } },
                  { queue: { is: { status: { not: "SERVING" } } } },
                ],
              }),
            },
            data: { status: "NO_SHOW" },
          });
          if (updated.count === 0) continue;
          updatedCount += 1;

          if (missedArrival) {
            const arrivalDeadline = new Date(`${appointmentDateText}T${appointment.startTime}:00+08:00`);
            arrivalDeadline.setMinutes(arrivalDeadline.getMinutes() + APPOINTMENT_CHECK_IN_GRACE_MINUTES + 1);
            await recordPatientNoShow(transaction, {
              appointmentId: id,
              reason: "ARRIVAL_GRACE_EXPIRED",
              occurredAt: arrivalDeadline,
              now,
            });
          }

          if (appointment.queue && unservedQueueStatuses.includes(appointment.queue.status)) {
            await transaction.queue.updateMany({
              where: {
                id: appointment.queue.id,
                status: { in: unservedQueueStatuses },
              },
              data: { status: "SKIPPED", skippedAt: now },
            });
            await transaction.queueSession.updateMany({
              where: {
                id: appointment.queue.queueSessionId,
                currentlyServingNumber: appointment.queue.queueNumber,
                queues: { none: { status: "SERVING" } },
              },
              data: { currentlyServingNumber: null },
            });
          }

          await transaction.notification.create({
            data: {
              userId: await patientAccountUserId(appointment.patient, transaction),
              appointmentId: id,
              queueEntryId: appointment.queue?.id ?? null,
              type: "APPOINTMENT_UPDATED",
              channel: "IN_APP",
              status: "SENT",
              title: "Visit marked as no show",
              message: missedArrival
                ? `Your appointment for ${appointmentDateText} at ${appointment.startTime} was marked as no show because the ${APPOINTMENT_CHECK_IN_GRACE_MINUTES}-minute arrival grace period has ended.`
                : `Your visit for ${appointmentDateText} was marked as no show because clinic hours have ended.`,
              sentAt: now,
            },
          });
          await transaction.auditTrail.create({
            data: {
              action: "APPOINTMENT_NO_SHOW", entityType: "APPOINTMENT", entityId: id,
              oldValues: { status: appointment.status },
              newValues: { status: "NO_SHOW", automatic: true,
                reason: missedArrival ? "ARRIVAL_GRACE_EXPIRED" : "CLINIC_HOURS_ENDED" },
            },
          });
        }
        return updatedCount;
      },
      { transactionOptions: { timeout: 30_000 } },
    );
  }
  if (noShowCount > 0 && !afterOperationCommit(publishDataChanged)) publishDataChanged();
  return noShowCount;
}
