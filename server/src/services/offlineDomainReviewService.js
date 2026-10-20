import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { offlineReviewResolutionSchema } from "../common/validators/offlineReviewSchemas.js";
import { checkedOfflineBill, checkedOfflineCash } from "../common/validators/offlineCashSchemas.js";
import { hashOfflinePayload } from "../security/offlineReceiptPolicy.js";
import { revalidateOfflineApplicationAuthority } from "../security/offlineCaptureAuthority.js";
import { authorizeOfflinePersonnel } from "./offlinePersonnelService.js";
import { readOfflineStagedPayload } from "./offlineCaptureApplicationService.js";
import { transitionOfflineActionReceipt } from "./offlineActionReceiptService.js";

const inputSchema = offlineReviewResolutionSchema.extend({ actionId: z.uuid() });
const decisions = Object.freeze({
  KEEP_CURRENT_DIAGNOSIS: { kind: "diagnosis.draft", role: "DOCTOR", code: "OFFLINE_DIAGNOSIS_CURRENT_RETAINED" },
  KEEP_CURRENT_BILL: { kind: "bill.draft", role: "DOCTOR_SECRETARY", code: "OFFLINE_BILL_CURRENT_RETAINED" },
  MATCH_VERIFIED_CASH: { kind: "cash.capture", role: "DOCTOR_SECRETARY", code: "OFFLINE_CASH_VERIFIED_MATCH" },
});

function fail(code, message, status = 409) {
  throw new AppError(message, status, { code });
}

async function lockedPayment(tx, paymentId, expectedUpdatedAt, doctorId) {
  await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id"=${paymentId}::uuid FOR UPDATE`;
  const payment = await tx.paymentRecord.findUnique({ where: { id: paymentId },
    include: { appointment: { select: { id: true, doctorId: true, status: true, diagnosis: true } },
      lineItems: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } } });
  if (!payment || payment.appointment?.doctorId !== doctorId || payment.medicalRequestId
      || !payment.isPosted || payment.updatedAt.toISOString() !== expectedUpdatedAt) {
    fail("OFFLINE_REVIEW_PAYMENT_CHANGED", "The official bill changed or is unavailable. Refresh before deciding.");
  }
  return payment;
}

const money = (centavos) => `${Math.floor(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;

export function sameBillSnapshot(payment, snapshot) {
  const [base, ...additional] = payment.lineItems;
  return payment.subtotal.toFixed(2) === money(snapshot.subtotalCentavos)
    && payment.totalDiscount.toFixed(2) === money(snapshot.discountCentavos)
    && payment.amountDue.toFixed(2) === money(snapshot.amountDueCentavos)
    && (!snapshot.rateRuleId || payment.doctorServicePriceRuleId === snapshot.rateRuleId)
    && base?.sortOrder === 0 && base.amount.toFixed(2) === money(snapshot.rateAmountCentavos)
    && additional.length === snapshot.lineItems.length
    && additional.every((item, index) => item.sortOrder === index + 1
      && item.label === snapshot.lineItems[index].label
      && item.amount.toFixed(2) === money(snapshot.lineItems[index].amountCentavos));
}

async function billAppointment(tx, receipt, bill, grant) {
  let appointmentId = bill.appointmentId;
  if (bill.historyActionId) {
    const history = await tx.offlineActionReceipt.findUnique({ where: {
      deviceId_actionId: { deviceId: receipt.deviceId, actionId: bill.historyActionId },
    } });
    if (!history || history.kind !== "queue.history" || history.ownerUserId !== receipt.ownerUserId
        || history.grantId !== receipt.grantId || history.state !== "APPLIED"
        || !history.canonicalAppointmentId || (appointmentId && appointmentId !== history.canonicalAppointmentId)) {
      fail("OFFLINE_REVIEW_VISIT_UNVERIFIED", "The bill's original visit has no verified official match.");
    }
    appointmentId = history.canonicalAppointmentId;
  }
  if (!appointmentId || (bill.appointmentId && !grant.scope?.appointmentIds?.includes(bill.appointmentId))) {
    fail("OFFLINE_REVIEW_VISIT_UNVERIFIED", "The bill's original visit is outside its prepared scope.");
  }
  return appointmentId;
}

async function keepCurrentDiagnosis(tx, receipt, payload, decision, grant) {
  if (payload.doctorId !== grant.doctorId || !grant.scope?.appointmentIds?.includes(payload.appointmentId)) {
    fail("OFFLINE_REVIEW_VISIT_UNVERIFIED", "The diagnosis is outside its prepared visit.");
  }
  await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id"=${payload.appointmentId}::uuid FOR UPDATE`;
  const visit = await tx.appointment.findUnique({ where: { id: payload.appointmentId },
    select: { id: true, doctorId: true, diagnosis: true, updatedAt: true } });
  if (!visit || visit.doctorId !== grant.doctorId || !visit.diagnosis?.trim()
      || visit.updatedAt.toISOString() !== decision.expectedAppointmentUpdatedAt) {
    fail("OFFLINE_REVIEW_DIAGNOSIS_CHANGED", "The official diagnosis changed or is missing. Refresh before deciding.");
  }
  return { appointmentId: visit.id };
}

