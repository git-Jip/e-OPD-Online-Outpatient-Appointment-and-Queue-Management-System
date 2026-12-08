import crypto from "node:crypto";
import { gatewayMethodDetail } from "../../../shared/paymentMethods.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { AppError } from "../common/utils/AppError.js";
import {
  isSerializationConflict,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import { env, payMongoEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { getPatientForUser } from "./patientService.js";
import { accessiblePatientIds, patientAccountUserId } from "./patientRecordAccessService.js";
import { restorePatient } from "./patientArchiveService.js";
import { processMedicalRequestPayment } from "./medicalRequestService.js";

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
  return [{
    amount: toCentavos(payment.amountDue),
    currency: "PHP",
    name: paymentSourceLabel(payment),
    quantity: 1,
  }];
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
    : checkoutSessionPayments(checkoutAttributes);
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

function checkoutSessionPayments(attributes = {}) {
  const direct = Array.isArray(attributes.payments) ? attributes.payments : [];
  const intent = attributes.payment_intent?.attributes?.payments;
  return [...direct, ...(Array.isArray(intent) ? intent : [])];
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

async function expirePayMongoCheckoutSession(checkoutSessionId) {
  return payMongoRequest(
    `/checkout_sessions/${checkoutSessionId}/expire`,
    { method: "POST", headers: payMongoHeaders() },
    "Online checkout could not be expired.",
  );
}

async function flagPaidCheckoutForReconciliation(
  checkoutSessionId,
  paymentId,
  actorUserId,
  session,
) {
  const payments = checkoutSessionPayments(session.attributes);
  const paidPayment = payments.find((item) => item.attributes?.status === "paid");
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${paymentId}::uuid FOR UPDATE
    `;
    const history = await transaction.paymentCheckoutSession.findUnique({
      where: { gatewaySessionId: checkoutSessionId },
    });
    const identifyingUncertainPaidCheckout =
      history?.reconciliationStatus === "PENDING" &&
      history.reconciliationReason === "CHECKOUT_OUTCOME_UNCERTAIN";
    if (!history || history.paymentId !== paymentId ||
        history.lifecycle === "PAID" ||
        (history.reconciliationStatus === "PENDING" &&
          !identifyingUncertainPaidCheckout) ||
        history.reconciliationStatus === "REVIEWED") {
      return;
    }
    await transaction.paymentCheckoutSession.update({
      where: { id: history.id },
      data: {
        lifecycle: "PAID_EXCEPTION",
        gatewayPaymentId: paidPayment?.id ?? null,
        paidAmountCentavos: Number.isInteger(paidPayment?.attributes?.amount)
          ? paidPayment.attributes.amount : null,
        paidCurrency: paidPayment?.attributes?.currency ?? null,
        reconciliationReason: "PAID_DURING_CHECKOUT_CHANGE",
        reconciliationStatus: "PENDING",
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId,
        action: "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED",
        entityType: "PAYMENT",
        entityId: paymentId,
        newValues: {
          checkoutHistoryId: history.id,
          checkoutSessionId,
          reason: "PAID_DURING_CHECKOUT_CHANGE",
        },
      },
    });
  });
}

async function confirmCheckoutExpired(checkoutSessionId, paymentId, actorUserId) {
  let session;
  try {
    session = await expirePayMongoCheckoutSession(checkoutSessionId);
  } catch {
    try {
      session = await fetchPayMongoCheckoutSession(checkoutSessionId);
    } catch {
      throw new AppError(
        "Online checkout state is uncertain. Retry after its status can be checked.",
        409,
      );
    }
  }
  const attributes = session.attributes ?? {};
  const status = String(attributes.status ?? "").toLowerCase();
  const payments = checkoutSessionPayments(attributes);
  const paidPayment = payments.find(
    (item) => String(item.attributes?.status ?? "").toLowerCase() === "paid",
  );
  const intentStatus = String(
    attributes.payment_intent?.attributes?.status ?? "",
  ).toLowerCase();
  const hasPaidEvidence = status === "paid" || Boolean(paidPayment) ||
    intentStatus === "succeeded";
  if (hasPaidEvidence && paymentId) {
    if (paidPayment && Number.isInteger(paidPayment.attributes?.amount) &&
        paidPayment.attributes?.currency) {
      const payment = await prisma.paymentRecord.findUnique({
        where: { id: paymentId },
        include: payMongoPaymentInclude,
      });
      if (payment) {
        await applyPayMongoPayment(
          payment,
          getPayMongoEvent({ data: session }),
          "PAYMONGO_STATUS_CONFIRMED",
        );
      }
    } else {
      await flagPaidCheckoutForReconciliation(
        checkoutSessionId, paymentId, actorUserId, session,
      );
    }
  }
  const unresolvedPayment = payments.some((item) =>
    !["failed", "canceled", "cancelled"].includes(
      String(item.attributes?.status ?? "").toLowerCase(),
    ));
  const unresolvedIntent = Boolean(attributes.payment_intent) &&
    !["awaiting_payment_method", "canceled", "cancelled"].includes(intentStatus);
  if (status !== "expired" || hasPaidEvidence ||
      unresolvedPayment || unresolvedIntent) {
    throw new AppError(
      "An online payment is paid or still in progress. Resolve it before changing this bill.",
      409,
    );
  }
  return session;
}

export async function resolveUncertainPayMongoCheckout(
  actorUserId,
  paymentId,
  historyId,
  checkoutSessionId,
  note,
) {
  const sessionId = String(checkoutSessionId ?? "").trim();
  if (!sessionId || sessionId.length > 100) {
    throw new AppError("Enter the exact PayMongo checkout ID for this request.", 400);
  }
  const session = await fetchPayMongoCheckoutSession(sessionId);
  const metadata = session.attributes?.metadata ?? {};
  if (session.id !== sessionId ||
      metadata.checkout_history_id !== historyId ||
      metadata.payment_record_id !== paymentId) {
    throw new AppError("That PayMongo checkout does not match this bill and request.", 409);
  }

  const operationToken = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${paymentId}::uuid FOR UPDATE
    `;
    const bill = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: paymentId },
    });
    const history = await transaction.paymentCheckoutSession.findUniqueOrThrow({
      where: { id: historyId },
    });
    if (history.paymentId !== paymentId ||
        history.reconciliationStatus !== "PENDING" ||
        history.reconciliationReason !== "CHECKOUT_OUTCOME_UNCERTAIN" ||
        history.lifecycle !== "PREPARING" ||
        bill.gatewayOperationKind !== "CHECKOUT" ||
        !bill.gatewayOperationToken ||
        (history.gatewaySessionId && history.gatewaySessionId !== sessionId)) {
      throw new AppError("This checkout changed while it was being recovered.", 409);
    }
    if (!history.gatewaySessionId) {
      await transaction.paymentCheckoutSession.update({
        where: { id: historyId },
        data: {
          gatewaySessionId: sessionId,
          gatewayCheckoutUrl: session.attributes?.checkout_url ?? null,
        },
      });
      await transaction.auditTrail.create({
        data: {
          actorUserId,
          action: "PAYMONGO_UNCERTAIN_CHECKOUT_IDENTIFIED",
          entityType: "PAYMENT",
          entityId: paymentId,
          newValues: { checkoutHistoryId: historyId, checkoutSessionId: sessionId },
        },
      });
    }
    return bill.gatewayOperationToken;
  });

  try {
    await confirmCheckoutExpired(sessionId, paymentId, actorUserId);
  } catch (error) {
    const identifiedHistory = await prisma.paymentCheckoutSession.findUnique({
      where: { id: historyId },
      select: {
        gatewaySessionId: true,
        lifecycle: true,
        reconciliationStatus: true,
      },
    });
    if (identifiedHistory?.gatewaySessionId === sessionId &&
        identifiedHistory.lifecycle === "PAID_EXCEPTION" &&
        identifiedHistory.reconciliationStatus === "PENDING") {
      throw new AppError(
        "This checkout is paid. Handle it outside e-OPD, then enter a new review note.",
        409,
      );
    }
    throw error;
  }
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${paymentId}::uuid FOR UPDATE
    `;
    const bill = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: paymentId },
    });
    const history = await transaction.paymentCheckoutSession.findUniqueOrThrow({
      where: { id: historyId },
    });
    if (bill.gatewayOperationToken !== operationToken ||
        history.gatewaySessionId !== sessionId ||
        history.reconciliationStatus !== "PENDING" ||
        history.lifecycle === "PAID_EXCEPTION" ||
        history.lifecycle === "PAID") {
      throw new AppError("This checkout changed while it was expiring.", 409);
    }
    await transaction.paymentCheckoutSession.update({
      where: { id: historyId },
      data: {
        lifecycle: "EXPIRED",
        reconciliationStatus: "REVIEWED",
        reviewNote: note,
        reviewedById: actorUserId,
        reviewedAt: new Date(),
      },
    });
    await transaction.paymentRecord.update({
      where: { id: paymentId },
      data: {
        gatewayOperationToken: null,
        gatewayOperationKind: null,
        gatewayOperationStartedAt: null,
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId,
        action: "PAYMONGO_UNCERTAIN_CHECKOUT_EXPIRED_AND_REVIEWED",
        entityType: "PAYMENT",
        entityId: paymentId,
        newValues: { checkoutHistoryId: historyId, checkoutSessionId: sessionId, note },
      },
    });
  });
  return { status: "REVIEWED" };
}

export function hasUnresolvedPayMongoCheckout(payment) {
  return Boolean(payment?.paymongoCheckoutSessionId) &&
    !["expired", "cancelled", "failed"].includes(
      String(payment.paymongoStatus ?? "").toLowerCase(),
    );
}

export async function hasBlockingPayMongoCheckout(database, payment) {
  if (!hasUnresolvedPayMongoCheckout(payment)) return false;
  const history = await database.paymentCheckoutSession.findUnique({
    where: { gatewaySessionId: payment.paymongoCheckoutSessionId },
  });
  return !(
    history?.paymentId === payment.id &&
    history.reconciliationStatus === "REVIEWED" &&
    history.lifecycle === "PAID_EXCEPTION"
  );
}

export function hasUnresolvedPayMongoQr(payment) {
  return Boolean(payment?.paymongoQrGeneratedAt) &&
    Boolean(payment?.paymongoPaymentIntentId) &&
    !["expired", "cancelled", "failed"].includes(
      String(payment.paymongoStatus ?? "").toLowerCase(),
    );
}

export async function expirePayMongoCheckoutBeforeChange(
  actorUserId,
  paymentId,
  reason,
) {
  const payment = await prisma.paymentRecord.findUnique({
    where: { id: paymentId },
  });
  const resumingExpiry = payment?.gatewayOperationKind === "EXPIRE_CHECKOUT" &&
    Boolean(payment.gatewayOperationToken);
  if (!payment || (!hasUnresolvedPayMongoCheckout(payment) && !resumingExpiry)) {
    return { expired: false };
  }
  if (payment.gatewayOperationToken && !resumingExpiry) {
    throw new AppError("Another payment change is in progress. Refresh and retry.", 409);
  }
  const history = await prisma.paymentCheckoutSession.findUnique({
    where: { gatewaySessionId: payment.paymongoCheckoutSessionId },
  });
  if (!history || history.paymentId !== payment.id) {
    throw new AppError("The online checkout needs staff reconciliation before this bill can change.", 409);
  }
  if (history.reconciliationStatus === "REVIEWED" &&
      history.lifecycle === "PAID_EXCEPTION") {
    return { expired: false, reviewed: true };
  }
  const operationToken = resumingExpiry
    ? payment.gatewayOperationToken : crypto.randomUUID();
  if (!resumingExpiry) {
    const claimed = await prisma.paymentRecord.updateMany({
      where: {
        id: payment.id,
        billRevision: payment.billRevision,
        gatewayOperationToken: null,
        paymongoCheckoutSessionId: payment.paymongoCheckoutSessionId,
      },
      data: {
        gatewayOperationToken: operationToken,
        gatewayOperationKind: "EXPIRE_CHECKOUT",
        gatewayOperationStartedAt: new Date(),
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Another payment change is in progress. Refresh and retry.", 409);
    }
  }
  await confirmCheckoutExpired(payment.paymongoCheckoutSessionId, payment.id, actorUserId);
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
    `;
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (current.gatewayOperationToken !== operationToken ||
        current.paymongoCheckoutSessionId !== payment.paymongoCheckoutSessionId ||
        current.billRevision !== payment.billRevision) {
      throw new AppError("This bill changed while its checkout was expiring.", 409);
    }
    const latestHistory = await transaction.paymentCheckoutSession.findUniqueOrThrow({
      where: { id: history.id },
    });
    if (latestHistory.reconciliationStatus === "PENDING" ||
        latestHistory.lifecycle === "PAID_EXCEPTION") {
      throw new AppError("A checkout payment needs reconciliation before this bill can change.", 409);
    }
    await transaction.paymentCheckoutSession.update({
      where: { id: history.id },
      data: { lifecycle: "EXPIRED" },
    });
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        paymongoStatus: "expired",
        gatewayOperationToken: null,
        gatewayOperationKind: null,
        gatewayOperationStartedAt: null,
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId,
        action: "PAYMONGO_CHECKOUT_EXPIRED",
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          checkoutSessionId: payment.paymongoCheckoutSessionId,
          reason,
        },
      },
    });
  });
  return { expired: true };
}

