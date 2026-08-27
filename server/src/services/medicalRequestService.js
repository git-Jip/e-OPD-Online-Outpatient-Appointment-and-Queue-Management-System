import path from "node:path";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";
import {
  deleteMedicalRequestDocument,
  getMedicalRequestDocument,
  storeMedicalRequestDocument,
} from "./documentStorageService.js";
import { getPatientForUser } from "./patientService.js";

const cancellableStatuses = ["PENDING", "IN_REVIEW"];

const medicalRequestPriceRuleCodes = {
  MEDICAL_CERTIFICATE: "REQUEST_MEDICAL_CERTIFICATE",
  MEDICAL_ABSTRACT: "REQUEST_MEDICAL_ABSTRACT",
  PRESCRIPTION_COPY: "REQUEST_PRESCRIPTION_COPY",
  LABORATORY_REQUEST: "REQUEST_LABORATORY_REQUEST",
  OTHER: "REQUEST_OTHER",
};

function serializeMedicalRequestPriceRule(rule, requestType) {
  if (!rule) {
    return null;
  }

  return {
    id: rule.id,
    code: rule.code,
    requestType,
    name: rule.name,
    amount: Number(rule.amount),
  };
}

function serializeMedicalRequestPayment(payment) {
  if (!payment) {
    return null;
  }

  return {
    id: payment.id,
    amountDue: Number(payment.amountDue),
    amountPaid: Number(payment.amountPaid),
    status: payment.status,
    paidAt: payment.paidAt?.toISOString() ?? null,
    verifiedAt: payment.verifiedAt?.toISOString() ?? null,
    rejectionReason: payment.rejectionReason ?? "",
  };
}

async function getActiveMedicalRequestPriceRuleMap() {
  const codeEntries = Object.entries(medicalRequestPriceRuleCodes);
  const requestTypeByCode = Object.fromEntries(
    codeEntries.map(([requestType, code]) => [code, requestType]),
  );
  const rules = await prisma.servicePriceRule.findMany({
    where: {
      isActive: true,
      code: { in: codeEntries.map(([, code]) => code) },
    },
    orderBy: [{ code: "asc" }],
  });

  return new Map(
    rules.map((rule) => [
      requestTypeByCode[rule.code],
      serializeMedicalRequestPriceRule(rule, requestTypeByCode[rule.code]),
    ]),
  );
}

