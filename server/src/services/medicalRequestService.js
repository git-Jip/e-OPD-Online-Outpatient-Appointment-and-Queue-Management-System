import path from "node:path";
import { publishDataChanged } from "../realtime.js";
import { certificateTypes, isVisitProof, medicalRequestName } from "../../../shared/medicalRequestCertificates.js";
import { preparePaidVisitProof, visitProofSigningIssue } from "./visitProofService.js";
import { assertMedicalRequestPreparation } from "./medicalRequestPolicy.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";
import {
  deleteMedicalRequestDocument,
  getMedicalRequestDocument,
  storeMedicalRequestDocument,
} from "./documentStorageService.js";
import { getPatientForUser } from "./patientService.js";
import { accessiblePatientIds, patientAccountUserId } from "./patientRecordAccessService.js";
import { notifyMedicalRequestPaymentVerified, notifyMedicalRequestSubmitted } from "./staffNotificationService.js";
import { filterPatientMailboxDocuments } from "./patientMailboxService.js";

const cancellableStatuses = ["PENDING", "IN_REVIEW"];

function doctorRequestScope(doctorId) {
  return { OR: [{ doctorId }, { doctorId: null, appointment: { doctorId } }] };
}

export function hasMedicalRequestOnlineAccount(patient) {
  const user = patient?.verifiedAccountAccess?.user ?? patient?.user;
  return Boolean(patient?.userId && user &&
    (user.firebaseUid || user.passwordHash || user.accountOrigin !== "STAFF_REGISTERED"));
}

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
medicalRequestTypeByCode.REQUEST_PROOF_OF_VISIT = "MEDICAL_CERTIFICATE";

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
    certificateKind: requestType === "MEDICAL_CERTIFICATE" ? (rule.code === "REQUEST_PROOF_OF_VISIT" ? "PROOF_OF_VISIT" : "DOCTOR_CERTIFICATE") : null,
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

