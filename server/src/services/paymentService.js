import crypto from "node:crypto";
import { AppError } from "../common/utils/AppError.js";
import { env, payMongoEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { getPatientForUser } from "./patientService.js";

const PAYMONGO_QR_EXPIRY_SECONDS = 30 * 60;
const ACTIVE_PAYMONGO_QR_STATUSES = new Set([
  "awaiting_next_action",
  "processing",
]);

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

function payMongoPublicHeaders() {
  if (!payMongoEnv.hasPublicKey) {
    throw new AppError(
      "Payment QR is not configured yet. Add the payment gateway public key first.",
      503,
    );
  }

  return {
    Authorization: `Basic ${Buffer.from(`${env.PAYMONGO_PUBLIC_KEY}:`).toString("base64")}`,
    "Content-Type": "application/json",
  };
}

async function payMongoRequest(path, options, failureMessage) {
  const response = await fetch(`${env.PAYMONGO_API_BASE_URL}${path}`, options);
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new AppError(failureMessage, response.status, body);
  }

  if (!body.data?.id) {
    throw new AppError("Payment gateway response was incomplete.", 502);
  }

  return body.data;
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
  const data = payload?.data ?? payload ?? {};
  const eventAttributes = data.attributes ?? {};
  const eventType =
    eventAttributes.type ??
    eventAttributes.event_type ??
    payload.type ??
    data.type ??
    "";
  const resource =
    eventAttributes.data ??
    data.data ??
    (data.type !== "event" ? data : null);
  const resourceAttributes = resource?.attributes ?? resource ?? {};
  const isCheckoutSession =
    eventType === "checkout_session.payment.paid" ||
    resource?.type === "checkout_session" ||
    data.type === "checkout_session";
  const checkoutSession = isCheckoutSession ? resource : null;
  const checkoutAttributes = checkoutSession?.attributes ?? checkoutSession ?? {};
  const directPayment = resource?.type === "payment" ? resource : null;
  const payments = directPayment
    ? [directPayment]
    : (checkoutAttributes.payments ??
      checkoutAttributes.payment_intent?.attributes?.payments ??
      []);
  const paidPayment =
    payments.find((payment) => payment.attributes?.status === "paid") ??
    payments[0] ??
    null;
  const paidAttributes = paidPayment?.attributes ?? {};
  const paymentIntentId =
    paidAttributes.payment_intent_id ??
    resourceAttributes.payment_intent_id ??
    checkoutAttributes.payment_intent?.id ??
    null;

  return {
    eventId:
      data.id ??
      payload.id ??
      `${eventType}:${resource?.id ?? "unknown"}:${paidPayment?.id ?? "unknown"}`,
    eventType,
    checkoutSessionId: checkoutSession?.id,
    checkoutStatus: checkoutAttributes.status,
    metadata: checkoutAttributes.metadata ?? resourceAttributes.metadata ?? {},
    payment: paidPayment,
    paymentAttributes: paidAttributes,
    paymentIntentId,
    resourceId: resource?.id ?? null,
    resourceAttributes,
  };
}

async function fetchPayMongoCheckoutSession(checkoutSessionId) {
  return payMongoRequest(
    `/checkout_sessions/${checkoutSessionId}`,
    {
      headers: payMongoHeaders(),
    },
    "Online payment status could not be checked.",
  );
}

async function fetchPayMongoPaymentIntent(paymentIntentId) {
  return payMongoRequest(
    `/payment_intents/${paymentIntentId}`,
    { headers: payMongoHeaders() },
    "Payment QR status could not be checked.",
  );
}

async function cancelPayMongoPaymentIntent(paymentIntentId) {
  return payMongoRequest(
    `/payment_intents/${paymentIntentId}/cancel`,
    {
      method: "POST",
      headers: payMongoHeaders(),
    },
    "The active payment QR could not be cancelled.",
  );
}

function paymentQrState(payment) {
  if (!payment.paymongoQrGeneratedAt && !payment.paymongoQrExpiresAt) {
    return null;
  }

  const expiresAt = payment.paymongoQrExpiresAt
    ? payment.paymongoQrExpiresAt.toISOString()
    : null;
  const gatewayStatus = String(payment.paymongoStatus ?? "").toLowerCase();
  const active =
    payment.status !== "VERIFIED" &&
    Boolean(payment.paymongoPaymentIntentId) &&
    Boolean(payment.paymongoQrExpiresAt) &&
    payment.paymongoQrExpiresAt.getTime() > Date.now() &&
    ACTIVE_PAYMONGO_QR_STATUSES.has(gatewayStatus);

  return {
    active,
    expiresAt,
    generatedAt: payment.paymongoQrGeneratedAt?.toISOString() ?? null,
    status:
      payment.status === "VERIFIED"
        ? "paid"
        : active
          ? "pending"
          : gatewayStatus === "failed"
            ? "failed"
            : "expired",
  };
}

