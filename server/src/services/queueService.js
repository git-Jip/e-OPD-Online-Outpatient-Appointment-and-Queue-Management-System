import { prisma } from "../config/prisma.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { getPatientForUser } from "./patientService.js";
import { accessiblePatientIds, patientAccountUserId } from "./patientRecordAccessService.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { orderQueueBoard, queueLaneOf, saveApprovedPriorityPlacement } from "./queueOrderService.js";
import { notifyPriorityRequestSubmitted } from "./staffNotificationService.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

export function patientQueueStatusNotice(queue, status, roomNumber) {
  if (queueLaneOf(queue.appointment) === "SCHEDULE") {
    return {
      title: "Queue status updated",
      message: `Queue number ${queue.queueNumber} is now ${status.toLowerCase()}.`,
    };
  }

  const destination = roomNumber ? `room ${roomNumber}` : "the clinic";
  const notices = {
    WAITING: {
      title: "Waiting for your appointment",
      message: "Please wait near the clinic. You will be notified when your doctor is ready.",
    },
    CALLED: {
      title: "Doctor ready",
      message: `Your doctor is ready for your appointment. Please proceed to ${destination}.`,
    },
    SERVING: {
      title: "Consultation started",
      message: "Your consultation has started.",
    },
    COMPLETED: {
      title: "Consultation completed",
      message: "Your consultation is complete.",
    },
    SKIPPED: {
      title: "Appointment marked as no show",
      message: "Your appointment was marked as no show. Contact the clinic if you still need a consultation.",
    },
    CANCELLED: {
      title: "Appointment cancelled",
      message: "Your appointment has been cancelled.",
    },
  };
  return notices[status] ?? {
    title: "Appointment status updated",
    message: `Your appointment is now ${status.toLowerCase()}.`,
  };
}

/**
 * Cancels an active queue entry and clears its serving indicator.
 * @param transaction - Active database transaction.
 * @param queue - Queue entry to cancel.
 * @returns Whether an active queue entry was cancelled.
 */
export async function cancelActiveQueueEntry(transaction, queue) {
  if (!queue || !activeQueueStatuses.includes(queue.status)) {
    return false;
  }

  await transaction.queue.update({
    where: { id: queue.id },
    data: { status: "CANCELLED" },
  });
  await transaction.queueSession.updateMany({
    where: {
      id: queue.queueSessionId,
      currentlyServingNumber: queue.queueNumber,
    },
    data: { currentlyServingNumber: null },
  });

  return true;
}

export async function assignQueueEntry(
  transaction,
  userId,
  appointment,
  priorityCategory,
  { notifyPatient = true } = {},
) {
  const [policy] = await transaction.$queryRaw`SELECT "priorityInterval" FROM "DoctorProfile" WHERE "id" = ${appointment.doctorId}::uuid FOR KEY SHARE`;
  let session = await transaction.queueSession.upsert({
    where: {
      doctorId_queueDate: {
        doctorId: appointment.doctorId,
        queueDate: appointment.appointmentDate,
      },
    },
    update: {},
    create: {
      doctorId: appointment.doctorId,
      queueDate: appointment.appointmentDate,
      openedById: userId,
      priorityInterval: policy?.priorityInterval ?? 3,
    },
  });

  if (session.status !== "OPEN") {
    throw new AppError(
      `The doctor's queue is ${session.status.toLowerCase()} and cannot accept new entries.`,
      409,
    );
  }

  session = await transaction.queueSession.update({
    where: { id: session.id },
    data: { lastIssuedNumber: { increment: 1 } },
  });

  const queue = await transaction.queue.create({
    data: {
      queueSessionId: session.id,
      appointmentId: appointment.id,
      patientId: appointment.patientId,
      queueNumber: session.lastIssuedNumber,
      createdById: userId,
    },
  });

  if (queueLaneOf(appointment) === "SCHEDULE") {
    await transaction.queueSession.update({
      where: { id: session.id },
      data: { scheduleQueueOrder: { push: queue.id } },
    });
  }

  await transaction.appointment.update({
    where: { id: appointment.id },
    data: {
      status: "IN_QUEUE",
      checkedInAt: appointment.checkedInAt ?? new Date(),
    },
  });

  const patient = await transaction.patient.findUniqueOrThrow({
    where: { id: appointment.patientId },
  });

  // Keep the claim submitted for this appointment, including its supporting ID.
  const appointmentClaim = await transaction.priorityRequest.findUnique({ where: { appointmentId: appointment.id } });
  let priorityRequestId = appointmentClaim?.id;
  if (appointmentClaim) {
    await transaction.priorityRequest.update({ where: { id: appointmentClaim.id }, data: { queueEntryId: queue.id } });
    if (appointmentClaim.status === "APPROVED") {
      await saveApprovedPriorityPlacement(transaction, { ...queue, appointment });
    }
  } else if (priorityCategory) {
    const claim = await transaction.priorityRequest.create({
      data: {
        patientId: appointment.patientId,
        appointmentId: appointment.id,
        queueEntryId: queue.id,
        category: priorityCategory,
      },
    });
    priorityRequestId = claim.id;
  }
  if (priorityRequestId) await notifyPriorityRequestSubmitted(transaction, priorityRequestId);

  if (notifyPatient) await transaction.notification.create({
    data: {
      userId: await patientAccountUserId(patient, transaction),
      appointmentId: appointment.id,
      queueEntryId: queue.id,
      type: "QUEUE_UPDATE",
      channel: "IN_APP",
      status: "SENT",
      ...(queueLaneOf(appointment) === "APPOINTMENT"
        ? patientQueueStatusNotice({ ...queue, appointment }, "WAITING")
        : {
            title: "Queue number assigned",
            message: `Your OPD queue number is ${queue.queueNumber}.`,
          }),
      sentAt: new Date(),
    },
  });

  return queue;
}

