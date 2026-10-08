import { AppError } from "../common/utils/AppError.js";
import {
  automaticHandoffDeadline,
  verifyRegistrationHandoff,
} from "../security/patientRegistrationHandoff.js";

function unavailable() {
  return new AppError("This registration handoff is unavailable. Ask OPD staff for help.", 409);
}

export async function resolveRegistrationScope(transaction, context, input, secretHex, now) {
  const proof = verifyRegistrationHandoff(input.registrationProof, secretHex);
  if (proof.patientId !== input.targetPatientId || proof.staffUserId !== context.actorUserId) {
    throw unavailable();
  }
  const appointment = await transaction.appointment.findUnique({
    where: { id: proof.appointmentId },
    select: { id: true, patientId: true, bookedById: true, source: true, createdAt: true },
  });
  if (!appointment || appointment.patientId !== proof.patientId ||
      appointment.bookedById !== proof.staffUserId || appointment.source !== "WALK_IN" ||
      appointment.createdAt.getTime() !== proof.createdAt.getTime()) {
    throw unavailable();
  }
  const automaticUntil = automaticHandoffDeadline(appointment.createdAt);
  if (now >= automaticUntil) throw unavailable();
  if (await transaction.appointment.count({ where: { patientId: proof.patientId } }) !== 1) {
    throw unavailable();
  }
  if (await transaction.patientRecordClaim.findFirst({
    where: { targetPatientId: proof.patientId, status: "PENDING" },
    select: { id: true },
  })) {
    throw new AppError("A competing record request needs OPD staff resolution.", 409);
  }
  return { registrationAppointmentId: appointment.id, automaticUntil };
}