async function keepCurrentBill(tx, receipt, payload, decision, grant) {
  const bill = checkedOfflineBill(payload);
  if (bill.doctorId !== grant.doctorId) fail("OFFLINE_REVIEW_BILL_SCOPE", "The bill belongs to another clinic.", 403);
  const appointmentId = await billAppointment(tx, receipt, bill, grant);
  const payment = await lockedPayment(tx, decision.paymentId, decision.expectedPaymentUpdatedAt, grant.doctorId);
  if (payment.appointmentId !== appointmentId) {
    fail("OFFLINE_REVIEW_BILL_IDENTITY", "The official bill belongs to a different visit.");
  }
  return { paymentId: payment.id };
}

async function matchVerifiedCash(tx, receipt, payload, decision, grant) {
  const cash = checkedOfflineCash(payload);
  if (cash.doctorId !== grant.doctorId || cash.method !== "CASH") {
    fail("OFFLINE_REVIEW_CASH_SCOPE", "The cash capture belongs to another clinic.", 403);
  }
  if (cash.existingPaymentId) {
    const evidence = grant.scope?.billEvidence?.[cash.existingPaymentId];
    if (decision.paymentId !== cash.existingPaymentId || !evidence
        || evidence.billRevision !== cash.billRevision || evidence.snapshotHash !== cash.snapshotHash
        || !grant.scope?.paymentIds?.includes(cash.existingPaymentId)) {
      fail("OFFLINE_REVIEW_CASH_BILL_IDENTITY", "The cash does not match its prepared bill.");
    }
  } else {
    const bill = await tx.offlineActionReceipt.findUnique({ where: {
      deviceId_actionId: { deviceId: receipt.deviceId, actionId: cash.billActionId },
    }, include: { billDraft: true } });
    if (!bill || bill.ownerUserId !== receipt.ownerUserId || bill.grantId !== receipt.grantId
        || bill.kind !== "bill.draft" || !["APPLIED", "RESOLVED"].includes(bill.state)
        || bill.canonicalPaymentId !== decision.paymentId || bill.billDraft?.doctorId !== cash.doctorId
        || hashOfflinePayload({ doctorId: bill.billDraft.doctorId, historyActionId: bill.billDraft.historyActionId,
          appointmentId: bill.billDraft.appointmentId, snapshot: bill.billDraft.snapshot }) !== bill.payloadHash
        || checkedOfflineBill({ doctorId: bill.billDraft.doctorId, historyActionId: bill.billDraft.historyActionId,
          appointmentId: bill.billDraft.appointmentId, snapshot: bill.billDraft.snapshot }).snapshotHash !== cash.snapshotHash) {
      fail("OFFLINE_REVIEW_CASH_BILL_IDENTITY", "The linked bill has no matching official outcome.");
    }
  }
  const payment = await lockedPayment(tx, decision.paymentId, decision.expectedPaymentUpdatedAt, grant.doctorId);
  if (cash.existingPaymentId) {
    const evidence = grant.scope.billEvidence[cash.existingPaymentId];
    if (payment.appointmentId !== evidence.appointmentId) {
      fail("OFFLINE_REVIEW_CASH_BILL_IDENTITY", "The official payment belongs to a different visit.");
    }
  }
  const paper = cash.paperReceiptReference.trim().toLowerCase();
  if (payment.status !== "VERIFIED" || payment.method !== "CASH" || !payment.verifiedAt
      || !payment.verifiedById || !payment.paidAt || payment.paymentProvider
      || payment.appointment.status !== "COMPLETED" || !payment.appointment.diagnosis?.trim()
      || payment.externalReference?.trim().toLowerCase() !== paper
      || !sameBillSnapshot(payment, cash.snapshot)
      || payment.amountPaid.toFixed(2) !== money(cash.amountCollectedCentavos)
      || payment.gatewayOperationToken || payment.gatewayOperationKind || payment.gatewayOperationStartedAt
      || payment.paymongoCheckoutSessionId || payment.paymongoCheckoutUrl || payment.paymongoCheckoutCreatedAt
      || payment.paymongoPaymentId || payment.paymongoPaymentIntentId || payment.paymongoQrPaymentMethodId
      || payment.paymongoStatus || payment.paymongoWebhookEventId
      || payment.paymongoQrGeneratedAt || payment.paymongoQrExpiresAt
      || await tx.paymentCheckoutSession.count({ where: { paymentId: payment.id } })) {
    fail("OFFLINE_REVIEW_CASH_NOT_VERIFIED", "The captured cash has no exact verified official cash payment. Keep it pending.");
  }
  const samePaper = await tx.$queryRaw`SELECT "receiptId" FROM "OfflineCashCapture"
    WHERE lower(btrim("paperReceiptReference"))=${paper}`;
  if (samePaper.some((row) => row.receiptId !== receipt.id)
      || await tx.offlineActionReceipt.findFirst({ where: { id: { not: receipt.id }, kind: "cash.capture",
        canonicalPaymentId: payment.id, state: { in: ["APPLIED", "RESOLVED"] } }, select: { id: true } })) {
    fail("OFFLINE_REVIEW_CASH_DUPLICATE", "Another cash capture uses this payment or paper reference.");
  }
  return { paymentId: payment.id };
}

