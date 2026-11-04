import { operationNow } from "../config/operationContext.js";
import { patientAccountUserId } from "./patientRecordAccessService.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { prisma } from "../config/prisma.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";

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

/**
 * Resolves unfinished visits as no-shows at the final clinic end, including
 * overdue visits after downtime. Keeps the existing export for read callers.
 */
export async function expirePastAppointments(scope = {}) {
  const now = scope.now ?? operationNow();
  const currentDateText = scope.currentDateText ?? getBusinessDateText(now);
  const currentTimeText = scope.currentTimeText ?? getBusinessTimeText(now);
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
        if (appointmentDateText === currentDateText) {
          const clinicEndTime = await resolveClinicEndTime(
            { doctorId: candidate.doctorId, clinicDate: candidate.appointmentDate },
            transaction,
          );
          if (!clinicEndTime || currentTimeText < clinicEndTime) return 0;
        }

        const appointments = await transaction.appointment.findMany({
          where: {
            ...candidateWhere,
            doctorId: candidate.doctorId,
            appointmentDate: candidate.appointmentDate,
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

          const updated = await transaction.appointment.updateMany({
            where: {
              id,
              status: { in: unfinishedAppointmentStatuses },
              OR: [
                { queue: { is: null } },
                { queue: { is: { status: { not: "SERVING" } } } },
              ],
            },
            data: { status: "NO_SHOW" },
          });
          if (updated.count === 0) continue;
          updatedCount += 1;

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
              message: `Your visit for ${appointmentDateText} was marked as no show because clinic hours have ended.`,
              sentAt: now,
            },
          });
        }
        return updatedCount;
      },
      { transactionOptions: { timeout: 30_000 } },
    );
  }
  return noShowCount;
}