function gatewayStateMatches(current, original) {
  return current.paymongoCheckoutSessionId === original.paymongoCheckoutSessionId &&
    current.paymongoPaymentIntentId === original.paymongoPaymentIntentId &&
    current.paymongoQrGeneratedAt?.getTime() === original.paymongoQrGeneratedAt?.getTime() &&
    current.paymongoStatus === original.paymongoStatus;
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

async function enrichRecordedGatewayMethod(transaction, payment, event) {
  const methodType = gatewayMethodDetail(event.paymentAttributes.source);
  if (![null, "qrph", "dob"].includes(payment.paymongoPaymentMethodType ?? null) || !methodType ||
      payment.paymongoPaymentMethodType === methodType ||
      event.paymentAttributes.currency !== "PHP" ||
      event.paymentAttributes.amount !== toCentavos(payment.amountPaid)) return;
  const changed = await transaction.paymentRecord.updateMany({
    where: { id: payment.id, status: "VERIFIED", paymongoPaymentId: event.payment.id,
      amountPaid: payment.amountPaid, paymongoPaymentMethodType: payment.paymongoPaymentMethodType ?? null },
    data: { paymongoPaymentMethodType: methodType },
  });
  if (changed.count) await transaction.auditTrail.create({ data: {
    action: "PAYMONGO_PAYMENT_METHOD_RECOVERED", entityType: "PAYMENT", entityId: payment.id,
    newValues: { paymongoPaymentMethodType: methodType, paymongoPaymentId: event.payment.id },
  } });
}

async function applyPayMongoPayment(payment, event, auditAction) {
  if (event.paymentAttributes.status !== "paid") {
    return {
      processed: false,
      paymentId: payment.id,
      reason: "Online payment is not paid yet.",
    };
  }
  if (payment.status === "VERIFIED" &&
      event.payment?.id && payment.paymongoPaymentId === event.payment.id) {
    await runSerializableTransaction(prisma, async transaction => {
      await enrichRecordedGatewayMethod(transaction, payment, event);
      if (payment.medicalRequestId) await processMedicalRequestPayment(transaction, payment.medicalRequestId);
    });
    return { processed: true, paymentId: payment.id, duplicate: true };
  }

  const isCurrentQr = Boolean(payment.paymongoQrGeneratedAt) &&
    !event.checkoutSessionId &&
    event.paymentIntentId === payment.paymongoPaymentIntentId;
  const checkout = isCurrentQr ? null : event.checkoutSessionId
    ? (await prisma.paymentCheckoutSession.findUnique({
        where: { gatewaySessionId: event.checkoutSessionId },
      })) ?? (event.metadata.checkout_history_id
        ? await prisma.paymentCheckoutSession.findUnique({
            where: { id: event.metadata.checkout_history_id },
          }) : null)
    : event.metadata.checkout_history_id
      ? await prisma.paymentCheckoutSession.findUnique({
          where: { id: event.metadata.checkout_history_id },
        })
      : null;
  if (!isCurrentQr && (!checkout || checkout.paymentId !== payment.id)) {
    return {
      processed: false,
      paymentId: payment.id,
      reason: "Paid checkout could not be matched to retained history.",
    };
  }

  const paidAmount = fromCentavos(event.paymentAttributes.amount);
  const paidAt = unixSecondsToDate(event.paymentAttributes.paid_at);
  const sourceType = event.paymentAttributes.source?.type;
  const paymentProvider =
    sourceType?.toLowerCase() === "qrph" ? "PayMongo QR Ph" : "PayMongo";
  const isFullyPaid = paidAmount >= Number(payment.amountDue);
  const patientUserId =
    await patientAccountUserId(payment.appointment?.patient ?? payment.medicalRequest?.patient);

  const outcome = await runSerializableTransaction(prisma, async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
    `;
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (current.status === "VERIFIED" && current.medicalRequestId) {
      await processMedicalRequestPayment(transaction, current.medicalRequestId);
    }
    if (current.status === "VERIFIED" && event.payment?.id &&
        current.paymongoPaymentId === event.payment.id) {
      await enrichRecordedGatewayMethod(transaction, current, event);
      return "duplicate";
    }
    if (isCurrentQr && (
      current.paymongoPaymentIntentId !== event.paymentIntentId ||
      !current.paymongoQrGeneratedAt ||
      !["UNPAID", "REJECTED"].includes(current.status)
    )) {
      throw new AppError("The QR bill changed while payment was being confirmed.", 409);
    }
    if (!isCurrentQr) {
      const history = await transaction.paymentCheckoutSession.findUniqueOrThrow({
        where: { id: checkout.id },
      });
      if ((event.checkoutSessionId && history.gatewaySessionId &&
          history.gatewaySessionId !== event.checkoutSessionId) ||
          (event.metadata.checkout_history_id &&
            history.id !== event.metadata.checkout_history_id) ||
          (event.metadata.payment_record_id &&
            history.paymentId !== event.metadata.payment_record_id)) {
        return "conflicting_history";
      }
      const gatewayPaymentId = event.payment?.id ?? null;
      const paidCentavos = Number(event.paymentAttributes.amount);
      const paidCurrency = String(event.paymentAttributes.currency ?? "").toUpperCase();
      const sameEvidence = (
        (gatewayPaymentId && history.gatewayPaymentId === gatewayPaymentId) ||
        (event.eventId && history.gatewayEventId === event.eventId)
      );
      const recoveringMissingPaymentId =
        history.reconciliationStatus === "PENDING" &&
        history.reconciliationReason === "GATEWAY_PAYMENT_ID_MISSING" &&
        !history.gatewayPaymentId && Boolean(gatewayPaymentId);
      const identifyingUncertainPaidCheckout =
        history.reconciliationStatus === "PENDING" &&
        history.reconciliationReason === "CHECKOUT_OUTCOME_UNCERTAIN" &&
        history.gatewaySessionId === event.checkoutSessionId;
      const laterCompleteEvidenceAfterReview =
        history.reconciliationStatus === "REVIEWED" &&
        !history.gatewayPaymentId && Boolean(gatewayPaymentId);
      if (sameEvidence && history.lifecycle === "PAID") {
        return "duplicate";
      }
      if (!recoveringMissingPaymentId && !identifyingUncertainPaidCheckout &&
          !laterCompleteEvidenceAfterReview &&
          (history.lifecycle === "PAID_EXCEPTION" ||
            ["PENDING", "REVIEWED"].includes(history.reconciliationStatus))) {
        return history.reconciliationStatus === "REVIEWED"
          ? "reviewed_duplicate" : "exception_duplicate";
      }
      const settlingDuringExpiry = current.gatewayOperationKind === "EXPIRE_CHECKOUT" &&
        Boolean(current.gatewayOperationToken) &&
        current.paymongoCheckoutSessionId === history.gatewaySessionId;
      const exceptionReason =
        !gatewayPaymentId
          ? "GATEWAY_PAYMENT_ID_MISSING"
          : history.expectedAmountCentavos === null ||
        history.expectedCurrency === null || history.billRevision === null
          ? "LEGACY_AMOUNT_UNKNOWN"
          : !Number.isInteger(paidCentavos) ||
              history.expectedAmountCentavos !== paidCentavos ||
              history.expectedCurrency !== paidCurrency || paidCurrency !== "PHP"
            ? "AMOUNT_OR_CURRENCY_MISMATCH"
            : laterCompleteEvidenceAfterReview
              ? "NEW_PAYMENT_EVIDENCE_AFTER_REVIEW"
            : !current.isPosted ||
                !["UNPAID", "REJECTED"].includes(current.status) ||
                !history.gatewaySessionId ||
                current.paymongoCheckoutSessionId !== history.gatewaySessionId ||
                (event.checkoutSessionId &&
                  current.paymongoCheckoutSessionId !== event.checkoutSessionId) ||
                current.billRevision !== history.billRevision ||
                (current.gatewayOperationToken && !settlingDuringExpiry) ||
                toCentavos(current.amountDue) !== history.expectedAmountCentavos
              ? "SUPERSEDED_OR_CHANGED_BILL"
              : null;
      if (exceptionReason) {
        await transaction.paymentCheckoutSession.update({
          where: { id: history.id },
          data: {
            lifecycle: "PAID_EXCEPTION",
            ...(event.checkoutSessionId && !history.gatewaySessionId
              ? { gatewaySessionId: event.checkoutSessionId } : {}),
            gatewayPaymentId,
            gatewayEventId: event.eventId ?? null,
            paidAmountCentavos: Number.isInteger(paidCentavos) ? paidCentavos : null,
            paidCurrency: paidCurrency || null,
            paidAt,
            reconciliationReason: exceptionReason,
            reconciliationStatus: "PENDING",
            reviewNote: null,
            reviewedById: null,
            reviewedAt: null,
          },
        });
        await transaction.auditTrail.create({
          data: {
            action: "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED",
            entityType: "PAYMENT",
            entityId: payment.id,
            newValues: {
              checkoutHistoryId: history.id,
              checkoutSessionId: history.gatewaySessionId,
              paymentId: gatewayPaymentId,
              reason: exceptionReason,
            },
          },
        });
        return "exception";
      }
    }
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        amountPaid: paidAmount,
        method: paymentMethodFromPayMongo(sourceType),
        paymongoPaymentMethodType: gatewayMethodDetail(event.paymentAttributes.source),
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
        ...(current.gatewayOperationKind === "EXPIRE_CHECKOUT" ? {
          gatewayOperationToken: null,
          gatewayOperationKind: null,
          gatewayOperationStartedAt: null,
        } : {}),
      },
    });

    if (!isCurrentQr) {
      await transaction.paymentCheckoutSession.update({
        where: { id: checkout.id },
        data: {
          lifecycle: "PAID",
          gatewayPaymentId: event.payment?.id ?? null,
          gatewayEventId: event.eventId ?? null,
          paidAmountCentavos: Number(event.paymentAttributes.amount),
          paidCurrency: String(event.paymentAttributes.currency).toUpperCase(),
          paidAt,
          reconciliationReason: null,
          reconciliationStatus: null,
          reviewNote: null,
          reviewedById: null,
          reviewedAt: null,
        },
      });
    }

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
    if (isFullyPaid && payment.medicalRequestId) {
      await processMedicalRequestPayment(transaction, payment.medicalRequestId);
    }
    return "applied";
  });

  if (outcome === "conflicting_history") {
    return {
      processed: false,
      paymentId: payment.id,
      reason: "Paid checkout identifiers conflict with retained history.",
    };
  }

  return {
    processed: true,
    paymentId: payment.id,
    ...(["duplicate", "reviewed_duplicate", "exception_duplicate"].includes(outcome)
      ? { duplicate: true } : {}),
    ...(["exception", "exception_duplicate"].includes(outcome)
      ? { reconciliationRequired: true } : {}),
  };
}

function serializePatientPayment(payment) {
  const priceRule = payment.doctorServicePriceRule ?? payment.servicePriceRule;
  const billedBaseItem = payment.lineItems?.find((item) => item.sortOrder === 0);
  const requestDoctor = payment.medicalRequest?.doctor ?? payment.medicalRequest?.appointment?.doctor;
  return {
    id: payment.id,
    servicePriceRule: priceRule
      ? {
          id: priceRule.id,
          code: priceRule.code,
          name: billedBaseItem?.label ?? priceRule.name,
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
          doctor: {
            id: payment.appointment.doctor.id,
            name: formatDoctorName(payment.appointment.doctor),
            specialization: payment.appointment.doctor.specialization,
            roomNumber: payment.appointment.doctor.roomNumber,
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
          doctor: requestDoctor
            ? {
                id: requestDoctor.id,
                name: formatDoctorName(requestDoctor),
                specialization: requestDoctor.specialization,
                roomNumber: requestDoctor.roomNumber,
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

function matchesCurrentQrEvent(payment, event) {
  return Boolean(payment.paymongoQrGeneratedAt) && (
    Boolean(event.paymentIntentId) &&
      event.paymentIntentId === payment.paymongoPaymentIntentId ||
    event.eventType === "qrph.expired" &&
      Boolean(event.resourceId) &&
      event.resourceId === payment.paymongoQrPaymentMethodId
  );
}

async function markPayMongoQrUnavailable(payment, gatewayStatus, event) {
  if (!matchesCurrentQrEvent(payment, event)) return false;
  return runSerializableTransaction(prisma, async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
    `;
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (!matchesCurrentQrEvent(current, event)) return false;
    await transaction.paymentRecord.update({
      where: { id: payment.id },
      data: {
        paymongoStatus: gatewayStatus,
        paymongoWebhookEventId: event.eventId ?? current.paymongoWebhookEventId,
        ...(current.paymongoQrGeneratedAt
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
          eventId: event.eventId ?? null,
          paymentIntentId: current.paymongoPaymentIntentId,
          status: gatewayStatus,
        },
      },
    });
    return true;
  });
}

