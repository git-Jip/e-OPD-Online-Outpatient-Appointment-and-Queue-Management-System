import { applicationTransaction, applicationScope, decodedReceipt, receiptInclude, finalStates, markWork } from "./context.js";
import { clinicalContext, clinicalKinds } from "./clinicalContext.js";
import { applyArrival, applyQueueState } from "./queueApplication.js";
import { applyDiagnosisOrCompletion } from "./diagnosisApplication.js";
import { validateClinicalResult } from "./clinicalResults.js";

export function createClinicalApplication({ database, storage }) {
  return async expected => {
    const ids = await database.lanOperationReceipt.findMany({ where: { scopeId: expected.scopeId, epoch: BigInt(expected.epoch),
      OR: [{ kind: { in: clinicalKinds } }, { kind: null }], work: { state: { in: ["RECEIVED", "WAITING"] } } }, orderBy: [{ work: { state: "asc" } }, { sequence: "asc" }], take: 100, select: { id: true } });
    const results = [];
    for (const { id } of ids) {
      try {
        const result = await applicationTransaction(database, async tx => {
          const scope = await applicationScope(tx, expected);
          if (!scope) return { waiting: true };
          const row = await tx.lanOperationReceipt.findUniqueOrThrow({ where: { id }, include: receiptInclude });
          if (finalStates.includes(row.work.state) || row.work.state === "REVIEW") return { state: row.work.state };
          const item = decodedReceipt(row, storage);
          if (!clinicalKinds.includes(item.operation.kind)) return { ignored: true };
          if (!row.kind) { await markWork(tx, row, "REVIEW", "LEGACY_CAPTURE_KIND_REVIEW"); return { state: "REVIEW" }; }
          validateClinicalResult(item.operation);
          const rows = await tx.lanOperationReceipt.findMany({ where: { scopeId: scope.id, epoch: scope.epoch, sequence: { lt: row.sequence },
            kind: { in: clinicalKinds } }, orderBy: { sequence: "asc" }, include: receiptInclude });
          const earlier = rows.map(row => decodedReceipt(row, storage));
          const x = await clinicalContext(tx, scope, item, earlier, storage);
          if (["ARRIVE", "WALK_IN"].includes(x.c.action)) await applyArrival(tx, x);
          else if (["SAVE_DIAGNOSIS", "COMPLETE_VISIT"].includes(x.c.action)) await applyDiagnosisOrCompletion(tx, x);
          else await applyQueueState(tx, x);
          await tx.auditTrail.create({ data: { actorUserId: x.p.userId, action: "LAN_CLINICAL_APPLIED", entityType: "LanOperationReceipt", entityId: row.id,
            newValues: { receiptId: row.id, operationId: row.operationId, scopeId: scope.id, epoch: String(scope.epoch), sequence: String(row.sequence),
              checkpoint: String(scope.checkpoint), originalUserId: x.p.userId, originalDeviceId: x.p.deviceId, capturedAt: item.operation.capturedAt, payloadHash: row.payloadHash } } });
          await markWork(tx, row, "APPLIED");
          return { state: "APPLIED" };
        });
        results.push({ receiptId: id, ...result });
        if (result.waiting) return { waiting: true, results };
      } catch (error) {
        const code = error.clinicalCode ?? (error.code === "P2002" ? "CANONICAL_ID_CONFLICT" : error.name === "ZodError" ? "CLINICAL_EVIDENCE_INVALID" : error.code === "LAN_QUEUE_CONFLICT" ? "CLINICAL_TRANSITION_CONFLICT" : null);
        if (!code && !error.clinicalWaiting) throw error;
        const state = error.clinicalWaiting ? "WAITING" : "REVIEW";
        await applicationTransaction(database, async tx => {
          if (!await applicationScope(tx, expected)) return;
          const row = await tx.lanOperationReceipt.findUniqueOrThrow({ where: { id }, include: receiptInclude });
          await markWork(tx, row, state, code ?? "CLINICAL_DEPENDENCY_PENDING");
        });
        results.push({ receiptId: id, state });
      }
    }
    return { results };
  };
}
