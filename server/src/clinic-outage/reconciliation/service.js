import { z } from "zod";
import { writerBarrier } from "../barrier.js";
import { financeGate } from "../application/financeGate.js";
import { applicationConflict } from "../application/context.js";
import { reviewAccess, canReview } from "./access.js";
import { reconciliationSummary } from "./summary.js";
import { receiptReview, decideReceipt } from "./receipts.js";
import { providerReview } from "./providers.js";

export function createReconciliation({ database, storage, now = Date.now, onChanged = () => {} }) {
  const run = async (actor, expected, input, work) => {
    const scopeId = z.string().uuid().parse(expected.scopeId), epoch = BigInt(z.string().regex(/^[1-9]\d*$/).parse(String(expected.epoch)));
    const result = await database.$transaction(async tx => {
      await writerBarrier(tx); await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1818324556,18)`;
      await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${scopeId}::uuid FOR UPDATE`;
      await financeGate(tx, [scopeId]);
      const scope = await tx.lanClinicScope.findUniqueOrThrow({ where: { id: scopeId } });
      const role = await reviewAccess(tx, actor, scope, now, Boolean(input));
      if (input && (scope.epoch !== epoch || !["RECONCILING", "HANDOVER"].includes(scope.state))) throw applicationConflict("The clinic has already handed over; evidence remains read-only.");
      if (input) {
        const seal = await tx.lanEpochSeal.findUnique({ where: { scopeId_epoch: { scopeId, epoch } } });
        if (!seal || BigInt(await tx.lanOperationReceipt.count({ where: { scopeId, epoch } })) !== seal.journalSequence) throw applicationConflict("Complete sealed upload required before review.");
      }
      return work(tx, scope, role, epoch);
    }, { isolationLevel: "ReadCommitted", timeout: 15000 });
    if (input) void Promise.resolve().then(() => onChanged(expected)).catch(() => {});
    return result;
  };
  return {
    summary: (actor, expected) => run(actor, expected, null, async (tx, scope, role, epoch) => {
      const { seal: _seal, ...summary } = await reconciliationSummary(tx, scope, epoch, storage);
      const visible = role === "DOCTOR_SECRETARY" ? summary.items.filter(i => i.kind !== "LOCAL_REGISTRATION_DRAFT_SAVED")
        : role === "DOCTOR" ? summary.items.filter(i => i.kind === "LOCAL_DIAGNOSIS_SAVED") : summary.items.filter(i => i.kind === "LOCAL_REGISTRATION_DRAFT_SAVED" || ["ARRIVE", "WALK_IN"].includes(i.action));
      const collectors = await tx.doctorSecretary.findMany({ where: { userId: { in: summary.totals.map(t => t.collectorUserId) } }, select: { userId: true, firstName: true, lastName: true } });
      return { ...summary, role, items: visible, gateway: role === "DOCTOR_SECRETARY" ? summary.gateway : [],
        totals: role === "DOCTOR_SECRETARY" ? summary.totals.map(t => ({ ...t, collectorName: collectors.find(c => c.userId === t.collectorUserId)?.firstName ?? "Clinic collector" })) : [] };
    }),
    receipt: (actor, expected, id, input) => run(actor, expected, input, async (tx, scope, role, epoch) => {
      const detail = await receiptReview(tx, scope, role, id, storage);
      if (detail.row.epoch !== epoch || !canReview(role, detail.item)) throw applicationConflict("Receipt is outside this review.", 403);
      if (input) return decideReceipt(tx, scope, role, actor, detail, input);
      return { receiptId: id, kind: detail.item.operation.kind, evidenceHash: detail.row.payloadHash, currentHash: detail.currentHash,
        original: detail.item.operation.payload, capturedAt: detail.item.operation.capturedAt, state: detail.row.work.state, current: detail.current,
        patient: detail.current.visit?.patient ?? null,
        actions: ["RECONCILING", "HANDOVER"].includes(scope.state) && scope.epoch === epoch ? detail.actions : [] };
    }),
    provider: (actor, expected, id, input) => run(actor, expected, input, (tx, scope, role) => providerReview(tx, scope, role, id, storage, input, actor)),
  };
}
