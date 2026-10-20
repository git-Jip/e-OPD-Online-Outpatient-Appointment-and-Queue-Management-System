import { AppError } from "../common/utils/AppError.js";
import { checkedOfflineBill, checkedOfflineCash, exactPaymentCentavos, paymentAmount } from "../common/validators/offlineCashSchemas.js";
import { offlineDigest } from "../security/offlineGrantCrypto.js";
import { billProjection } from "./offlineSnapshotProjection.js";

const waiting = (reasonCode) => ({ state: "WAITING_DEPENDENCY", reasonCode });
const review = (reasonCode) => ({ state: "NEEDS_REVIEW", reasonCode });
const conflict = (reasonCode) => { throw new AppError("Offline cash or bill needs authorized review.", 409, { code: reasonCode }); };
const requiredCode = { APPOINTMENT: "OPD_CONSULTATION", SCHEDULE: "OPD_SCHEDULE_CONSULTATION" };
const sameTime = (left, right) => new Date(left).getTime() === new Date(right).getTime();
const paymentInclude = { lineItems: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
  discounts: { orderBy: { discountRuleId: "asc" } } };

async function lockVisit(tx, appointmentId) {
  await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id"=${appointmentId}::uuid FOR UPDATE`;
  const visit = await tx.appointment.findUnique({ where: { id: appointmentId },
    select: { id: true, doctorId: true, patientId: true, bookingPath: true, status: true, diagnosis: true,
      appointmentDate: true, patient: { select: { userId: true } } } });
  if (!visit || visit.status !== "COMPLETED" || !visit.diagnosis?.trim()) conflict("OFFLINE_CASH_CLINICAL_CONFLICT");
  return visit;
}

async function paymentForVisit(tx, appointmentId) {
  const existing = await tx.paymentRecord.findUnique({ where: { appointmentId }, include: paymentInclude });
  if (!existing) return null;
  await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id"=${existing.id}::uuid FOR UPDATE`;
  return tx.paymentRecord.findUnique({ where: { appointmentId }, include: paymentInclude });
}

async function noGatewayOrSettlement(tx, payment) {
  if (!payment) return;
  if (payment.medicalRequestId || payment.status !== "UNPAID" || !payment.amountPaid.isZero()
      || payment.method !== "CASH" || payment.paymentProvider || payment.externalReference
      || payment.paidAt || payment.verifiedAt || payment.verifiedById || payment.onsitePaymentRequestedAt) {
    conflict("OFFLINE_CASH_PAYMENT_STATE_CONFLICT");
  }
  if (payment.gatewayOperationToken || payment.gatewayOperationKind || payment.gatewayOperationStartedAt
      || payment.paymongoCheckoutSessionId || payment.paymongoCheckoutUrl || payment.paymongoPaymentId
      || payment.paymongoPaymentIntentId || payment.paymongoQrPaymentMethodId || payment.paymongoStatus
      || payment.paymongoWebhookEventId || payment.paymongoCheckoutCreatedAt || payment.paymongoQrGeneratedAt
      || payment.paymongoQrExpiresAt || await tx.paymentCheckoutSession.count({ where: { paymentId: payment.id,
        OR: [{ reconciliationStatus: "PENDING" }, { lifecycle: { in: ["PREPARING", "ACTIVE", "PAID_EXCEPTION"] } }] } })) {
    conflict("OFFLINE_CASH_GATEWAY_CONFLICT");
  }
}

async function currentRate(tx, doctorId, bookingPath, snapshot) {
  const rule = await tx.doctorServicePriceRule.findUnique({ where: { id: snapshot.rateRuleId } });
  let currentAmount = null;
  try { if (rule) currentAmount = exactPaymentCentavos(rule.amount); } catch { /* Out-of-range live rate needs review. */ }
  if (!rule || rule.doctorId !== doctorId || rule.code !== requiredCode[bookingPath]
      || !rule.isActive || rule.removedAt || !["APPOINTMENT", null].includes(rule.category)
      || !sameTime(rule.updatedAt, snapshot.rateUpdatedAt)
      || currentAmount !== snapshot.rateAmountCentavos) {
    conflict("OFFLINE_BILL_RATE_CHANGED");
  }
  return rule;
}

