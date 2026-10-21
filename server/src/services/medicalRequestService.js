import { protectClinicService } from "../clinic-outage/writerContext.js";
import path from "node:path";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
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
const medicalRequestTypeByCode = Object.fromEntries(
  Object.entries(medicalRequestPriceRuleCodes).map(([requestType, code]) => [code, requestType]),
);

function parseDocumentDate(value, fieldLabel) {
  const dateText = typeof value === "string" ? value.trim() : "";

  if (!dateText || !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    throw new AppError(`Use a valid ${fieldLabel.toLowerCase()}.`, 400);
  }

  const date = new Date(`${dateText}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== dateText
  ) {
    throw new AppError(`Use a valid ${fieldLabel.toLowerCase()}.`, 400);
  }

  return { date, dateText };
}

function parseMedicalCertificateDates(requestType, metadata = {}) {
  const issueDateText =
    typeof metadata.issueDate === "string" ? metadata.issueDate.trim() : "";
  const validUntilText =
    typeof metadata.validUntil === "string"
      ? metadata.validUntil.trim()
      : "";

  if (requestType !== "MEDICAL_CERTIFICATE") {
    if (issueDateText || validUntilText) {
      throw new AppError(
        "Issue and validity dates can only be set for medical certificates.",
        400,
      );
    }

    return { documentIssuedDate: null, documentValidUntil: null };
  }

  const today = getBusinessDateText();
  const issued = parseDocumentDate(issueDateText || today, "Issue date");

  if (issued.dateText > today) {
    throw new AppError("The issue date cannot be in the future.", 400);
  }

  let validUntil = null;
  if (validUntilText) {
    validUntil = parseDocumentDate(validUntilText, "Valid until date");
    if (validUntil.dateText < issued.dateText) {
      throw new AppError(
        "The valid until date cannot be earlier than the issue date.",
        400,
      );
    }
    if (validUntil.dateText < today) {
      throw new AppError("The valid until date cannot be in the past.", 400);
    }
  }

  return {
    documentIssuedDate: issued.date,
    documentValidUntil: validUntil?.date ?? null,
  };
}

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
  const isPosted = payment.isPosted;

  return {
    id: payment.id,
    isPosted,
    amountDue: isPosted ? Number(payment.amountDue) : 0,
    amountPaid: isPosted ? Number(payment.amountPaid) : 0,
    status: payment.status,
    paidAt: isPosted ? payment.paidAt?.toISOString() ?? null : null,
    onsitePaymentRequestedAt: isPosted
      ? payment.onsitePaymentRequestedAt?.toISOString() ?? null
      : null,
    verifiedAt: isPosted ? payment.verifiedAt?.toISOString() ?? null : null,
    rejectionReason: isPosted ? payment.rejectionReason ?? "" : "",
  };
}

async function getActiveMedicalRequestPriceRuleMap(doctorId = null) {
  const codeEntries = Object.entries(medicalRequestPriceRuleCodes);
  const rules = await (doctorId ? prisma.doctorServicePriceRule : prisma.servicePriceRule).findMany({
    where: {
      ...(doctorId ? { doctorId, category: "MEDICAL_REQUEST" } : {}),
      isActive: true,
      ...(doctorId ? { removedAt: null } : {}),
      code: { in: codeEntries.map(([, code]) => code) },
    },
    orderBy: [{ code: "asc" }],
  });

  return new Map(
    rules.map((rule) => [
      medicalRequestTypeByCode[rule.code],
      serializeMedicalRequestPriceRule(rule, medicalRequestTypeByCode[rule.code]),
    ]),
  );
}

function serializeMedicalRequest(request, priceRulesByRequestType = new Map()) {
  const currentPriceRule =
    priceRulesByRequestType instanceof Map
      ? priceRulesByRequestType.get(request.requestType)
      : null;
  const billedRule = request.paymentRecord?.doctorServicePriceRule ?? request.paymentRecord?.servicePriceRule;
  const billedItem = request.paymentRecord?.lineItems?.find((item) => item.sortOrder === 0);
  const priceRule = billedRule
    ? {
        id: billedRule.id,
        code: billedRule.code,
        requestType: request.requestType,
        name: billedItem?.label ?? billedRule.name,
        amount: Number(billedItem?.amount ?? request.paymentRecord.subtotal),
      }
    : currentPriceRule;
  const document =
    request.documentFileName && request.documentStoragePath
      ? {
          fileName: request.documentFileName,
          mimeType: request.documentMimeType ?? "",
          fileSize: request.documentFileSize
            ? Number(request.documentFileSize)
            : null,
          uploadedAt: request.documentUploadedAt?.toISOString() ?? null,
          issuedDate:
            request.documentIssuedDate?.toISOString().slice(0, 10) ?? null,
          validUntil:
            request.documentValidUntil?.toISOString().slice(0, 10) ?? null,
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
    mailboxReadAt: request.mailboxReadAt?.toISOString() ?? null,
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
      doctorServicePriceRule: true,
      lineItems: { orderBy: { sortOrder: "asc" } },
    },
  },
};

const allowedSecretaryTransitions = {
  PENDING: ["IN_REVIEW", "REJECTED"],
};

function medicalRequestNotification(status, request) {
  const requestLabel = medicalRequestLabel(request);
  const messages = {
    IN_REVIEW: {
      title: "Medical request approved",
      message: `Your ${requestLabel} request was approved by the Secretary and was sent to the doctor for preparation.`,
    },
    READY_FOR_RELEASE: {
      title: "Medical request prepared",
      message: `Your ${requestLabel} is prepared. Wait for the secretary to post the final bill before payment.`,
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

function medicalRequestLabel(request) {
  return request.paymentRecord?.lineItems?.find((item) => item.sortOrder === 0)?.label ??
    request.requestType.toLowerCase().replaceAll("_", " ");
}

async function getActiveSecretaryForUser(userId) {
  const secretary = await prisma.doctorSecretary.findUnique({
    where: { userId },
    include: { assignedDoctor: true },
  });

  if (!secretary?.isActive || !secretary.assignedDoctor) {
    throw new AppError("Secretary profile not found.", 404);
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
  const requests = await prisma.medicalRequest.findMany({
      where: { patientId: patient.id },
      include: medicalRequestInclude,
      orderBy: { createdAt: "desc" },
    });
  const doctorIds = [...new Set(requests.map((request) => request.appointment?.doctorId).filter(Boolean))];
  const priceMaps = new Map(await Promise.all([
    null, ...doctorIds,
  ].map(async (doctorId) => [doctorId, await getActiveMedicalRequestPriceRuleMap(doctorId)])));

  return requests.map((request) =>
    serializeMedicalRequest(request, priceMaps.get(request.appointment?.doctorId ?? null)),
  );
}

export async function markPatientMedicalRequestRead(userId, requestId) {
  const patient = await getPatientForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: patient.id,
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    throw new AppError("Medical request not found.", 404);
  }

  if (
    existing.status !== "RELEASED" ||
    !existing.documentStoragePath ||
    !existing.documentFileName
  ) {
    throw new AppError("Only released documents can be marked as read.", 409);
  }

  if (existing.mailboxReadAt) {
    return serializeMedicalRequest(existing);
  }

  const updated = await prisma.medicalRequest.update({
    where: { id: existing.id },
    data: { mailboxReadAt: new Date() },
    include: medicalRequestInclude,
  });

  return serializeMedicalRequest(updated);
}

export async function listMedicalRequestPriceRules(userId, appointmentId = null) {
  let doctorId = null;
  if (appointmentId) {
    const patient = await getPatientForUser(userId);
    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, patientId: patient.id },
      select: { doctorId: true },
    });
    if (!appointment) throw new AppError("Appointment not found for this patient.", 404);
    doctorId = appointment.doctorId;
  }
  if (doctorId) {
    const rules = await prisma.doctorServicePriceRule.findMany({
      where: { doctorId, category: "MEDICAL_REQUEST", isActive: true, removedAt: null },
      orderBy: [{ name: "asc" }],
    });
    return rules.map((rule) => {
      const requestType = medicalRequestTypeByCode[rule.code] ?? "OTHER";
      return { requestType, priceRule: serializeMedicalRequestPriceRule(rule, requestType) };
    });
  }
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

async function createPatientMedicalRequestClinicImplementation(userId, input) {
  const patient = await getPatientForUser(userId);
  const appointmentId = input.appointmentId || null;
  let doctorId = null;

  if (input.preferredDate && input.preferredDate < getBusinessDateText()) {
    throw new AppError("Preferred release date cannot be in the past.", 400);
  }

  if (appointmentId) {
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        patientId: patient.id,
      },
      select: { id: true, doctorId: true },
    });

    if (!appointment) {
      throw new AppError("Appointment not found for this patient.", 404);
    }
    doctorId = appointment.doctorId;
  }

  const priceRulesByRequestType = await getActiveMedicalRequestPriceRuleMap(doctorId);
  let priceRule = priceRulesByRequestType.get(input.requestType);
  if (input.priceRuleId) {
    if (!doctorId) throw new AppError("Select an appointment before choosing this service.", 400);
    const selectedRule = await prisma.doctorServicePriceRule.findFirst({
      where: {
        id: input.priceRuleId,
        doctorId,
        category: "MEDICAL_REQUEST",
        isActive: true,
        removedAt: null,
      },
    });
    const selectedRequestType = selectedRule
      ? medicalRequestTypeByCode[selectedRule.code] ?? "OTHER"
      : null;
    if (!selectedRule || selectedRequestType !== input.requestType) {
      throw new AppError("This medical request rate is not available for the selected doctor.", 409);
    }
    priceRule = serializeMedicalRequestPriceRule(selectedRule, selectedRequestType);
  }
  if (doctorId && !priceRule) {
    throw new AppError("An active price is not configured for this doctor and request.", 409);
  }

  const request = await prisma.medicalRequest.create({
    data: {
      patientId: patient.id,
      appointmentId,
      requestType: input.requestType,
      purpose: input.purpose,
      details: input.details || null,
      preferredDate: input.preferredDate ? new Date(input.preferredDate) : null,
      paymentRecord: {
        create: {
          servicePriceRuleId: doctorId ? null : priceRule?.id ?? null,
          doctorServicePriceRuleId: doctorId ? priceRule?.id ?? null : null,
          subtotal: priceRule?.amount ?? 0,
          totalDiscount: 0,
          amountDue: priceRule?.amount ?? 0,
          amountPaid: 0,
          method: "CASH",
          status: "UNPAID",
          recordedById: null,
          isPosted: false,
          lineItems: priceRule
            ? {
                create: {
                  label: priceRule.name,
                  amount: priceRule.amount,
                  sortOrder: 0,
                },
              }
            : undefined,
        },
      },
    },
    include: medicalRequestInclude,
  });

  return serializeMedicalRequest(request, priceRulesByRequestType);
}

async function reviewSecretaryMedicalRequestClinicImplementation(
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

async function saveDoctorMedicalRequestDocumentClinicImplementation(
  userId,
  requestId,
  file,
  metadata = {},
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
      "The Secretary must approve this request before document preparation.",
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

  let certificateDates;
  try {
    certificateDates = parseMedicalCertificateDates(
      existing.requestType,
      metadata,
    );
  } catch (error) {
    await deleteMedicalRequestDocument(file.path);
    throw error;
  }

  let priceRule = null;
  if (!existing.paymentRecord) {
    const priceRulesByRequestType = await getActiveMedicalRequestPriceRuleMap(doctor.id);
    priceRule = priceRulesByRequestType.get(existing.requestType);
    if (!priceRule) {
      await deleteMedicalRequestDocument(file.path);
      throw new AppError(
        "An active price must be configured before this request can be prepared.",
        409,
      );
    }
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
          ...certificateDates,
          rejectionReason: null,
        },
      });

      if (!existing.paymentRecord) {
        await transaction.paymentRecord.create({
          data: {
            medicalRequestId: existing.id,
            doctorServicePriceRuleId: priceRule.id,
            subtotal: priceRule.amount,
            totalDiscount: 0,
            amountDue: priceRule.amount,
            amountPaid: 0,
            method: "CASH",
            status: "UNPAID",
            recordedById: null,
            isPosted: false,
            lineItems: {
              create: {
                label: priceRule.name,
                amount: priceRule.amount,
                sortOrder: 0,
              },
            },
          },
        });
      }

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
          title: "Medical request prepared",
          message: `Your ${medicalRequestLabel(request)} is prepared. Wait for the secretary to post the final bill before payment.`,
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

async function removeDoctorMedicalRequestDocumentClinicImplementation(userId, requestId) {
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
        documentIssuedDate: null,
        documentValidUntil: null,
      },
    });

    if (existing.paymentRecord) {
      await transaction.paymentRecord.update({
        where: { id: existing.paymentRecord.id },
        data: {
          amountPaid: 0,
          method: "CASH",
          status: "UNPAID",
          paymentProvider: null,
          externalReference: null,
          paidAt: null,
          recordedById: null,
          isPosted: false,
          verifiedById: null,
          verifiedAt: null,
          rejectionReason: null,
        },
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

async function releaseDoctorMedicalRequestClinicImplementation(userId, requestId) {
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
        mailboxReadAt: null,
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

async function cancelPatientMedicalRequestClinicImplementation(userId, requestId, reason) {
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

  if (
    request.paymentRecord &&
    !["UNPAID", "REJECTED"].includes(request.paymentRecord.status)
  ) {
    throw new AppError(
      "This request cannot be cancelled while its payment is under review or already verified.",
      409,
    );
  }

  const updated = await runSerializableTransaction(prisma, async (transaction) => {
    const current = await transaction.medicalRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: medicalRequestInclude,
    });
    if (!cancellableStatuses.includes(current.status)) {
      throw new AppError(
        "Only pending or in-review medical requests can be cancelled.",
        409,
      );
    }
    if (current.paymentRecord) {
      const payment = current.paymentRecord;
      const checkoutCount = await transaction.paymentCheckoutSession.count({
        where: { paymentId: payment.id },
      });
      if (
        !["UNPAID", "REJECTED"].includes(payment.status) ||
        payment.paymongoCheckoutSessionId ||
        payment.paymongoPaymentIntentId ||
        payment.gatewayOperationToken ||
        checkoutCount > 0
      ) {
        throw new AppError(
          "This request has payment activity that must be resolved before cancellation.",
          409,
        );
      }
    }
    await transaction.medicalRequest.update({
      where: { id: request.id },
      data: {
        status: "CANCELLED",
        cancellationReason: reason || null,
        cancelledAt: new Date(),
      },
    });

    if (current.paymentRecord) {
      await transaction.paymentRecord.delete({
        where: { id: current.paymentRecord.id },
      });
    }

    return transaction.medicalRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: medicalRequestInclude,
    });
  });

  return serializeMedicalRequest(updated);
}

export const createPatientMedicalRequest = protectClinicService(createPatientMedicalRequestClinicImplementation, "medicalCreate:1");

export const reviewSecretaryMedicalRequest = protectClinicService(reviewSecretaryMedicalRequestClinicImplementation, "medical:1");

export const saveDoctorMedicalRequestDocument = protectClinicService(saveDoctorMedicalRequestDocumentClinicImplementation, "medical:1");

export const removeDoctorMedicalRequestDocument = protectClinicService(removeDoctorMedicalRequestDocumentClinicImplementation, "medical:1");

export const releaseDoctorMedicalRequest = protectClinicService(releaseDoctorMedicalRequestClinicImplementation, "medical:1");

export const cancelPatientMedicalRequest = protectClinicService(cancelPatientMedicalRequestClinicImplementation, "medical:1");