export async function generatePayMongoPaymentQr(actorUserId, paymentId) {
  let payment = await getPayMongoPaymentRecord(paymentId);
  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }
  if (payment.medicalRequest?.recipientName) {
    throw new AppError("Record payment at the hospital for a recipient without a hospital record.", 409);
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
  if (payment.gatewayOperationToken) {
    throw new AppError("An online payment change is in progress. Retry after it is resolved.", 409);
  }
  if (await prisma.paymentCheckoutSession.count({
    where: { paymentId, reconciliationStatus: "PENDING" },
  }) > 0) {
    throw new AppError("A checkout payment needs reconciliation before a QR can start.", 409);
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

  try {
    await prisma.$transaction(async (transaction) => {
    const billPatientId = patientForPayment(payment)?.id;
    if (!billPatientId) {
      throw new AppError("Payment patient could not be identified.", 409);
    }
    await restorePatient({ actorUserId }, billPatientId, {
      automatic: true,
      database: transaction,
      missingIsError: false,
    });
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (!current.isPosted || !["UNPAID", "REJECTED"].includes(current.status) ||
        toCentavos(current.amountDue) !== toCentavos(payment.amountDue) ||
        !gatewayStateMatches(current, payment) ||
        current.gatewayOperationToken ||
        await hasBlockingPayMongoCheckout(transaction, current)) {
      throw new AppError("This bill changed while its payment QR was prepared. Refresh the payment list.", 409);
    }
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
        paymongoPaymentMethodType: null,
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
  } catch (error) {
    await cancelPayMongoPaymentIntent(attachedIntent.id);
    throw error;
  }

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
    payment = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
      `;
      const current = await transaction.paymentRecord.findUniqueOrThrow({
        where: { id: payment.id },
        include: payMongoPaymentInclude,
      });
      if (current.paymongoPaymentIntentId !== paymentIntent.id ||
          !current.paymongoQrGeneratedAt ||
          current.paymongoCheckoutSessionId !== payment.paymongoCheckoutSessionId) {
        return current;
      }
      return transaction.paymentRecord.update({
        where: { id: payment.id },
        data: {
          paymongoStatus: nextGatewayStatus,
          ...(expired ? { paymongoQrExpiresAt: new Date() } : {}),
        },
        include: payMongoPaymentInclude,
      });
    });
  }

  return paymentQrResult(payment, paymentIntent);
}

// Recovery checks known provider resources through the normal receipt validation.
// This performs status reads only; it never creates or charges a checkout.
export async function reconcileHospitalRecoveryProviders() {
  const bills = await prisma.paymentRecord.findMany({
    where: { OR: [
      { status: { notIn: ["VERIFIED", "REFUNDED"] }, OR: [
        { paymongoPaymentIntentId: { not: null } }, { paymongoCheckoutSessionId: { not: null } },
      ] },
      { checkoutSessions: { some: { gatewaySessionId: { not: null }, OR: [
        { lifecycle: { in: ["CREATED", "PREPARING"] } }, { reconciliationStatus: "PENDING" },
      ] } } },
    ] },
    include: { checkoutSessions: true },
  });
  const result = { checked: 0, failed: [], reconciliationRequired: 0 };
  for (const bill of bills) {
    const sessions = new Set(bill.checkoutSessions.filter(row =>
      ["CREATED", "PREPARING"].includes(row.lifecycle) || row.reconciliationStatus === "PENDING")
      .map(row => row.gatewaySessionId).filter(Boolean));
    if (bill.paymongoCheckoutSessionId && !["VERIFIED", "REFUNDED"].includes(bill.status)) sessions.add(bill.paymongoCheckoutSessionId);
    const checks = [...sessions].map(sessionId => async () => {
      const payment = await getPayMongoPaymentRecord(bill.id);
      const session = await fetchPayMongoCheckoutSession(sessionId);
      const event = { ...getPayMongoEvent({ data: session }), eventId: `hospital_restore:${session.id}` };
      const outcome = await applyPayMongoPayment(payment, event, "HOSPITAL_RESTORE_PAYMENT_SYNCED");
      if (event.paymentAttributes.status === "paid" && !outcome.processed) {
        const history = await prisma.paymentCheckoutSession.findUnique({ where: { gatewaySessionId: sessionId } });
        if (!history || (!history.reconciliationStatus && history.lifecycle !== "PAID")) {
          throw new Error("Unmatched paid checkout.");
        }
      }
    });
    if (bill.paymongoPaymentIntentId && bill.paymongoQrGeneratedAt && !["VERIFIED", "REFUNDED"].includes(bill.status)) {
      checks.push(() => syncPayMongoPaymentQr(bill.id));
    }
    let failed = false;
    for (const check of checks) {
      try { await check(); result.checked++; } catch { failed = true; }
    }
    if (failed) {
      result.failed.push(bill.id);
      await prisma.paymentCheckoutSession.create({ data: {
        paymentId: bill.id, lifecycle: "PAID_EXCEPTION", reconciliationStatus: "PENDING",
        reconciliationReason: "HOSPITAL_RESTORE_PROVIDER_CHECK",
      } });
    }
  }
  result.reconciliationRequired = await prisma.paymentCheckoutSession.count({ where: { reconciliationStatus: "PENDING" } });
  return result;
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

  const cancelled = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
    `;
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (current.paymongoPaymentIntentId !== paymentIntent.id ||
        !current.paymongoQrGeneratedAt ||
        current.paymongoCheckoutSessionId !== payment.paymongoCheckoutSessionId) {
      return false;
    }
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
    return true;
  });

  return { cancelled };
}

export async function listPatientPayments(userId, query = {}) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const scope = {
    isPosted: true,
    OR: [
      { appointment: { patientId: { in: patientIds } } },
      { medicalRequest: { patientId: { in: patientIds } } },
    ],
  };
  if (!query.page) {
    const payments = await prisma.paymentRecord.findMany({
      where: scope,
      include: patientPaymentInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return payments.map(serializePatientPayment);
  }

  const page = query.page;
  const pageSize = query.pageSize ?? 10;
  const currentWhere = { AND: [scope, { status: { notIn: ["VERIFIED", "REFUNDED"] } }] };
  const historyWhere = { AND: [scope, { status: { in: ["VERIFIED", "REFUNDED"] } }] };
  const historyFilters = [];
  if (query.method && query.method !== "ALL") {
    historyFilters.push({ method: query.method });
  }
  if (query.type === "MEDICAL_REQUEST") {
    historyFilters.push({ medicalRequest: { isNot: null } });
  } else if (query.type === "APPOINTMENT" || query.type === "SCHEDULE") {
    historyFilters.push({ appointment: { bookingPath: query.type } });
  }
  if (query.dateFrom || query.dateTo) {
    const dateRange = {
      ...(query.dateFrom ? { gte: new Date(`${query.dateFrom}T00:00:00+08:00`) } : {}),
      ...(query.dateTo ? {
        lt: new Date(new Date(`${query.dateTo}T00:00:00+08:00`).getTime() + 86_400_000),
      } : {}),
    };
    historyFilters.push({ OR: [
      { paidAt: dateRange },
      { paidAt: null, verifiedAt: dateRange },
    ] });
  }
  const filterWhere = query.view === "HISTORY"
    ? { AND: [historyWhere, ...historyFilters] } : {
    AND: [currentWhere, query.filter === "PAYABLE"
      ? { status: { in: ["UNPAID", "REJECTED"] } }
      : query.filter && query.filter !== "ALL"
        ? { status: query.filter }
        : {}],
  };
  const [payments, total, currentCount, historyCount, payableTotals, pendingTotals] = await prisma.$transaction(async (transaction) => {
    const payments = await transaction.paymentRecord.findMany({
      where: filterWhere,
      include: patientPaymentInclude,
      orderBy: query.view === "HISTORY"
        ? [{ verifiedAt: "desc" }, { paidAt: "desc" }, { id: "desc" }]
        : [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const total = await transaction.paymentRecord.count({ where: filterWhere });
    const currentCount = await transaction.paymentRecord.count({ where: currentWhere });
    const historyCount = await transaction.paymentRecord.count({ where: historyWhere });
    const payableTotals = await transaction.paymentRecord.aggregate({
      where: { AND: [scope, { status: { in: ["UNPAID", "REJECTED"] } }] },
      _sum: { amountDue: true },
    });
    const pendingTotals = await transaction.paymentRecord.aggregate({
      where: { AND: [scope, { status: "PENDING_VERIFICATION" }] },
      _sum: { amountDue: true },
    });
    return [payments, total, currentCount, historyCount, payableTotals, pendingTotals];
  }, { isolationLevel: "RepeatableRead" });
  return {
    payments: payments.map(serializePatientPayment),
    pageInfo: { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) },
    counts: { current: currentCount, history: historyCount },
    summary: {
      balance: Number(payableTotals._sum.amountDue ?? 0),
      pending: Number(pendingTotals._sum.amountDue ?? 0),
    },
  };
}

export async function createPatientPayMongoCheckout(
  userId,
  paymentId,
  clientOrigin = env.CLIENT_URL,
) {
  const patient = await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      isPosted: true,
      OR: [
        { appointment: { patientId: { in: patientIds } } },
        { medicalRequest: { patientId: { in: patientIds } } },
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

  // A missing gateway key must fail before the bill is reserved for checkout.
  payMongoHeaders();

  if (payment.gatewayOperationKind === "CHECKOUT" &&
      payment.gatewayOperationToken) {
    const latest = await prisma.paymentCheckoutSession.findFirst({
      where: { paymentId: payment.id, idempotencyKey: { not: null } },
      orderBy: { createdAt: "desc" },
    });
    if (latest?.lifecycle === "EXPIRED" && latest.gatewaySessionId) {
      await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
        `;
        const current = await transaction.paymentRecord.findUniqueOrThrow({
          where: { id: payment.id },
        });
        const history = await transaction.paymentCheckoutSession.findUniqueOrThrow({
          where: { id: latest.id },
        });
        if (current.gatewayOperationToken !== payment.gatewayOperationToken ||
            history.lifecycle !== "EXPIRED" ||
            history.reconciliationStatus === "PENDING") {
          throw new AppError("Checkout recovery needs staff reconciliation.", 409);
        }
        await transaction.paymentRecord.update({
          where: { id: payment.id },
          data: {
            gatewayOperationToken: null,
            gatewayOperationKind: null,
            gatewayOperationStartedAt: null,
          },
        });
        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "PAYMONGO_EXPIRED_CHECKOUT_RECOVERED",
            entityType: "PAYMENT",
            entityId: payment.id,
            newValues: { checkoutHistoryId: history.id },
          },
        });
      });
      return createPatientPayMongoCheckout(userId, paymentId, clientOrigin);
    }
  }

  if (paymentQrState(payment)?.active) {
    throw new AppError(
      "A secretary-generated QR payment is already pending for this bill.",
      409,
    );
  }

  const returnOrigin = String(clientOrigin || env.CLIENT_URL).replace(/\/$/, "");
  const returnUrl = (status, historyId) =>
    `${returnOrigin}/payment-return?payment=${payment.id}&checkout=${status}&history=${historyId}`;
  const checkoutPayload = (historyId, billRevision) => ({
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
        cancel_url: returnUrl("cancelled", historyId),
        description: paymentSourceLabel(payment),
        line_items: payMongoLineItems(payment),
        metadata: {
          payment_record_id: payment.id,
          checkout_history_id: historyId,
          bill_revision: String(billRevision),
          patient_id: patient.id,
          source: payment.medicalRequestId ? "medical_request" : "appointment",
        },
        payment_method_types: payMongoEnv.paymentMethodTypes,
        reference_number: `EOPD-${payment.id}`,
        send_email_receipt: true,
        show_description: true,
        show_line_items: true,
        success_url: returnUrl("success", historyId),
      },
    },
  });

  let operationToken = crypto.randomUUID();
  let idempotencyKey = crypto.randomUUID();
  const claim = await runSerializableTransaction(prisma, async (transaction) => {
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (current.gatewayOperationKind === "CHECKOUT" &&
        current.gatewayOperationToken) {
      const pending = await transaction.paymentCheckoutSession.findFirst({
        where: {
          paymentId: payment.id,
          lifecycle: { in: ["PREPARING", "CREATED"] },
        },
        orderBy: { createdAt: "desc" },
      });
      if (pending?.requestPayload && pending.idempotencyKey &&
          (pending.lifecycle === "CREATED" ||
            Date.now() - pending.createdAt.getTime() < 23 * 60 * 60 * 1000) &&
          pending.billRevision === current.billRevision + 1) {
        return {
          historyId: pending.id,
          billRevision: current.billRevision,
          priorSessionId: current.paymongoCheckoutSessionId,
          priorUnresolved: hasUnresolvedPayMongoCheckout(current),
          operationToken: current.gatewayOperationToken,
          idempotencyKey: pending.idempotencyKey,
          requestPayload: pending.requestPayload,
          resumeCreated: pending.lifecycle === "CREATED",
          createdSessionId: pending.gatewaySessionId,
          createdCheckoutUrl: pending.gatewayCheckoutUrl,
        };
      }
      if (pending?.lifecycle === "PREPARING" &&
          (Date.now() - pending.createdAt.getTime() >= 23 * 60 * 60 * 1000 ||
           !pending.requestPayload)) {
        if (pending.reconciliationStatus !== "PENDING") {
          await transaction.paymentCheckoutSession.update({
            where: { id: pending.id },
            data: {
              reconciliationStatus: "PENDING",
              reconciliationReason: "CHECKOUT_OUTCOME_UNCERTAIN",
            },
          });
          await transaction.auditTrail.create({
            data: {
              actorUserId: userId,
              action: "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED",
              entityType: "PAYMENT",
              entityId: payment.id,
              newValues: {
                checkoutHistoryId: pending.id,
                reason: "CHECKOUT_OUTCOME_UNCERTAIN",
              },
            },
          });
        }
        return { requiresReconciliation: true };
      }
      throw new AppError("Checkout creation needs staff reconciliation before retrying.", 409);
    }
    if (!current.isPosted || !["UNPAID", "REJECTED"].includes(current.status) ||
        toCentavos(current.amountDue) <= 0 ||
        toCentavos(current.amountDue) !== toCentavos(payment.amountDue) ||
        current.billRevision !== payment.billRevision ||
        current.gatewayOperationToken || hasUnresolvedPayMongoQr(current)) {
      throw new AppError("This bill changed or has another payment in progress. Refresh the payment list.", 409);
    }
    if (await transaction.paymentCheckoutSession.count({
      where: { paymentId: current.id, reconciliationStatus: "PENDING" },
    }) > 0) {
      throw new AppError("A checkout payment needs reconciliation before another can start.", 409);
    }
    const claimed = await transaction.paymentRecord.updateMany({
      where: {
        id: payment.id,
        billRevision: current.billRevision,
        gatewayOperationToken: null,
      },
      data: {
        gatewayOperationToken: operationToken,
        gatewayOperationKind: "CHECKOUT",
        gatewayOperationStartedAt: new Date(),
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Another payment change is in progress. Refresh and retry.", 409);
    }
    const historyId = crypto.randomUUID();
    const requestPayload = checkoutPayload(historyId, current.billRevision + 1);
    const history = await transaction.paymentCheckoutSession.create({
      data: {
        id: historyId,
        paymentId: payment.id,
        expectedAmountCentavos: toCentavos(current.amountDue),
        expectedCurrency: "PHP",
        billRevision: current.billRevision + 1,
        idempotencyKey,
        requestPayload,
        lifecycle: "PREPARING",
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "PAYMONGO_CHECKOUT_PREPARING",
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          checkoutHistoryId: history.id,
          amountCentavos: toCentavos(current.amountDue),
          billRevision: current.billRevision + 1,
        },
      },
    });
    return {
      historyId: history.id,
      billRevision: current.billRevision,
      priorSessionId: current.paymongoCheckoutSessionId,
      priorUnresolved: hasUnresolvedPayMongoCheckout(current),
      operationToken,
      idempotencyKey,
      requestPayload,
      resumeCreated: false,
    };
  });
  if (claim.requiresReconciliation) {
    throw new AppError("Checkout creation needs staff reconciliation before retrying.", 409);
  }
  operationToken = claim.operationToken;
  idempotencyKey = claim.idempotencyKey;

  /* Replay the exact persisted body with the same gateway idempotency key. */
  const requestPayload = claim.requestPayload;

  if (claim.priorUnresolved) {
    const prior = await prisma.paymentCheckoutSession.findUnique({
      where: { gatewaySessionId: claim.priorSessionId },
    });
    if (!prior || prior.paymentId !== payment.id) {
      throw new AppError("The prior checkout needs staff reconciliation before another can start.", 409);
    }
    if (prior.reconciliationStatus !== "REVIEWED") {
      await confirmCheckoutExpired(claim.priorSessionId, payment.id, userId);
      await prisma.$transaction(async (transaction) => {
        const current = await transaction.paymentRecord.findUniqueOrThrow({
          where: { id: payment.id },
        });
        if (current.gatewayOperationToken !== operationToken ||
            current.paymongoCheckoutSessionId !== claim.priorSessionId) {
          throw new AppError("The bill changed while the old checkout was expiring.", 409);
        }
        await transaction.paymentCheckoutSession.update({
          where: { id: prior.id },
          data: { lifecycle: "EXPIRED" },
        });
        await transaction.paymentRecord.update({
          where: { id: payment.id },
          data: { paymongoStatus: "expired" },
        });
        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "PAYMONGO_CHECKOUT_EXPIRED",
            entityType: "PAYMENT",
            entityId: payment.id,
            newValues: { checkoutSessionId: claim.priorSessionId },
          },
        });
      });
    }
  }

  let checkoutSession;
  if (claim.resumeCreated) {
    if (!claim.createdSessionId) {
      throw new AppError("The saved checkout needs staff reconciliation.", 409);
    }
    checkoutSession = await fetchPayMongoCheckoutSession(claim.createdSessionId);
    const status = String(checkoutSession.attributes?.status ?? "").toLowerCase();
    if (status === "expired") {
      await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
        `;
        const current = await transaction.paymentRecord.findUniqueOrThrow({
          where: { id: payment.id },
        });
        if (current.gatewayOperationToken !== operationToken) {
          throw new AppError("The bill changed while checkout was recovering.", 409);
        }
        await transaction.paymentCheckoutSession.update({
          where: { id: claim.historyId },
          data: { lifecycle: "EXPIRED" },
        });
        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "PAYMONGO_CREATED_CHECKOUT_EXPIRED",
            entityType: "PAYMENT",
            entityId: payment.id,
            newValues: { checkoutHistoryId: claim.historyId },
          },
        });
      });
      return createPatientPayMongoCheckout(userId, paymentId, clientOrigin);
    }
    if (status === "paid") {
      await flagPaidCheckoutForReconciliation(
        claim.createdSessionId, payment.id, userId, checkoutSession,
      );
    }
    if (!["active", "open"].includes(status)) {
      throw new AppError("The saved checkout needs staff reconciliation before retrying.", 409);
    }
    checkoutSession.attributes.checkout_url ??= claim.createdCheckoutUrl;
  } else {
    const requestOptions = {
      method: "POST",
      headers: { ...payMongoHeaders(), "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(requestPayload),
    };
    const result = await fetch(`${env.PAYMONGO_API_BASE_URL}/checkout_sessions`, requestOptions);
    const response = { ok: result.ok, status: result.status, data: await result.json().catch(() => ({})) };
    const body = response.data;

    if (!response.ok) {
      if (response.status >= 400 && response.status < 500 &&
          ![408, 409, 429].includes(response.status)) {
        await prisma.$transaction(async (transaction) => {
          await transaction.paymentCheckoutSession.update({
            where: { id: claim.historyId },
            data: { lifecycle: "FAILED" },
          });
          await transaction.paymentRecord.update({
            where: { id: payment.id },
            data: {
              gatewayOperationToken: null,
              gatewayOperationKind: null,
              gatewayOperationStartedAt: null,
            },
          });
          await transaction.auditTrail.create({
            data: {
              actorUserId: userId,
              action: "PAYMONGO_CHECKOUT_FAILED",
              outcome: "FAILED",
              entityType: "PAYMENT",
              entityId: payment.id,
              newValues: { checkoutHistoryId: claim.historyId },
            },
          });
        });
      }
      throw new AppError(
        "Online checkout could not be created.",
        response.status,
        body,
      );
    }
    checkoutSession = body.data;
  }
  const attributes = checkoutSession?.attributes ?? {};
  if (!checkoutSession?.id || !attributes.checkout_url) {
    throw new AppError("Online checkout did not return a payment link.", 502);
  }

  if (!claim.resumeCreated) {
    await runSerializableTransaction(prisma, async (transaction) => {
      const saved = await transaction.paymentCheckoutSession.findUniqueOrThrow({
        where: { id: claim.historyId },
      });
      if (["CREATED", "ACTIVE"].includes(saved.lifecycle) && saved.gatewaySessionId === checkoutSession.id) return;
      if (saved.lifecycle !== "PREPARING" || saved.gatewaySessionId && saved.gatewaySessionId !== checkoutSession.id) {
        throw new AppError("This checkout changed while its response was being saved. Refresh the payment list.", 409);
      }
      await transaction.paymentCheckoutSession.update({
        where: { id: claim.historyId },
        data: {
          gatewaySessionId: checkoutSession.id,
          gatewayCheckoutUrl: attributes.checkout_url,
          lifecycle: "CREATED",
        },
      });
      await transaction.auditTrail.create({
        data: {
          actorUserId: userId,
          action: "PAYMONGO_CHECKOUT_CREATED",
          entityType: "PAYMENT",
          entityId: payment.id,
          newValues: {
            checkoutHistoryId: claim.historyId,
            checkoutSessionId: checkoutSession.id,
          },
        },
      });
    });
  }

  try {
    await runSerializableTransaction(prisma, async (transaction) => {
    await restorePatient({ actorUserId: userId }, patient.id, {
      automatic: true,
      database: transaction,
      missingIsError: false,
    });
    await transaction.$queryRaw`
      SELECT "id" FROM "Payment" WHERE "id" = ${payment.id}::uuid FOR UPDATE
    `;
    const current = await transaction.paymentRecord.findUniqueOrThrow({
      where: { id: payment.id },
    });
    if (current.paymongoCheckoutSessionId === checkoutSession.id &&
        current.billRevision === claim.billRevision + 1 &&
        current.gatewayOperationToken === null) {
      const history = await transaction.paymentCheckoutSession.findUniqueOrThrow({
        where: { id: claim.historyId },
      });
      if (history.lifecycle === "ACTIVE") return;
    }
    if (!current.isPosted || !["UNPAID", "REJECTED"].includes(current.status) ||
        toCentavos(current.amountDue) !== toCentavos(payment.amountDue) ||
        current.billRevision !== claim.billRevision ||
        current.gatewayOperationToken !== operationToken ||
        hasUnresolvedPayMongoQr(current)) {
      throw new AppError("This bill changed while online checkout was prepared. Refresh the payment list.", 409);
    }
    if (await transaction.paymentCheckoutSession.count({
      where: { paymentId: payment.id, reconciliationStatus: "PENDING" },
    }) > 0) {
      throw new AppError("A paid checkout needs reconciliation before another can start.", 409);
    }
    await transaction.paymentRecord.update({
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
        billRevision: { increment: 1 },
        gatewayOperationToken: null,
        gatewayOperationKind: null,
        gatewayOperationStartedAt: null,
      },
    });
    await transaction.paymentCheckoutSession.update({
      where: { id: claim.historyId },
      data: { lifecycle: "ACTIVE" },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "PAYMONGO_CHECKOUT_ATTACHED",
        entityType: "PAYMENT",
        entityId: payment.id,
        newValues: {
          checkoutHistoryId: claim.historyId,
          checkoutSessionId: checkoutSession.id,
          amountCentavos: toCentavos(payment.amountDue),
        },
      },
    });
    }, { maxRetries: 8, retryDelayMs: 25 });
  } catch (error) {
    const attached = await prisma.paymentRecord.findUnique({
      where: { id: payment.id },
      select: { paymongoCheckoutSessionId: true, billRevision: true },
    });
    const savedHistory = await prisma.paymentCheckoutSession.findUnique({
      where: { id: claim.historyId },
      select: { lifecycle: true },
    });
    if (attached?.paymongoCheckoutSessionId === checkoutSession.id &&
        attached.billRevision === claim.billRevision + 1 &&
        savedHistory?.lifecycle === "ACTIVE") {
      return {
        checkoutUrl: attributes.checkout_url,
        checkoutSessionId: checkoutSession.id,
      };
    }
    if (isSerializationConflict(error)) {
      throw new AppError("Another checkout update is in progress. Please retry.", 409);
    }
    try {
      await confirmCheckoutExpired(checkoutSession.id, payment.id, userId);
      await prisma.$transaction(async (transaction) => {
        await transaction.paymentCheckoutSession.update({
          where: { id: claim.historyId },
          data: { lifecycle: "EXPIRED" },
        });
        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "PAYMONGO_UNATTACHED_CHECKOUT_EXPIRED",
            entityType: "PAYMENT",
            entityId: payment.id,
            newValues: { checkoutHistoryId: claim.historyId },
          },
        });
      });
    } catch {
      // The durable operation token keeps this bill blocked for reconciliation.
    }
    throw error;
  }

  return {
    checkoutUrl: attributes.checkout_url,
    checkoutSessionId: checkoutSession.id,
  };
}