async function historyForBill(tx, receipt, bill) {
  if (!bill.historyActionId) return review("OFFLINE_BILL_LOCAL_FINISH_REQUIRED");
  const historyReceipt = await tx.offlineActionReceipt.findUnique({ where: {
    deviceId_actionId: { deviceId: receipt.deviceId, actionId: bill.historyActionId },
  }, include: { consultationHistory: true } });
  if (!historyReceipt) return waiting("OFFLINE_BILL_HISTORY_PENDING");
  if (historyReceipt.ownerUserId !== receipt.ownerUserId || historyReceipt.grantId !== receipt.grantId
      || historyReceipt.kind !== "queue.history" || historyReceipt.consultationHistory?.doctorId !== bill.doctorId
      || historyReceipt.consultationHistory?.events?.at(-1)?.type !== "FINISHED"
      || (bill.appointmentId && bill.appointmentId !== historyReceipt.consultationHistory.appointmentId)) {
    return review("OFFLINE_BILL_HISTORY_CONFLICT");
  }
  if (historyReceipt.state === "NEEDS_REVIEW"
      && historyReceipt.reasonCode === "OFFLINE_LIVE_SERVING_POINTER_CONFLICT") {
    return waiting("OFFLINE_BILL_HISTORY_PENDING");
  }
  if (historyReceipt.state === "NEEDS_REVIEW" || historyReceipt.state === "RESOLVED") {
    return review("OFFLINE_BILL_HISTORY_REVIEW");
  }
  if (historyReceipt.state !== "APPLIED" || !historyReceipt.canonicalAppointmentId) {
    return waiting("OFFLINE_BILL_HISTORY_PENDING");
  }
  return { state: "READY", historyReceipt, appointmentId: historyReceipt.canonicalAppointmentId };
}

function matchesNewBill(payment, bill, rate) {
  const snapshot = bill.snapshot;
  const [base, ...additional] = payment.lineItems;
  return payment.billRevision === 1 && payment.isPosted && payment.recordedById === bill.ownerUserId
    && payment.doctorServicePriceRuleId === rate.id && payment.servicePriceRuleId === null
    && exactPaymentCentavos(payment.subtotal) === snapshot.subtotalCentavos
    && exactPaymentCentavos(payment.totalDiscount) === snapshot.discountCentavos
    && exactPaymentCentavos(payment.amountDue) === snapshot.amountDueCentavos
    && payment.lineItems.length === snapshot.lineItems.length + 1
    && base?.sortOrder === 0 && exactPaymentCentavos(base.amount) === snapshot.rateAmountCentavos
    && additional.every((item, index) => item.sortOrder === index + 1
      && item.label === snapshot.lineItems[index].label
      && exactPaymentCentavos(item.amount) === snapshot.lineItems[index].amountCentavos);
}