function paymentIntentQrImage(paymentIntent) {
  const image = paymentIntent?.attributes?.next_action?.code?.image_url ?? "";
  if (!image || /^(data:|https?:)/i.test(image)) {
    return image;
  }

  return `data:image/png;base64,${image}`;
}

function paidEventFromPaymentIntent(paymentIntent, eventId) {
  const attributes = paymentIntent.attributes ?? {};
  const paidPayment =
    attributes.payments?.find(
      (payment) => payment.attributes?.status === "paid",
    ) ?? attributes.payments?.[0] ?? null;

  return {
    eventId,
    eventType: "payment.paid",
    checkoutSessionId: null,
    checkoutStatus: null,
    metadata: attributes.metadata ?? {},
    payment: paidPayment,
    paymentAttributes: paidPayment?.attributes ?? {
      amount: attributes.amount,
      paid_at: attributes.updated_at,
      payment_intent_id: paymentIntent.id,
      source: { type: "qrph" },
      status: "paid",
    },
    paymentIntentId: paymentIntent.id,
    resourceId: paidPayment?.id ?? paymentIntent.id,
    resourceAttributes: paidPayment?.attributes ?? attributes,
  };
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
  const paymentProvider =
    sourceType?.toLowerCase() === "qrph" ? "PayMongo QR Ph" : "PayMongo";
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
        paymentProvider,
        externalReference: event.payment?.id ?? event.checkoutSessionId,
        paymongoPaymentId: event.payment?.id ?? null,
        paymongoPaymentIntentId:
          event.paymentAttributes.payment_intent_id ??
          event.paymentIntentId ??
          payment.paymongoPaymentIntentId,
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
    paymentQr: paymentQrState(payment),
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

async function getPayMongoPaymentRecord(paymentId) {
  return prisma.paymentRecord.findUnique({
    where: { id: paymentId },
    include: payMongoPaymentInclude,
  });
}

function patientForPayment(payment) {
  return payment.appointment?.patient ?? payment.medicalRequest?.patient ?? null;
}

function paymentQrResult(payment, paymentIntent, options = {}) {
  const gatewayStatus = String(
    paymentIntent?.attributes?.status ?? payment.paymongoStatus ?? "",
  ).toLowerCase();
  const expiresAt = payment.paymongoQrExpiresAt?.toISOString() ?? null;
  const hasTimeRemaining = payment.paymongoQrExpiresAt
    ? payment.paymongoQrExpiresAt.getTime() > Date.now()
    : false;

  return {
    active:
      payment.status !== "VERIFIED" &&
      hasTimeRemaining &&
      ACTIVE_PAYMONGO_QR_STATUSES.has(gatewayStatus),
    amount: Number(payment.amountDue),
    expiresAt,
    generatedAt: payment.paymongoQrGeneratedAt?.toISOString() ?? null,
    imageUrl: paymentIntentQrImage(paymentIntent),
    reused: Boolean(options.reused),
    status:
      payment.status === "VERIFIED" || gatewayStatus === "succeeded"
        ? "paid"
        : hasTimeRemaining && ACTIVE_PAYMONGO_QR_STATUSES.has(gatewayStatus)
          ? "pending"
          : gatewayStatus === "failed"
            ? "failed"
            : "expired",
  };
}

async function createPayMongoPaymentIntent(payment) {
  return payMongoRequest(
    "/payment_intents",
    {
      method: "POST",
      headers: payMongoHeaders(),
      body: JSON.stringify({
        data: {
          attributes: {
            amount: toCentavos(payment.amountDue),
            currency: "PHP",
            description: `${paymentSourceLabel(payment)} | E-OPD bill ${payment.id}`,
            metadata: {
              payment_record_id: payment.id,
              source: payment.medicalRequestId
                ? "medical_request"
                : "appointment",
            },
            payment_method_allowed: ["qrph"],
          },
        },
      }),
    },
    "Payment QR could not be started.",
  );
}

async function createPayMongoQrPaymentMethod(payment) {
  const patient = patientForPayment(payment);
  if (!patient) {
    throw new AppError("Payment patient could not be identified.", 409);
  }

  return payMongoRequest(
    "/payment_methods",
    {
      method: "POST",
      headers: payMongoPublicHeaders(),
      body: JSON.stringify({
        data: {
          attributes: {
            billing: {
              email: patient.user?.email ?? "",
              name: fullName(patient),
              phone: patient.contactNumber ?? "",
            },
            expiry_seconds: PAYMONGO_QR_EXPIRY_SECONDS,
            type: "qrph",
          },
        },
      }),
    },
    "Payment QR could not be generated.",
  );
}

async function attachPayMongoQrPaymentMethod(paymentIntent, paymentMethod) {
  const clientKey = paymentIntent.attributes?.client_key;
  if (!clientKey) {
    throw new AppError("Payment QR setup response was incomplete.", 502);
  }

  return payMongoRequest(
    `/payment_intents/${paymentIntent.id}/attach`,
    {
      method: "POST",
      headers: payMongoPublicHeaders(),
      body: JSON.stringify({
        data: {
          attributes: {
            client_key: clientKey,
            payment_method: paymentMethod.id,
          },
        },
      }),
    },
    "Payment QR could not be activated.",
  );
}

async function markPayMongoQrUnavailable(payment, gatewayStatus, eventId) {
  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        paymongoStatus: gatewayStatus,
        paymongoWebhookEventId: eventId ?? payment.paymongoWebhookEventId,
        ...(payment.paymongoQrGeneratedAt
          ? { paymongoQrExpiresAt: new Date() }
          : {}),
      },
    });
    await transaction.auditTrail.create({
      data: {
        action: "PAYMENT_QR_STATUS_UPDATED",
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          eventId: eventId ?? null,
          paymentIntentId: payment.paymongoPaymentIntentId,
          status: gatewayStatus,
        },
      },
    });
  });
}

