import { z } from "zod";
import { canonical, hash } from "../../lan/security/envelopes.js";
import { receiptInclude, decodedReceipt, applicationConflict, markWork } from "../application/context.js";
import { canReview } from "./access.js";
import { receiptKeys, HOSPITAL_RECEIPT_SCOPE } from "../../lan/billing/contracts.js";
import { minorUnits } from "../../../../shared/lanMoney.js";

export const reviewDecision = z.object({ decisionId: z.string().uuid(), evidenceHash: z.string().regex(/^[a-f0-9]{64}$/), currentHash: z.string().regex(/^[a-f0-9]{64}$/),
  decision: z.enum(["RETAIN_CANONICAL", "MATCH_OFFICIAL_CASH", "RETRY_UNCHANGED_CAPTURE"]), reason: z.string().trim().min(5).max(500), confirmed: z.literal(true) }).strict();
export async function receiptReview(tx, scope, role, receiptId, storage) {
  const row = await tx.lanOperationReceipt.findUniqueOrThrow({ where: { id: z.string().uuid().parse(receiptId) }, include: receiptInclude });
  if (row.scopeId !== scope.id) throw applicationConflict("Receipt is outside the assigned clinic.", 403);
  const item = decodedReceipt(row, storage), p = item.operation.payload;
  if (!canReview(role, item)) throw applicationConflict("This personnel role cannot review this evidence.", 403);
  const entry = p.command.entryId ? await tx.queue.findFirst({ where: { id: p.command.entryId, queueSession: { doctorId: scope.doctorId, queueDate: scope.clinicDate } } }) : null;
  const visitId = p.command.visitId ?? p.command.appointmentId ?? p.result.visitId ?? entry?.appointmentId;
  const visit = visitId ? await tx.appointment.findFirst({ where: { id: visitId, doctorId: scope.doctorId, appointmentDate: scope.clinicDate },
    select: { id: true, patientId: true, status: true, diagnosis: true, updatedAt: true,
      patient: { select: { firstName: true, middleName: true, lastName: true, suffix: true, dateOfBirth: true } } } }) : null;
  const payment = visit ? await tx.paymentRecord.findUnique({ where: { appointmentId: visit.id }, select: { id: true, appointmentId: true, method: true, status: true, amountDue: true, amountPaid: true, billRevision: true, updatedAt: true } }) : null;
  const current = JSON.parse(JSON.stringify({ visit, entry, payment }));
  if (role === "OPD_STAFF") { if (current.visit) delete current.visit.diagnosis; current.payment = null; }
  const currentHash = hash(canonical(current)), actions = [];
  const rows = await tx.lanOperationReceipt.findMany({ where: { scopeId: scope.id, epoch: row.epoch, kind: "LOCAL_CASH_CAPTURED" }, include: receiptInclude });
  const relatedCash = rows.filter(cash => decodedReceipt(cash, storage).operation.payload.command.visitId === visitId);
  if (["REVIEW", "WAITING"].includes(row.work.state)) {
    if (["LOCAL_QUEUE_COMMAND", "LOCAL_DIAGNOSIS_SAVED", "LOCAL_VISIT_COMPLETED"].includes(item.operation.kind) && !relatedCash.length) actions.push("RETAIN_CANONICAL");
    if (item.operation.kind === "LOCAL_BILL_SAVED" && !relatedCash.length) actions.push("RETAIN_CANONICAL");
    if (["LOCAL_BILL_SAVED", "LOCAL_CASH_CAPTURED"].includes(item.operation.kind)) actions.push("RETRY_UNCHANGED_CAPTURE");
    if (item.operation.kind === "LOCAL_CASH_CAPTURED") actions.push("MATCH_OFFICIAL_CASH");
  }
  return { row, item, visitId, current, currentHash, actions };
}
export async function decideReceipt(tx, scope, role, actor, detail, raw) {
  const input = reviewDecision.parse(raw), { row, item } = detail, decisionHash = hash(canonical({ receiptId: row.id, ...input }));
  const prior = await tx.lanReviewOutcome.findUnique({ where: { id: input.decisionId } });
  if (prior) {
    if (prior.actorUserId !== actor.userId || prior.receiptId !== row.id || prior.evidenceHash !== decisionHash) throw applicationConflict("Review identity changed.");
    return { state: row.work.state };
  }
  if (!detail.actions.includes(input.decision) || input.evidenceHash !== row.payloadHash || input.currentHash !== detail.currentHash) throw applicationConflict("Review evidence changed; reload it before deciding.");
  if (input.decision === "MATCH_OFFICIAL_CASH") {
    const cash = item.operation.payload.financial.cash;
    const official = await tx.lanCashSettlement.findUnique({ where: { hospitalId_receiptSeriesKey_receiptNumberKey: {
      hospitalId: HOSPITAL_RECEIPT_SCOPE, ...receiptKeys(cash.receiptSeries, cash.receiptNumber) } }, include: { payment: true } });
    if (!official || official.amountCents !== minorUnits(cash.amount) || official.payment.appointmentId !== detail.visitId || official.payment.method !== "CASH" ||
      item.operation.payload.financial.canonicalPaymentId && item.operation.payload.financial.canonicalPaymentId !== official.paymentId ||
      official.payment.status !== "VERIFIED" || minorUnits(String(official.payment.amountPaid)) !== official.amountCents || minorUnits(String(official.payment.amountDue)) !== official.amountCents) throw applicationConflict("An exact official cash receipt for the same visit is required.");
    for (const [entityType, canonicalId] of [["Payment", official.paymentId], ["CASH_SETTLEMENT", official.id]]) await tx.lanApplicationMapping.create({ data: { receiptId: row.id, entityType, canonicalId } });
  }
  await tx.lanReviewOutcome.create({ data: { id: input.decisionId, receiptId: row.id, actorUserId: actor.userId, decisionCode: input.decision, evidenceHash: decisionHash } });
  if (input.decision === "RETRY_UNCHANGED_CAPTURE") await tx.lanApplicationWork.update({ where: { receiptId: row.id }, data: { state: "RECEIVED", lastErrorCode: null } });
  else await markWork(tx, row, "RESOLVED", input.decision);
  await tx.auditTrail.create({ data: { actorUserId: actor.userId, action: "LAN_EVIDENCE_REVIEWED", entityType: "LAN_RECEIPT", entityId: row.id,
    newValues: { decisionId: input.decisionId, decision: input.decision, reason: input.reason, currentHash: input.currentHash, originalPayloadHash: row.payloadHash, role } } });
  return { state: input.decision === "RETRY_UNCHANGED_CAPTURE" ? "RECEIVED" : "RESOLVED" };
}
