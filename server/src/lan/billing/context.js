import { decimalMoney, minorUnits } from "../../../../shared/lanMoney.js";
import { decryptStorage } from "../security/envelopes.js";
import { queueConflict, rowKey, scopeWhere } from "../queue/contracts.js";

export const billAad = (bill, version) => `LOCAL_BILL:${bill.id}:${bill.scopeId}:${bill.epoch}:${version}`;
export function savedBillSnapshot(bill, storage) {
  const row = bill.revisions[0];
  if (!row || row.version !== bill.version) throw queueConflict("Saved billing evidence needs review.");
  return JSON.parse(decryptStorage(row.encryptedSnapshot, storage.keys.get(row.keyId), billAad(bill, row.version)));
}
export function initialBillSnapshot(visit, source, data, scope) {
  const code = visit.bookingPath === "SCHEDULE" ? "OPD_SCHEDULE_CONSULTATION" : "OPD_CONSULTATION";
  const rule = data.rates.find(row => row.code === code && row.doctorId === scope.doctorId) ?? data.rates.find(row => row.doctorId === scope.doctorId);
  const additional = source?.lineItems.filter(row => row.sortOrder > 0).sort((a, b) => a.sortOrder - b.sortOrder) ?? [];
  const baseItem = source?.lineItems.find(row => row.sortOrder === 0);
  const base = source ? minorUnits(baseItem?.amount ?? decimalMoney(minorUnits(source.subtotal) - additional.reduce((sum, row) => sum + minorUnits(row.amount), 0n))) : minorUnits(rule?.amount ?? "0");
  return { rateId: source?.doctorServicePriceRuleId ?? rule?.id ?? null,
    rateRevision: source ? `bill:${source.id}:${source.billRevision}:${source.updatedAt}` : rule?.updatedAt ?? "unavailable",
    base: { label: baseItem?.label ?? rule?.name ?? "Saved consultation charge", amount: decimalMoney(base) },
    lineItems: additional.map(row => ({ label: row.label, amount: decimalMoney(minorUnits(row.amount)) })),
    subtotal: source ? decimalMoney(minorUnits(source.subtotal)) : decimalMoney(base),
    totalDiscount: source ? decimalMoney(minorUnits(source.totalDiscount)) : "0.00",
    amountDue: source ? decimalMoney(minorUnits(source.amountDue)) : decimalMoney(base),
    preparedFinancial: source ?? null, checkpoint: String(scope.checkpoint) };
}
export function financialBlock(visit, source, bill, snapshot, data, scope) {
  if (visit.status !== "COMPLETED" || !data.selectedPatientIds.includes(visit.patientId)) return "A prepared completed consultation is required.";
  if (bill?.cash || bill?.status === "CASH_RECORDED") return "Cash is already recorded. Bill amounts are frozen.";
  if (bill && bill.sourceCheckpoint !== scope.checkpoint) return "Prepared financial facts changed; online reconciliation is required.";
  const sum = minorUnits(snapshot.base.amount) + snapshot.lineItems.reduce((total, item) => total + minorUnits(item.amount), 0n);
  if (sum !== minorUnits(snapshot.subtotal) || sum - minorUnits(snapshot.totalDiscount) !== minorUnits(snapshot.amountDue)) {
    return "The prepared bill totals need online review.";
  }
  if (source) {
    const historyUnclear = source.checkoutSessions.some(row => !["EXPIRED", "FAILED"].includes(row.lifecycle) ||
      row.reconciliationStatus && row.reconciliationStatus !== "REVIEWED" || row.paidAt || row.paidAmountCentavos != null || row.paidCurrency);
    if (source.gatewayUncertain !== false || historyUnclear) return "Gateway activity is active or unresolved. Continue after online reconciliation.";
    if (source.method !== "CASH" || source.status !== "UNPAID" || minorUnits(source.amountPaid) !== 0n || source.paidAt || source.verifiedAt ||
        !source.doctorServicePriceRuleId || source.servicePriceRuleId) return "The prepared bill is not eligible for local cash changes.";
    const wasComplete = data.appointments.find(row => row.id === source.appointmentId)?.status === "COMPLETED";
    if (wasComplete && source.isPosted && minorUnits(source.amountDue) > 0n && source.cashEligible !== true) return "Prepared cash eligibility needs online review.";
  }
  if (!data.rates.some(rate => rate.id === snapshot.rateId && rate.doctorId === scope.doctorId)) return "A prepared doctor-owned consultation rate is required.";
  return null;
}
export const billInclude = { revisions: { orderBy: { version: "desc" }, take: 1 }, cash: true };
export async function billingContext(tx, current, data, visitId, storage) {
  const scope = current.scope, visit = await tx.localClinicVisit.findUnique({ where: rowKey(scope, visitId), include: { completion: true } });
  if (!visit || current.cap.doctorId !== scope.doctorId || !data.selectedPatientIds.includes(visit.patientId)) throw queueConflict("Prepared consultation required.");
  const sources = data.bills.filter(row => row.appointmentId === visit.id);
  if (sources.length > 1) throw queueConflict("Prepared payment identity needs review.");
  const source = sources[0] ?? null, bill = await tx.localBill.findUnique({ where: { visitId_scopeId_epoch: { visitId, ...scopeWhere(scope) } }, include: billInclude });
  const snapshot = bill ? savedBillSnapshot(bill, storage) : initialBillSnapshot(visit, source, data, scope);
  const blocked = financialBlock(visit, source, bill, snapshot, data, scope);
  if (blocked) throw queueConflict(blocked);
  return { visit, source, bill, snapshot };
}
export function cashView(row) {
  return row ? { id: row.id, billVersion: String(row.billVersion), amount: decimalMoney(row.amountCents), collectorUserId: row.collectorUserId,
    collectedAt: row.collectedAt.toISOString(), receiptSeries: row.receiptSeries, receiptNumber: row.receiptNumber, status: "CASH_RECORDED_LOCALLY" } : null;
}
export async function billingSnapshot(tx, current, data, storage, visits, names) {
  if (current.cap.roleCode !== "DOCTOR_SECRETARY") return null;
  const bills = await tx.localBill.findMany({ where: scopeWhere(current.scope), include: billInclude });
  const byVisit = new Map(bills.map(row => [row.visitId, row]));
  return { rates: data.rates.filter(row => row.doctorId === current.scope.doctorId),
    visits: visits.filter(row => row.status === "COMPLETED" && data.selectedPatientIds.includes(row.patientId)).map(visit => {
      const source = data.bills.find(row => row.appointmentId === visit.id), bill = byVisit.get(visit.id);
      const snapshot = bill ? savedBillSnapshot(bill, storage) : initialBillSnapshot(visit, source, data, current.scope);
      const { preparedFinancial: _preparedFinancial, ...publicSnapshot } = snapshot;
      return { visitId: visit.id, name: names.get(visit.patientId), billId: bill?.id ?? null, version: String(bill?.version ?? 0),
        status: bill?.status ?? (source?.isPosted ? "POSTED" : "DRAFT"), snapshot: publicSnapshot, cash: cashView(bill?.cash),
        blocked: financialBlock(visit, source, bill, snapshot, data, current.scope) };
    }) };
}
export async function financialJournalFacts(tx, scope, visitId, storage) {
  const bill = await tx.localBill.findUniqueOrThrow({ where: { visitId_scopeId_epoch: { visitId, ...scopeWhere(scope) } }, include: billInclude });
  return { billSnapshot: savedBillSnapshot(bill, storage), cash: cashView(bill.cash),
    canonicalPaymentId: bill.canonicalPaymentId, canonicalBillRevision: bill.canonicalBillRevision, sourceCheckpoint: String(bill.sourceCheckpoint) };
}