export async function generatePayMongoPaymentQr(actorUserId, paymentId) {
  let payment = await getPayMongoPaymentRecord(paymentId);
  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }
  if (!payment.isPosted) {
    throw new AppError("Post the final bill before generating a payment QR.", 409);
  }
  if (!["UNPAID", "REJECTED"].includes(payment.status)) {
    throw new AppError("Only an unpaid posted bill can receive a payment QR.", 409);
  }
  if (Number(payment.amountDue) < 1) {
    throw new AppError("A payment QR requires an amount due of at least PHP 1.00.", 409);
  }

  const checkoutStatus = String(payment.paymongoStatus ?? "").toLowerCase();
  if (
    payment.paymongoCheckoutSessionId &&
    !payment.paymongoQrGeneratedAt &&
    !["cancelled", "expired", "failed", "paid"].includes(checkoutStatus)
  ) {
    throw new AppError(
      "The patient already has an online checkout in progress. Complete or cancel that checkout before generating a QR.",
      409,
    );
  }

  let paymentIntent = null;
  let reusePaymentIntent = false;
  const isRegeneration = Boolean(payment.paymongoQrGeneratedAt);

  if (payment.paymongoPaymentIntentId && payment.paymongoQrGeneratedAt) {
    paymentIntent = await fetchPayMongoPaymentIntent(
      payment.paymongoPaymentIntentId,
    );
    const intentStatus = String(paymentIntent.attributes?.status ?? "").toLowerCase();
    const locallyActive =
      payment.paymongoQrExpiresAt?.getTime() > Date.now() &&
      ACTIVE_PAYMONGO_QR_STATUSES.has(intentStatus);

    if (intentStatus === "succeeded") {
      await applyPayMongoPayment(
        payment,
        paidEventFromPaymentIntent(
          paymentIntent,
          `qr_status:${paymentIntent.id}:succeeded`,
        ),
        "PAYMENT_QR_SYNCED",
      );
      payment = await getPayMongoPaymentRecord(payment.id);
      return paymentQrResult(payment, paymentIntent, { reused: true });
    }

    if (locallyActive) {
      if (!paymentIntentQrImage(paymentIntent)) {
        throw new AppError(
          "The active payment QR image could not be restored. Wait for it to expire, then generate a new one.",
          502,
        );
      }
      return paymentQrResult(payment, paymentIntent, { reused: true });
    }

    if (intentStatus === "awaiting_payment_method") {
      reusePaymentIntent = true;
    } else if (ACTIVE_PAYMONGO_QR_STATUSES.has(intentStatus)) {
      await cancelPayMongoPaymentIntent(paymentIntent.id);
      paymentIntent = null;
    } else {
      paymentIntent = null;
    }
  }

  if (!paymentIntent || !reusePaymentIntent) {
    paymentIntent = await createPayMongoPaymentIntent(payment);
  }

  const paymentMethod = await createPayMongoQrPaymentMethod(payment);
  const attachedIntent = await attachPayMongoQrPaymentMethod(
    paymentIntent,
    paymentMethod,
  );
  const qrImage = paymentIntentQrImage(attachedIntent);
  if (!qrImage) {
    throw new AppError("Payment gateway did not return a QR image.", 502);
  }

  const generatedAt = new Date();
  const expiresAt = new Date(
    generatedAt.getTime() + PAYMONGO_QR_EXPIRY_SECONDS * 1000,
  );
  const gatewayStatus =
    attachedIntent.attributes?.status ?? "awaiting_next_action";

  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        method: "ONLINE",
        status: "UNPAID",
        paymentProvider: "PayMongo QR Ph",
        externalReference: null,
        paymongoCheckoutSessionId: null,
        paymongoCheckoutUrl: null,
        paymongoPaymentId: null,
        paymongoPaymentIntentId: attachedIntent.id,
        paymongoQrPaymentMethodId: paymentMethod.id,
        paymongoStatus: gatewayStatus,
        paymongoWebhookEventId: null,
        paymongoCheckoutCreatedAt: null,
        paymongoQrGeneratedAt: generatedAt,
        paymongoQrExpiresAt: expiresAt,
        paidAt: null,
        onsitePaymentRequestedAt: null,
        verifiedById: null,
        verifiedAt: null,
        rejectionReason: null,
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId,
        action: isRegeneration
          ? "PAYMENT_QR_REGENERATED"
          : "PAYMENT_QR_GENERATED",
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          amount: Number(payment.amountDue),
          expiresAt: expiresAt.toISOString(),
          paymentIntentId: attachedIntent.id,
          paymentMethodId: paymentMethod.id,
        },
      },
    });
  });

  payment = await getPayMongoPaymentRecord(payment.id);
  return paymentQrResult(payment, attachedIntent);
}

