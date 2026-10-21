import { z } from "zod";
import { canonical } from "../../lan/security/envelopes.js";
import { initialBillSnapshot, financialBlock } from "../../lan/billing/context.js";
import { moneyInput } from "../../lan/billing/contracts.js";
import { billAmounts, minorUnits, decimalMoney } from "../../../../shared/lanMoney.js";
import { billSchema, rateSchema, selectFields } from "../../lan/preparation/contracts.js";
import { clinicalContext, waitingClinical } from "./clinicalContext.js";
import { clinicalConflict, unchanged } from "./domainWrites.js";

const id = z.string().uuid(), version = z.string().regex(/^(0|[1-9]\d*)$/);
const snapshotSchema = z.object({ rateId: id, rateRevision: z.string(), base: z.object({ label: z.string().min(1).max(150), amount: moneyInput }).strict(),
  lineItems: z.array(z.object({ label: z.string().min(1).max(150), amount: moneyInput }).strict()).max(100), subtotal: moneyInput, totalDiscount: moneyInput,
  amountDue: moneyInput, preparedFinancial: billSchema.nullable(), checkpoint: version }).strict();
const cashSchema = z.object({ id, billVersion: version, amount: moneyInput, collectorUserId: id, collectedAt: z.string().datetime(),
  receiptSeries: z.string(), receiptNumber: z.string(), status: z.literal("CASH_RECORDED_LOCALLY") }).strict();