export async function evaluateOfflineBillDraft(tx, receipt, rawPayload) {
  const bill = checkedOfflineBill(rawPayload);
  const resolved = await historyForBill(tx, receipt, bill);
  if (resolved.state !== "READY") return resolved;
  return { state: "APPLIED", effect: async (transaction) => {
    const visit = await lockVisit(transaction, resolved.appointmentId);
    if (visit.doctorId !== bill.doctorId || (bill.appointmentId && visit.id !== bill.appointmentId)
        || visit.patientId !== resolved.historyReceipt.consultationHistory.patientId) conflict("OFFLINE_BILL_VISIT_CONFLICT");
    const rate = await currentRate(transaction, bill.doctorId, visit.bookingPath, bill.snapshot);
    const other = await transaction.offlineBillDraft.findFirst({ where: { historyActionId: bill.historyActionId,
      receiptId: { not: receipt.id } }, select: { receiptId: true } });
    if (other) conflict("OFFLINE_BILL_DUPLICATE_CAPTURE");
    let payment = await paymentForVisit(transaction, visit.id);
    await noGatewayOrSettlement(transaction, payment);
    if (payment) {
      const provenance = await transaction.auditTrail.findFirst({ where: {
        action: "OFFLINE_AUTOMATIC_BASE_BILL_CREATED", entityType: "PAYMENT", entityId: payment.id,
      }, select: { newValues: true } });
      const baseOnly = !payment.isPosted && payment.billRevision === 0 && !payment.recordedById
        && provenance?.newValues?.historyReceiptId === resolved.historyReceipt.id
        && payment.doctorServicePriceRuleId === rate.id && payment.servicePriceRuleId === null
        && payment.discounts.length === 0
        && payment.lineItems.length === 1 && payment.lineItems[0].sortOrder === 0
        && payment.lineItems[0].label === rate.name
        && exactPaymentCentavos(payment.lineItems[0].amount) === bill.snapshot.rateAmountCentavos
        && exactPaymentCentavos(payment.subtotal) === bill.snapshot.rateAmountCentavos
        && exactPaymentCentavos(payment.totalDiscount) === 0
        && exactPaymentCentavos(payment.amountDue) === bill.snapshot.rateAmountCentavos;
      if (!baseOnly) conflict("OFFLINE_BILL_COMPETING_CHARGE");
    }
    const lineItems = [{ label: rate.name, amount: paymentAmount(bill.snapshot.rateAmountCentavos), sortOrder: 0 },
      ...bill.snapshot.lineItems.map((item, index) => ({ label: item.label,
        amount: paymentAmount(item.amountCentavos), sortOrder: index + 1 }))];
    const data = { doctorServicePriceRuleId: rate.id, servicePriceRuleId: null,
      subtotal: paymentAmount(bill.snapshot.subtotalCentavos), totalDiscount: paymentAmount(bill.snapshot.discountCentavos),
      amountDue: paymentAmount(bill.snapshot.amountDueCentavos), amountPaid: "0.00", method: "CASH",
      status: "UNPAID", isPosted: true, recordedById: receipt.ownerUserId };
    payment = payment ? await transaction.paymentRecord.update({ where: { id: payment.id },
      data: { ...data, billRevision: { increment: 1 }, lineItems: { deleteMany: {}, create: lineItems } } })
      : await transaction.paymentRecord.create({ data: { appointmentId: visit.id, ...data, billRevision: 1,
        lineItems: { create: lineItems } } });
    await transaction.auditTrail.create({ data: { actorUserId: receipt.ownerUserId,
      action: "OFFLINE_BILL_APPLIED", entityType: "PAYMENT", entityId: payment.id,
      newValues: { billReceiptId: receipt.id, historyReceiptId: resolved.historyReceipt.id,
        rateRuleId: rate.id, subtotalCentavos: bill.snapshot.subtotalCentavos,
        discountCentavos: bill.snapshot.discountCentavos, amountDueCentavos: bill.snapshot.amountDueCentavos } } });
    return { paymentId: payment.id };
  } };
}

async function billForCash(tx, receipt, cash) {
  if (cash.existingPaymentId) {
    const evidence = (await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: receipt.grantId } })).scope
      ?.billEvidence?.[cash.existingPaymentId];
    if (!evidence || evidence.billRevision !== cash.billRevision || evidence.snapshotHash !== cash.snapshotHash) {
      return review("OFFLINE_CASH_PREPARED_BILL_CONFLICT");
    }
    return { state: "READY", appointmentId: evidence.appointmentId, paymentId: cash.existingPaymentId,
      billReceipt: null };
  }
  const billReceipt = await tx.offlineActionReceipt.findUnique({ where: {
    deviceId_actionId: { deviceId: receipt.deviceId, actionId: cash.billActionId },
  }, include: { billDraft: true } });
  if (!billReceipt) return waiting("OFFLINE_CASH_BILL_PENDING");
  if (billReceipt.ownerUserId !== receipt.ownerUserId || billReceipt.grantId !== receipt.grantId
      || billReceipt.kind !== "bill.draft" || billReceipt.billDraft?.doctorId !== cash.doctorId
      || offlineDigest(billReceipt.billDraft.snapshot) !== cash.snapshotHash) {
    return review("OFFLINE_CASH_BILL_CAPTURE_CONFLICT");
  }
  if (billReceipt.state === "NEEDS_REVIEW" || billReceipt.state === "RESOLVED") return review("OFFLINE_CASH_BILL_REVIEW");
  if (billReceipt.state !== "APPLIED" || !billReceipt.canonicalPaymentId) return waiting("OFFLINE_CASH_BILL_PENDING");
  return { state: "READY", paymentId: billReceipt.canonicalPaymentId, billReceipt };
}