export async function syncPayMongoPaymentQr(paymentId) {
  let payment = await getPayMongoPaymentRecord(paymentId);
  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }
  if (!payment.paymongoPaymentIntentId || !payment.paymongoQrGeneratedAt) {
    throw new AppError("This payment does not have a generated QR.", 409);
  }

  const paymentIntent = await fetchPayMongoPaymentIntent(
    payment.paymongoPaymentIntentId,
  );
  const intentStatus = String(
    paymentIntent.attributes?.status ?? "",
  ).toLowerCase();

  if (intentStatus === "succeeded") {
    await applyPayMongoPayment(
      payment,
      paidEventFromPaymentIntent(
        paymentIntent,
        `qr_status:${paymentIntent.id}:succeeded`,
      ),
      "PAYMENT_QR_SYNCED",
    );
    payment = await getPayMongoPaymentRecord(payment.id);
    return paymentQrResult(payment, paymentIntent);
  }

  const expired =
    intentStatus === "awaiting_payment_method" ||
    (payment.paymongoQrExpiresAt &&
      payment.paymongoQrExpiresAt.getTime() <= Date.now());
  const nextGatewayStatus = expired
    ? "expired"
    : (intentStatus || payment.paymongoStatus || "awaiting_next_action");

  if (nextGatewayStatus !== payment.paymongoStatus) {
    payment = await prisma.paymentRecord.update({
      where: { id: payment.id },
      data: {
        paymongoStatus: nextGatewayStatus,
        ...(expired ? { paymongoQrExpiresAt: new Date() } : {}),
      },
      include: payMongoPaymentInclude,
    });
  }

  return paymentQrResult(payment, paymentIntent);
}

export async function cancelPayMongoPaymentQr(
  actorUserId,
  paymentId,
  reason,
) {
  const payment = await getPayMongoPaymentRecord(paymentId);
  if (
    !payment?.paymongoPaymentIntentId ||
    !payment.paymongoQrGeneratedAt ||
    payment.status === "VERIFIED"
  ) {
    return { cancelled: false };
  }

  const paymentIntent = await fetchPayMongoPaymentIntent(
    payment.paymongoPaymentIntentId,
  );
  const intentStatus = String(
    paymentIntent.attributes?.status ?? "",
  ).toLowerCase();

  if (intentStatus === "succeeded") {
    await applyPayMongoPayment(
      payment,
      paidEventFromPaymentIntent(
        paymentIntent,
        `qr_status:${paymentIntent.id}:succeeded`,
      ),
      "PAYMENT_QR_SYNCED",
    );
    throw new AppError(
      "The QR payment was already completed. Refresh the payment list before making changes.",
      409,
    );
  }

  if (ACTIVE_PAYMONGO_QR_STATUSES.has(intentStatus)) {
    await cancelPayMongoPaymentIntent(paymentIntent.id);
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        paymongoStatus: "cancelled",
        paymongoQrExpiresAt: new Date(),
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId,
        action: "PAYMENT_QR_CANCELLED",
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          paymentIntentId: payment.paymongoPaymentIntentId,
          reason,
        },
      },
    });
  });

  return { cancelled: true };
}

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