async function getActiveMedicalRequestPriceRuleMap(doctorId = null, database = prisma) {
  const codeEntries = Object.entries(medicalRequestPriceRuleCodes);
  const rules = await (doctorId ? database.doctorServicePriceRule : database.servicePriceRule).findMany({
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
  const requestDoctor = request.doctor ?? request.appointment?.doctor;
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
    certificateKind: request.certificateKind ?? (request.requestType === "MEDICAL_CERTIFICATE" ? "DOCTOR_CERTIFICATE" : null),
    requiresPaymentFirst: request.requiresPaymentFirst,
    refundRequestedAt: request.refundRequestedAt?.toISOString() ?? null,
    refundCompletedAt: request.refundCompletedAt?.toISOString() ?? null,
    refundReference: request.refundReference ?? null,
    deliveryMethod: request.deliveryMethod ?? "ONLINE",
    status: request.status,
    priceRule: priceRule ?? null,
    purpose: request.purpose,
    details: request.details ?? "",
    preferredDate: request.preferredDate?.toISOString().slice(0, 10) ?? "",
    rejectionReason: request.rejectionReason ?? "",
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
    approvedAt: request.approvedAt?.toISOString() ?? null,
    releasedAt: request.releasedAt?.toISOString() ?? null,
    completedAt: request.completedAt?.toISOString() ?? null,
    completedById: request.completedById ?? null,
    mailboxReadAt: request.mailboxReadAt?.toISOString() ?? null,
    payment: serializeMedicalRequestPayment(request.paymentRecord),
    document,
    doctor: requestDoctor ? {
      id: requestDoctor.id,
      name: formatDoctorName(requestDoctor),
      specialization: requestDoctor.specialization,
    } : null,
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
          hasOnlineAccount: hasMedicalRequestOnlineAccount(request.patient),
        }
      : request.recipientName
        ? { id: null, name: request.recipientName, contactNumber: null, email: "", hasOnlineAccount: false }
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
            name: formatDoctorName(request.appointment.doctor),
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
  doctor: true,
  patient: {
    include: {
      user: { include: { role: true } },
      verifiedAccountAccess: { include: { user: { include: { role: true } } } },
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

function medicalRequestNotification(status, request) {
  const requestLabel = medicalRequestLabel(request);
  const messages = {
    READY_FOR_RELEASE: {
      title: "Medical request prepared",
      message: `Your ${requestLabel} is prepared. Wait for the secretary to post the final bill before payment.`,
    },
    RELEASED: {
      title: request.deliveryMethod === "HOSPITAL_PICKUP"
        ? "Medical request completed"
        : "Your document is ready online",
      message: request.deliveryMethod === "HOSPITAL_PICKUP"
        ? `Your ${requestLabel} was handed to you at the hospital. Your request is completed.`
        : `Your ${requestLabel} is ready. Sign in to e-OPD to download your copy.`,
    },
    REJECTED: {
      title: "Medical request rejected",
      message: `Your ${requestLabel} request was rejected. Reason: ${request.rejectionReason}`,
    },
  };

  return messages[status];
}

function medicalRequestLabel(request) {
  if (request.requestType === "MEDICAL_CERTIFICATE") return medicalRequestName(request);
  return request.paymentRecord?.lineItems?.find((item) => item.sortOrder === 0)?.label ??
    request.requestType.toLowerCase().replaceAll("_", " ");
}

async function getActiveSecretaryForUser(userId, database = prisma) {
  const secretary = await database.doctorSecretary.findFirst({
    where: { userId, isActive: true, user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } } },
    include: { assignedDoctor: true },
  });

  if (!secretary?.isActive || !secretary.assignedDoctor) {
    throw new AppError("Secretary profile not found.", 404);
  }

  return secretary;
}

async function getActiveDoctorForUser(userId, database = prisma) {
  const doctor = await database.doctor.findFirst({ where: { userId, user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } } } });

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

const medicalRequestVisitOrder = [
  { appointmentDate: "desc" },
  { startTime: "desc" },
  { completedAt: { sort: "desc", nulls: "last" } },
  { id: "desc" },
];

async function eligibleMedicalRequestVisits(patientId, database = prisma) {
  const visits = [];
  for (const bookingPath of ["APPOINTMENT", "SCHEDULE"]) {
    const visit = await database.appointment.findFirst({
      where: {
        patientId: Array.isArray(patientId) ? { in: patientId } : patientId,
        bookingPath,
        status: "COMPLETED",
        appointmentDate: { lte: new Date(`${getBusinessDateText()}T00:00:00.000Z`) },
      },
      include: { doctor: true, patient: true },
      orderBy: medicalRequestVisitOrder,
    });
    if (visit) visits.push(visit);
  }
  return visits;
}

async function requireMedicalRequestVisit(patientId, appointmentId, database = prisma) {
  if (!appointmentId) {
    throw new AppError("Choose a completed visit for your medical request.", 400);
  }
  const visits = await eligibleMedicalRequestVisits(patientId, database);
  const visit = visits.find((item) => item.id === appointmentId);
  if (!visit) {
    throw new AppError(
      "Choose your latest completed appointment or clinic visit. Refresh the visits and try again.",
      409,
    );
  }
  return visit;
}

export async function listPatientMedicalRequestVisits(userId) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const visits = await eligibleMedicalRequestVisits(patientIds);
  return visits.map((visit) => ({
    id: visit.id,
    appointmentDate: visit.appointmentDate.toISOString().slice(0, 10),
    startTime: visit.startTime,
    endTime: visit.endTime,
    bookingPath: visit.bookingPath,
    status: visit.status,
    completedAt: visit.completedAt?.toISOString() ?? null,
    doctor: {
      id: visit.doctor.id,
      name: formatDoctorName(visit.doctor),
      specialization: visit.doctor.specialization,
      roomNumber: visit.doctor.roomNumber,
    },
  }));
}

export async function listPatientMedicalRequests(userId) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const paidProofs = await prisma.medicalRequest.findMany({ where: { patientId: { in: patientIds },
    certificateKind: "PROOF_OF_VISIT", status: { in: ["PENDING", "IN_REVIEW", "READY_FOR_RELEASE"] },
    paymentRecord: { is: { status: "VERIFIED" } } }, select: { id: true } });
  let changed = false;
  for (const proof of paidProofs) changed = await recoverPaidMedicalRequest(proof.id) || changed;
  if (changed) publishDataChanged();
  const requests = await filterPatientMailboxDocuments(userId, await prisma.medicalRequest.findMany({
    where: { patientId: { in: patientIds } },
    include: medicalRequestInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  }));
  const doctorIds = [...new Set(requests.map((request) => request.appointment?.doctorId).filter(Boolean))];
  const priceMaps = new Map(await Promise.all([
    null, ...doctorIds,
  ].map(async (doctorId) => [doctorId, await getActiveMedicalRequestPriceRuleMap(doctorId)])));

  return requests.map((request) =>
    serializeMedicalRequest(request, priceMaps.get(request.appointment?.doctorId ?? null)),
  );
}

