import { canonical, hash } from "../../lan/security/envelopes.js";
import { minorUnits } from "../../../../shared/lanMoney.js";
import { decodedReceipt, receiptInclude } from "../application/context.js";
import { receiptKeys } from "../../lan/billing/contracts.js";
import { changedCanonicalRows } from "./integrity.js";

export async function reconciliationSummary(tx, scope, epoch, storage) {
  const seal = await tx.lanEpochSeal.findUnique({ where: { scopeId_epoch: { scopeId: scope.id, epoch } } });
  const rows = await tx.lanOperationReceipt.findMany({ where: { scopeId: scope.id, epoch }, orderBy: { sequence: "asc" }, include: receiptInclude });
  const counts = { localSaved: String(seal?.journalSequence ?? 0n), received: rows.length, applied: 0, resolved: 0, waiting: 0, review: 0, pending: 0 };
  const totals = new Map(), items = [], outcomes = [];
  const settlements = await tx.lanCashSettlement.findMany({ where: { OR: [{ receiptId: { in: rows.map(row => row.id) } },
    { id: { in: rows.flatMap(row => row.mappings.filter(m => m.entityType === "CASH_SETTLEMENT").map(m => m.canonicalId)) } }] }, include: { payment: true } });
  const matched = await tx.lanReviewOutcome.findMany({ where: { receiptId: { in: rows.map(row => row.id) }, decisionCode: "MATCH_OFFICIAL_CASH" }, select: { receiptId: true } });
  let cashValid = true, totalsIncomplete = false, integrityErrors = await changedCanonicalRows(tx, scope.id, epoch);
  for (const row of rows) {
    let item;
    try { item = decodedReceipt(row, storage); }
    catch { cashValid = false; integrityErrors++; totalsIncomplete ||= row.kind === "LOCAL_CASH_CAPTURED"; counts.review++; items.push({ receiptId: row.id, state: "REVIEW", kind: row.kind, reasonCode: "INTEGRITY_REVIEW" }); continue; }
    const p = item.operation.payload, state = row.work?.state ?? "REVIEW";
    counts[({ APPLIED: "applied", RESOLVED: "resolved", WAITING: "waiting", REVIEW: "review", RECEIVED: "pending" })[state]]++;
    outcomes.push([row.operationId, row.payloadHash, state]);
    items.push({ receiptId: row.id, operationId: row.operationId, kind: item.operation.kind, action: p.command.action, state, reasonCode: row.work.lastErrorCode,
      actorUserId: p.userId, capturedAt: item.operation.capturedAt });
    if (item.operation.kind !== "LOCAL_CASH_CAPTURED") continue;
    const cash = p.financial?.cash;
    let cents, keys;
    try { cents = minorUnits(cash.amount); keys = receiptKeys(cash.receiptSeries, cash.receiptNumber); if (cents <= 0n) throw new Error("Invalid cash amount."); }
    catch { cashValid = false; totalsIncomplete = true; integrityErrors++; continue; }
    const key = canonical([p.userId, keys.receiptSeriesKey]);
    const total = totals.get(key) ?? { collectorUserId: p.userId, receiptSeries: cash.receiptSeries, observed: 0n, applied: 0n, matched: 0n, unresolved: 0n };
    total.observed += cents;
    const settlement = settlements.find(s => s.receiptId === row.id || state === "RESOLVED" && row.mappings.some(m => m.entityType === "CASH_SETTLEMENT" && m.canonicalId === s.id));
    if (state === "APPLIED" && settlement && settlement.id === cash.id && settlement.amountCents === cents && settlement.payment.status === "VERIFIED" &&
      settlement.payment.method === "CASH" && minorUnits(String(settlement.payment.amountPaid)) === cents && minorUnits(String(settlement.payment.amountDue)) === cents &&
      settlement.payment.verifiedById === p.userId && +settlement.payment.paidAt === +row.capturedAt && settlement.collectorUserId === p.userId &&
      +settlement.collectedAt === +row.capturedAt && settlement.receiptSeries === cash.receiptSeries && settlement.receiptNumber === cash.receiptNumber) total.applied += cents;
    else if (state === "RESOLVED" && matched.some(m => m.receiptId === row.id) && settlement && settlement.amountCents === cents && settlement.payment.status === "VERIFIED" &&
      settlement.payment.method === "CASH" && minorUnits(String(settlement.payment.amountPaid)) === cents && minorUnits(String(settlement.payment.amountDue)) === cents &&
      settlement.receiptSeriesKey === keys.receiptSeriesKey && settlement.receiptNumberKey === keys.receiptNumberKey && settlement.payment.appointmentId === p.command.visitId) total.matched += cents;
    else { total.unresolved += cents; cashValid = false; }
    totals.set(key, total);
  }
  const gateway = await tx.lanGatewayEvidence.findMany({ where: { application: { state: { not: "APPLIED" } }, OR: [{ scopeIds: { equals: [] } }, { scopeIds: { array_contains: [scope.id] } }] },
    select: { id: true, sourceKind: true, paymentId: true, contentHash: true } });
  const complete = Boolean(seal && BigInt(rows.length) === seal.journalSequence && (rows.at(-1)?.sequence ?? 0n) === seal.journalSequence);
  const ready = complete && !counts.pending && !counts.waiting && !counts.review && !gateway.length && cashValid && !integrityErrors;
  return { scopeId: scope.id, epoch: String(epoch), clinicDate: scope.clinicDate.toISOString().slice(0, 10), doctorId: scope.doctorId, state: scope.state,
    counts, totals: [...totals.values()].map(total => Object.fromEntries(Object.entries(total).map(([key, value]) => [key, typeof value === "bigint" ? `${value / 100n}.${String(value % 100n).padStart(2, "0")}` : value]))),
    items, gateway, complete, ready, integrityErrors, totalsIncomplete, outcomeHash: hash(canonical(outcomes)), seal };
}