export async function createPatientPayMongoCheckout(
  userId,
  paymentId,
  clientOrigin = env.CLIENT_URL,
) {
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

  if (paymentQrState(payment)?.active) {
    throw new AppError(
      "A secretary-generated QR payment is already pending for this bill.",
      409,
    );
  }

  /* A public route, not the patient's payments page: the gateway returns by
     top-level navigation, so the browser arrives with no session resolved yet
     and a protected route would bounce the patient to sign-in mid-payment. */
  const returnOrigin = String(clientOrigin || env.CLIENT_URL).replace(/\/$/, "");
  const successUrl = `${returnOrigin}/payment-return?payment=${payment.id}&checkout=success`;
  const cancelUrl = `${returnOrigin}/payment-return?payment=${payment.id}&checkout=cancelled`;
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
      status: "UNPAID",
      paymentProvider: "PayMongo",
      externalReference: null,
      onsitePaymentRequestedAt: null,
      rejectionReason: null,
      paymongoCheckoutSessionId: checkoutSession.id,
      paymongoCheckoutUrl: attributes.checkout_url,
      paymongoPaymentIntentId: null,
      paymongoQrPaymentMethodId: null,
      paymongoStatus: attributes.status ?? "active",
      paymongoCheckoutCreatedAt: new Date(),
      paymongoQrGeneratedAt: null,
      paymongoQrExpiresAt: null,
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

  if (input.method === "ONLINE" && Number(input.amountPaid) === 0) {
    const updated = await prisma.paymentRecord.update({
      where: { id: paymentId },
      data: {
        method: "ONLINE",
        paymentProvider: payment.paymongoCheckoutSessionId ? "PayMongo" : null,
        externalReference: null,
        onsitePaymentRequestedAt: null,
      },
      include: patientPaymentInclude,
    });

    return serializePatientPayment(updated);
  }

  if (input.method === "CASH") {
    if (paymentQrState(payment)?.active) {
      throw new AppError(
        "A QR payment is already pending. Ask the secretary to cancel it before choosing cash onsite.",
        409,
      );
    }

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
        paymongoQrPaymentMethodId: null,
        paymongoStatus: null,
        paymongoCheckoutCreatedAt: null,
        paymongoQrGeneratedAt: null,
        paymongoQrExpiresAt: null,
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

  const supportedEvents = new Set([
    "checkout_session.payment.paid",
    "payment.failed",
    "payment.paid",
    "qrph.expired",
  ]);
  if (!supportedEvents.has(event.eventType)) {
    return { processed: false, reason: "Unsupported payment event." };
  }

  const paymentRecordId = event.metadata.payment_record_id;
  if (
    !event.checkoutSessionId &&
    !event.paymentIntentId &&
    !event.resourceId &&
    !paymentRecordId
  ) {
    return { processed: false, reason: "Payment reference missing." };
  }

  const payment = await prisma.paymentRecord.findFirst({
    where: {
      OR: [
        event.checkoutSessionId
          ? { paymongoCheckoutSessionId: event.checkoutSessionId }
          : undefined,
        event.paymentIntentId
          ? { paymongoPaymentIntentId: event.paymentIntentId }
          : undefined,
        event.eventType === "qrph.expired" && event.resourceId
          ? { paymongoQrPaymentMethodId: event.resourceId }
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

  if (event.eventType === "payment.failed") {
    await markPayMongoQrUnavailable(payment, "failed", event.eventId);
    return { processed: true, paymentId: payment.id };
  }

  if (event.eventType === "qrph.expired") {
    await markPayMongoQrUnavailable(payment, "expired", event.eventId);
    return { processed: true, paymentId: payment.id };
  }

  return applyPayMongoPayment(payment, event, "PAYMONGO_WEBHOOK_PROCESSED");
}
