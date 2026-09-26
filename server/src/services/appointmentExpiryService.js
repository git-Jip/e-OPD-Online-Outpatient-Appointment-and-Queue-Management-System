import { getBusinessDateText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";
import {
  enqueueThirdInLineSms,
  triggerSmsDispatch,
} from "./smsService.js";

const expirableAppointmentStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
];
const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

export async function expirePastAppointments(scope = {}) {
  const today = toDatabaseDate(getBusinessDateText());
  const staleAppointments = await prisma.appointment.findMany({
    where: {
      appointmentDate: { lt: today },
      status: { in: expirableAppointmentStatuses },
      ...(scope.patientId ? { patientId: scope.patientId } : {}),
      ...(scope.doctorId ? { doctorId: scope.doctorId } : {}),
      ...(scope.appointmentId ? { id: scope.appointmentId } : {}),
    },
    select: {
      id: true,
      appointmentDate: true,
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

  if (staleAppointments.length === 0) {
    return 0;
  }

  const expiredAt = new Date();
  const expiredCount = await prisma.$transaction(async (transaction) => {
    let expiredCount = 0;
    const changedQueueSessionIds = new Set();

    for (const appointment of staleAppointments) {
      const updated = await transaction.appointment.updateMany({
        where: {
          id: appointment.id,
          status: { in: expirableAppointmentStatuses },
        },
        data: { status: "EXPIRED" },
      });

      if (updated.count === 0) {
        continue;
      }

      expiredCount += 1;
      if (
        appointment.queue &&
        activeQueueStatuses.includes(appointment.queue.status)
      ) {
        const skippedQueue = await transaction.queue.updateMany({
          where: {
            id: appointment.queue.id,
            status: { in: activeQueueStatuses },
          },
          data: {
            status: "SKIPPED",
            skippedAt: expiredAt,
          },
        });
        if (skippedQueue.count > 0) {
          changedQueueSessionIds.add(appointment.queue.queueSessionId);
          await transaction.queueSession.updateMany({
            where: {
              id: appointment.queue.queueSessionId,
              currentlyServingNumber: appointment.queue.queueNumber,
            },
            data: { currentlyServingNumber: null },
          });
        }
      }

      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId: appointment.id,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: "Appointment expired",
          message: `Your appointment for ${appointment.appointmentDate.toISOString().slice(0, 10)} expired because its scheduled date has passed.`,
          sentAt: expiredAt,
        },
      });
    }

    for (const queueSessionId of changedQueueSessionIds) {
      await enqueueThirdInLineSms(transaction, queueSessionId);
    }

    return expiredCount;
  });
  void triggerSmsDispatch();
  return expiredCount;
}
