import { applicationScope, decodedReceipt, receiptInclude, markWork } from "./context.js";
import { financeKinds, financialContext } from "./financialContext.js";
import { financeGate } from "./financeGate.js";
import { applyBill } from "./billApplication.js";
import { applyCash } from "./cashApplication.js";

// The scope and provider gates protect canonical rows. READ COMMITTED is
// deliberate: after waiting for a provider stage, the next read must see it.
const transaction = (database, work) => database.$transaction(work, { isolationLevel: "ReadCommitted", timeout: 15000 });
export function createFinancialApplication({ database, storage }) {
  return async expected => {
    const ids = await database.lanOperationReceipt.findMany({ where: { scopeId: expected.scopeId, epoch: BigInt(expected.epoch), kind: { in: financeKinds },
      work: { state: { in: ["RECEIVED", "WAITING"] } } }, orderBy: [{ work: { state: "asc" } }, { sequence: "asc" }], take: 100, select: { id: true } });
    const results = [];
    for (const { id } of ids) {
      try {
        results.push(await transaction(database, async tx => {
          const scope = await applicationScope(tx, expected);
          if (!scope) return { waiting: true };
          await financeGate(tx, [scope.id]);
          const row = await tx.lanOperationReceipt.findUniqueOrThrow({ where: { id }, include: receiptInclude });
          if (!["RECEIVED", "WAITING"].includes(row.work.state)) return { state: row.work.state };
          await tx.$queryRaw`SELECT id FROM "LanPreparation" WHERE id=${row.preparationId}::uuid FOR UPDATE`;
          const item = decodedReceipt(row, storage);
          const pending = await tx.$queryRaw`SELECT e.id FROM "LanGatewayEvidence" e JOIN "LanGatewayApplication" a ON a."evidenceId"=e.id
            WHERE a.state<>'APPLIED' AND (jsonb_array_length(e."scopeIds")=0 OR e."scopeIds" ? ${scope.id})`;
          if (pending.length) {
            await tx.lanGatewayApplication.updateMany({ where: { evidenceId: { in: pending.map(e => e.id) }, state: { not: "APPLIED" } }, data: { state: "REVIEW" } });
            await markWork(tx, row, "REVIEW", "PROVIDER_FINANCIAL_REVIEW"); return { state: "REVIEW" };
          }
          const rows = await tx.lanOperationReceipt.findMany({ where: { scopeId: scope.id, epoch: scope.epoch, sequence: { lt: row.sequence } }, orderBy: { sequence: "asc" }, include: receiptInclude });
          const earlier = rows.map(row => decodedReceipt(row, storage));
          const x = await financialContext(tx, scope, item, earlier, storage);
          if (x.c.action === "SAVE_BILL") await applyBill(tx, x); else await applyCash(tx, x);
          await tx.auditTrail.create({ data: { actorUserId: x.p.userId, action: x.c.action === "SAVE_BILL" ? "LAN_BILL_APPLIED" : "LAN_CASH_APPLIED", entityType: "PAYMENT", entityId: x.paymentId,
            newValues: { receiptId: row.id, operationId: row.operationId, scopeId: scope.id, epoch: String(scope.epoch), originalUserId: x.p.userId,
              originalDeviceId: x.p.deviceId, capturedAt: item.operation.capturedAt, payloadHash: row.payloadHash, amountDue: x.snapshot.amountDue,
              ...(x.facts.cash ? { amountPaid: x.facts.cash.amount, receiptSeries: x.facts.cash.receiptSeries, receiptNumber: x.facts.cash.receiptNumber } : {}) } } });
          await markWork(tx, row, "APPLIED"); return { state: "APPLIED" };
        }));
      } catch (error) {
        const code = error.clinicalCode ?? (error.code === "P2002" ? "FINANCIAL_IDENTITY_CONFLICT" : error.name === "ZodError" ? "FINANCIAL_EVIDENCE_INVALID" : null);
        if (!code && !error.clinicalWaiting) throw error;
        const state = error.clinicalWaiting ? "WAITING" : "REVIEW";
        await transaction(database, async tx => {
          if (!await applicationScope(tx, expected)) return;
          await markWork(tx, await tx.lanOperationReceipt.findUniqueOrThrow({ where: { id }, include: receiptInclude }), state, code ?? "CLINICAL_OR_BILL_DEPENDENCY_PENDING");
        }); results.push({ receiptId: id, state });
      }
    }
    return { results };
  };
}
