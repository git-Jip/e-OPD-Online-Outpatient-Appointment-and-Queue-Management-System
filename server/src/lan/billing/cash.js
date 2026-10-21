import { minorUnits, decimalMoney } from "../../../../shared/lanMoney.js";
import { assertLocalQueueAction } from "../../../../shared/localQueuePolicy.js";
import { queueConflict, rowKey, scopeWhere } from "../queue/contracts.js";
import { billingContext } from "./context.js";
import { materializeBill } from "./bills.js";
import { HOSPITAL_RECEIPT_SCOPE, receiptKeys } from "./contracts.js";

export async function recordCash(tx, current, data, command, now, storage) {
  assertLocalQueueAction(current.cap, "cash");
  const context = await billingContext(tx, current, data, command.visitId, storage);
  const version = context.bill?.version ?? 0n;
  if (version !== BigInt(command.expectedBillVersion) || (context.bill?.status ?? (context.source?.isPosted ? "POSTED" : "DRAFT")) !== "POSTED") {
    throw queueConflict("Review and post the current bill before recording cash.");
  }
  const due = minorUnits(context.snapshot.amountDue), paid = minorUnits(command.amountPaid);
  if (command.method !== "CASH" || due <= 0n || paid !== due) throw queueConflict("Record the full positive amount due in cash only.");
  const bill = await materializeBill(tx, current, context, command, now, storage);
  await tx.localCashCapture.create({ data: { id: command.operationId, ...scopeWhere(current.scope), billId: bill.id, billVersion: version,
    canonicalPaymentId: bill.canonicalPaymentId, hospitalId: HOSPITAL_RECEIPT_SCOPE,
    receiptSeries: command.receiptSeries, receiptNumber: command.receiptNumber, ...receiptKeys(command.receiptSeries, command.receiptNumber),
    amountCents: paid, collectorUserId: current.grant.userId, deviceId: current.grant.deviceId, collectedAt: now,
    externalReference: `lan-cash:${current.scope.serverId}:${command.operationId}` } });
  await tx.localBill.update({ where: rowKey(current.scope, bill.id), data: { status: "CASH_RECORDED" } });
  return { billId: bill.id, billVersion: String(version), status: "CASH_RECORDED_LOCALLY", amountPaid: decimalMoney(paid), cashId: command.operationId };
}
