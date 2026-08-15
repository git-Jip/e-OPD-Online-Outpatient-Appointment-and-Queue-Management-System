import fs from "node:fs/promises";
import path from "node:path";
import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { medicalRequestDocumentDirectory } from "../middleware/upload.js";
import { getPatientForUser } from "./patientService.js";

const cancellableStatuses = ["PENDING", "IN_REVIEW"];

function serializeMedicalRequest(request) {
  const document =
    request.documentFileName && request.documentStoragePath
      ? {
          fileName: request.documentFileName,
          mimeType: request.documentMimeType ?? "",
          fileSize: request.documentFileSize
            ? Number(request.documentFileSize)
            : null,
          uploadedAt: request.documentUploadedAt?.toISOString() ?? null,
          uploadedBySecretary: request.documentUploadedBySecretary
            ? {
                id: request.documentUploadedBySecretary.id,
                name: [
                  request.documentUploadedBySecretary.firstName,
                  request.documentUploadedBySecretary.middleName,
                  request.documentUploadedBySecretary.lastName,
                  request.documentUploadedBySecretary.suffix,
                ]
                  .filter(Boolean)
                  .join(" "),
              }
            : null,
        }
      : null;

  return {
    id: request.id,
    requestType: request.requestType,
    status: request.status,
    purpose: request.purpose,
    details: request.details ?? "",
    preferredDate: request.preferredDate?.toISOString().slice(0, 10) ?? "",
    rejectionReason: request.rejectionReason ?? "",
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
    releasedAt: request.releasedAt?.toISOString() ?? null,
    document,
    cancellationReason: request.cancellationReason ?? "",
    cancelledAt: request.cancelledAt?.toISOString() ?? null,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
    patient: request.patient
      ? {
          id: request.patient.id,
          name: [
            request.patient.firstName,
            request.patient.middleName,
            request.patient.lastName,
            request.patient.suffix,
          ]
            .filter(Boolean)
            .join(" "),
          contactNumber: request.patient.contactNumber,
          email: request.patient.user?.email ?? "",
        }
      : null,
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
    reviewedBySecretary: request.reviewedBySecretary
      ? {
          id: request.reviewedBySecretary.id,
          name: [
            request.reviewedBySecretary.firstName,
            request.reviewedBySecretary.middleName,
            request.reviewedBySecretary.lastName,
            request.reviewedBySecretary.suffix,
          ]
            .filter(Boolean)
            .join(" "),
        }
      : null,
    releasedBySecretary: request.releasedBySecretary
      ? {
          id: request.releasedBySecretary.id,
          name: [
            request.releasedBySecretary.firstName,
            request.releasedBySecretary.middleName,
            request.releasedBySecretary.lastName,
            request.releasedBySecretary.suffix,
          ]
            .filter(Boolean)
            .join(" "),
        }
      : null,
  };
}

const medicalRequestInclude = {
  patient: {
    include: {
      user: true,
    },
  },
  appointment: {
    include: {
      doctor: true,
    },
  },
  reviewedBySecretary: true,
  releasedBySecretary: true,
  documentUploadedBySecretary: true,
};

const allowedSecretaryTransitions = {
  PENDING: ["IN_REVIEW", "REJECTED"],
  IN_REVIEW: ["READY_FOR_RELEASE", "REJECTED"],
  READY_FOR_RELEASE: ["RELEASED"],
};

function medicalRequestNotification(status, request) {
  const requestLabel = request.requestType.toLowerCase().replaceAll("_", " ");
  const messages = {
    IN_REVIEW: {
      title: "Medical request is in review",
      message: `Your ${requestLabel} request is now being reviewed by the doctor's secretary.`,
    },
    READY_FOR_RELEASE: {
      title: "Medical request ready for release",
      message: `Your ${requestLabel} request is ready for release.`,
    },
    RELEASED: {
      title: "Medical request released",
      message: `Your ${requestLabel} request has been released.`,
    },
    REJECTED: {
      title: "Medical request rejected",
      message: `Your ${requestLabel} request was rejected. Reason: ${request.rejectionReason}`,
    },
  };

  return messages[status];
}

