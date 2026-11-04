import { operationNow } from "../config/operationContext.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { prisma } from "../config/prisma.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
const closableSessionStatuses = ["OPEN", "PAUSED"];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Resolves unserved visits, then closes ended sessions without active patients.
 * @param options - Optional filters and clock overrides for deterministic checks.
 * @returns Number of queue sessions closed.
 */
export async function autoCloseEndedQueueSessions(options = {}) {
  const now = options.now ?? operationNow();
  const currentDateText = options.currentDateText ?? getBusinessDateText(now);
  const currentTimeText = options.currentTimeText ?? getBusinessTimeText(now);
  const currentDate = toDatabaseDate(currentDateText);

  if (!options.skipAppointmentSweep) {
    await expirePastAppointments({ ...options, now, currentDateText, currentTimeText });
  }

  const sessions = await prisma.queueSession.findMany({
    where: {
      status: { in: closableSessionStatuses },
      queueDate: { lte: currentDate },
      ...(options.doctorId ? { doctorId: options.doctorId } : {}),
      ...(options.queueSessionId ? { id: options.queueSessionId } : {}),
      queues: { none: { status: { in: activeQueueStatuses } } },
    },
  });
  let closedCount = 0;

  for (const session of sessions) {
    const wasClosed = await runSerializableTransaction(prisma, async (transaction) => {
      const sessionDateText = dateText(session.queueDate);
      let clinicEndTime = null;

      if (sessionDateText === currentDateText) {
        clinicEndTime = await resolveClinicEndTime(
          { doctorId: session.doctorId, clinicDate: session.queueDate },
          transaction,
        );
        if (!clinicEndTime || currentTimeText < clinicEndTime) return false;
      }

      const result = await transaction.queueSession.updateMany({
        where: {
          id: session.id,
          status: { in: closableSessionStatuses },
          queues: { none: { status: { in: activeQueueStatuses } } },
        },
        data: {
          status: "CLOSED",
          currentlyServingNumber: null,
          closedById: null,
          closedAt: now,
        },
      });
      if (result.count === 0) return false;

      await transaction.auditTrail.create({
        data: {
          action: "QUEUE_SESSION_AUTO_CLOSED",
          entityType: "QUEUE_SESSION",
          entityId: session.id,
          oldValues: { status: session.status },
          newValues: {
            status: "CLOSED",
            doctorId: session.doctorId,
            queueDate: sessionDateText,
            clinicEndTime,
            reason: sessionDateText < currentDateText
              ? "PAST_CLINIC_DATE"
              : "CLINIC_END_TIME_REACHED",
          },
        },
      });
      return true;
    });
    if (wasClosed) closedCount += 1;
  }
  return closedCount;
}
