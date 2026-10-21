import { randomUUID } from "node:crypto";
import { billAmounts, minorUnits, decimalMoney } from "../../../../shared/lanMoney.js";
import { assertLocalQueueAction } from "../../../../shared/localQueuePolicy.js";
import { encryptStorage } from "../security/envelopes.js";
import { queueConflict, rowKey, scopeWhere } from "../queue/contracts.js";
import { billingContext, billAad } from "./context.js";

export async function retainBillRevision(tx, bill, version, snapshot, operationId, now, storage) {
  const keyId = storage.activeKeyId;
  return tx.localBillRevision.create({ data: { billId: bill.id, ...scopeWhere({ id: bill.scopeId, epoch: bill.epoch }), version, operationId,
    subtotalCents: minorUnits(snapshot.subtotal), discountCents: minorUnits(snapshot.totalDiscount), amountDueCents: minorUnits(snapshot.amountDue),
    recordedAt: now, keyId, encryptedSnapshot: encryptStorage(snapshot, storage.keys.get(keyId), billAad(bill, version)) } });
}
export async function materializeBill(tx, current, context, command, now, storage) {
  if (context.bill) return context.bill;
  const bill = await tx.localBill.create({ data: { id: randomUUID(), ...scopeWhere(current.scope), visitId: context.visit.id,
    canonicalPaymentId: context.source?.id, canonicalBillRevision: context.source?.billRevision, sourceCheckpoint: current.scope.checkpoint,
    createdByOperationId: command.operationId, status: context.source?.isPosted ? "POSTED" : "DRAFT" } });
  await retainBillRevision(tx, bill, 0n, context.snapshot, null, now, storage);
  return bill;
}
export async function saveBill(tx, current, data, command, now, storage) {
  assertLocalQueueAction(current.cap, "billing");
  const context = await billingContext(tx, current, data, command.visitId, storage);
  if ((context.bill?.version ?? 0n) !== BigInt(command.expectedBillVersion)) throw queueConflict("The bill changed. Review its saved revision.");
  let base = context.snapshot.base, rateRevision = context.snapshot.rateRevision;
  if (command.rateId !== context.snapshot.rateId) {
    const rate = data.rates.find(row => row.id === command.rateId && row.doctorId === current.scope.doctorId);
    if (!rate) throw queueConflict("Choose a prepared price rule for the assigned doctor.");
    base = { label: rate.name, amount: decimalMoney(minorUnits(rate.amount)) }; rateRevision = rate.updatedAt;
  }
  if (command.rateRevision !== rateRevision) throw queueConflict("The selected rate revision changed. Review the prepared rate.");
  if (context.bill?.status === "POSTED" && !command.post || !context.bill && context.source?.isPosted && !command.post) {
    throw queueConflict("A posted bill cannot be changed back into a draft.");
  }
  let amounts;
  try { amounts = billAmounts(base.amount, command.lineItems, command.totalDiscount); }
  catch (error) { throw queueConflict(error.message); }
  const snapshot = { ...context.snapshot, base, rateId: command.rateId, rateRevision,
    lineItems: command.lineItems.map(item => ({ label: item.label, amount: decimalMoney(minorUnits(item.amount)) })), ...amounts };
  const bill = await materializeBill(tx, current, context, command, now, storage), version = bill.version + 1n;
  await retainBillRevision(tx, bill, version, snapshot, command.operationId, now, storage);
  const status = command.post ? "POSTED" : "DRAFT";
  await tx.localBill.update({ where: rowKey(current.scope, bill.id), data: { version, status } });
  return { billId: bill.id, billVersion: String(version), status, amountDue: snapshot.amountDue };
}