async function getActiveSecretaryForUser(userId) {
  const secretary = await prisma.doctorSecretary.findUnique({
    where: { userId },
    include: { assignedDoctor: true },
  });

  if (!secretary?.isActive || !secretary.assignedDoctor) {
    throw new AppError("Doctor secretary profile not found.", 404);
  }

  return secretary;
}

function safeOriginalFileName(fileName) {
  return path
    .basename(fileName)
    .replace(/[^\w .()-]/g, "")
    .trim()
    .slice(0, 255);
}

async function removeStoredDocument(storagePath) {
  if (!storagePath) {
    return;
  }

  const resolvedPath = path.resolve(storagePath);

  if (!resolvedPath.startsWith(`${medicalRequestDocumentDirectory}${path.sep}`)) {
    return;
  }

  await fs.unlink(resolvedPath).catch(() => {});
}

function resolveStoredDocument(storagePath) {
  const resolvedPath = path.resolve(storagePath ?? "");

  if (!resolvedPath.startsWith(`${medicalRequestDocumentDirectory}${path.sep}`)) {
    throw new AppError("The medical request document path is invalid.", 404);
  }

  return resolvedPath;
}

export async function listPatientMedicalRequests(userId) {
  const patient = await getPatientForUser(userId);
  const requests = await prisma.medicalRequest.findMany({
    where: { patientId: patient.id },
    include: medicalRequestInclude,
    orderBy: { createdAt: "desc" },
  });

  return requests.map(serializeMedicalRequest);
}

export async function listSecretaryMedicalRequests(userId, query = {}) {
  const secretary = await getActiveSecretaryForUser(userId);
  const requests = await prisma.medicalRequest.findMany({
    where: {
      status: query.status,
      appointment: {
        doctorId: secretary.assignedDoctorId,
      },
    },
    include: medicalRequestInclude,
    orderBy: [{ createdAt: "desc" }],
  });

  const summary = requests.reduce(
    (counts, request) => {
      counts.total += 1;
      counts[request.status] = (counts[request.status] ?? 0) + 1;
      return counts;
    },
    { total: 0 },
  );

  return {
    requests: requests.map(serializeMedicalRequest),
    summary,
  };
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

export async function reviewSecretaryMedicalRequest(
  userId,
  requestId,
  input,
) {
  const secretary = await getActiveSecretaryForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      appointment: {
        doctorId: secretary.assignedDoctorId,
      },
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    throw new AppError("Medical request not found.", 404);
  }

  const allowedNextStatuses = allowedSecretaryTransitions[existing.status] ?? [];

  if (!allowedNextStatuses.includes(input.status)) {
    throw new AppError(
      `Medical request cannot change from ${existing.status.toLowerCase().replaceAll("_", " ")} to ${input.status.toLowerCase().replaceAll("_", " ")}.`,
      409,
    );
  }

  const now = new Date();
  const data = {
    status: input.status,
  };

  if (
    input.status === "READY_FOR_RELEASE" &&
    !existing.documentStoragePath
  ) {
    throw new AppError(
      "Upload the prepared document before marking this request ready.",
      409,
    );
  }

  if (["IN_REVIEW", "READY_FOR_RELEASE", "REJECTED"].includes(input.status)) {
    data.reviewedBySecretaryId = secretary.id;
    data.reviewedAt = existing.reviewedAt ?? now;
  }

  if (input.status === "READY_FOR_RELEASE") {
    data.rejectionReason = null;
  }

  if (input.status === "RELEASED") {
    data.releasedBySecretaryId = secretary.id;
    data.releasedAt = now;
  }

  if (input.status === "REJECTED") {
    data.rejectionReason = input.rejectionReason.trim();
  }

  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.medicalRequest.update({
      where: { id: existing.id },
      data,
      include: medicalRequestInclude,
    });
    const notification = medicalRequestNotification(input.status, request);

    if (notification) {
      await transaction.notification.create({
        data: {
          userId: request.patient.userId,
          appointmentId: request.appointmentId,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: notification.title,
          message: notification.message,
          sentAt: now,
        },
      });
    }

    return request;
  });

  return serializeMedicalRequest(updated);
}