export async function getPatientQueues(userId) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  for (const patientId of patientIds) await expirePastAppointments({ patientId });
  const today = toDatabaseDate(getBusinessDateText());
  const queues = await prisma.queue.findMany({
    where: {
      patientId: { in: patientIds },
      status: { in: ["WAITING", "CALLED", "SERVING"] },
      queueSession: {
        queueDate: today,
      },
    },
    include: {
      appointment: true,
      priorityRequest: true,
      queueSession: {
        include: {
          doctor: true,
          queues: {
            where: { status: { in: ["CALLED", "SERVING"] } },
            select: {
              queueNumber: true,
              appointment: { select: { bookingPath: true } },
            },
          },
        },
      },
    },
    orderBy: { checkedInAt: "desc" },
  });

  return Promise.all(
    queues.map(async (queue) => {
      let peopleAhead = 0;

      if (queue.status === "WAITING") {
        const waitingQueues = await prisma.queue.findMany({
          where: {
            queueSessionId: queue.queueSessionId,
            status: "WAITING",
          },
          select: {
            id: true,
            queueNumber: true,
            status: true,
            priorityRequest: {
              select: { status: true },
            },
            appointment: {
              select: { startTime: true, source: true, bookingPath: true },
            },
          },
        });

        // Counts the patients still waiting ahead of this one on the same
        // lane order the secretary board shows, so the two never disagree.
        peopleAhead = Math.max(
          0,
          orderQueueBoard(waitingQueues, queue.queueSession).findIndex(
            (other) => other.id === queue.id,
          ),
        );
      }

      const currentlyServing = queue.queueSession.queues.find(
        entry => entry.queueNumber === queue.queueSession.currentlyServingNumber,
      );

      return {
        id: queue.id,
        queueNumber: queue.queueNumber,
        status: queue.status,
        peopleAhead,
        currentlyServingNumber: queue.queueSession.currentlyServingNumber,
        currentlyServingBookingPath: currentlyServing ? queueLaneOf(currentlyServing.appointment) : null,
        checkedInAt: queue.checkedInAt,
        bookingPath: queueLaneOf(queue.appointment),
        lane: queueLaneOf(queue.appointment),
        priority: {
          category: queue.priorityRequest?.category ?? null,
          verificationStatus: queue.priorityRequest?.status ?? null,
        },
        doctor: {
          id: queue.queueSession.doctor.id,
          name: formatDoctorName(queue.queueSession.doctor),
          specialization: queue.queueSession.doctor.specialization,
          roomNumber: queue.queueSession.doctor.roomNumber,
        },
        appointment: queue.appointment
          ? {
              id: queue.appointment.id,
              date: queue.appointment.appointmentDate.toISOString().slice(0, 10),
              startTime: queue.appointment.startTime,
              endTime: queue.appointment.endTime,
              bookingPath: queueLaneOf(queue.appointment),
            }
          : null,
      };
    }),
  );
}