export async function markPatientMedicalRequestRead(userId, requestId) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: { in: patientIds },
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    throw new AppError("Medical request not found.", 404);
  }

  if (
    existing.status !== "RELEASED" ||
    existing.deliveryMethod !== "ONLINE" ||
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
    await getPatientForUser(userId);
    const patientIds = await accessiblePatientIds(userId);
    const appointment = await requireMedicalRequestVisit(patientIds, appointmentId);
    doctorId = appointment.doctorId;
  }
  if (doctorId) {
    const doctor = await prisma.doctor.findUnique({ where: { id: doctorId }, select: { certificateSignature: true, licenseNumber: true } });
    const rules = await prisma.doctorServicePriceRule.findMany({
      where: { doctorId, category: "MEDICAL_REQUEST", isActive: true, removedAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rules.map((rule) => {
      const requestType = medicalRequestTypeByCode[rule.code] ?? "OTHER";
      const availabilityReason = rule.code === "REQUEST_PROOF_OF_VISIT" ? visitProofSigningIssue(doctor) : "";
      return { requestType, certificateKind: requestType === "MEDICAL_CERTIFICATE" ? (rule.code === "REQUEST_PROOF_OF_VISIT" ? "PROOF_OF_VISIT" : "DOCTOR_CERTIFICATE") : null,
        available: !availabilityReason, availabilityReason, priceRule: serializeMedicalRequestPriceRule(rule, requestType) };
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
      ...doctorRequestScope(secretary.assignedDoctorId),
    },
    include: medicalRequestInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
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
      ...doctorRequestScope(doctor.id),
      isDoctorCreated: false,
      AND: [
        { OR: [{ certificateKind: null }, { certificateKind: { not: "PROOF_OF_VISIT" } }] },
        { OR: [{ requiresPaymentFirst: false }, { paymentRecord: { is: { status: { in: ["VERIFIED", "REFUNDED"] } } } }] },
      ],
    },
    include: { ...medicalRequestInclude, certificate: { select: { id: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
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
    requests: requests.map((request) => ({
      ...serializeMedicalRequest(request),
      hasSavedCertificate: Boolean(request.certificate || request.certificateDraft),
    })),
    summary,
  };
}

export async function createPatientMedicalRequest(userId, input) {
  await getPatientForUser(userId);

  return runSerializableTransaction(prisma, async (transaction) => {
    await lockUserForUpdate(transaction, userId);
    const certificateKind = input.requestType === "MEDICAL_CERTIFICATE" ? input.certificateKind ?? "DOCTOR_CERTIFICATE" : null;
    if (input.certificateKind && input.requestType !== "MEDICAL_CERTIFICATE") throw new AppError("Choose a certificate type only for medical certificates.", 400);
    if (input.submissionKey) {
      const previous = await transaction.medicalRequest.findUnique({ where: { submissionKey: input.submissionKey }, include: medicalRequestInclude });
      if (previous) {
        const owns = (await accessiblePatientIds(userId, transaction)).includes(previous.patientId);
        if (!owns || previous.appointmentId !== input.appointmentId || previous.requestType !== input.requestType ||
          previous.certificateKind !== certificateKind || previous.purpose !== input.purpose ||
          (previous.details ?? "") !== (input.details || "") || previous.deliveryMethod !== (input.deliveryMethod ?? "ONLINE") ||
          (input.priceRuleId && previous.paymentRecord?.doctorServicePriceRuleId !== input.priceRuleId)) {
          throw new AppError("This submission changed. Review the request and try again.", 409);
        }
        if (["CANCELLED", "REJECTED"].includes(previous.status)) throw new AppError("This request is closed. Start a new request.", 409);
        return serializeMedicalRequest(previous);
      }
    }
    const appointment = await requireMedicalRequestVisit(await accessiblePatientIds(userId, transaction), input.appointmentId, transaction);
    const appointmentId = appointment.id;
    const doctorId = appointment.doctorId;
    const priceRulesByRequestType = await getActiveMedicalRequestPriceRuleMap(doctorId, transaction);
    let priceRule = priceRulesByRequestType.get(input.requestType);
    if (certificateKind === "PROOF_OF_VISIT") {
      priceRule = serializeMedicalRequestPriceRule(await transaction.doctorServicePriceRule.findFirst({ where: {
        doctorId, code: "REQUEST_PROOF_OF_VISIT", category: "MEDICAL_REQUEST", isActive: true, removedAt: null,
      } }), "MEDICAL_CERTIFICATE");
    }
    if (input.priceRuleId) {
      const selectedRule = await transaction.doctorServicePriceRule.findFirst({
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
      if (!selectedRule || selectedRequestType !== input.requestType || (input.requestType === "MEDICAL_CERTIFICATE" &&
        (selectedRule.code === "REQUEST_PROOF_OF_VISIT") !== (certificateKind === "PROOF_OF_VISIT"))) {
        throw new AppError("This medical request rate is not available for the selected doctor.", 409);
      }
      priceRule = serializeMedicalRequestPriceRule(selectedRule, selectedRequestType);
    }
    if (!priceRule) {
      throw new AppError("An active price is not configured for this doctor and request.", 409);
    }
    if (input.quotedAmount !== undefined && Math.round(input.quotedAmount * 100) !== Math.round(priceRule.amount * 100)) {
      throw new AppError("The document fee changed. Review the updated price before continuing to payment.", 409);
    }
    if (certificateKind === "PROOF_OF_VISIT") {
      const signingIssue = visitProofSigningIssue(appointment.doctor);
      if (signingIssue) throw new AppError(signingIssue, 409);
    }
    const settled = priceRule.amount === 0;
    const label = input.requestType === "MEDICAL_CERTIFICATE" ? certificateTypes.find(type => type.value === certificateKind).label : priceRule.name;

    const request = await transaction.medicalRequest.create({
      data: {
        patientId: appointment.patientId,
        appointmentId,
        requestType: input.requestType,
        certificateKind,
        requiresPaymentFirst: true,
        submissionKey: input.submissionKey,
        certificateDraft: certificateKind === "PROOF_OF_VISIT" ? { visitProofSnapshot: {
          patientId: appointment.patientId, appointmentId, doctorId,
          patientName: [appointment.patient.firstName, appointment.patient.middleName, appointment.patient.lastName, appointment.patient.suffix].filter(Boolean).join(" "),
          consultationDate: appointment.appointmentDate.toISOString().slice(0, 10), doctorName: formatDoctorName(appointment.doctor),
        } } : undefined,
        purpose: input.purpose,
        details: input.details || null,
        deliveryMethod: input.deliveryMethod ?? "ONLINE",
        paymentRecord: {
          create: {
            servicePriceRuleId: null,
            doctorServicePriceRuleId: priceRule.id,
            subtotal: priceRule.amount,
            totalDiscount: 0,
            amountDue: priceRule.amount,
            amountPaid: 0,
            method: settled ? "FULL_DISCOUNT" : "CASH",
            status: settled ? "VERIFIED" : "UNPAID",
            verifiedAt: settled ? new Date() : null,
            recordedById: null,
            isPosted: true,
            lineItems: {
              create: {
                label,
                amount: priceRule.amount,
                sortOrder: 0,
              },
            },
          },
        },
      },
      include: medicalRequestInclude,
    });

    if (settled) await processMedicalRequestPayment(transaction, request.id);
    await writeAuditTrail({ database: transaction, actorUserId: userId, action: "MEDICAL_REQUEST_SUBMITTED", entityType: "MEDICAL_REQUEST", entityId: request.id,
      newValues: { patientId: request.patientId, appointmentId, requestType: request.requestType, deliveryMethod: request.deliveryMethod, status: request.status } });
    return serializeMedicalRequest(request, priceRulesByRequestType);
  });
}

export async function reviewSecretaryMedicalRequest(
  userId,
  requestId,
  input,
  actorRole = "DOCTOR_SECRETARY",
) {
  const secretary = actorRole === "DOCTOR_SECRETARY" ? await getActiveSecretaryForUser(userId) : null;
  const doctorId = secretary?.assignedDoctorId ?? (await getActiveDoctorForUser(userId)).id;
  if (input.status !== "REJECTED") {
    throw new AppError("Medical requests do not require approval.", 400);
  }
  const rejectionReason = input.rejectionReason?.trim() ?? "";
  if (rejectionReason.length < 3 || rejectionReason.length > 500) {
    throw new AppError("Provide a rejection reason.", 400);
  }
  const updated = await runSerializableTransaction(prisma, async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "MedicalRequest" WHERE "id" = ${requestId}::uuid FOR UPDATE`;
    const existing = await transaction.medicalRequest.findFirst({
      where: { id: requestId, ...doctorRequestScope(doctorId) },
      include: medicalRequestInclude,
    });
    if (!existing) throw new AppError("Medical request not found.", 404);
    const paidRefusal = existing.requiresPaymentFirst && existing.paymentRecord?.status === "VERIFIED";
    if (!cancellableStatuses.includes(existing.status) || existing.documentStoragePath || isVisitProof(existing) ||
        (!paidRefusal && existing.paymentRecord && (!["UNPAID", "REJECTED"].includes(existing.paymentRecord.status) || existing.paymentRecord.isPosted))) {
      throw new AppError("Only requests that have not been prepared or billed can be rejected.", 409);
    }
    const now = new Date();
    const updatedCount = await transaction.medicalRequest.updateMany({
      where: { id: existing.id, status: existing.status, documentStoragePath: null },
      data: {
        status: "REJECTED",
        rejectionReason,
        reviewedBySecretaryId: secretary?.id ?? null,
        reviewedAt: now,
        refundRequestedAt: paidRefusal && Number(existing.paymentRecord.amountPaid) > 0 ? now : null,
      },
    });
    if (updatedCount.count !== 1) throw new AppError("This request changed. Refresh it and try again.", 409);
    const request = await transaction.medicalRequest.findUniqueOrThrow({
      where: { id: existing.id }, include: medicalRequestInclude,
    });
    await writeAuditTrail({ database: transaction, actorUserId: userId, action: "MEDICAL_REQUEST_REJECTED", entityType: "MEDICAL_REQUEST", entityId: request.id,
      oldValues: { status: existing.status }, newValues: { status: request.status }, reason: rejectionReason });
    const notification = medicalRequestNotification("REJECTED", request);

    if (notification) {
      if (hasMedicalRequestOnlineAccount(request.patient)) await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(request.patient, transaction),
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
  metadata = {},
) {
  if (!file) {
    throw new AppError("Upload a medical request document.", 400);
  }

  const doctor = await getActiveDoctorForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      ...doctorRequestScope(doctor.id),
    },
    include: medicalRequestInclude,
  });

  if (!existing) {
    await deleteMedicalRequestDocument(file.path);
    throw new AppError("Medical request not found.", 404);
  }

  try { assertMedicalRequestPreparation(existing); }
  catch (error) { await deleteMedicalRequestDocument(file.path); throw error; }

  if (["RELEASED", "REJECTED", "CANCELLED"].includes(existing.status)) {
    await deleteMedicalRequestDocument(file.path);
    throw new AppError(
      "Only submitted or in-progress medical requests can receive a document.",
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
  let updated;

  try {
    updated = await prisma.$transaction(async (transaction) => {
      await lockUserForUpdate(transaction, userId);
      if (existing.requestType === "MEDICAL_CERTIFICATE" && await transaction.medicalCertificate.findUnique({ where: { requestId: existing.id }, select: { id: true } })) {
        throw new AppError("Open the certificate editor to prepare or replace this certificate.", 409);
      }
      const prepared = await transaction.medicalRequest.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
          certificateRevision: existing.certificateRevision,
          documentStoragePath: existing.documentStoragePath,
          paymentRecord: existing.paymentRecord
            ? { is: { id: existing.paymentRecord.id, status: existing.paymentRecord.status, isPosted: existing.paymentRecord.isPosted } }
            : { is: null },
        },
        data: {
          status: "READY_FOR_RELEASE",
          certificateRevision: { increment: 1 },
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
      if (prepared.count !== 1) {
        throw new AppError("This request changed before the document was saved. Refresh it and try again.", 409);
      }
      await transaction.medicalCertificate.updateMany({
        where: { requestId: existing.id, status: { not: "ISSUED" } },
        data: { status: "READY_FOR_RELEASE", documentStoragePath: storedDocument.storagePath, revision: { increment: 1 } },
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

      const sentAutomatically = await processMedicalRequestPayment(transaction, request.id);
      if (!sentAutomatically && hasMedicalRequestOnlineAccount(request.patient)) await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(request.patient, transaction),
          appointmentId: request.appointmentId,
          medicalRequestId: request.id,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: "Medical request prepared",
          message: request.requiresPaymentFirst ? `Your ${medicalRequestLabel(request)} is prepared for hospital pickup.`
            : `Your ${medicalRequestLabel(request)} is prepared. Wait for the secretary to post the final bill before payment.`,
          sentAt: now,
        },
      });

      await writeAuditTrail({ database: transaction, actorUserId: userId,
        action: existing.documentStoragePath ? "MEDICAL_REQUEST_DOCUMENT_REPLACED" : "MEDICAL_REQUEST_DOCUMENT_UPLOADED", entityType: "MEDICAL_REQUEST", entityId: request.id,
        oldValues: { status: existing.status, revision: existing.certificateRevision },
        newValues: { status: request.status, revision: request.certificateRevision, mimeType: request.documentMimeType } });
      return transaction.medicalRequest.findUniqueOrThrow({ where: { id: request.id }, include: medicalRequestInclude });
    });
  } catch (error) {
    await deleteMedicalRequestDocument(storedDocument.storagePath);
    throw error;
  }

  if (!await prisma.medicalCertificateVersion.count({ where: { documentStoragePath: existing.documentStoragePath ?? "" } })) {
    await deleteMedicalRequestDocument(existing.documentStoragePath);
  }
  return serializeMedicalRequest(updated);
}

export async function removeDoctorMedicalRequestDocument(userId, requestId) {
  const doctor = await getActiveDoctorForUser(userId);
  const existing = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      ...doctorRequestScope(doctor.id),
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
    const removed = await transaction.medicalRequest.updateMany({
      where: {
        id: existing.id,
        status: existing.status,
        documentStoragePath: existing.documentStoragePath,
        certificateRevision: existing.certificateRevision,
        paymentRecord: existing.paymentRecord
          ? { is: { id: existing.paymentRecord.id, status: existing.paymentRecord.status } }
          : { is: null },
      },
      data: {
        status: nextStatus,
        certificateRevision: { increment: 1 },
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
    if (removed.count !== 1) {
      throw new AppError("This request or its payment changed before removal. Refresh it and try again.", 409);
    }
    await writeAuditTrail({ database: transaction, actorUserId: userId, action: "MEDICAL_REQUEST_DOCUMENT_REMOVED", entityType: "MEDICAL_REQUEST", entityId: requestId,
      oldValues: { status: existing.status, revision: existing.certificateRevision, hasDocument: true },
      newValues: { status: nextStatus, revision: existing.certificateRevision + 1, hasDocument: false } });
    await transaction.medicalCertificate.updateMany({
      where: { requestId: existing.id, status: { not: "ISSUED" } },
      data: { status: "DRAFT", documentStoragePath: null, revision: { increment: 1 } },
    });

    if (existing.paymentRecord) {
      const paymentReset = await transaction.paymentRecord.updateMany({
        where: { id: existing.paymentRecord.id, status: existing.paymentRecord.status },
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
      if (paymentReset.count !== 1) {
        throw new AppError("This payment changed before document removal. Refresh it and try again.", 409);
      }
    }

    const request = await transaction.medicalRequest.findUniqueOrThrow({
      where: { id: existing.id },
      include: medicalRequestInclude,
    });

    if (existing.status === "READY_FOR_RELEASE" && hasMedicalRequestOnlineAccount(request.patient)) {
      await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(request.patient, transaction),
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

  if (!await prisma.medicalCertificateVersion.count({ where: { documentStoragePath: existing.documentStoragePath ?? "" } })) {
    await deleteMedicalRequestDocument(existing.documentStoragePath);
  }

  return serializeMedicalRequest(updated);
}

const fulfillmentSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["SEND_ONLINE", "COMPLETE_PICKUP"]) }),
  z.object({ action: z.literal("RECORD_REFUND"), reference: z.string().trim().min(3).max(150), confirmed: z.literal(true) }),
]);

async function scopedFulfillmentRequest(database, userId, requestId, actorRole) {
  const actor = actorRole === "DOCTOR_SECRETARY"
    ? await getActiveSecretaryForUser(userId, database)
    : await getActiveDoctorForUser(userId, database);
  const doctorId = actorRole === "DOCTOR_SECRETARY" ? actor.assignedDoctorId : actor.id;
  const request = await database.medicalRequest.findFirst({
    where: { id: requestId, ...doctorRequestScope(doctorId) }, include: medicalRequestInclude,
  });
  if (!request) throw new AppError("Medical request not found.", 404);
  return { request, doctorId };
}

async function preparedFulfillmentDocument(database, request, doctorId) {
  if (!request.documentStoragePath || !request.documentFileName || !["READY_FOR_RELEASE", "RELEASED"].includes(request.status)) {
    throw new AppError("The doctor must prepare this document before delivery.", 409);
  }
  if (request.paymentRecord?.medicalRequestId !== request.id || request.paymentRecord?.status !== "VERIFIED") {
    throw new AppError("Payment for this medical request must be verified before delivery. A consultation payment does not pay for the certificate.", 409);
  }
  const certificate = await database.medicalCertificate.findUnique({ where: { requestId: request.id } });
  if (certificate && (certificate.doctorId !== doctorId || certificate.patientId !== request.patientId ||
    certificate.recipientName !== request.recipientName ||
    certificate.documentStoragePath !== request.documentStoragePath ||
    certificate.status !== (request.status === "RELEASED" ? "ISSUED" : "READY_FOR_RELEASE"))) {
    throw new AppError("The prepared certificate changed. Ask the doctor to prepare it again.", 409);
  }
  const versions = await database.medicalCertificateVersion.findMany({ where: { requestId: request.id },
    select: { documentStoragePath: true, generatedByDoctorId: true, certificateId: true, isSystemGenerated: true } });
  // Uploaded legacy documents have no generated version. Generated PDFs must
  // still match the exact immutable version signed by this request's doctor.
  if ((isVisitProof(request) || versions.length) && !versions.some(version => version.documentStoragePath === request.documentStoragePath &&
    (isVisitProof(request) ? version.isSystemGenerated && !version.generatedByDoctorId && !version.certificateId
      : !version.isSystemGenerated && version.generatedByDoctorId === doctorId && (!certificate || version.certificateId === certificate.id)))) {
    throw new AppError("The signed certificate version does not match this document. Ask the doctor to prepare it again.", 409);
  }
  return certificate;
}

async function completePreparedMedicalRequest(userId, requestId, actorRole, input) {
  const updated = await runSerializableTransaction(prisma, async database => {
    await lockUserForUpdate(database, userId);
    const { request, doctorId } = await scopedFulfillmentRequest(database, userId, requestId, actorRole);
    const action = input?.action ?? (request.deliveryMethod === "HOSPITAL_PICKUP" ? "COMPLETE_PICKUP" : "SEND_ONLINE");
    if ((action === "SEND_ONLINE") !== (request.deliveryMethod === "ONLINE")) {
      throw new AppError("Choose the delivery action that matches this request.", 409);
    }
    const account = request.patient?.verifiedAccountAccess?.user ?? request.patient?.user;
    if (action === "SEND_ONLINE" && (!hasMedicalRequestOnlineAccount(request.patient) || account?.status !== "ACTIVE" ||
      account.deletedAt || account.role?.code !== "PATIENT" || !account.role.isActive)) {
      throw new AppError("This patient has no active online account. The doctor must choose hospital pickup before preparing the certificate.", 409);
    }
    const certificate = await preparedFulfillmentDocument(database, request, doctorId);
    return completeFulfillment(database, request, certificate, { userId, doctorId, actorRole, action });
  });
  return serializeMedicalRequest(updated);
}

async function completeFulfillment(database, request, certificate, { userId = null, doctorId, actorRole = "SYSTEM", action = "SEND_ONLINE" }) {
  // A retry after a successful handover/send must not issue it or notify again.
  if (request.status === "RELEASED") return request;
  const now = new Date();
  const saved = await database.medicalRequest.updateMany({
    where: { id: request.id, status: "READY_FOR_RELEASE", documentStoragePath: request.documentStoragePath,
      certificateRevision: request.certificateRevision, deliveryMethod: request.deliveryMethod,
      paymentRecord: { is: { id: request.paymentRecord.id, status: "VERIFIED" } } },
    data: { status: "RELEASED", completedAt: now, completedById: userId, releasedAt: now,
      releasedByDoctorId: actorRole === "DOCTOR" ? doctorId : null, mailboxReadAt: null },
  });
  if (saved.count !== 1) throw new AppError("This request or its payment changed. Refresh it before completing delivery.", 409);
  if (certificate) {
    const issued = await database.medicalCertificate.updateMany({
      where: { id: certificate.id, status: "READY_FOR_RELEASE", revision: certificate.revision, documentStoragePath: request.documentStoragePath },
      data: { status: "ISSUED", issuedAt: now, revision: { increment: 1 } },
    });
    if (issued.count !== 1) throw new AppError("This certificate changed. Refresh it before completing delivery.", 409);
  }
  const notification = medicalRequestNotification("RELEASED", request);
  if (hasMedicalRequestOnlineAccount(request.patient)) await database.notification.create({ data: {
    userId: await patientAccountUserId(request.patient, database), appointmentId: request.appointmentId, medicalRequestId: request.id,
    type: "GENERAL", channel: "IN_APP", status: "SENT", title: notification.title, message: notification.message, sentAt: now,
  } });
  await database.auditTrail.create({ data: {
    actorUserId: userId, action: "MEDICAL_REQUEST_FULFILLED", entityType: "MEDICAL_REQUEST", entityId: request.id,
    oldValues: { status: request.status },
    newValues: { action, automatic: actorRole === "SYSTEM", deliveryMethod: request.deliveryMethod,
      paymentRecordId: request.paymentRecord.id, certificateId: certificate?.id ?? null },
  } });
  return database.medicalRequest.findUniqueOrThrow({ where: { id: request.id }, include: medicalRequestInclude });
}

export async function processMedicalRequestPayment(database, requestId) {
  if (!requestId) return false;
  const request = await database.medicalRequest.findUnique({ where: { id: requestId }, include: medicalRequestInclude });
  if (!request || request.paymentRecord?.status !== "VERIFIED") return false;
  await notifyMedicalRequestPaymentVerified(database, request, { publish: false });
  if (request.requiresPaymentFirst && !isVisitProof(request) && ["PENDING", "IN_REVIEW"].includes(request.status)) {
    await notifyMedicalRequestSubmitted(database, request);
  }
  if (request.deliveryMethod !== "ONLINE" || request.status !== "READY_FOR_RELEASE") return false;
  const account = request.patient?.verifiedAccountAccess?.user ?? request.patient?.user;
  if (!hasMedicalRequestOnlineAccount(request.patient) || account?.status !== "ACTIVE" ||
    account.deletedAt || account.role?.code !== "PATIENT" || !account.role.isActive) return false;
  const doctorId = request.doctorId ?? request.appointment?.doctorId;
  if (!doctorId) return false;

  let certificate;
  try {
    certificate = await preparedFulfillmentDocument(database, request, doctorId);
  } catch (error) {
    // The verified bill stays settled while an unavailable or mismatched copy awaits correction.
    if (error instanceof AppError && error.statusCode === 409) return false;
    throw error;
  }
  await completeFulfillment(database, request, certificate, { doctorId });
  return true;
}

export async function reconcilePaidMedicalRequests() {
  let cursor;
  let released = 0;
  do {
    const requests = await prisma.medicalRequest.findMany({
      where: { OR: [
        { status: "READY_FOR_RELEASE", deliveryMethod: "ONLINE" },
        { certificateKind: "PROOF_OF_VISIT", status: { in: ["PENDING", "IN_REVIEW"] } },
      ],
        ...(cursor ? { id: { gt: cursor } } : {}),
        paymentRecord: { is: { status: "VERIFIED" } } },
      select: { id: true }, orderBy: { id: "asc" }, take: 100,
    });
    for (const request of requests) {
      try {
        if (await recoverPaidMedicalRequest(request.id)) released++;
      } catch (error) {
        console.error("Unable to send a paid medical document.", { requestId: request.id, code: error.code });
      }
    }
    cursor = requests.length === 100 ? requests.at(-1).id : null;
  } while (cursor);
  return released;
}

async function recoverPaidMedicalRequest(requestId) {
  try {
    const prepared = await preparePaidVisitProof(requestId);
    const released = await runSerializableTransaction(prisma, db => processMedicalRequestPayment(db, requestId));
    return prepared || released;
  } catch (error) {
    console.error("Paid medical document is awaiting retry.", { requestId, code: error.code ?? error.name });
    return false;
  }
}

export async function fulfillSecretaryMedicalRequest(userId, requestId, input) {
  const parsed = fulfillmentSchema.parse(input);
  if (parsed.action === "RECORD_REFUND") {
    const request = await runSerializableTransaction(prisma, async database => {
      const { request } = await scopedFulfillmentRequest(database, userId, requestId, "DOCTOR_SECRETARY");
      await database.$queryRaw`SELECT "id" FROM "MedicalRequest" WHERE "id" = ${requestId}::uuid FOR UPDATE`;
      if (request.refundCompletedAt && request.refundReference === parsed.reference) return request;
      if (request.status !== "REJECTED" || !request.refundRequestedAt || request.refundCompletedAt || request.paymentRecord?.status !== "VERIFIED") {
        throw new AppError("Only a paid, declined request awaiting its hospital refund can be updated.", 409);
      }
      if (await database.paymentCheckoutSession.count({ where: { paymentId: request.paymentRecord.id, reconciliationStatus: "PENDING" } })) {
        throw new AppError("Resolve the payment reconciliation hold before recording a refund.", 409);
      }
      const now = new Date();
      await database.paymentRecord.update({ where: { id: request.paymentRecord.id }, data: { status: "REFUNDED" } });
      await database.medicalRequest.update({ where: { id: requestId }, data: { refundCompletedAt: now, refundReference: parsed.reference } });
      await writeAuditTrail({ database, actorUserId: userId, action: "MEDICAL_REQUEST_REFUND_RECORDED", entityType: "MEDICAL_REQUEST", entityId: requestId,
        newValues: { paymentId: request.paymentRecord.id, amount: Number(request.paymentRecord.amountPaid), reference: parsed.reference, completedAt: now.toISOString() } });
      if (hasMedicalRequestOnlineAccount(request.patient)) await database.notification.create({ data: {
        userId: await patientAccountUserId(request.patient, database), medicalRequestId: requestId, type: "GENERAL", channel: "IN_APP", status: "SENT",
        title: "Hospital refund recorded", message: `The hospital recorded a full refund for your ${medicalRequestLabel(request)}. Reference: ${parsed.reference}.`, sentAt: now,
      } });
      return database.medicalRequest.findUniqueOrThrow({ where: { id: requestId }, include: medicalRequestInclude });
    });
    return serializeMedicalRequest(request);
  }
  return completePreparedMedicalRequest(userId, requestId, "DOCTOR_SECRETARY", parsed);
}

// Older doctor release links retain their ownership and payment checks while
// sharing the same delivery and immutable-document guards as secretary actions.
export async function releaseDoctorMedicalRequest(userId, requestId) {
  return completePreparedMedicalRequest(userId, requestId, "DOCTOR");
}

export async function getSecretaryMedicalRequestDocument(userId, requestId) {
  const request = await runSerializableTransaction(prisma, async database => {
    const scoped = await scopedFulfillmentRequest(database, userId, requestId, "DOCTOR_SECRETARY");
    await preparedFulfillmentDocument(database, scoped.request, scoped.doctorId);
    return scoped.request;
  });
  const document = await getMedicalRequestDocument(request.documentStoragePath);
  return { body: document.body, fileName: request.documentFileName, mimeType: request.documentMimeType ?? "application/octet-stream" };
}

export async function getPatientMedicalRequestDocument(userId, requestId) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const request = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: { in: patientIds },
      deliveryMethod: "ONLINE",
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
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const request = await prisma.medicalRequest.findFirst({
    where: {
      id: requestId,
      patientId: { in: patientIds },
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

    await writeAuditTrail({ database: transaction, actorUserId: userId, action: "MEDICAL_REQUEST_CANCELLED", entityType: "MEDICAL_REQUEST", entityId: request.id,
      oldValues: { status: current.status }, newValues: { status: "CANCELLED" }, reason });

    return transaction.medicalRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: medicalRequestInclude,
    });
  });

  return serializeMedicalRequest(updated);
}