export async function syncPatientOnlinePayment(userId, paymentId, checkoutHistoryId) {
  await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      isPosted: true,
      OR: [
        { appointment: { patientId: { in: patientIds } } },
        { medicalRequest: { patientId: { in: patientIds } } },
      ],
    },
    include: payMongoPaymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  let checkoutSessionId = payment.paymongoCheckoutSessionId;
  if (checkoutHistoryId) {
    const history = await prisma.paymentCheckoutSession.findUnique({
      where: { id: checkoutHistoryId },
      select: { paymentId: true, gatewaySessionId: true },
    });
    if (!history || history.paymentId !== payment.id ||
        !history.gatewaySessionId) {
      throw new AppError("Checkout not found for this payment.", 404);
    }
    checkoutSessionId = history.gatewaySessionId;
  }

  if (!checkoutSessionId) {
    throw new AppError("This payment does not have an online checkout session.", 409);
  }

  const checkoutSession = await fetchPayMongoCheckoutSession(
    checkoutSessionId,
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
  const syncedHistory = await prisma.paymentCheckoutSession.findFirst({
    where: { paymentId: payment.id, gatewaySessionId: checkoutSessionId },
    select: { reconciliationStatus: true },
  });

  return {
    ...serializePatientPayment(updated),
    reconciliationRequired: syncedHistory?.reconciliationStatus === "PENDING",
    checkoutReviewCompleted: syncedHistory?.reconciliationStatus === "REVIEWED",
  };
}

