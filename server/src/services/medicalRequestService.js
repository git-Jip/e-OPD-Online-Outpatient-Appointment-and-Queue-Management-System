import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { getPatientForUser } from "./patientService.js";

const cancellableStatuses = ["PENDING", "IN_REVIEW"];

function serializeMedicalRequest(request) {
  return {
    id: request.id,
    requestType: request.requestType,
    status: request.status,
    purpose: request.purpose,
    details: request.details ?? "",
    preferredDate: request.preferredDate?.toISOString().slice(0, 10) ?? "",
    cancellationReason: request.cancellationReason ?? "",
    cancelledAt: request.cancelledAt?.toISOString() ?? null,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
    appointment: request.appointment
      ? {
          id: request.appointment.id,
          appointmentDate: request.appointment.appointmentDate
            .toISOString()
            .slice(0, 10),
          startTime: request.appointment.startTime,
          status: request.appointment.status,
          doctor: {
            name: `Dr. ${request.appointment.doctor.firstName} ${request.appointment.doctor.lastName}`,
            specialization: request.appointment.doctor.specialization,
          },
        }
      : null,
  };
}

const medicalRequestInclude = {
  appointment: {
    include: {
      doctor: true,
    },
  },
};

export async function listPatientMedicalRequests(userId) {
  const patient = await getPatientForUser(userId);
  const requests = await prisma.medicalRequest.findMany({
    where: { patientId: patient.id },
    include: medicalRequestInclude,
    orderBy: { createdAt: "desc" },
  });

  return requests.map(serializeMedicalRequest);
}

export async function createPatientMedicalRequest(userId, input) {
  const patient = await getPatientForUser(userId);
  const appointmentId = input.appointmentId || null;

  if (appointmentId) {
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        patientId: patient.id,
      },
      select: { id: true },
    });

    if (!appointment) {
      throw new AppError("Appointment not found for this patient.", 404);
    }
  }

  const request = await prisma.medicalRequest.create({
    data: {
      patientId: patient.id,
      appointmentId,
      requestType: input.requestType,
      purpose: input.purpose,
      details: input.details || null,
      preferredDate: input.preferredDate ? new Date(input.preferredDate) : null,
    },
    include: medicalRequestInclude,
  });

  return serializeMedicalRequest(request);
}

export async function cancelPatientMedicalRequest(userId, requestId, reason) {
  const patient = await getPatientForUser(userId);
  const request = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: patient.id,
    },
    include: medicalRequestInclude,
  });

  if (!request) {
    throw new AppError("Medical request not found.", 404);
  }

  if (!cancellableStatuses.includes(request.status)) {
    throw new AppError(
      "Only pending or in-review medical requests can be cancelled.",
      409,
    );
  }

  const updated = await prisma.medicalRequest.update({
    where: { id: request.id },
    data: {
      status: "CANCELLED",
      cancellationReason: reason || null,
      cancelledAt: new Date(),
    },
    include: medicalRequestInclude,
  });

  return serializeMedicalRequest(updated);
}
