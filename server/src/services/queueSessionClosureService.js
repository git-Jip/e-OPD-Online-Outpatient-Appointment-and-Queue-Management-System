import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";
import { protectClinicService } from "../clinic-outage/writerContext.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
const closableSessionStatuses = ["OPEN", "PAUSED"];
const dayOfWeekByIndex = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function latestTime(times) {
  return times.filter(Boolean).sort((left, right) => right.localeCompare(left))[0] ?? null;
}

async function getClinicEndTime(session) {
  const queueDateText = dateText(session.queueDate);
  const queueDate = toDatabaseDate(queueDateText);
  const dayOfWeek = dayOfWeekByIndex[queueDate.getUTCDay()];

  const [schedules, exceptions, queuedAppointments] = await Promise.all([
    prisma.doctorSchedule.findMany({
      where: {
        doctorId: session.doctorId,
        dayOfWeek,
        isActive: true,
        effectiveFrom: { lte: queueDate },
        OR: [
          { effectiveUntil: null },
          { effectiveUntil: { gte: queueDate } },
        ],
      },
      select: { endTime: true },
    }),
    prisma.scheduleException.findMany({
      where: {
        doctorId: session.doctorId,
        exceptionDate: queueDate,
      },
      select: { type: true, startTime: true, endTime: true },
    }),
    prisma.queue.findMany({
      where: { queueSessionId: session.id },
      select: { appointment: { select: { endTime: true } } },
    }),
  ]);

  const isUnavailableForWholeDay = exceptions.some(
    (exception) =>
      exception.type === "UNAVAILABLE" &&
      !exception.startTime &&
      !exception.endTime,
  );
  const configuredEndTimes = [
    ...(isUnavailableForWholeDay
      ? []
      : schedules.map((schedule) => schedule.endTime)),
    ...exceptions
      .filter((exception) => exception.type === "AVAILABLE_OVERRIDE")
      .map((exception) => exception.endTime),
  ];

  return (
    latestTime(configuredEndTimes) ??
    latestTime(
      queuedAppointments.map((queue) => queue.appointment?.endTime),
    )
  );
}

/**
 * Closes ended queue sessions after all active patients have been resolved.
 * @param options - Optional filters and clock overrides for deterministic checks.
 * @returns Number of queue sessions closed.
 */
export async function autoCloseEndedQueueSessions(options = {}) {
  const now = options.now ?? new Date();
  const currentDateText =
    options.currentDateText ?? getBusinessDateText(now);
  const currentTimeText =
    options.currentTimeText ?? getBusinessTimeText(now);
  const currentDate = toDatabaseDate(currentDateText);
  const sessions = await prisma.queueSession.findMany({
    where: {
      status: { in: closableSessionStatuses },
      queueDate: { lte: currentDate },
      ...(options.doctorId ? { doctorId: options.doctorId } : {}),
      ...(options.queueSessionId ? { id: options.queueSessionId } : {}),
      queues: {
        none: { status: { in: activeQueueStatuses } },
      },
    },
  });

  let closedCount = 0;
  let skippedCount = 0;

  for (const session of sessions) {
    const sessionDateText = dateText(session.queueDate);
    let clinicEndTime = null;

    if (sessionDateText === currentDateText) {
      clinicEndTime = await getClinicEndTime(session);
      if (!clinicEndTime || currentTimeText < clinicEndTime) {
        continue;
      }
    }

    const closeSession = protectClinicService(async (_sessionId) => prisma.$transaction(async (transaction) => {
      const result = await transaction.queueSession.updateMany({
        where: {
          id: session.id,
          status: { in: closableSessionStatuses },
          queues: {
            none: { status: { in: activeQueueStatuses } },
          },
        },
        data: {
          status: "CLOSED",
          currentlyServingNumber: null,
          closedById: null,
          closedAt: now,
        },
      });

      if (result.count === 0) {
        return false;
      }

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
            reason:
              sessionDateText < currentDateText
                ? "PAST_CLINIC_DATE"
                : "CLINIC_END_TIME_REACHED",
          },
        },
      });

      return true;
    }), "session:0");

    let wasClosed;
    try { wasClosed = await closeSession(session.id); }
    catch (error) {
      if (error.code !== "CLINIC_SCOPE_PAUSED" && !String(error.message).includes("CLINIC_SCOPE_PAUSED")) throw error;
      skippedCount++; continue;
    }

    if (wasClosed) {
      closedCount += 1;
    }
  }

  if (skippedCount) console.warn(JSON.stringify({ event: "CLINIC_JOB_SKIPPED", job: "queue-session-closure", reason: "CLINIC_SCOPE_PAUSED", count: skippedCount }));
  return closedCount;
}
