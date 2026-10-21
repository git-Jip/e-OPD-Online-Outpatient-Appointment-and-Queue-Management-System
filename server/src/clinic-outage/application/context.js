import { canonical, hash, decryptStorage } from "../../lan/security/envelopes.js";
import { operationSchema, validateCaptureRole } from "../../lan/sync/contracts.js";
import { writerBarrier } from "../barrier.js";
import { runSerializableTransaction } from "../../common/utils/transaction.js";

export const applicationConflict = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
export const applicationTransaction = (database, work) => runSerializableTransaction(database, work, { transactionOptions: { timeout: 15000 } });
export async function applicationScope(tx, expected) {
  await writerBarrier(tx); await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1818324556,18)`;
  await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${expected.scopeId}::uuid FOR UPDATE`;
  const scope = await tx.lanClinicScope.findUnique({ where: { id: expected.scopeId }, include: { server: true, fence: true } });
  const seal = await tx.lanEpochSeal.findUnique({ where: { scopeId_epoch: { scopeId: expected.scopeId, epoch: BigInt(expected.epoch) } } });
  if (!scope || scope.epoch !== BigInt(expected.epoch) || scope.server.revokedAt || scope.state !== "RECONCILING" ||
    scope.fence?.epoch !== scope.epoch || scope.fence.desiredState !== "RECONCILING" || !seal || seal.serverId !== scope.serverId || seal.checkpoint !== scope.checkpoint) return null;
  const received = await tx.lanOperationReceipt.aggregate({ where: { scopeId: scope.id, epoch: scope.epoch }, _count: true, _max: { sequence: true } });
  if (BigInt(received._count) !== seal.journalSequence || (received._max.sequence ?? 0n) !== seal.journalSequence) return null;
  return scope;
}
export function decodedReceipt(row, storage) {
  const operation = operationSchema.parse(JSON.parse(decryptStorage(row.encryptedEnvelope, storage.keys.get(row.keyId), `LAN_RECEIPT:${row.id}`)));
  const p = operation.payload, prep = row.preparation, cap = prep.access?.capability?.payload;
  if (hash(canonical(p)) !== row.payloadHash || operation.payloadHash !== row.payloadHash || operation.operationId !== row.operationId ||
    operation.sequence !== String(row.sequence) || row.kind && operation.kind !== row.kind || operation.grantId !== prep.id || p.scopeId !== row.scopeId || p.epoch !== String(row.epoch) ||
    prep.serverId !== row.serverId || prep.scopeId !== row.scopeId || prep.epoch !== row.epoch || !prep.access?.consumedAt ||
    p.userId !== prep.userId || p.deviceId !== prep.deviceId || p.doctorId !== prep.scope.doctorId || p.clinicDate !== prep.scope.clinicDate.toISOString().slice(0, 10) || cap?.accessOnly !== false ||
    cap.userId !== p.userId || cap.deviceId !== p.deviceId || cap.serverId !== row.serverId || cap.doctorId !== p.doctorId || cap.roleCode !== prep.roleCode || cap.scopeId !== p.scopeId || cap.epoch !== p.epoch ||
    +row.capturedAt < +prep.preparedAt || +row.capturedAt >= +prep.expiresAt || +row.capturedAt !== Date.parse(operation.capturedAt)) throw applicationConflict("Retained capture provenance needs review.");
  validateCaptureRole(cap, operation);
  return { row, operation };
}
export const receiptInclude = { work: true, mappings: true, preparation: { include: { scope: true, access: true } } };
export const finalStates = ["APPLIED", "RESOLVED"];
export async function markWork(tx, row, state, code = null) {
  if (finalStates.includes(row.work.state)) return;
  if (row.work.state === "REVIEW" && ["RECEIVED", "WAITING"].includes(state)) return;
  await tx.lanApplicationWork.update({ where: { receiptId: row.id }, data: { state, lastErrorCode: code, updatedAt: new Date() } });
  row.work.state = state;
}
export async function dependenciesReady(tx, items) {
  const internal = new Set(items.map(item => item.row.operationId));
  const ids = [...new Set(items.flatMap(item => item.operation.dependsOn).filter(id => !internal.has(id)))];
  return !ids.length || await tx.lanOperationReceipt.count({ where: { serverId: items[0].row.serverId, scopeId: items[0].row.scopeId,
    epoch: items[0].row.epoch, operationId: { in: ids }, work: { state: { in: finalStates } } } }) === ids.length;
}