export async function resolveOfflineDomainReview(database, rawAuth, rawInput, { clock = () => new Date() } = {}) {
  const input = inputSchema.parse(rawInput);
  const policy = decisions[input.decision.type];
  if (!policy) fail("OFFLINE_REVIEW_DECISION_UNKNOWN", "This decision is unavailable.", 400);
  return runSerializableTransaction(database, async (tx) => {
    const now = clock();
    const reviewer = await authorizeOfflinePersonnel(tx, rawAuth, now);
    if (reviewer.role !== policy.role) fail("OFFLINE_REVIEW_ROLE_FORBIDDEN", "This decision requires the responsible role.", 403);
    const receipt = await tx.offlineActionReceipt.findFirst({ where: { ownerUserId: reviewer.userId,
      deviceId: input.deviceId, actionId: input.actionId } });
    if (!receipt || receipt.kind !== policy.kind) fail("OFFLINE_RECEIPT_NOT_FOUND", "This review item is unavailable.", 404);
    let appliedDecision = false;
    const resolved = await transitionOfflineActionReceipt(tx, {
      userId: reviewer.userId, deviceId: input.deviceId, actionId: input.actionId,
      actorUserId: reviewer.userId, state: "RESOLVED", resolutionCode: policy.code, now,
    }, async (lockedTx, lockedReceipt) => {
      if (lockedReceipt.state !== "NEEDS_REVIEW" || lockedReceipt.updatedAt.toISOString() !== input.expectedReceiptUpdatedAt) {
        fail("OFFLINE_REVIEW_VERSION_CHANGED", "This review item changed. Refresh before deciding.");
      }
      const grant = await revalidateOfflineApplicationAuthority(lockedTx, lockedReceipt);
      if (grant.roleCode !== policy.role || grant.doctorId !== reviewer.doctorId) {
        fail("OFFLINE_REVIEW_ROLE_FORBIDDEN", "The original clinic authority changed.", 403);
      }
      const payload = await readOfflineStagedPayload(lockedTx, lockedReceipt);
      if (hashOfflinePayload(payload) !== lockedReceipt.payloadHash) {
        fail("OFFLINE_REVIEW_CONTENT_MISMATCH", "The preserved offline evidence no longer matches its receipt.");
      }
      const result = input.decision.type === "KEEP_CURRENT_DIAGNOSIS"
        ? await keepCurrentDiagnosis(lockedTx, lockedReceipt, payload, input.decision, grant)
        : input.decision.type === "KEEP_CURRENT_BILL"
          ? await keepCurrentBill(lockedTx, lockedReceipt, payload, input.decision, grant)
          : await matchVerifiedCash(lockedTx, lockedReceipt, payload, input.decision, grant);
      appliedDecision = true;
      return result;
    });
    if (resolved.resolutionCode !== policy.code
        || (input.decision.paymentId && resolved.canonicalPaymentId !== input.decision.paymentId)) {
      fail("OFFLINE_RECEIPT_STATE_CONFLICT", "This review item already has a different outcome.");
    }
    if (appliedDecision) {
      await tx.auditTrail.create({ data: { actorUserId: reviewer.userId,
        action: "OFFLINE_DOMAIN_REVIEW_DECISION", entityType: "OFFLINE_ACTION", entityId: receipt.id,
        newValues: { resolutionId: input.resolutionId, decision: input.decision.type,
          expectedReceiptUpdatedAt: input.expectedReceiptUpdatedAt,
          expectedCurrentUpdatedAt: input.decision.expectedAppointmentUpdatedAt ?? input.decision.expectedPaymentUpdatedAt,
          canonicalAppointmentId: resolved.canonicalAppointmentId, canonicalPaymentId: resolved.canonicalPaymentId } } });
    } else {
      const prior = await tx.auditTrail.findFirst({ where: { action: "OFFLINE_DOMAIN_REVIEW_DECISION",
        entityType: "OFFLINE_ACTION", entityId: receipt.id }, select: { newValues: true } });
      if (prior?.newValues?.resolutionId !== input.resolutionId
          || prior.newValues.decision !== input.decision.type
          || prior.newValues.expectedReceiptUpdatedAt !== input.expectedReceiptUpdatedAt
          || prior.newValues.expectedCurrentUpdatedAt !== (input.decision.expectedAppointmentUpdatedAt
            ?? input.decision.expectedPaymentUpdatedAt)) {
        fail("OFFLINE_RECEIPT_STATE_CONFLICT", "This review item already has a different recorded decision.");
      }
    }
    return { receiptId: resolved.id, actionId: resolved.actionId, state: resolved.state,
      resolutionCode: resolved.resolutionCode, canonicalAppointmentId: resolved.canonicalAppointmentId,
      canonicalPaymentId: resolved.canonicalPaymentId, resolvedAt: resolved.resolvedAt?.toISOString() ?? null };
  }, { retryDelayMs: 10 });
}