export const financeKinds = ["LOCAL_BILL_SAVED", "LOCAL_CASH_CAPTURED"];
export async function financialContext(tx, scope, item, earlier, storage) {
  const x = await clinicalContext(tx, scope, item, earlier, storage, false), { p, c, r, data, visit } = x;
  const facts = z.object({ billSnapshot: snapshotSchema, cash: cashSchema.nullable(), canonicalPaymentId: id.nullable(), canonicalBillRevision: z.number().int().nonnegative().nullable(), sourceCheckpoint: version }).strict().parse(p.financial);
  const snapshot = facts.billSnapshot, source = data.bills.find(b => b.appointmentId === visit.id) ?? null;
  const prior = earlier.filter(i => financeKinds.includes(i.operation.kind) && i.operation.payload.command.visitId === visit.id);
  if (prior.some(i => i.row.work.state !== "APPLIED")) throw waitingClinical();
  if (prior.some(i => i.operation.kind === "LOCAL_CASH_CAPTURED")) throw clinicalConflict("CASH_ALREADY_CAPTURED");
  const previous = prior.at(-1)?.operation.payload.financial.billSnapshot ?? initialBillSnapshot(visit, source, data, scope);
  const versionNumber = prior.filter(i => i.operation.kind === "LOCAL_BILL_SAVED").length;
  if (c.expectedBillVersion !== String(versionNumber) || r.billVersion !== String(versionNumber + (c.action === "SAVE_BILL" ? 1 : 0)) ||
    r.billId !== (prior[0]?.operation.payload.result.billId ?? r.billId) || !id.safeParse(r.billId).success || r.revision !== String(item.row.sequence) ||
    facts.sourceCheckpoint !== String(scope.checkpoint) || facts.canonicalPaymentId !== (source?.id ?? null) || facts.canonicalBillRevision !== (source?.billRevision ?? null) ||
    canonical(snapshot.preparedFinancial) !== canonical(source)) throw clinicalConflict("FINANCIAL_PROVENANCE_CONFLICT");
  if (visit.status !== "COMPLETED") throw waitingClinical();
  if (financialBlock(visit, source, null, snapshot, data, scope)) throw clinicalConflict("FINANCIAL_CAPTURE_INELIGIBLE");
  if (source?.discounts.length && minorUnits(snapshot.totalDiscount) !== minorUnits(source.totalDiscount)) throw clinicalConflict("ALLOCATED_DISCOUNT_REQUIRES_REVIEW");
  let expected = previous;
  if (c.action === "SAVE_BILL") {
    let base = previous.base, rateRevision = previous.rateRevision;
    if (c.rateId !== previous.rateId) {
      const rate = data.rates.find(rate => rate.id === c.rateId);
      if (!rate) throw clinicalConflict("CAPTURED_RATE_MISSING");
      base = { label: rate.name, amount: decimalMoney(minorUnits(rate.amount)) }; rateRevision = rate.updatedAt;
    }
    if (c.rateRevision !== rateRevision || r.status !== (c.post ? "POSTED" : "DRAFT") || facts.cash || r.amountDue !== snapshot.amountDue ||
      (prior.at(-1)?.operation.payload.result.status === "POSTED" || !prior.length && source?.isPosted) && !c.post) throw clinicalConflict("CAPTURED_BILL_CONFLICT");
    const normalized = c.lineItems.map(line => ({ label: line.label, amount: decimalMoney(minorUnits(line.amount)) }));
    let amounts;
    try { amounts = billAmounts(base.amount, c.lineItems, c.totalDiscount); }
    catch { throw clinicalConflict("CAPTURED_BILL_TOTALS_CONFLICT"); }
    expected = { ...previous, base, rateId: c.rateId, rateRevision, lineItems: normalized, ...amounts };
  }
  if (canonical(snapshot) !== canonical(expected) || snapshot.checkpoint !== String(scope.checkpoint)) throw clinicalConflict("CAPTURED_BILL_TOTALS_CONFLICT");
  const rate = data.rates.find(rate => rate.id === snapshot.rateId && rate.doctorId === scope.doctorId);
  const currentRate = rate && await tx.doctorServicePriceRule.findUnique({ where: { id: rate.id }, select: selectFields(rateSchema) });
  if (!rate || canonical(JSON.parse(JSON.stringify(currentRate))) !== canonical(rate)) throw clinicalConflict("CAPTURED_RATE_CHANGED");
  const payment = await tx.paymentRecord.findUnique({ where: { appointmentId: visit.id }, include: { lineItems: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
    discounts: { orderBy: { discountRuleId: "asc" } }, checkoutSessions: { orderBy: { id: "asc" } } } });
  const paymentId = source?.id ?? r.billId;
  if (payment && payment.id !== paymentId || !payment && source) throw clinicalConflict("CANONICAL_BILL_IDENTITY_CHANGED");
  if (payment) {
    const baseline = source && Object.fromEntries(Object.entries(source).filter(([key]) => !["gatewayUncertain", "cashEligible", "lineItems", "discounts", "checkoutSessions"].includes(key)));
    await unchanged(tx, scope, "Payment", payment.id, baseline);
    if (payment.status !== "UNPAID" || payment.method !== "CASH" || !payment.amountPaid.isZero() || payment.paidAt || payment.verifiedAt || payment.externalReference ||
      payment.gatewayOperationToken || payment.gatewayOperationKind || payment.paymentProvider || payment.paymongoStatus || payment.paymongoQrGeneratedAt ||
      payment.paymongoPaymentIntentId || payment.paymongoCheckoutSessionId || payment.paymongoPaymentId || payment.paymongoWebhookEventId ||
      payment.checkoutSessions.some(s => !["EXPIRED", "FAILED"].includes(s.lifecycle) || s.reconciliationStatus && s.reconciliationStatus !== "REVIEWED" || s.paidAt || s.paidAmountCentavos != null || s.paidCurrency)) throw clinicalConflict("CANONICAL_PAYMENT_OR_GATEWAY_CONFLICT");
    const lines = [{ ...previous.base }, ...previous.lineItems];
    if (payment.lineItems.length !== lines.length || payment.lineItems.some((line, index) => line.sortOrder !== index || line.label !== lines[index].label || minorUnits(String(line.amount)) !== minorUnits(lines[index].amount))) throw clinicalConflict("CANONICAL_BILL_LINES_CHANGED");
    if (source && canonical(payment.discounts.map(d => ({ discountRuleId: d.discountRuleId, priorityRequestId: d.priorityRequestId, amount: String(d.amount), approvedAt: d.approvedAt.toISOString() }))) !== canonical(source.discounts)) throw clinicalConflict("CANONICAL_DISCOUNTS_CHANGED");
  } else if (prior.length) throw clinicalConflict("APPLIED_BILL_MISSING");
  return { ...x, facts, snapshot, source, payment, paymentId, prior };
}
