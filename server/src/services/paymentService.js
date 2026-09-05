import crypto from "node:crypto";
import { AppError } from "../common/utils/AppError.js";
import { env, payMongoEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { getPatientForUser } from "./patientService.js";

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

function toCentavos(value) {
  return Math.round(Number(value) * 100);
}

function fromCentavos(value) {
  return Number(value ?? 0) / 100;
}

function unixSecondsToDate(value) {
  return value ? new Date(value * 1000) : new Date();
}

function paymentSourceLabel(payment) {
  if (payment.medicalRequestId) {
    return "Medical request";
  }

  return payment.appointment?.bookingPath === "SCHEDULE"
    ? "OPD by-schedule consultation"
    : "OPD consultation";
}

function paymentMethodFromPayMongo(sourceType) {
  const type = sourceType?.toLowerCase();
  if (type === "card") {
    return "CARD";
  }
  if (["gcash", "grab_pay", "paymaya", "maya"].includes(type)) {
    return "E_WALLET";
  }
  return "ONLINE";
}

function payMongoHeaders() {
  if (!payMongoEnv.isConfigured) {
    throw new AppError(
      "Online payment is not configured yet. Add the payment gateway keys first.",
      503,
    );
  }

  return {
    Authorization: `Basic ${Buffer.from(`${env.PAYMONGO_SECRET_KEY}:`).toString("base64")}`,
    "Content-Type": "application/json",
  };
}

function payMongoLineItems(payment) {
  const items = payment.lineItems?.length
    ? payment.lineItems
    : [{ label: paymentSourceLabel(payment), amount: payment.amountDue }];

  return items.map((item) => ({
    amount: toCentavos(item.amount),
    currency: "PHP",
    name: item.label,
    quantity: 1,
  }));
}

function parsePayMongoSignatureHeader(header) {
  return Object.fromEntries(
    String(header ?? "")
      .split(",")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value),
  );
}

function verifyPayMongoWebhookSignature(rawBody, signatureHeader) {
  if (!payMongoEnv.hasWebhookSecret) {
    throw new AppError(
      "Payment webhook is not configured yet. Add the webhook secret first.",
      503,
    );
  }

  const signature = parsePayMongoSignatureHeader(signatureHeader);
  const timestamp = signature.t;
  const modeSignature = env.PAYMONGO_SECRET_KEY?.startsWith("sk_live")
    ? signature.li
    : signature.te;

  if (!timestamp || !modeSignature) {
    throw new AppError("Payment webhook signature is missing.", 401);
  }

  const expected = crypto
    .createHmac("sha256", env.PAYMONGO_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(modeSignature);

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    throw new AppError("Payment webhook signature is invalid.", 401);
  }
}

function getPayMongoEvent(payload) {
  const data = payload?.data ?? {};
  const eventType =
    data.type ??
    data.attributes?.type ??
    data.attributes?.event_type ??
    payload.type ??
    "";
  const checkoutSession =
    data.data ??
    data.attributes?.data ??
    (data.resource === "checkout_session" || data.type === "checkout_session"
      ? data
      : null);
  const checkoutAttributes = checkoutSession?.attributes ?? checkoutSession ?? {};
  const payments =
    checkoutAttributes.payments ??
    checkoutAttributes.payment_intent?.attributes?.payments ??
    [];
  const paidPayment =
    payments.find((payment) => payment.attributes?.status === "paid") ??
    payments[0] ??
    null;
  const paidAttributes = paidPayment?.attributes ?? {};

  return {
    eventId:
      data.id ??
      payload.id ??
      `${eventType}:${checkoutSession?.id ?? "unknown"}:${paidPayment?.id ?? "unknown"}`,
    eventType,
    checkoutSessionId: checkoutSession?.id,
    checkoutStatus: checkoutAttributes.status,
    metadata: checkoutAttributes.metadata ?? {},
    payment: paidPayment,
    paymentAttributes: paidAttributes,
  };
}

async function fetchPayMongoCheckoutSession(checkoutSessionId) {
  const response = await fetch(
    `${env.PAYMONGO_API_BASE_URL}/checkout_sessions/${checkoutSessionId}`,
    {
      headers: payMongoHeaders(),
    },
  );
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new AppError(
      "Online payment status could not be checked.",
      response.status,
      body,
    );
  }

  if (!body.data?.id) {
    throw new AppError("Online payment status response was incomplete.", 502);
  }

  return body.data;
}