function serializeMedicalRequest(request, priceRulesByRequestType = new Map()) {
  const priceRule =
    priceRulesByRequestType instanceof Map
      ? priceRulesByRequestType.get(request.requestType)
      : null;
  const document =
    request.documentFileName && request.documentStoragePath
      ? {
          fileName: request.documentFileName,
          mimeType: request.documentMimeType ?? "",
          fileSize: request.documentFileSize
            ? Number(request.documentFileSize)
            : null,
          uploadedAt: request.documentUploadedAt?.toISOString() ?? null,
          uploadedByDoctor: request.documentUploadedByDoctor
            ? {
                id: request.documentUploadedByDoctor.id,
                name: [
                  request.documentUploadedByDoctor.firstName,
                  request.documentUploadedByDoctor.middleName,
                  request.documentUploadedByDoctor.lastName,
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
    priceRule: priceRule ?? null,
    purpose: request.purpose,
    details: request.details ?? "",
    preferredDate: request.preferredDate?.toISOString().slice(0, 10) ?? "",
    rejectionReason: request.rejectionReason ?? "",
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
    approvedAt: request.approvedAt?.toISOString() ?? null,
    releasedAt: request.releasedAt?.toISOString() ?? null,
    payment: serializeMedicalRequestPayment(request.paymentRecord),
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
          endTime: request.appointment.endTime,
          bookingPath: request.appointment.bookingPath,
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
    releasedByDoctor: request.releasedByDoctor
      ? {
          id: request.releasedByDoctor.id,
          name: [
            request.releasedByDoctor.firstName,
            request.releasedByDoctor.middleName,
            request.releasedByDoctor.lastName,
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
  releasedByDoctor: true,
  documentUploadedByDoctor: true,
  paymentRecord: {
    include: {
      servicePriceRule: true,
    },
  },
};

const allowedSecretaryTransitions = {
  PENDING: ["IN_REVIEW", "REJECTED"],
};

function medicalRequestNotification(status, request) {
  const requestLabel = request.requestType.toLowerCase().replaceAll("_", " ");
  const messages = {
    IN_REVIEW: {
      title: "Medical request approved",
      message: `Your ${requestLabel} request was approved by the doctor's secretary and was sent to the doctor for preparation.`,
    },
    READY_FOR_RELEASE: {
      title: "Medical request ready for payment",
      message: `Your ${requestLabel} is prepared. Payment must be verified before the document can be released.`,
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

async function getActiveDoctorForUser(userId) {
  const doctor = await prisma.doctor.findUnique({ where: { userId } });

  if (!doctor) {
    throw new AppError("Doctor profile not found.", 404);
  }

  return doctor;
}

function safeOriginalFileName(fileName) {
  return path
    .basename(fileName)
    .replace(/[^\w .()-]/g, "")
    .trim()
    .slice(0, 255);
}

export async function listPatientMedicalRequests(userId) {
  const patient = await getPatientForUser(userId);
  const [requests, priceRulesByRequestType] = await Promise.all([
    prisma.medicalRequest.findMany({
      where: { patientId: patient.id },
      include: medicalRequestInclude,
      orderBy: { createdAt: "desc" },
    }),
    getActiveMedicalRequestPriceRuleMap(),
  ]);

  return requests.map((request) =>
    serializeMedicalRequest(request, priceRulesByRequestType),
  );
}

export async function listMedicalRequestPriceRules() {
  const priceRulesByRequestType = await getActiveMedicalRequestPriceRuleMap();
  return Object.keys(medicalRequestPriceRuleCodes).map((requestType) => ({
    requestType,
    priceRule: priceRulesByRequestType.get(requestType) ?? null,
  }));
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
    requests: requests.map((request) => serializeMedicalRequest(request)),
    summary,
  };
}

export async function listDoctorMedicalRequests(userId, query = {}) {
  const doctor = await getActiveDoctorForUser(userId);
  const requests = await prisma.medicalRequest.findMany({
    where: {
      status: query.status,
      appointment: { doctorId: doctor.id },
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
    requests: requests.map((request) => serializeMedicalRequest(request)),
    summary,
  };
}

export async function createPatientMedicalRequest(userId, input) {
  const patient = await getPatientForUser(userId);
  const appointmentId = input.appointmentId || null;

  if (input.preferredDate && input.preferredDate < getBusinessDateText()) {
    throw new AppError("Preferred release date cannot be in the past.", 400);
  }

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

  const priceRulesByRequestType = await getActiveMedicalRequestPriceRuleMap();
  return serializeMedicalRequest(request, priceRulesByRequestType);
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

  data.reviewedBySecretaryId = secretary.id;
  data.reviewedAt = now;
  data.approvedAt = input.status === "IN_REVIEW" ? now : null;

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
          medicalRequestId: request.id,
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

export async function saveDoctorMedicalRequestDocument(
  userId,
  requestId,
  file,
) {
  if (!file) {
    throw new AppError("Upload a medical request document.", 400);
  }

  const doctor = await getActiveDoctorForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      appointment: {
        doctorId: doctor.id,
      },
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    await deleteMedicalRequestDocument(file.path);
    throw new AppError("Medical request not found.", 404);
  }

  if (existing.status === "PENDING") {
    await deleteMedicalRequestDocument(file.path);
    throw new AppError(
      "The doctor's secretary must approve this request before document preparation.",
      409,
    );
  }

  if (["RELEASED", "REJECTED", "CANCELLED"].includes(existing.status)) {
    await deleteMedicalRequestDocument(file.path);
    throw new AppError(
      "Only in-review or ready medical requests can receive a document.",
      409,
    );
  }

  const priceRulesByRequestType = await getActiveMedicalRequestPriceRuleMap();
  const priceRule = priceRulesByRequestType.get(existing.requestType);
  if (!priceRule) {
    await deleteMedicalRequestDocument(file.path);
    throw new AppError(
      "An active price must be configured before this request can be prepared.",
      409,
    );
  }

  const now = new Date();
  const storedDocument = await storeMedicalRequestDocument(existing.id, file);

  try {
    const updated = await prisma.$transaction(async (transaction) => {
      await transaction.medicalRequest.update({
        where: { id: existing.id },
        data: {
          status: "READY_FOR_RELEASE",
          documentFileName:
            safeOriginalFileName(file.originalname) || file.filename,
          documentMimeType: file.mimetype,
          documentFileSize: BigInt(file.size),
          documentStoragePath: storedDocument.storagePath,
          documentUploadedAt: now,
          documentUploadedByDoctorId: doctor.id,
          rejectionReason: null,
        },
      });

      await transaction.paymentRecord.upsert({
        where: { medicalRequestId: existing.id },
        create: {
          medicalRequestId: existing.id,
          servicePriceRuleId: priceRule.id,
          subtotal: priceRule.amount,
          totalDiscount: 0,
          amountDue: priceRule.amount,
          amountPaid: 0,
          method: "ONLINE",
          status: "UNPAID",
          recordedById: userId,
        },
        update: {},
      });

      const request = await transaction.medicalRequest.findUniqueOrThrow({
        where: { id: existing.id },
        include: medicalRequestInclude,
      });

      await transaction.notification.create({
        data: {
          userId: request.patient.userId,
          appointmentId: request.appointmentId,
          medicalRequestId: request.id,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: "Medical request ready for payment",
          message: `Your ${request.requestType.toLowerCase().replaceAll("_", " ")} is prepared. Pay PHP ${Number(priceRule.amount).toFixed(2)} and wait for OPD staff verification before release.`,
          sentAt: now,
        },
      });

      return request;
    });

    await deleteMedicalRequestDocument(existing.documentStoragePath);

    return serializeMedicalRequest(updated);
  } catch (error) {
    await deleteMedicalRequestDocument(storedDocument.storagePath);
    throw error;
  }
}

export async function removeDoctorMedicalRequestDocument(userId, requestId) {
  const doctor = await getActiveDoctorForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      appointment: {
        doctorId: doctor.id,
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

  if (
    existing.paymentRecord &&
    !["UNPAID", "REJECTED"].includes(existing.paymentRecord.status)
  ) {
    throw new AppError(
      "A document cannot be removed while its payment is under review or already verified.",
      409,
    );
  }

  const now = new Date();
  const nextStatus =
    existing.status === "READY_FOR_RELEASE" ? "IN_REVIEW" : existing.status;
  const updated = await prisma.$transaction(async (transaction) => {
    await transaction.medicalRequest.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        documentFileName: null,
        documentMimeType: null,
        documentFileSize: null,
        documentStoragePath: null,
        documentUploadedAt: null,
        documentUploadedByDoctorId: null,
      },
    });

    if (existing.paymentRecord) {
      await transaction.paymentRecord.delete({
        where: { id: existing.paymentRecord.id },
      });
    }

    const request = await transaction.medicalRequest.findUniqueOrThrow({
      where: { id: existing.id },
      include: medicalRequestInclude,
    });

    if (existing.status === "READY_FOR_RELEASE") {
      await transaction.notification.create({
        data: {
          userId: request.patient.userId,
          appointmentId: request.appointmentId,
          medicalRequestId: request.id,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: "Medical request document is being updated",
          message:
            "Your medical request document is being updated by your doctor.",
          sentAt: now,
        },
      });
    }

    return request;
  });

  await deleteMedicalRequestDocument(existing.documentStoragePath);

  return serializeMedicalRequest(updated);
}

export async function releaseDoctorMedicalRequest(userId, requestId) {
  const doctor = await getActiveDoctorForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      appointment: { doctorId: doctor.id },
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    throw new AppError("Medical request not found.", 404);
  }

  if (existing.status !== "READY_FOR_RELEASE" || !existing.documentStoragePath) {
    throw new AppError(
      "Only prepared medical requests can be released.",
      409,
    );
  }

  if (existing.paymentRecord?.status !== "VERIFIED") {
    throw new AppError(
      "The medical request payment must be verified before release.",
      409,
    );
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.medicalRequest.update({
      where: { id: existing.id },
      data: {
        status: "RELEASED",
        releasedByDoctorId: doctor.id,
        releasedAt: now,
      },
      include: medicalRequestInclude,
    });
    const notification = medicalRequestNotification("RELEASED", request);

    await transaction.notification.create({
      data: {
        userId: request.patient.userId,
        appointmentId: request.appointmentId,
        medicalRequestId: request.id,
        type: "GENERAL",
        channel: "IN_APP",
        status: "SENT",
        title: notification.title,
        message: notification.message,
        sentAt: now,
      },
    });

    return request;
  });

  return serializeMedicalRequest(updated);
}

export async function getPatientMedicalRequestDocument(userId, requestId) {
  const patient = await getPatientForUser(userId);
  const request = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: patient.id,
      status: {
        in: ["RELEASED"],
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

  const document = await getMedicalRequestDocument(request.documentStoragePath);

  return {
    body: document.body,
    fileName: request.documentFileName,
    mimeType: request.documentMimeType ?? "application/octet-stream",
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