export async function evaluateOfflineCashCapture(tx, receipt, rawPayload, appliedAt = new Date()) {
  const cash = checkedOfflineCash(rawPayload);
  const linked = await billForCash(tx, receipt, cash);
  if (linked.state !== "READY") return linked;
  return { state: "APPLIED", effect: async (transaction) => {
    // Paper numbers stay immutable on staged evidence. This advisory lock
    // serializes different visits using the same paper reference.
    await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(
      ('eopd:cash:' || lower(btrim(${cash.paperReceiptReference})))::text, 0))::text AS "locked"`;
    const samePaper = await transaction.$queryRaw`SELECT "receiptId" FROM "OfflineCashCapture"
      WHERE lower(btrim("paperReceiptReference"))=lower(btrim(${cash.paperReceiptReference}))`;
    if (samePaper.some((row) => row.receiptId !== receipt.id)) conflict("OFFLINE_CASH_PAPER_REFERENCE_REUSED");
    const onlineReference = await transaction.$queryRaw`SELECT "id" FROM "Payment"
      WHERE lower(btrim("externalReference"))=lower(btrim(${cash.paperReceiptReference})) LIMIT 1`;
    if (onlineReference.length) conflict("OFFLINE_CASH_PAPER_REFERENCE_REUSED");
    const existing = await transaction.paymentRecord.findUnique({ where: { id: linked.paymentId },
      select: { appointmentId: true } });
    if (!existing?.appointmentId || (linked.appointmentId && linked.appointmentId !== existing.appointmentId)) {
      conflict("OFFLINE_CASH_BILL_IDENTITY_CONFLICT");
    }
    const visit = await lockVisit(transaction, existing.appointmentId);
    if (visit.doctorId !== cash.doctorId) conflict("OFFLINE_CASH_VISIT_CONFLICT");
    const payment = await paymentForVisit(transaction, visit.id);
    if (payment?.id !== linked.paymentId) conflict("OFFLINE_CASH_BILL_IDENTITY_CONFLICT");
    await noGatewayOrSettlement(transaction, payment);
    if (!payment.isPosted) conflict("OFFLINE_CASH_BILL_NOT_POSTED");
    const other = await transaction.offlineCashCapture.findFirst({ where: {
      receiptId: { not: receipt.id },
      OR: cash.billActionId ? [{ billActionId: cash.billActionId }] : [{ existingPaymentId: cash.existingPaymentId }],
    }, select: { receiptId: true } });
    if (other || await transaction.offlineActionReceipt.findFirst({ where: { kind: "cash.capture",
      canonicalPaymentId: payment.id, state: "APPLIED", id: { not: receipt.id } }, select: { id: true } })) {
      conflict("OFFLINE_CASH_DUPLICATE_CAPTURE");
    }
    if (cash.existingPaymentId) {
      if (payment.billRevision !== cash.billRevision) conflict("OFFLINE_CASH_BILL_REVISION_CHANGED");
      const current = billProjection(payment, visit);
      if (!current.cashEligible || offlineDigest(current.captureSnapshot) !== cash.snapshotHash) {
        conflict("OFFLINE_CASH_BILL_CHANGED");
      }
    } else {
      const { receiptId: _receiptId, ...billDraft } = linked.billReceipt.billDraft;
      const bill = checkedOfflineBill(billDraft);
      const rule = await currentRate(transaction, cash.doctorId, visit.bookingPath, bill.snapshot);
      if (!matchesNewBill(payment, { ...bill, ownerUserId: receipt.ownerUserId }, rule)
          || cash.snapshotHash !== bill.snapshotHash) conflict("OFFLINE_CASH_BILL_CHANGED");
    }
    const saved = await transaction.paymentRecord.update({ where: { id: payment.id }, data: {
      amountPaid: paymentAmount(cash.amountCollectedCentavos), method: "CASH", status: "VERIFIED",
      isPosted: true, paidAt: new Date(cash.collectedAt), verifiedAt: appliedAt,
      recordedById: receipt.ownerUserId, verifiedById: receipt.ownerUserId,
      billRevision: { increment: 1 },
    } });
    await transaction.auditTrail.create({ data: { actorUserId: receipt.ownerUserId,
      action: "OFFLINE_CASH_APPLIED", entityType: "PAYMENT", entityId: saved.id,
      newValues: { cashReceiptId: receipt.id, billReceiptId: linked.billReceipt?.id ?? null,
        assertedCollectedAt: cash.collectedAt, receivedAt: receipt.receivedAt.toISOString(),
        verifiedAt: appliedAt.toISOString(), amountDueCentavos: cash.snapshot.amountDueCentavos,
        amountCollectedCentavos: cash.amountCollectedCentavos, paperReferencePresent: true } } });
    await transaction.notification.create({ data: { userId: visit.patient.userId, appointmentId: visit.id,
      type: "APPOINTMENT_UPDATED", channel: "IN_APP", status: "SENT", title: "Onsite payment verified",
      message: `Your onsite cash payment of PHP ${paymentAmount(cash.amountCollectedCentavos)} was recorded and verified.`,
      sentAt: appliedAt } });
    return { paymentId: saved.id };
  } };
}