async function applyPayMongoPayment(payment, event, auditAction) {
  if (event.paymentAttributes.status !== "paid") {
    return {
      processed: false,
      paymentId: payment.id,
      reason: "Online payment is not paid yet.",
    };
  }

  if (
    payment.status === "VERIFIED" &&
    payment.paymongoPaymentId === event.payment?.id
  ) {
    return { processed: true, paymentId: payment.id, duplicate: true };
  }

  const paidAmount = fromCentavos(event.paymentAttributes.amount);
  const paidAt = unixSecondsToDate(event.paymentAttributes.paid_at);
  const sourceType = event.paymentAttributes.source?.type;
  const isFullyPaid = paidAmount >= Number(payment.amountDue);
  const patientUserId =
    payment.appointment?.patient.userId ?? payment.medicalRequest?.patient.userId;

  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        amountPaid: paidAmount,
        method: paymentMethodFromPayMongo(sourceType),
        status: isFullyPaid ? "VERIFIED" : "PENDING_VERIFICATION",
        paymentProvider: "PayMongo",
        externalReference: event.payment?.id ?? event.checkoutSessionId,
        paymongoPaymentId: event.payment?.id ?? null,
        paymongoPaymentIntentId:
          event.paymentAttributes.payment_intent_id ?? null,
        paymongoStatus: isFullyPaid
          ? "paid"
          : (event.paymentAttributes.status ?? event.checkoutStatus ?? "paid"),
        paymongoWebhookEventId: event.eventId ?? payment.paymongoWebhookEventId,
        paidAt,
        onsitePaymentRequestedAt: null,
        verifiedById: null,
        verifiedAt: isFullyPaid ? new Date() : null,
        rejectionReason: null,
      },
    });

    if (patientUserId) {
      await transaction.notification.create({
        data: {
          userId: patientUserId,
          appointmentId: payment.appointmentId,
          medicalRequestId: payment.medicalRequestId,
          type: payment.medicalRequestId ? "GENERAL" : "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: isFullyPaid
            ? "Online payment verified"
            : "Online payment needs review",
          message: isFullyPaid
            ? "Your online payment has been verified."
            : "Your online payment was received but needs secretary review.",
          sentAt: new Date(),
        },
      });
    }

    await transaction.auditTrail.create({
      data: {
        action: auditAction,
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          eventId: event.eventId ?? null,
          checkoutSessionId: event.checkoutSessionId,
          paymentId: event.payment?.id ?? null,
          status: isFullyPaid ? "VERIFIED" : "PENDING_VERIFICATION",
          amountPaid: paidAmount,
        },
      },
    });
  });

  return { processed: true, paymentId: payment.id };
}

