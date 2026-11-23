import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { doctorAppointmentDiagnosisSchema } from "../common/validators/doctorModuleSchemas.js";
import { operationContext, operationNow } from "../config/operationContext.js";
import { offlineDoctorCompletionTarget } from "../../../shared/queueOrder.js";
import { priorityRotationForCall } from "./queueOrderService.js";
import { recordDoctorAppointmentDiagnosis } from "./doctorModuleService.js";

export async function completeSavedDoctorConsultation(userId, appointmentId, rawInput) {
  const context = operationContext.getStore();
  // Only the grant-checked replay boundary can invoke this exception. There is
  // deliberately no ordinary online route and no caller-supplied bypass flag.
  if (!context?.pwaReplay || !context.transaction) throw new AppError("This action requires authorized offline work.", 403);
  const input = doctorAppointmentDiagnosisSchema.parse({ ...rawInput, finishConsultation: true });
  const transaction = context.transaction;
  const doctor = await transaction.doctor.findUnique({ where: { userId }, select: { id: true } });
  const appointment = doctor && await transaction.appointment.findFirst({
    where: { id: appointmentId, doctorId: doctor.id }, include: { queue: true },
  });
  const now = operationNow();
  const capturedDate = getBusinessDateText(now);
  if (!appointment?.queue || appointment.appointmentDate.toISOString().slice(0, 10) !== capturedDate) {
    throw new AppError("Only an arrived patient in your saved clinic queue can be completed on its visit date.", 409);
  }
  // Keep the established queue-first lock order used by consultation finishes.
  await transaction.$queryRaw`SELECT "id" FROM "QueueEntry" WHERE "id" = ${appointment.queue.id}::uuid FOR UPDATE`;
  await transaction.$queryRaw`SELECT "id" FROM "QueueSession" WHERE "id" = ${appointment.queue.queueSessionId}::uuid FOR UPDATE`;
  const session = await transaction.queueSession.findFirst({
    where: { id: appointment.queue.queueSessionId, doctorId: doctor.id, queueDate: appointment.appointmentDate },
    include: { queues: { include: { appointment: true, priorityRequest: true } } },
  });
  const target = session && offlineDoctorCompletionTarget(session.queues, session);
  if (target?.appointmentId !== appointmentId) {
    throw new AppError("The clinic queue changed. Review the saved consultation before completing it.", 409);
  }
  if (target.status !== "SERVING") {
    const started = await transaction.queue.updateMany({
      where: { id: target.id, status: target.status, appointmentId },
      data: { status: "SERVING", ...(target.status === "WAITING" ? { calledAt: now } : {}), serviceStartedAt: now },
    });
    const admitted = await transaction.appointment.updateMany({
      where: { id: appointmentId, doctorId: doctor.id, status: target.appointment.status },
      data: { status: "IN_CONSULTATION" },
    });
    if (started.count !== 1 || admitted.count !== 1) throw new AppError("This consultation changed. Keep the saved work for review.", 409);
    await transaction.queueSession.update({ where: { id: session.id }, data: {
      currentlyServingNumber: target.queueNumber,
      ...(target.status === "WAITING" ? await priorityRotationForCall(transaction, target) : {}),
    } });
    await transaction.auditTrail.create({ data: {
      actorUserId: userId, action: "QUEUE_STATUS_CHANGED", entityType: "QUEUE", entityId: target.id,
      newValues: { from: target.status, to: "SERVING", doctorId: doctor.id, appointmentId, offlineCompletion: true },
    } });
  }
  // Billing, history, completion notices and diagnosis auditing retain the same
  // transaction. No retrospective call/serve notification is sent to patients.
  return recordDoctorAppointmentDiagnosis(userId, appointmentId, input);
}
