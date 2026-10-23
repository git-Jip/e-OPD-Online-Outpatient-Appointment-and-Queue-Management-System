import { minorUnits } from "../../../../shared/lanMoney.js";
import { HOSPITAL_RECEIPT_SCOPE, receiptKeys } from "../../lan/billing/contracts.js";
import { clinicalConflict, writeRow } from "./domainWrites.js";

export async function applyCash(tx, x) {
  const { c, r, facts, snapshot: s, payment, item, at } = x, cash = facts.cash;
  if (!payment?.isPosted || !cash || cash.id !== item.row.operationId || r.cashId !== cash.id || cash.billVersion !== c.expectedBillVersion ||
      r.status !== "CASH_RECORDED_LOCALLY" || cash.amount !== r.amountPaid || cash.amount !== s.amountDue || cash.amount !== c.amountPaid ||
      minorUnits(cash.amount) <= 0n || cash.collectorUserId !== x.p.userId || cash.collectedAt !== item.operation.capturedAt ||
      cash.receiptSeries !== c.receiptSeries || cash.receiptNumber !== c.receiptNumber) throw clinicalConflict("CASH_CAPTURE_PROVENANCE_CONFLICT");
  const keys = receiptKeys(c.receiptSeries, c.receiptNumber);
  if (await tx.lanCashSettlement.count({ where: { hospitalId: HOSPITAL_RECEIPT_SCOPE, ...keys } })) throw clinicalConflict("DUPLICATE_PAPER_RECEIPT");
  await writeRow(tx, item, "Payment", payment.id, { amountPaid: cash.amount, method: "CASH", status: "VERIFIED", paidAt: at,
    recordedById: x.p.userId, verifiedById: x.p.userId, verifiedAt: at, onsitePaymentRequestedAt: null, rejectionReason: null,
    externalReference: `lan-cash:${item.row.serverId}:${item.row.operationId}`, billRevision: payment.billRevision + 1, updatedAt: at });
  await tx.lanCashSettlement.create({ data: { id: cash.id, receiptId: item.row.id, paymentId: payment.id, hospitalId: HOSPITAL_RECEIPT_SCOPE,
    receiptSeries: c.receiptSeries, receiptNumber: c.receiptNumber, ...keys, amountCents: minorUnits(cash.amount),
    collectorUserId: x.p.userId, deviceId: x.p.deviceId, collectedAt: at } });
  await tx.lanApplicationMapping.create({ data: { receiptId: item.row.id, entityType: "CASH_SETTLEMENT", canonicalId: cash.id } });
}