// Recover historical method details only from the exact settled gateway payment.
// This never changes the bill, balance, status, or verification evidence.
export async function recoverPayMongoPaymentMethod(paymentId, { dryRun = true } = {}) {
  const payment = await prisma.paymentRecord.findUnique({
    where: { id: paymentId },
    select: { id: true, status: true, amountPaid: true, paymongoPaymentId: true, paymongoPaymentMethodType: true },
  });
  if (!payment || payment.status !== "VERIFIED" || !payment.paymongoPaymentId || ![null, "qrph", "dob"].includes(payment.paymongoPaymentMethodType ?? null)) {
    return { updated: false, skipped: true };
  }
  const gateway = await payMongoRequest(`/payments/${encodeURIComponent(payment.paymongoPaymentId)}`,
    { method: "GET", headers: payMongoHeaders() }, "Payment method recovery could not contact PayMongo.");
  const attributes = gateway.attributes ?? {};
  const methodType = gatewayMethodDetail(attributes.source);
  if (gateway.id !== payment.paymongoPaymentId || attributes.status !== "paid" || attributes.currency !== "PHP" ||
      attributes.amount !== toCentavos(payment.amountPaid) || !methodType) {
    throw new AppError("Payment method recovery stopped because the gateway evidence did not match the recorded payment.", 409);
  }
  if (payment.paymongoPaymentMethodType === methodType) return { updated: false, skipped: true };
  if (dryRun) return { updated: false, recoverable: true, methodType };
  const result = await prisma.$transaction(async transaction => {
    const changed = await transaction.paymentRecord.updateMany({
      where: { id: payment.id, status: "VERIFIED", paymongoPaymentId: gateway.id, amountPaid: payment.amountPaid, paymongoPaymentMethodType: payment.paymongoPaymentMethodType ?? null },
      data: { paymongoPaymentMethodType: methodType },
    });
    if (changed.count) await transaction.auditTrail.create({ data: {
      action: "PAYMONGO_PAYMENT_METHOD_RECOVERED", entityType: "PAYMENT", entityId: payment.id,
      newValues: { paymongoPaymentMethodType: methodType, paymongoPaymentId: gateway.id },
    } });
    return changed.count;
  });
  return { updated: result === 1, methodType };
}

