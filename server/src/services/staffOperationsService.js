import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import {
  cancelPayMongoPaymentQr,
  expirePayMongoCheckoutBeforeChange,
  generatePayMongoPaymentQr,
  hasBlockingPayMongoCheckout,
  hasUnresolvedPayMongoQr,
  resolveUncertainPayMongoCheckout,
  syncPayMongoPaymentQr,
} from "./paymentService.js";
import { getStaffForUser } from "./staffService.js";
import { restorePatient } from "./patientArchiveService.js";
import { renderReportPdf } from "./reportPdfService.js";
import { hasMedicalRequestOnlineAccount } from "./medicalRequestService.js";

function fullName(person) {
  return [
    person.firstName,
    person.middleName,
    person.lastName,
    person.suffix,
  ]
    .filter(Boolean)
    .join(" ");
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function medicalRequestDoctorScope(doctorId) {
  return { OR: [{ doctorId }, { doctorId: null, appointment: { doctorId } }] };
}

function serializePayment(payment) {
  const priceRule = payment.doctorServicePriceRule ?? payment.servicePriceRule;
  const billedBaseItem = payment.lineItems?.find((item) => item.sortOrder === 0);
  const qrExpiresAt = payment.paymongoQrExpiresAt?.toISOString() ?? null;
  const qrGatewayStatus = String(payment.paymongoStatus ?? "").toLowerCase();
  const qrActive =
    payment.status !== "VERIFIED" &&
    Boolean(payment.paymongoQrGeneratedAt) &&
    Boolean(payment.paymongoPaymentIntentId) &&
    Boolean(payment.paymongoQrExpiresAt) &&
    payment.paymongoQrExpiresAt.getTime() > Date.now() &&
    ["awaiting_next_action", "processing"].includes(qrGatewayStatus);
  const requestDoctor = payment.medicalRequest?.doctor ?? payment.medicalRequest?.appointment?.doctor;

  return {
    id: payment.id,
    servicePriceRule: priceRule
      ? {
          id: priceRule.id,
          code: priceRule.code,
          name: billedBaseItem?.label ?? priceRule.name,
          amount: Number(billedBaseItem?.amount ?? priceRule.amount),
        }
      : null,
    subtotal: Number(payment.subtotal),
    totalDiscount: Number(payment.totalDiscount),
    amountDue: Number(payment.amountDue),
    amountPaid: Number(payment.amountPaid),
    method: payment.method,
    status: payment.status,
    paymentProvider: payment.paymentProvider,
    externalReference: payment.externalReference,
    paymongoCheckoutSessionId: payment.paymongoCheckoutSessionId,
    paymongoCheckoutUrl: payment.paymongoCheckoutUrl,
    paymongoPaymentId: payment.paymongoPaymentId,
    paymongoStatus: payment.paymongoStatus,
    paymentQr: payment.paymongoQrGeneratedAt
      ? {
          active: qrActive,
          expiresAt: qrExpiresAt,
          generatedAt: payment.paymongoQrGeneratedAt.toISOString(),
          status:
            payment.status === "VERIFIED"
              ? "paid"
              : qrActive
                ? "pending"
                : qrGatewayStatus === "failed"
                  ? "failed"
                  : "expired",
        }
      : null,
    isPosted: payment.isPosted,
    paidAt: payment.paidAt?.toISOString() ?? null,
    onsitePaymentRequestedAt:
      payment.onsitePaymentRequestedAt?.toISOString() ?? null,
    verifiedAt: payment.verifiedAt?.toISOString() ?? null,
    rejectionReason: payment.rejectionReason,
    lineItems: (payment.lineItems ?? []).map((item) => ({
      id: item.id,
      label: item.label,
      amount: Number(item.amount),
      quantity: item.quantity ?? 1,
      unitAmount: Number(item.amount) / (item.quantity ?? 1),
      sortOrder: item.sortOrder,
    })),
    appointment: payment.appointment
      ? {
          id: payment.appointment.id,
          appointmentDate: dateText(payment.appointment.appointmentDate),
          startTime: payment.appointment.startTime,
          endTime: payment.appointment.endTime,
          bookingPath: payment.appointment.bookingPath,
          status: payment.appointment.status,
          patient: {
            id: payment.appointment.patient.id,
            name: fullName(payment.appointment.patient),
            contactNumber: payment.appointment.patient.contactNumber,
          },
          doctor: {
            id: payment.appointment.doctor.id,
            name: fullName(payment.appointment.doctor),
          },
        }
      : null,
    medicalRequest: payment.medicalRequest
      ? {
          id: payment.medicalRequest.id,
          requestType: payment.medicalRequest.requestType,
          deliveryMethod: payment.medicalRequest.deliveryMethod ?? "ONLINE",
          createdAt: payment.medicalRequest.createdAt.toISOString(),
          serviceName: payment.lineItems?.find((item) => item.sortOrder === 0)?.label ?? null,
          status: payment.medicalRequest.status,
          preferredDate:
            payment.medicalRequest.preferredDate?.toISOString().slice(0, 10) ??
            "",
          patient: {
            id: payment.medicalRequest.patient.id,
            name: fullName(payment.medicalRequest.patient),
            contactNumber: payment.medicalRequest.patient.contactNumber,
          },
          doctor: requestDoctor
            ? {
                id: requestDoctor.id,
                name: fullName(requestDoctor),
              }
            : null,
        }
      : null,
  };
}

const paymentInclude = {
  appointment: {
    include: {
      patient: true,
      doctor: true,
    },
  },
  medicalRequest: {
    include: {
      patient: true,
      doctor: true,
      appointment: { include: { doctor: true } },
    },
  },
  servicePriceRule: true,
  doctorServicePriceRule: true,
  lineItems: {
    orderBy: { sortOrder: "asc" },
  },
};

async function writeAudit(userId, action, entityType, entityId, values, database = prisma) {
  await database.auditTrail.create({
    data: {
      actorUserId: userId,
      action,
      entityType,
      entityId,
      newValues: values,
    },
  });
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

function serializeServicePriceRule(rule) {
  return {
    id: rule.id,
    code: rule.code,
    name: rule.name,
    description: rule.description ?? "",
    amount: Number(rule.amount),
  };
}

export async function listActiveServicePriceRules(options = {}) {
  const doctorId = options.secretaryUserId
    ? (await getActiveSecretaryForUser(options.secretaryUserId)).assignedDoctorId
    : null;
  const rules = await (doctorId ? prisma.doctorServicePriceRule : prisma.servicePriceRule).findMany({
    where: {
      ...(doctorId ? { doctorId } : {}),
      isActive: true,
      ...(doctorId ? { removedAt: null } : {}),
      NOT: options.excludeMedicalRequestRules
        ? { code: { startsWith: "REQUEST_" } }
        : undefined,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: doctorId ? undefined : 200,
  });

  return rules.map(serializeServicePriceRule);
}

async function resolveBillingInput(input, doctorId, existing = null) {
  const selectedServiceIds = [...new Set(input.lineItems.map((item) => item.servicePriceRuleId).filter(Boolean))];
  const selectedServices = selectedServiceIds.length
    ? await prisma.doctorServicePriceRule.findMany({
        where: { id: { in: selectedServiceIds }, doctorId, isActive: true, removedAt: null },
        select: { id: true, name: true, amount: true },
      })
    : [];
  if (selectedServices.length !== selectedServiceIds.length) {
    throw new AppError("Select an active service for your assigned doctor.", 400);
  }
  const additionalLineItems = input.lineItems.map((item, index) => {
    const rule = selectedServices.find((service) => service.id === item.servicePriceRuleId);
    const quantity = item.quantity ?? 1;
    const unitCents = Math.round(Number(rule?.amount ?? item.amount) * 100);
    const totalCents = unitCents * quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999 ||
      !Number.isSafeInteger(totalCents) || unitCents <= 0 || totalCents > 100_000_000) {
      throw new AppError("Enter a valid service quantity and amount.", 400);
    }
    return {
      label: rule?.name ?? item.label.trim(),
      amount: totalCents / 100,
      quantity,
      sortOrder: index + 1,
    };
  });
  const additionalSubtotal = additionalLineItems.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100;
  const discountCents = Math.round(input.totalDiscount * 100);
  const totals = (subtotal) => {
    const subtotalCents = Math.round(subtotal * 100);
    if (subtotalCents > 100_000_000 || discountCents > subtotalCents) {
      throw new AppError(discountCents > subtotalCents ? "Discount cannot exceed the subtotal." : "The subtotal cannot exceed PHP 1,000,000.", 400);
    }
    return { subtotal: subtotalCents / 100, totalDiscount: discountCents / 100, amountDue: (subtotalCents - discountCents) / 100 };
  };

  if (!input.servicePriceRuleId) {
    const baseAmount = (Math.round(input.subtotal * 100) - Math.round(additionalSubtotal * 100)) / 100;
    if (baseAmount < 0) {
      throw new AppError("Additional services cannot exceed the subtotal.", 400);
    }

    return {
      servicePriceRuleId: null,
      doctorServicePriceRuleId: null,
      ...totals(input.subtotal),
      lineItems: [
        ...(baseAmount > 0
          ? [{ label: "Manual charge", amount: baseAmount, sortOrder: 0 }]
          : []),
        ...additionalLineItems,
      ],
    };
  }

  const savedRuleId = existing?.doctorServicePriceRuleId ?? existing?.servicePriceRuleId;
  if (savedRuleId === input.servicePriceRuleId) {
    if (existing.doctorServicePriceRuleId) {
      const ownedRule = await prisma.doctorServicePriceRule.findFirst({
        where: { id: savedRuleId, doctorId },
        select: { id: true },
      });
      if (!ownedRule) throw new AppError("Select a price rule for your assigned doctor.", 400);
    }
    const savedBaseItem = existing.lineItems.find((item) => item.sortOrder === 0);
    const savedAdditionalTotal = existing.lineItems
      .filter((item) => item.sortOrder > 0)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    const baseAmount = Number(savedBaseItem?.amount ?? existing.subtotal) -
      (savedBaseItem ? 0 : savedAdditionalTotal);
    const subtotal = (Math.round(baseAmount * 100) + Math.round(additionalSubtotal * 100)) / 100;
    return {
      servicePriceRuleId: existing.servicePriceRuleId,
      doctorServicePriceRuleId: existing.doctorServicePriceRuleId,
      ...totals(subtotal),
      lineItems: [
        { label: savedBaseItem?.label ?? "Saved service charge", amount: baseAmount, sortOrder: 0 },
        ...additionalLineItems,
      ],
    };
  }

  const rule = await prisma.doctorServicePriceRule.findFirst({
    where: {
      id: input.servicePriceRuleId,
      doctorId,
      isActive: true,
      removedAt: null,
    },
  });

  if (!rule) {
    throw new AppError("Select an active service price rule.", 400);
  }

  const subtotal = (Math.round(Number(rule.amount) * 100) + Math.round(additionalSubtotal * 100)) / 100;

  return {
    servicePriceRuleId: null,
    doctorServicePriceRuleId: rule.id,
    ...totals(subtotal),
    lineItems: [
      { label: rule.name, amount: Number(rule.amount), sortOrder: 0 },
      ...additionalLineItems,
    ],
  };
}

export async function listPayments(userId, query) {
  await getStaffForUser(userId);
  const sourceFilter = {
    APPOINTMENT: { appointment: { bookingPath: "APPOINTMENT" } },
    CONSULTATION: { appointmentId: { not: null } },
    SCHEDULE: { appointment: { bookingPath: "SCHEDULE" } },
    MEDICAL_REQUEST: { medicalRequestId: { not: null } },
  }[query.type];
  const payments = await prisma.paymentRecord.findMany({
    where: {
      status: query.status,
      ...sourceFilter,
      ...(query.doctorId ? {
        OR: [
          { appointment: { doctorId: query.doctorId } },
          { medicalRequest: medicalRequestDoctorScope(query.doctorId) },
        ],
      } : {}),
    },
    include: paymentInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 300,
  });
  return payments.map(serializePayment);
}

function secretaryPaymentSourceFilter(doctorId, query) {
  const bookingPathFilter = {
    APPOINTMENT: "APPOINTMENT",
    SCHEDULE: "SCHEDULE",
  }[query.type];
  const appointmentDate = query.date ? toDatabaseDate(query.date) : undefined;
  const appointmentPaymentFilter = {
    appointment: {
      doctorId,
      appointmentDate,
      bookingPath: bookingPathFilter,
    },
  };
  const medicalRequestPaymentFilter = {
    medicalRequest: {
      ...medicalRequestDoctorScope(doctorId),
      ...(appointmentDate ? { AND: [{ OR: [
        { appointment: { appointmentDate } },
        { appointmentId: null, createdAt: {
          gte: new Date(`${query.date}T00:00:00+08:00`),
          lt: new Date(new Date(`${query.date}T00:00:00+08:00`).getTime() + 86400000),
        } },
      ] }] } : {}),
    },
  };
  return {
    APPOINTMENT: appointmentPaymentFilter,
    CONSULTATION: appointmentPaymentFilter,
    SCHEDULE: appointmentPaymentFilter,
    MEDICAL_REQUEST: medicalRequestPaymentFilter,
  }[query.type] ?? {
    OR: [appointmentPaymentFilter, medicalRequestPaymentFilter],
  };
}

export async function listSecretaryPayments(userId, query) {
  const secretary = await getActiveSecretaryForUser(userId);
  const sourceFilter = secretaryPaymentSourceFilter(secretary.assignedDoctorId, query);

  const payments = await prisma.paymentRecord.findMany({
    where: {
      status: query.status,
      ...sourceFilter,
    },
    include: paymentInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 300,
  });
  return payments.map(serializePayment);
}

export async function listSecretaryPaymentHistory(userId, query) {
  const secretary = await getActiveSecretaryForUser(userId);
  const tokens = query.search
    .split(/\s+/)
    .map((token) => token.replace(/[.,]/g, ""))
    .filter(Boolean);
  const patientName = tokens.length > 0 ? {
    AND: tokens.map((token) => ({
      OR: ["firstName", "middleName", "lastName", "suffix"].map((field) => ({
        [field]: { contains: token, mode: "insensitive" },
      })),
    })),
  } : null;
  const where = {
    AND: [
      { status: "VERIFIED" },
      secretaryPaymentSourceFilter(secretary.assignedDoctorId, query),
      ...(patientName ? [{
        OR: [
          { appointment: { patient: patientName } },
          { medicalRequest: { patient: patientName } },
        ],
      }] : []),
    ],
  };
  const total = await prisma.paymentRecord.count({ where });
  const payments = await prisma.paymentRecord.findMany({
    where,
    include: paymentInclude,
    orderBy: [{ verifiedAt: "desc" }, { paidAt: "desc" }, { id: "desc" }],
    skip: (query.page - 1) * query.pageSize,
    take: query.pageSize,
  });
  return {
    payments: payments.map(serializePayment),
    pageInfo: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    },
  };
}

function secretaryCheckoutScope(doctorId) {
  return {
    OR: [
      { appointment: { doctorId } },
      { medicalRequest: medicalRequestDoctorScope(doctorId) },
    ],
  };
}

export async function listSecretaryCheckoutExceptions(userId, { cursor } = {}) {
  const secretary = await getActiveSecretaryForUser(userId);
  const scope = secretaryCheckoutScope(secretary.assignedDoctorId);
  if (cursor && !await prisma.paymentCheckoutSession.findFirst({
    where: { id: cursor, payment: { is: scope } },
    select: { id: true },
  })) {
    throw new AppError("Checkout exception page cursor is invalid.", 400);
  }
  const pageSize = 25;
  const rows = await prisma.paymentCheckoutSession.findMany({
    where: { reconciliationStatus: "PENDING", payment: { is: scope } },
    include: { payment: { include: paymentInclude } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: pageSize + 1,
  });
  const items = rows.slice(0, pageSize);
  const exceptions = items.map((item) => {
    const bill = serializePayment(item.payment);
    return {
      id: item.id,
      paymentId: item.paymentId,
      patientName: bill.appointment?.patient.name ?? bill.medicalRequest?.patient.name ?? "Unknown patient",
      context: bill.medicalRequest
        ? bill.medicalRequest.requestType.replaceAll("_", " ")
        : bill.appointment?.bookingPath === "SCHEDULE"
          ? "Clinic consultation"
          : "Appointment consultation",
      billStatus: bill.status,
      billAmountDue: bill.amountDue,
      expectedAmountCentavos: item.expectedAmountCentavos,
      expectedCurrency: item.expectedCurrency,
      paidAmountCentavos: item.paidAmountCentavos,
      paidCurrency: item.paidCurrency,
      paidAt: item.paidAt?.toISOString() ?? null,
      createdAt: item.createdAt.toISOString(),
      requestedAt: item.createdAt.toISOString(),
      checkoutSessionId: item.gatewaySessionId,
      gatewayPaymentId: item.gatewayPaymentId,
      reason: item.reconciliationReason,
    };
  });
  return {
    exceptions,
    nextCursor: rows.length > pageSize ? items.at(-1).id : null,
  };
}

export async function reviewSecretaryCheckoutException(
  userId, checkoutId, note, checkoutSessionId,
) {
  const secretary = await getActiveSecretaryForUser(userId);
  const reviewNote = String(note ?? "").trim();
  if (!reviewNote || reviewNote.length > 1000) {
    throw new AppError("Enter a review note of up to 1000 characters.", 400);
  }
  const uncertain = await prisma.paymentCheckoutSession.findFirst({
    where: {
      id: checkoutId,
      reconciliationReason: "CHECKOUT_OUTCOME_UNCERTAIN",
      payment: { is: secretaryCheckoutScope(secretary.assignedDoctorId) },
    },
  });
  if (uncertain) {
    return resolveUncertainPayMongoCheckout(
      userId, uncertain.paymentId, checkoutId, checkoutSessionId, reviewNote,
    );
  }
  await prisma.$transaction(async (transaction) => {
    const item = await transaction.paymentCheckoutSession.findFirst({
      where: {
        id: checkoutId,
        payment: { is: secretaryCheckoutScope(secretary.assignedDoctorId) },
      },
    });
    if (!item) {
      throw new AppError("Checkout reconciliation item not found.", 404);
    }
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${item.paymentId}::uuid FOR UPDATE
    `;
    const bill = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: item.paymentId },
    });
    const updated = await transaction.paymentCheckoutSession.updateMany({
      where: { id: checkoutId, reconciliationStatus: "PENDING" },
      data: {
        reconciliationStatus: "REVIEWED",
        reviewNote,
        reviewedById: userId,
        reviewedAt: new Date(),
      },
    });
    if (updated.count !== 1) {
      throw new AppError("This checkout has already been reviewed.", 409);
    }
    if ((bill.gatewayOperationKind === "EXPIRE_CHECKOUT" &&
         bill.paymongoCheckoutSessionId === item.gatewaySessionId) ||
        (bill.gatewayOperationKind === "CHECKOUT" &&
         bill.paymongoCheckoutSessionId !== item.gatewaySessionId &&
         item.lifecycle === "PAID_EXCEPTION" &&
         item.idempotencyKey &&
         !await transaction.paymentCheckoutSession.findFirst({
           where: {
             paymentId: bill.id,
             id: { not: item.id },
             lifecycle: { in: ["PREPARING", "CREATED"] },
           },
         }))) {
      await transaction.paymentRecord.update({
        where: { id: bill.id },
        data: {
          gatewayOperationToken: null,
          gatewayOperationKind: null,
          gatewayOperationStartedAt: null,
        },
      });
    }
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "PAYMONGO_CHECKOUT_EXCEPTION_REVIEWED",
        entityType: "PAYMENT",
        entityId: item.paymentId,
        newValues: {
          checkoutHistoryId: item.id,
          checkoutSessionId: item.gatewaySessionId,
          note: reviewNote,
        },
      },
    });
  });
  return { status: "REVIEWED" };
}

async function getScopedSecretaryPayment(userId, paymentId) {
  const secretary = await getActiveSecretaryForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      OR: [
        { appointment: { doctorId: secretary.assignedDoctorId } },
        {
          medicalRequest: {
            ...medicalRequestDoctorScope(secretary.assignedDoctorId),
          },
        },
      ],
    },
    include: paymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  return payment;
}

export async function generateSecretaryPaymentQr(userId, paymentId) {
  await getScopedSecretaryPayment(userId, paymentId);
  const qr = await generatePayMongoPaymentQr(userId, paymentId);
  const payment = await getScopedSecretaryPayment(userId, paymentId);
  return { payment: serializePayment(payment), qr };
}

export async function syncSecretaryPaymentQr(userId, paymentId) {
  await getScopedSecretaryPayment(userId, paymentId);
  const qr = await syncPayMongoPaymentQr(paymentId);
  const payment = await getScopedSecretaryPayment(userId, paymentId);
  return { payment: serializePayment(payment), qr };
}

export async function recordPayment(userId, appointmentId, input) {
  void appointmentId;
  void input;
  await getStaffForUser(userId);
  throw new AppError(
    "Appointment charges must be recorded by the Secretary.",
    403,
  );
}

export async function recordSecretaryPayment(userId, appointmentId, input) {
  const secretary = await getActiveSecretaryForUser(userId);
  const appointment = await prisma.appointment.findFirst({
    where: {
      id: appointmentId,
      doctorId: secretary.assignedDoctorId,
    },
    include: { patient: true },
  });

  if (!appointment) {
    throw new AppError("Appointment not found.", 404);
  }
  if (appointment.status === "CANCELLED") {
    throw new AppError("A cancelled appointment cannot be billed.", 409);
  }
  if (appointment.status !== "COMPLETED") {
    throw new AppError(
      "Record the consultation charge after the appointment is completed.",
      409,
    );
  }
  const existing = await prisma.paymentRecord.findUnique({
    where: { appointmentId },
    include: { lineItems: true },
  });
  if (existing?.status === "VERIFIED") {
    throw new AppError("A verified payment cannot be edited.", 409);
  }
  if (existing?.status === "REFUNDED") {
    throw new AppError("A refunded bill cannot be edited.", 409);
  }
  if (existing?.status === "PENDING_VERIFICATION") {
    throw new AppError(
      "A payment pending verification cannot be edited.",
      409,
    );
  }

  const billing = await resolveBillingInput(input, secretary.assignedDoctorId, existing);
  const amountDue = billing.amountDue;
  const fullyDiscounted = billing.subtotal > 0 && amountDue === 0;
  if (fullyDiscounted && input.amountPaid > 0) {
    throw new AppError("A fully discounted bill cannot record received payment.", 400);
  }
  if (input.amountPaid > 0 && input.amountPaid < amountDue) {
    throw new AppError("Onsite payments must cover the full amount due.", 400);
  }

  const onsitePaymentSubmitted = input.amountPaid > 0;
  const onsitePaymentRecordedAt = onsitePaymentSubmitted ? new Date() : null;
  const status = onsitePaymentSubmitted || fullyDiscounted ? "VERIFIED" : "UNPAID";
  const verifiedAt = status === "VERIFIED" ? new Date() : null;

  if (existing?.paymongoQrGeneratedAt) {
    await cancelPayMongoPaymentQr(
      userId,
      existing.id,
      onsitePaymentSubmitted
        ? "Clinic-received payment recorded"
        : "Posted bill changed",
    );
  }
  if (existing?.paymongoCheckoutSessionId) {
    await expirePayMongoCheckoutBeforeChange(
      userId,
      existing.id,
      onsitePaymentSubmitted ? "Clinic-received payment recorded" : "Posted bill changed",
    );
  }

  let paymentId;
  try {
    paymentId = await prisma.$transaction(async (transaction) => {
      if (status === "UNPAID") {
        await restorePatient({ actorUserId: userId }, appointment.patientId, {
          automatic: true,
          database: transaction,
          missingIsError: false,
        });
      }
      if (existing) {
        await transaction.$queryRaw`
          SELECT "id" FROM "Payment" WHERE "id" = ${existing.id}::uuid FOR UPDATE
        `;
      }
      const current = await transaction.paymentRecord.findUnique({
        where: { appointmentId },
      });
      if (["VERIFIED", "PENDING_VERIFICATION", "REFUNDED"].includes(current?.status)) {
        throw new AppError("This payment changed while the bill was being posted. Refresh the payment list.", 409);
      }
      if (current?.gatewayOperationToken) {
        throw new AppError("An online payment change is in progress. Retry after it is resolved.", 409);
      }
      if (current && await transaction.paymentCheckoutSession.count({
        where: { paymentId: current.id, reconciliationStatus: "PENDING" },
      }) > 0) {
        throw new AppError("A checkout payment needs secretary reconciliation before this bill can change.", 409);
      }
      if (await hasBlockingPayMongoCheckout(transaction, current) || hasUnresolvedPayMongoQr(current)) {
        throw new AppError("Resolve the active online payment before changing this bill.", 409);
      }
      const payment = await transaction.paymentRecord.upsert({
        where: { appointmentId },
        update: {
          servicePriceRuleId: billing.servicePriceRuleId,
          doctorServicePriceRuleId: billing.doctorServicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
          method: fullyDiscounted ? "FULL_DISCOUNT" : onsitePaymentSubmitted ? input.method : "CASH",
          status,
          paymentProvider: onsitePaymentSubmitted
            ? input.paymentProvider || null
            : null,
          externalReference: onsitePaymentSubmitted
            ? input.externalReference || null
            : null,
          paymongoCheckoutSessionId: null,
          paymongoCheckoutUrl: null,
          paymongoPaymentId: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoWebhookEventId: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          billRevision: { increment: 1 },
          paidAt: onsitePaymentRecordedAt,
          onsitePaymentRequestedAt: null,
          recordedById: userId,
          isPosted: true,
          verifiedById: status === "VERIFIED" ? userId : null,
          verifiedAt,
          rejectionReason: null,
          lineItems: {
            deleteMany: {},
            create: billing.lineItems,
          },
        },
        create: {
          appointmentId,
          servicePriceRuleId: billing.servicePriceRuleId,
          doctorServicePriceRuleId: billing.doctorServicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
          method: fullyDiscounted ? "FULL_DISCOUNT" : onsitePaymentSubmitted ? input.method : "CASH",
          paymentProvider: onsitePaymentSubmitted
            ? input.paymentProvider || null
            : null,
          externalReference: onsitePaymentSubmitted
            ? input.externalReference || null
            : null,
          paymongoCheckoutSessionId: null,
          paymongoCheckoutUrl: null,
          paymongoPaymentId: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoWebhookEventId: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          paidAt: onsitePaymentRecordedAt,
          onsitePaymentRequestedAt: null,
          recordedById: userId,
          isPosted: true,
          status,
          verifiedById: status === "VERIFIED" ? userId : null,
          verifiedAt,
          lineItems: {
            create: billing.lineItems,
          },
        },
      });
      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: fullyDiscounted
            ? "Bill settled by full discount"
            : onsitePaymentSubmitted ? "Onsite payment verified" : current?.isPosted ? "Your bill was updated" : "Your bill is ready",
          message: fullyDiscounted
            ? "Your bill was fully discounted. No payment was received or required."
            : onsitePaymentSubmitted
              ? `Your onsite payment of PHP ${Number(input.amountPaid).toFixed(2)} was recorded and verified.`
              : `Your ${current?.isPosted ? "updated bill" : "bill"} is ready in Payments. The amount due is PHP ${amountDue.toFixed(2)}.`,
          sentAt: new Date(),
        },
      });
      await writeAudit(userId, fullyDiscounted ? "PAYMENT_FULL_DISCOUNT_SETTLED" : "PAYMENT_RECORDED", "PAYMENT", payment.id, {
        servicePriceRuleId: billing.servicePriceRuleId,
        doctorServicePriceRuleId: billing.doctorServicePriceRuleId,
        amountDue,
        amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
        lineItems: billing.lineItems,
        status,
        verifiedOnRecord: status === "VERIFIED",
      }, transaction);
      return payment.id;
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That external payment reference is already recorded.",
        409,
      );
    }
    throw error;
  }

  const payment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  return serializePayment(payment);
}

export async function recordSecretaryMedicalRequestPayment(
  userId,
  medicalRequestId,
  input,
) {
  const secretary = await getActiveSecretaryForUser(userId);
  const request = await prisma.medicalRequest.findFirst({
    where: {
      id: medicalRequestId,
      ...medicalRequestDoctorScope(secretary.assignedDoctorId),
    },
    include: {
      patient: { include: { user: true } },
      appointment: { include: { doctor: true } },
    },
  });

  if (!request) {
    throw new AppError("Medical request not found.", 404);
  }
  if (["CANCELLED", "REJECTED", "RELEASED"].includes(request.status)) {
    throw new AppError(
      "Cancelled, rejected, or released medical requests cannot be billed.",
      409,
    );
  }

  const existing = await prisma.paymentRecord.findUnique({
    where: { medicalRequestId },
    include: { lineItems: true },
  });
  if (existing?.status === "VERIFIED") {
    throw new AppError("A verified payment cannot be edited.", 409);
  }
  if (existing?.status === "REFUNDED") {
    throw new AppError("A refunded bill cannot be edited.", 409);
  }
  if (existing?.status === "PENDING_VERIFICATION") {
    throw new AppError(
      "A payment pending verification cannot be edited.",
      409,
    );
  }

  const billing = await resolveBillingInput(input, secretary.assignedDoctorId, existing);
  const amountDue = billing.amountDue;
  const fullyDiscounted = billing.subtotal > 0 && amountDue === 0;
  if (fullyDiscounted && input.amountPaid > 0) {
    throw new AppError("A fully discounted bill cannot record received payment.", 400);
  }
  if (input.amountPaid > 0 && input.amountPaid < amountDue) {
    throw new AppError("Onsite payments must cover the full amount due.", 400);
  }

  const onsitePaymentSubmitted = input.amountPaid > 0;
  const onsitePaymentRecordedAt = onsitePaymentSubmitted ? new Date() : null;
  const status = onsitePaymentSubmitted || fullyDiscounted ? "VERIFIED" : "UNPAID";
  const verifiedAt = status === "VERIFIED" ? new Date() : null;

  if (existing?.paymongoQrGeneratedAt) {
    await cancelPayMongoPaymentQr(
      userId,
      existing.id,
      onsitePaymentSubmitted
        ? "Clinic-received payment recorded"
        : "Posted bill changed",
    );
  }
  if (existing?.paymongoCheckoutSessionId) {
    await expirePayMongoCheckoutBeforeChange(
      userId,
      existing.id,
      onsitePaymentSubmitted ? "Clinic-received payment recorded" : "Posted bill changed",
    );
  }

  let paymentId;
  try {
    paymentId = await prisma.$transaction(async (transaction) => {
      if (status === "UNPAID") {
        await restorePatient({ actorUserId: userId }, request.patientId, {
          automatic: true,
          database: transaction,
          missingIsError: false,
        });
      }
      if (existing) {
        await transaction.$queryRaw`
          SELECT "id" FROM "Payment" WHERE "id" = ${existing.id}::uuid FOR UPDATE
        `;
      }
      const current = await transaction.paymentRecord.findUnique({
        where: { medicalRequestId },
      });
      if (["VERIFIED", "PENDING_VERIFICATION", "REFUNDED"].includes(current?.status)) {
        throw new AppError("This payment changed while the bill was being posted. Refresh the payment list.", 409);
      }
      if (current?.gatewayOperationToken) {
        throw new AppError("An online payment change is in progress. Retry after it is resolved.", 409);
      }
      if (current && await transaction.paymentCheckoutSession.count({
        where: { paymentId: current.id, reconciliationStatus: "PENDING" },
      }) > 0) {
        throw new AppError("A checkout payment needs secretary reconciliation before this bill can change.", 409);
      }
      if (await hasBlockingPayMongoCheckout(transaction, current) || hasUnresolvedPayMongoQr(current)) {
        throw new AppError("Resolve the active online payment before changing this bill.", 409);
      }
      const payment = await transaction.paymentRecord.upsert({
        where: { medicalRequestId },
        update: {
          servicePriceRuleId: billing.servicePriceRuleId,
          doctorServicePriceRuleId: billing.doctorServicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
          method: fullyDiscounted ? "FULL_DISCOUNT" : onsitePaymentSubmitted ? input.method : "CASH",
          status,
          paymentProvider: onsitePaymentSubmitted
            ? input.paymentProvider || null
            : null,
          externalReference: onsitePaymentSubmitted
            ? input.externalReference || null
            : null,
          paymongoCheckoutSessionId: null,
          paymongoCheckoutUrl: null,
          paymongoPaymentId: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoWebhookEventId: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          billRevision: { increment: 1 },
          paidAt: onsitePaymentRecordedAt,
          onsitePaymentRequestedAt: null,
          recordedById: userId,
          isPosted: true,
          verifiedById: status === "VERIFIED" ? userId : null,
          verifiedAt,
          rejectionReason: null,
          lineItems: {
            deleteMany: {},
            create: billing.lineItems,
          },
        },
        create: {
          medicalRequestId,
          servicePriceRuleId: billing.servicePriceRuleId,
          doctorServicePriceRuleId: billing.doctorServicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
          method: fullyDiscounted ? "FULL_DISCOUNT" : onsitePaymentSubmitted ? input.method : "CASH",
          paymentProvider: onsitePaymentSubmitted
            ? input.paymentProvider || null
            : null,
          externalReference: onsitePaymentSubmitted
            ? input.externalReference || null
            : null,
          paymongoCheckoutSessionId: null,
          paymongoCheckoutUrl: null,
          paymongoPaymentId: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoWebhookEventId: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          paidAt: onsitePaymentRecordedAt,
          onsitePaymentRequestedAt: null,
          recordedById: userId,
          isPosted: true,
          status,
          verifiedById: status === "VERIFIED" ? userId : null,
          verifiedAt,
          lineItems: {
            create: billing.lineItems,
          },
        },
      });

      if (hasMedicalRequestOnlineAccount(request.patient)) await transaction.notification.create({
        data: {
          userId: request.patient.userId,
          appointmentId: request.appointmentId,
          medicalRequestId,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: fullyDiscounted
            ? "Medical request bill settled by full discount"
            : onsitePaymentSubmitted ? "Medical request onsite payment verified" : current?.isPosted ? "Your bill was updated" : "Your bill is ready",
          message: fullyDiscounted
            ? "Your medical request bill was fully discounted. No payment was received or required."
            : onsitePaymentSubmitted
              ? `Your onsite medical request payment of PHP ${Number(input.amountPaid).toFixed(2)} was recorded and verified. The secretary can now send your prepared copy or give it to you at the hospital.`
              : `Your medical request amount due is PHP ${amountDue.toFixed(2)}.`,
          sentAt: new Date(),
        },
      });

      await writeAudit(userId, fullyDiscounted ? "PAYMENT_FULL_DISCOUNT_SETTLED" : "PAYMENT_RECORDED", "PAYMENT", payment.id, {
        medicalRequestId,
        servicePriceRuleId: billing.servicePriceRuleId,
        doctorServicePriceRuleId: billing.doctorServicePriceRuleId,
        amountDue,
        amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
        lineItems: billing.lineItems,
        status,
        verifiedOnRecord: status === "VERIFIED",
      }, transaction);
      return payment.id;
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That external payment reference is already recorded.",
        409,
      );
    }
    throw error;
  }

  const payment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  return serializePayment(payment);
}

async function verifyPaymentRecord(userId, payment, input) {
  if (payment.status !== "PENDING_VERIFICATION") {
    throw new AppError(
      "Only payments pending verification can be reviewed.",
      409,
    );
  }
  if (
    input.status === "VERIFIED" &&
    Number(payment.amountPaid) < Number(payment.amountDue)
  ) {
    throw new AppError("The full amount due must be paid before verification.", 409);
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        status: input.status,
        verifiedById: userId,
        verifiedAt: new Date(),
        rejectionReason:
          input.status === "REJECTED" ? input.rejectionReason : null,
      },
    });
    const patientUserId =
      payment.appointment?.patient.userId ??
      payment.medicalRequest?.patient.userId;
    if (!patientUserId) {
      throw new AppError("Payment patient could not be identified.", 409);
    }

    await transaction.notification.create({
      data: {
        userId: patientUserId,
        appointmentId: payment.appointmentId,
        medicalRequestId: payment.medicalRequestId,
        type: payment.medicalRequestId ? "GENERAL" : "APPOINTMENT_UPDATED",
        channel: "IN_APP",
        status: "SENT",
        title:
          input.status === "VERIFIED"
            ? "Payment verified"
            : "Payment verification rejected",
        message:
          input.status === "VERIFIED"
            ? payment.medicalRequestId
              ? "Your medical request payment has been verified. The secretary can now send your prepared copy or give it to you at the hospital."
              : "Your OPD payment has been verified."
            : `Payment verification was rejected: ${input.rejectionReason}`,
        sentAt: new Date(),
      },
    });
    await writeAudit(userId, "PAYMENT_VERIFIED", "PAYMENT", payment.id, {
      status: input.status,
    }, transaction);
  });

  const updated = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: payment.id },
    include: paymentInclude,
  });
  return serializePayment(updated);
}

export async function verifyPayment(userId, paymentId, input) {
  void paymentId;
  void input;
  await getStaffForUser(userId);
  throw new AppError("Payment review is handled by the Secretary.", 403);
}

export async function verifySecretaryPayment(userId, paymentId, input) {
  const secretary = await getActiveSecretaryForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      OR: [
        { appointment: { doctorId: secretary.assignedDoctorId } },
        {
          medicalRequest: {
            ...medicalRequestDoctorScope(secretary.assignedDoctorId),
          },
        },
      ],
    },
    include: paymentInclude,
  });
  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }
  return verifyPaymentRecord(userId, payment, input);
}

function exportDirectory() {
  return path.resolve(process.cwd(), env.EXPORT_DIRECTORY);
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(headers, rows) {
  const lines = [
    headers.map((header) => csvEscape(header.label)).join(","),
    ...rows.map((row) =>
      headers.map((header) => csvEscape(row[header.key])).join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

function appointmentDateFilter(filters) {
  if (!filters.dateFrom && !filters.dateTo) return undefined;
  return {
    ...(filters.dateFrom
      ? { gte: toDatabaseDate(filters.dateFrom) }
      : {}),
    ...(filters.dateTo ? { lte: toDatabaseDate(filters.dateTo) } : {}),
  };
}

function paymentRecordDateFilter(filters) {
  if (!filters.dateFrom && !filters.dateTo) return undefined;
  const businessMidnight = (date) => new Date(`${date}T00:00:00+08:00`);
  return {
    ...(filters.dateFrom ? { gte: businessMidnight(filters.dateFrom) } : {}),
    ...(filters.dateTo
      ? { lt: new Date(businessMidnight(filters.dateTo).getTime() + 24 * 60 * 60 * 1000) }
      : {}),
  };
}

async function buildReport(type, filters) {
  const dateFilter = appointmentDateFilter(filters);

  if (type === "APPOINTMENTS" || type === "PATIENT_VISITS") {
    const completedOnly = type === "PATIENT_VISITS";
    const appointments = await prisma.appointment.findMany({
      where: {
        appointmentDate: dateFilter,
        status: completedOnly ? "COMPLETED" : undefined,
      },
      include: { patient: true, doctor: true },
      orderBy: [{ appointmentDate: "asc" }, { startTime: "asc" }],
    });
    const sharedHeaders = [
      { key: "date", label: "Date" },
      { key: "time", label: "Time" },
      { key: "patient", label: "Patient" },
      { key: "doctor", label: "Doctor" },
      { key: "source", label: "Source" },
    ];
    const sharedRow = (appointment) => ({
      date: dateText(appointment.appointmentDate),
      time: `${appointment.startTime}-${appointment.endTime}`,
      patient: fullName(appointment.patient),
      doctor: fullName(appointment.doctor),
      source: appointment.source,
    });

    if (completedOnly) {
      return {
        headers: [...sharedHeaders, { key: "diagnosis", label: "Diagnosis" }],
        rows: appointments.map((appointment) => ({
          ...sharedRow(appointment),
          diagnosis: appointment.diagnosis ?? "",
        })),
      };
    }

    return {
      headers: [...sharedHeaders, { key: "status", label: "Status" }],
      rows: appointments.map((appointment) => ({
        ...sharedRow(appointment),
        status: appointment.status,
      })),
    };
  }

  if (type === "QUEUE") {
    const queues = await prisma.queue.findMany({
      where: { queueSession: { queueDate: dateFilter } },
      include: {
        patient: true,
        priorityRequest: true,
        queueSession: { include: { doctor: true } },
      },
      orderBy: { checkedInAt: "asc" },
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "doctor", label: "Doctor" },
        { key: "number", label: "Queue Number" },
        { key: "patient", label: "Patient" },
        { key: "status", label: "Status" },
        { key: "priority", label: "Priority Category" },
        { key: "verification", label: "Priority Verification" },
      ],
      rows: queues.map((queue) => ({
        date: dateText(queue.queueSession.queueDate),
        doctor: fullName(queue.queueSession.doctor),
        number: queue.queueNumber,
        patient: fullName(queue.patient),
        status: queue.status,
        priority: queue.priorityRequest?.category ?? "",
        verification: queue.priorityRequest?.status ?? "",
      })),
    };
  }

  if (type === "PAYMENTS") {
    const payments = await prisma.paymentRecord.findMany({
      where: { createdAt: paymentRecordDateFilter(filters) },
      include: paymentInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      headers: [
        { key: "date", label: "Record Date" },
        { key: "patient", label: "Patient" },
        { key: "doctor", label: "Doctor" },
        { key: "due", label: "Amount Due", align: "right" },
        { key: "paid", label: "Amount Paid", align: "right" },
        { key: "method", label: "Method" },
        { key: "status", label: "Status" },
      ],
      rows: payments.map((payment) => {
        const patient = payment.appointment?.patient ?? payment.medicalRequest?.patient;
        const doctor = payment.appointment?.doctor ?? payment.medicalRequest?.doctor ?? payment.medicalRequest?.appointment?.doctor;
        return {
          date: getBusinessDateText(payment.createdAt),
          patient: patient ? fullName(patient) : "Unknown patient",
          doctor: doctor ? fullName(doctor) : "",
          due: Number(payment.amountDue).toFixed(2),
          paid: Number(payment.amountPaid).toFixed(2),
          method: payment.method,
          status: payment.status,
        };
      }),
    };
  }

  const schedules = await prisma.doctorSchedule.findMany({
    include: { doctor: true },
    orderBy: [{ doctor: { lastName: "asc" } }, { dayOfWeek: "asc" }],
  });
  return {
    headers: [
      { key: "doctor", label: "Doctor" },
      { key: "day", label: "Day" },
      { key: "start", label: "Start Time" },
      { key: "end", label: "End Time" },
      { key: "slot", label: "Slot Minutes" },
      { key: "capacity", label: "Patients Per Slot" },
      { key: "active", label: "Active" },
    ],
    rows: schedules.map((schedule) => ({
      doctor: fullName(schedule.doctor),
      day: schedule.dayOfWeek,
      start: schedule.startTime,
      end: schedule.endTime,
      slot: schedule.slotDurationMinutes,
      capacity: schedule.maxPatients,
      active: schedule.isActive ? "Yes" : "No",
    })),
  };
}

function serializeReport(report) {
  return {
    id: report.id,
    type: report.type,
    format: report.format,
    status: report.status,
    filters: report.filters,
    fileName: report.fileName,
    errorMessage: report.errorMessage,
    createdAt: report.createdAt.toISOString(),
    generatedAt: report.generatedAt?.toISOString() ?? null,
  };
}

export async function listReports(userId, query) {
  await getStaffForUser(userId);
  const reports = await prisma.report.findMany({
    where: {
      generatedById: userId,
      type: query.type,
      format: query.format,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    cursor: query.cursor ? { id: query.cursor } : undefined,
    skip: query.cursor ? 1 : 0,
    take: query.limit + 1,
  });
  const page = reports.slice(0, query.limit);
  const summary = query.summary === "true"
    ? { readyCount: await prisma.report.count({
        where: { generatedById: userId, status: "READY" },
      }) }
    : null;
  return {
    reports: page.map(serializeReport),
    nextCursor: reports.length > query.limit ? page.at(-1)?.id ?? null : null,
    ...(summary ? { summary } : {}),
  };
}

export async function createReport(userId, input) {
  const staff = await getStaffForUser(userId);
  const filters = {
    dateFrom: input.dateFrom || null,
    dateTo: input.dateTo || null,
  };
  const format = input.format ?? "CSV";
  const record = await prisma.report.create({
    data: {
      type: input.type,
      format,
      filters,
      generatedById: userId,
    },
  });

  try {
    const exportData = await buildReport(input.type, filters);
    const directory = exportDirectory();
    await fs.mkdir(directory, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
    const extension = format === "PDF" ? "pdf" : "csv";
    const fileName = `${input.type.toLowerCase()}-${stamp}.${extension}`;
    const storagePath = path.join(directory, fileName);
    if (format === "PDF") {
      await renderReportPdf({
        type: input.type,
        headers: exportData.headers,
        rows: exportData.rows,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        generatedBy: { name: fullName(staff), position: staff.position },
        storagePath,
      });
    } else {
      await fs.writeFile(
        storagePath,
        toCsv(exportData.headers, exportData.rows),
        "utf8",
      );
    }
    const updated = await prisma.report.update({
      where: { id: record.id },
      data: {
        status: "READY",
        fileName,
        storagePath,
        generatedAt: new Date(),
      },
    });
    await writeAudit(userId, "REPORT_GENERATED", "REPORT", record.id, {
      type: input.type,
      format,
      rows: exportData.rows.length,
    });
    return serializeReport(updated);
  } catch (error) {
    await prisma.report.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        errorMessage: String(error.message).slice(0, 500),
      },
    });
    throw error;
  }
}

export async function getReportDownload(userId, reportId) {
  await getStaffForUser(userId);
  const report = await prisma.report.findFirst({
    where: { id: reportId, generatedById: userId, status: "READY" },
  });
  if (!report?.storagePath || !report.fileName) {
    throw new AppError("Completed report not found.", 404);
  }
  const directory = exportDirectory();
  const resolvedPath = path.resolve(report.storagePath);
  if (!resolvedPath.startsWith(`${directory}${path.sep}`)) {
    throw new AppError("The report path is invalid.", 400);
  }
  try {
    await fs.access(resolvedPath);
  } catch {
    throw new AppError("The report file is no longer available.", 404);
  }
  return { fileName: report.fileName, storagePath: resolvedPath, format: report.format };
}
