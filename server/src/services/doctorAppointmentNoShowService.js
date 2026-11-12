import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { operationNow } from "../config/operationContext.js";
import { prisma } from "../config/prisma.js";
import { serializeDoctorAppointment } from "./doctorModuleService.js";
import { patientAccountUserId } from "./patientRecordAccessService.js";

const absentStatuses = ["CONFIRMED", "CHECKED_IN", "IN_QUEUE"];
const unservedStatuses = ["WAITING", "CALLED"];
const appointmentInclude = {
  patient: { include: { user: true } },
  priorityRequest: true,
  queue: { include: { priorityRequest: true, queueSession: true } },
};

export async function markDoctorAppointmentNoShow(userId, appointmentId) {
  const updated = await runSerializableTransaction(prisma, async (database) => {
    const doctor = await database.doctor.findFirst({
      where: {
        userId,
        user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } },
      },
      select: { id: true },
    });
    if (!doctor) throw new AppError("Doctor profile not found.", 404);
    const owned = await database.appointment.findFirst({
      where: { id: appointmentId, doctorId: doctor.id, bookingPath: "APPOINTMENT" },
      select: { id: true },
    });
    if (!owned) throw new AppError("Appointment not found.", 404);

    // Match the queue-first lock order used by expiry and clinic actions.
    await database.$queryRaw`
      SELECT "id" FROM "QueueEntry" WHERE "appointmentId" = ${appointmentId}::uuid FOR UPDATE
    `;
    await database.$queryRaw`
      SELECT "id" FROM "Appointment" WHERE "id" = ${appointmentId}::uuid FOR UPDATE
    `;
    const appointment = await database.appointment.findFirstOrThrow({
      where: { id: appointmentId, doctorId: doctor.id, bookingPath: "APPOINTMENT" },
      include: appointmentInclude,
    });
    const now = operationNow();
    const visitDate = appointment.appointmentDate.toISOString().slice(0, 10);
    if (visitDate !== getBusinessDateText(now) || getBusinessTimeText(now) < appointment.startTime) {
      throw new AppError(
        "A patient can only be marked as no show on the appointment date once the booked time starts.",
        409,
      );
    }
    if (appointment.status === "NO_SHOW") return appointment;
    const queue = appointment.queue;
    if (
      !absentStatuses.includes(appointment.status) ||
      (queue && (!unservedStatuses.includes(queue.status) || queue.queueSession.doctorId !== doctor.id))
    ) {
      throw new AppError("Only an appointment awaiting consultation can be marked as no show.", 409);
    }

    const saved = await database.appointment.updateMany({
      where: {
        id: appointment.id,
        doctorId: doctor.id,
        status: appointment.status,
        queue: { is: queue ? { id: queue.id, status: queue.status } : null },
      },
      data: { status: "NO_SHOW" },
    });
    if (saved.count !== 1) throw new AppError("This appointment changed. Refresh the appointment list.", 409);
    if (queue) {
      const skipped = await database.queue.updateMany({
        where: { id: queue.id, status: queue.status },
        data: { status: "SKIPPED", skippedAt: now },
      });
      if (skipped.count !== 1) throw new AppError("This appointment changed. Refresh the appointment list.", 409);
      await database.queueSession.updateMany({
        where: {
          id: queue.queueSessionId,
          currentlyServingNumber: queue.queueNumber,
          queues: { none: { status: "SERVING" } },
        },
        data: { currentlyServingNumber: null },
      });
    }
    const patientUserId = await patientAccountUserId(appointment.patient, database);
    if (patientUserId) {
      await database.notification.create({
        data: {
          userId: patientUserId,
          appointmentId: appointment.id,
          queueEntryId: queue?.id ?? null,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: "Appointment marked as no show",
          message: `Your appointment for ${visitDate} was marked as no show by your doctor.`,
          sentAt: now,
        },
      });
    }
    await database.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "APPOINTMENT_NO_SHOW_RECORDED",
        entityType: "APPOINTMENT",
        entityId: appointment.id,
        oldValues: { status: appointment.status, queueStatus: queue?.status ?? null },
        newValues: { status: "NO_SHOW", doctorId: doctor.id, queueStatus: queue ? "SKIPPED" : null },
      },
    });
    return database.appointment.findUniqueOrThrow({ where: { id: appointment.id }, include: appointmentInclude });
  });
  return serializeDoctorAppointment(updated);
}