export async function submitPatientPayment(userId, paymentId, input) {
  const patient = await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      isPosted: true,
      OR: [
        { appointment: { patientId: { in: patientIds } } },
        { medicalRequest: { patientId: { in: patientIds } } },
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
    const updated = await runSerializableTransaction(prisma, async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "Payment" WHERE "id" = ${paymentId}::uuid FOR UPDATE
      `;
      const current = await transaction.paymentRecord.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (!current.isPosted || !["UNPAID", "REJECTED"].includes(current.status) ||
          current.gatewayOperationToken ||
          await hasBlockingPayMongoCheckout(transaction, current) ||
          hasUnresolvedPayMongoQr(current)) {
        throw new AppError("An online payment is in progress. Refresh your payments.", 409);
      }
      const saved = await transaction.paymentRecord.update({
        where: { id: paymentId },
        data: {
          method: "ONLINE",
          paymentProvider: current.paymongoCheckoutSessionId ? "PayMongo" : null,
          externalReference: null,
          onsitePaymentRequestedAt: null,
          billRevision: { increment: 1 },
        },
        include: patientPaymentInclude,
      });
      await transaction.auditTrail.create({
        data: {
          actorUserId: userId,
          action: "PATIENT_ONLINE_PAYMENT_SELECTED",
          entityType: "PAYMENT",
          entityId: paymentId,
          newValues: { method: "ONLINE", billRevision: saved.billRevision },
        },
      });
      return saved;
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

    if (payment.paymongoCheckoutSessionId) {
      await expirePayMongoCheckoutBeforeChange(
        userId,
        paymentId,
        "Patient chose cash onsite",
      );
    }

    const updated = await prisma.$transaction(async (transaction) => {
      await restorePatient({ actorUserId: userId }, patient.id, {
        automatic: true,
        database: transaction,
        missingIsError: false,
      });
      await transaction.$queryRaw`
        SELECT "id" FROM "Payment" WHERE "id" = ${paymentId}::uuid FOR UPDATE
      `;
      const current = await transaction.paymentRecord.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (!current.isPosted || !["UNPAID", "REJECTED"].includes(current.status)) {
        throw new AppError("This bill changed while cash was selected. Refresh your payments.", 409);
      }
      if (current.gatewayOperationToken) {
        throw new AppError("An online payment change is in progress. Retry after it is resolved.", 409);
      }
      if (await transaction.paymentCheckoutSession.count({
        where: { paymentId: current.id, reconciliationStatus: "PENDING" },
      }) > 0) {
        throw new AppError("A checkout payment needs reconciliation before cash can be selected.", 409);
      }
      if (await hasBlockingPayMongoCheckout(transaction, current)) {
        throw new AppError("An online checkout is active. Ask the secretary to resolve it before choosing cash.", 409);
      }
      if (paymentQrState(current)?.active) {
        throw new AppError("A QR payment is already pending. Ask the secretary to cancel it before choosing cash onsite.", 409);
      }
      const saved = await transaction.paymentRecord.update({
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
          paymongoPaymentMethodType: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          billRevision: { increment: 1 },
          paidAt: null,
          onsitePaymentRequestedAt: new Date(),
          verifiedById: null,
          verifiedAt: null,
          rejectionReason: null,
        },
        include: patientPaymentInclude,
      });
      await transaction.notification.create({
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
      await transaction.auditTrail.create({
        data: {
          actorUserId: userId,
          action: "PATIENT_CASH_ONSITE_SELECTED",
          entityType: "PAYMENT",
          entityId: paymentId,
          newValues: { method: "CASH", billRevision: saved.billRevision },
        },
      });
      return saved;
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
  const checkoutHistory = event.checkoutSessionId
    ? await prisma.paymentCheckoutSession.findUnique({
        where: { gatewaySessionId: event.checkoutSessionId },
      })
    : null;
  const matchedHistory = checkoutHistory ?? (event.metadata.checkout_history_id
    ? await prisma.paymentCheckoutSession.findUnique({
        where: { id: event.metadata.checkout_history_id },
      })
    : null);
  const isHostedEvent = event.eventType === "checkout_session.payment.paid" ||
    Boolean(event.checkoutSessionId) || Boolean(event.metadata.checkout_history_id);
  if (
    !event.checkoutSessionId &&
    !event.paymentIntentId &&
    !event.resourceId &&
    !paymentRecordId &&
    !matchedHistory
  ) {
    return { processed: false, reason: "Payment reference missing." };
  }

  const payment = isHostedEvent
    ? matchedHistory && await prisma.paymentRecord.findUnique({
        where: { id: matchedHistory.paymentId },
        include: payMongoPaymentInclude,
      })
    : await prisma.paymentRecord.findFirst({
    where: {
      OR: [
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
    if (payment.status === "VERIFIED" && payment.medicalRequestId) {
      await runSerializableTransaction(prisma, database => processMedicalRequestPayment(database, payment.medicalRequestId));
    }
    return { processed: true, paymentId: payment.id, duplicate: true };
  }

  if (event.eventType === "payment.failed") {
    const processed = await markPayMongoQrUnavailable(payment, "failed", event);
    return { processed, paymentId: payment.id };
  }

  if (event.eventType === "qrph.expired") {
    const processed = await markPayMongoQrUnavailable(payment, "expired", event);
    return { processed, paymentId: payment.id };
  }

  return applyPayMongoPayment(payment, event, "PAYMONGO_WEBHOOK_PROCESSED");
}