export async function saveSecretaryMedicalRequestDocument(
  userId,
  requestId,
  file,
) {
  if (!file) {
    throw new AppError("Upload a medical request document.", 400);
  }

  const secretary = await getActiveSecretaryForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      appointment: {
        doctorId: secretary.assignedDoctorId,
      },
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    await removeStoredDocument(file.path);
    throw new AppError("Medical request not found.", 404);
  }

  if (existing.status === "PENDING") {
    await removeStoredDocument(file.path);
    throw new AppError(
      "Start review before uploading the prepared document.",
      409,
    );
  }

  if (["RELEASED", "REJECTED", "CANCELLED"].includes(existing.status)) {
    await removeStoredDocument(file.path);
    throw new AppError(
      "Only in-review or ready medical requests can receive a document.",
      409,
    );
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.medicalRequest.update({
      where: { id: existing.id },
      data: {
        status: "READY_FOR_RELEASE",
        reviewedBySecretaryId: secretary.id,
        reviewedAt: existing.reviewedAt ?? now,
        documentFileName: safeOriginalFileName(file.originalname) || file.filename,
        documentMimeType: file.mimetype,
        documentFileSize: BigInt(file.size),
        documentStoragePath: file.path,
        documentUploadedAt: now,
        documentUploadedBySecretaryId: secretary.id,
        rejectionReason: null,
      },
      include: medicalRequestInclude,
    });

    await transaction.notification.create({
      data: {
        userId: request.patient.userId,
        appointmentId: request.appointmentId,
        type: "GENERAL",
        channel: "IN_APP",
        status: "SENT",
        title: "Medical request document uploaded",
        message: `Your ${request.requestType.toLowerCase().replaceAll("_", " ")} document is ready for download.`,
        sentAt: now,
      },
    });

    return request;
  });

  await removeStoredDocument(existing.documentStoragePath);

  return serializeMedicalRequest(updated);
}

export async function removeSecretaryMedicalRequestDocument(userId, requestId) {
  const secretary = await getActiveSecretaryForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      appointment: {
        doctorId: secretary.assignedDoctorId,
      },
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    throw new AppError("Medical request not found.", 404);
  }

  if (!existing.documentStoragePath) {
    throw new AppError("No uploaded document found for this request.", 404);
  }

  if (["RELEASED", "REJECTED", "CANCELLED"].includes(existing.status)) {
    throw new AppError(
      "Released, rejected, or cancelled request documents cannot be removed.",
      409,
    );
  }

  const now = new Date();
  const nextStatus =
    existing.status === "READY_FOR_RELEASE" ? "IN_REVIEW" : existing.status;
  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.medicalRequest.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        documentFileName: null,
        documentMimeType: null,
        documentFileSize: null,
        documentStoragePath: null,
        documentUploadedAt: null,
        documentUploadedBySecretaryId: null,
      },
      include: medicalRequestInclude,
    });

    if (existing.status === "READY_FOR_RELEASE") {
      await transaction.notification.create({
        data: {
          userId: request.patient.userId,
          appointmentId: request.appointmentId,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: "Medical request document is being updated",
          message:
            "Your medical request document is being updated by the doctor's secretary.",
          sentAt: now,
        },
      });
    }

    return request;
  });

  await removeStoredDocument(existing.documentStoragePath);

  return serializeMedicalRequest(updated);
}

export async function getPatientMedicalRequestDocument(userId, requestId) {
  const patient = await getPatientForUser(userId);
  const request = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: patient.id,
      status: {
        in: ["READY_FOR_RELEASE", "RELEASED"],
      },
    },
    select: {
      documentFileName: true,
      documentMimeType: true,
      documentStoragePath: true,
    },
  });

  if (!request?.documentStoragePath || !request.documentFileName) {
    throw new AppError("Medical request document is not available.", 404);
  }

  const storagePath = resolveStoredDocument(request.documentStoragePath);

  try {
    await fs.access(storagePath);
  } catch {
    throw new AppError("The medical request document file is no longer available.", 404);
  }

  return {
    fileName: request.documentFileName,
    mimeType: request.documentMimeType ?? "application/octet-stream",
    storagePath,
  };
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