function serializePatientPayment(payment) {
  return {
    id: payment.id,
    servicePriceRule: payment.servicePriceRule
      ? {
          id: payment.servicePriceRule.id,
          code: payment.servicePriceRule.code,
          name: payment.servicePriceRule.name,
        }
      : null,
    subtotal: Number(payment.subtotal),
    totalDiscount: Number(payment.totalDiscount),
    amountDue: Number(payment.amountDue),
    amountPaid: Number(payment.amountPaid),
    method: payment.method,
    status: payment.status,
    paymentProvider: payment.paymentProvider ?? "",
    externalReference: payment.externalReference ?? "",
    paymongoCheckoutSessionId: payment.paymongoCheckoutSessionId ?? "",
    paymongoCheckoutUrl: payment.paymongoCheckoutUrl ?? "",
    paymongoPaymentId: payment.paymongoPaymentId ?? "",
    paymongoStatus: payment.paymongoStatus ?? "",
    paidAt: payment.paidAt?.toISOString() ?? null,
    onsitePaymentRequestedAt:
      payment.onsitePaymentRequestedAt?.toISOString() ?? null,
    verifiedAt: payment.verifiedAt?.toISOString() ?? null,
    rejectionReason: payment.rejectionReason ?? "",
    lineItems: (payment.lineItems ?? []).map((item) => ({
      id: item.id,
      label: item.label,
      amount: Number(item.amount),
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
          doctor: {
            id: payment.appointment.doctor.id,
            name: fullName(payment.appointment.doctor),
            specialization: payment.appointment.doctor.specialization,
            roomNumber: payment.appointment.doctor.roomNumber,
          },
        }
      : null,
    medicalRequest: payment.medicalRequest
      ? {
          id: payment.medicalRequest.id,
          requestType: payment.medicalRequest.requestType,
          status: payment.medicalRequest.status,
          preferredDate:
            payment.medicalRequest.preferredDate?.toISOString().slice(0, 10) ??
            "",
          doctor: payment.medicalRequest.appointment?.doctor
            ? {
                id: payment.medicalRequest.appointment.doctor.id,
                name: fullName(payment.medicalRequest.appointment.doctor),
                specialization:
                  payment.medicalRequest.appointment.doctor.specialization,
                roomNumber:
                  payment.medicalRequest.appointment.doctor.roomNumber,
              }
            : null,
        }
      : null,
  };
}

const patientPaymentInclude = {
  appointment: {
    include: {
      doctor: true,
    },
  },
  medicalRequest: {
    include: {
      patient: { include: { user: true } },
      appointment: { include: { doctor: true } },
    },
  },
  servicePriceRule: true,
  lineItems: {
    orderBy: { sortOrder: "asc" },
  },
};

const payMongoPaymentInclude = {
  appointment: {
    include: {
      patient: { include: { user: true } },
    },
  },
  medicalRequest: {
    include: {
      patient: { include: { user: true } },
    },
  },
};

export async function listPatientPayments(userId) {
  const patient = await getPatientForUser(userId);
  const payments = await prisma.paymentRecord.findMany({
    where: {
      isPosted: true,
      OR: [
        { appointment: { patientId: patient.id } },
        { medicalRequest: { patientId: patient.id } },
      ],
    },
    include: patientPaymentInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return payments.map(serializePatientPayment);
}

export async function createPatientPayMongoCheckout(userId, paymentId) {
  const patient = await getPatientForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      isPosted: true,
      OR: [
        { appointment: { patientId: patient.id } },
        { medicalRequest: { patientId: patient.id } },
      ],
    },
    include: patientPaymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  if (!["UNPAID", "REJECTED"].includes(payment.status)) {
    throw new AppError("This payment is not available for online checkout.", 409);
  }

  if (Number(payment.amountDue) <= 0) {
    throw new AppError("This payment does not have an amount due.", 409);
  }

  const successUrl = `${env.CLIENT_URL}/patient/payments?payment=${payment.id}&checkout=success`;
  const cancelUrl = `${env.CLIENT_URL}/patient/payments?payment=${payment.id}&checkout=cancelled`;
  const response = await fetch(`${env.PAYMONGO_API_BASE_URL}/checkout_sessions`, {
    method: "POST",
    headers: payMongoHeaders(),
    body: JSON.stringify({
      data: {
        attributes: {
          billing: {
            name: fullName(patient),
            email: patient.user.email,
            phone: patient.contactNumber,
            address: {
              line1: patient.addressLine,
              line2: "",
              city: patient.city,
              state: patient.province,
              postal_code: patient.postalCode,
              country: "PH",
            },
          },
          cancel_url: cancelUrl,
          description: paymentSourceLabel(payment),
          line_items: payMongoLineItems(payment),
          metadata: {
            payment_record_id: payment.id,
            patient_id: patient.id,
            source: payment.medicalRequestId ? "medical_request" : "appointment",
          },
          payment_method_types: payMongoEnv.paymentMethodTypes,
          reference_number: `EOPD-${payment.id}`,
          send_email_receipt: true,
          show_description: true,
          show_line_items: true,
          success_url: successUrl,
        },
      },
    }),
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new AppError(
      "Online checkout could not be created.",
      response.status,
      body,
    );
  }

  const checkoutSession = body.data;
  const attributes = checkoutSession?.attributes ?? {};
  if (!checkoutSession?.id || !attributes.checkout_url) {
    throw new AppError("Online checkout did not return a payment link.", 502);
  }

  await prisma.paymentRecord.update({
    where: { id: payment.id },
    data: {
      method: "ONLINE",
      paymentProvider: "PayMongo",
      externalReference: null,
      onsitePaymentRequestedAt: null,
      rejectionReason: null,
      paymongoCheckoutSessionId: checkoutSession.id,
      paymongoCheckoutUrl: attributes.checkout_url,
      paymongoStatus: attributes.status ?? "active",
      paymongoCheckoutCreatedAt: new Date(),
    },
  });

  return {
    checkoutUrl: attributes.checkout_url,
    checkoutSessionId: checkoutSession.id,
  };
}

export async function syncPatientOnlinePayment(userId, paymentId) {
  const patient = await getPatientForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      isPosted: true,
      OR: [
        { appointment: { patientId: patient.id } },
        { medicalRequest: { patientId: patient.id } },
      ],
    },
    include: payMongoPaymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  if (!payment.paymongoCheckoutSessionId) {
    throw new AppError("This payment does not have an online checkout session.", 409);
  }

  const checkoutSession = await fetchPayMongoCheckoutSession(
    payment.paymongoCheckoutSessionId,
  );
  const event = {
    ...getPayMongoEvent({ data: checkoutSession }),
    eventId:
      payment.paymongoWebhookEventId ??
      `checkout_status:${checkoutSession.id}`,
  };
  await applyPayMongoPayment(payment, event, "PAYMONGO_CHECKOUT_SYNCED");

  const updated = await prisma.paymentRecord.findUnique({
    where: { id: payment.id },
    include: patientPaymentInclude,
  });

  return serializePatientPayment(updated);
}

export async function submitPatientPayment(userId, paymentId, input) {
  const patient = await getPatientForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      isPosted: true,
      OR: [
        { appointment: { patientId: patient.id } },
        { medicalRequest: { patientId: patient.id } },
      ],
    },
    include: patientPaymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  if (payment.status === "VERIFIED") {
    throw new AppError("This payment has already been verified.", 409);
  }

  if (payment.status === "PENDING_VERIFICATION") {
    throw new AppError("This payment is already pending verification.", 409);
  }

  if (input.method === "CASH") {
    const updated = await prisma.paymentRecord.update({
      where: { id: paymentId },
      data: {
        amountPaid: 0,
        method: "CASH",
        status: "UNPAID",
        paymentProvider: null,
        externalReference: null,
        paymongoCheckoutSessionId: null,
        paymongoCheckoutUrl: null,
        paymongoPaymentId: null,
        paymongoPaymentIntentId: null,
        paymongoStatus: null,
        paidAt: null,
        onsitePaymentRequestedAt: new Date(),
        verifiedById: null,
        verifiedAt: null,
        rejectionReason: null,
      },
      include: patientPaymentInclude,
    });

    await prisma.notification.create({
      data: {
        userId,
        appointmentId: payment.appointmentId,
        medicalRequestId: payment.medicalRequestId,
        type: payment.medicalRequestId ? "GENERAL" : "APPOINTMENT_UPDATED",
        channel: "IN_APP",
        status: "SENT",
        title: "Pay onsite selected",
        message:
          "Please pay cash at the OPD desk. The secretary will record the received payment.",
        sentAt: new Date(),
      },
    });

    return serializePatientPayment(updated);
  }

  throw new AppError(
    "Patients can only choose online payment or cash onsite.",
    409,
  );
}

export async function processPayMongoWebhook(rawBody, signatureHeader) {
  const rawText = Buffer.isBuffer(rawBody)
    ? rawBody.toString("utf8")
    : String(rawBody ?? "");
  verifyPayMongoWebhookSignature(rawText, signatureHeader);

  const payload = JSON.parse(rawText);
  const event = getPayMongoEvent(payload);

  if (event.eventType !== "checkout_session.payment.paid") {
    return { processed: false, reason: "Unsupported payment event." };
  }

  const paymentRecordId = event.metadata.payment_record_id;
  if (!event.checkoutSessionId && !paymentRecordId) {
    return { processed: false, reason: "Payment reference missing." };
  }

  const payment = await prisma.paymentRecord.findFirst({
    where: {
      OR: [
        event.checkoutSessionId
          ? { paymongoCheckoutSessionId: event.checkoutSessionId }
          : undefined,
        paymentRecordId ? { id: paymentRecordId } : undefined,
      ].filter(Boolean),
    },
    include: payMongoPaymentInclude,
  });

  if (!payment) {
    return { processed: false, reason: "Payment record not found." };
  }

  if (payment.paymongoWebhookEventId === event.eventId) {
    return { processed: true, paymentId: payment.id, duplicate: true };
  }

  return applyPayMongoPayment(payment, event, "PAYMONGO_WEBHOOK_PROCESSED");
}
