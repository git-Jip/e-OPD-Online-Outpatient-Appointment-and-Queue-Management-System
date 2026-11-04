import { operationNow } from "../config/operationContext.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { checkInAppointmentToQueue } from "./appointmentCheckInService.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";
import { patientQueueStatusNotice } from "./queueService.js";
import { patientAccountUserId } from "./patientRecordAccessService.js";

// The caller supplies a serializable transaction: admission and calling must
// either both succeed or leave the booking untouched.
export async function callBookedAppointment(transaction, userId, appointment, doctor, now = operationNow()) {
  if (appointment.bookingPath !== "APPOINTMENT") {
    throw new AppError("Use the clinic queue to call a by-schedule patient.", 409);
  }
  if (appointment.appointmentDate.toISOString().slice(0, 10) !== getBusinessDateText(now)) {
    throw new AppError("Patients can only be called on their appointment date.", 409);
  }
  if ((appointment.queue?.status === "CALLED" && appointment.status === "IN_QUEUE") ||
    (appointment.queue?.status === "SERVING" && appointment.status === "IN_CONSULTATION")) {
    return; // Repeated clicks must not call or notify a patient twice.
  }
  if (!(appointment.queue
    ? appointment.queue.status === "WAITING" && appointment.status === "IN_QUEUE"
    : ["CONFIRMED", "CHECKED_IN"].includes(appointment.status))) {
    throw new AppError("This appointment can no longer be called.", 409);
  }
  const clinicEndTime = await resolveClinicEndTime({ doctorId: doctor.id, clinicDate: appointment.appointmentDate }, transaction);
  if (clinicEndTime && getBusinessTimeText(now) >= clinicEndTime) {
    throw new AppError("Clinic hours have ended. Refresh the appointment list.", 409);
  }
  const queue = appointment.queue ?? await checkInAppointmentToQueue(
    transaction, userId, appointment, now, { notifyPatient: false, allowFlexibleCall: true },
  );
  const session = await transaction.queueSession.findUniqueOrThrow({ where: { id: queue.queueSessionId } });
  if (session.status !== "OPEN") {
    throw new AppError("The clinic must be open before calling a patient.", 409);
  }
  const activePatient = await transaction.queue.findFirst({
    where: { queueSessionId: queue.queueSessionId, id: { not: queue.id }, status: { in: ["CALLED", "SERVING"] } },
    select: { id: true },
  });
  if (activePatient) {
    throw new AppError("Finish the current patient before calling another patient.", 409);
  }
  const updated = await transaction.queue.updateMany({
    where: { id: queue.id, status: queue.status, queueSession: { is: { status: "OPEN" } } },
    data: { status: "CALLED", calledAt: queue.calledAt ?? now, serviceStartedAt: null },
  });
  if (!updated.count) {
    throw new AppError("This appointment changed. Refresh the appointment list.", 409);
  }
  const calledAppointment = await transaction.appointment.updateMany({
    where: { id: appointment.id, doctorId: doctor.id, status: "IN_QUEUE", queue: { is: { id: queue.id, status: "CALLED" } } },
    data: { status: "IN_QUEUE" },
  });
  if (!calledAppointment.count) {
    throw new AppError("This appointment changed. Refresh the appointment list.", 409);
  }
  await transaction.queueSession.update({ where: { id: session.id }, data: { currentlyServingNumber: queue.queueNumber } });
  await transaction.notification.create({ data: {
    userId: await patientAccountUserId(appointment.patient, transaction), appointmentId: appointment.id, queueEntryId: queue.id,
    type: "QUEUE_UPDATE", channel: "IN_APP", status: "SENT",
    ...patientQueueStatusNotice({ ...queue, appointment }, "CALLED", doctor.roomNumber), sentAt: now,
  } });
  await transaction.auditTrail.create({ data: {
    actorUserId: userId, action: "QUEUE_STATUS_CHANGED", entityType: "QUEUE", entityId: queue.id,
    newValues: { appointmentId: appointment.id, from: queue.status, to: "CALLED", doctorId: doctor.id },
  } });
}
