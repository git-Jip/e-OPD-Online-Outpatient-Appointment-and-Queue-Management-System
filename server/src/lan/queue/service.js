import { assertLocalQueueAction } from "../../../../shared/localQueuePolicy.js";
import { canonical, hash, encryptStorage } from "../security/envelopes.js";
import { lockLocalWrites } from "../preparation/store.js";
import { verifySnapshot } from "../preparation/bindings.js";
import { appendJournal } from "../journal.js";
import { queueCommandSchema, operationQuerySchema, queueConflict, scopeWhere } from "./contracts.js";
import { initializeQueue, queueSnapshot } from "./bootstrap.js";
import { applyQueueCommand } from "./commands.js";
import { financialJournalFacts } from "../billing/context.js";

export function createLocalQueue({ database, access, takeover, store, cloudKeys, storage, clock, isAlive }) {
  const listeners = new Set();
  const healthy = () => { if (!isAlive()) throw queueConflict("The clinic server is paused."); };
  async function authorize(request, work, receiptOnly = false) {
    healthy();
    return access.authorize(request, async (current, tx) => {
      if (current.cap.accessOnly !== false) throw Object.assign(new Error("Prepare clinical access online first."), { statusCode: 403 });
      assertLocalQueueAction(current.cap, "queue_read");
      if (!receiptOnly) current.scope = await takeover.authorizeWrite(tx, { scopeId: current.scope.id, epoch: current.scope.epoch });
      const snapshot = await store.load(tx, current.grant.id, current.scope.checkpoint);
      const data = verifySnapshot(snapshot, current.cap, cloudKeys, clock.now().latest, current.scope.checkpoint,
        current.scope.checkpoint === BigInt(current.cap.checkpoint)).projection;
      if (data.blockers.length || !data.patients.length || data.omittedActiveQueue) throw queueConflict("Prepared records need review.");
      const result = await work(tx, current, data);
      healthy();
      return result;
    }, { before: lockLocalWrites });
  }
  async function priorResult(tx, current, operationId, payloadHash) {
    const row = await tx.localQueueCommand.findUnique({ where: { operationId }, include: { operation: { include: { grant: true } } } });
    if (!row) {
      if (await tx.localOperation.count({ where: { id: operationId } })) throw queueConflict("Operation identity already belongs to another action.");
      return null;
    }
    if (row.scopeId !== current.scope.id || row.epoch !== current.scope.epoch || row.payloadHash !== payloadHash ||
        row.operation.grant.userId !== current.grant.userId || row.operation.grant.deviceId !== current.grant.deviceId) throw queueConflict("Operation identity does not match this request.");
    return { state: "COMMITTED", result: row.result };
  }
  return {
    onCommitted(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot: request => authorize(request, (tx, current, data) => queueSnapshot(tx, current, data, storage)),
    operation(request, query) {
      const parsed = operationQuerySchema.parse(query);
      return authorize(request, async (tx, current) => await priorResult(tx, current, parsed.operationId, parsed.payloadHash) ?? { state: "UNKNOWN" }, true);
    },
    async command(request, input) {
      const command = queueCommandSchema.parse(input), payloadHash = hash(canonical(command));
      let change;
      const committed = await authorize(request, async (tx, current, data) => {
        const prior = await priorResult(tx, current, command.operationId, payloadHash);
        if (prior) return prior;
        const state = await initializeQueue(tx, current.scope, data), keyId = storage.activeKeyId;
        const payload = { protocolVersion: 1, scopeId: current.scope.id, epoch: String(current.scope.epoch), doctorId: current.scope.doctorId,
          clinicDate: current.cap.clinicDate, userId: current.grant.userId, deviceId: current.grant.deviceId, command };
        const capturedAt = new Date(Math.ceil(clock.now().latest));
        let result;
        const dependency = await tx.localOperation.findFirst({ where: scopeWhere(current.scope), orderBy: { sequence: "desc" }, select: { id: true } });
        const clinical = command.action === "COMPLETE_VISIT" ? await tx.localQueueEntry.findUnique({
          where: { id_scopeId_epoch: { id: command.entryId, ...scopeWhere(current.scope) } },
          include: { visit: { include: { diagnoses: { orderBy: { version: "desc" }, take: 1 } } } },
        }) : null;
        const financial = ["SAVE_BILL", "RECORD_CASH"].includes(command.action) ? await tx.localClinicVisit.findUnique({
          where: { id_scopeId_epoch: { id: command.visitId, ...scopeWhere(current.scope) } },
          include: { completion: true, bill: { include: { revisions: { orderBy: { version: "desc" }, take: 1 } } } },
        }) : null;
        const kind = ({ SAVE_BILL: "LOCAL_BILL_SAVED", RECORD_CASH: "LOCAL_CASH_CAPTURED", SAVE_DIAGNOSIS: "LOCAL_DIAGNOSIS_SAVED", COMPLETE_VISIT: "LOCAL_VISIT_COMPLETED",
          SAVE_REGISTRATION_DRAFT: "LOCAL_REGISTRATION_DRAFT_SAVED" })[command.action] ?? "LOCAL_QUEUE_COMMAND";
        const envelope = { id: command.operationId, ...scopeWhere(current.scope), grantId: current.grant.id,
          userId: current.grant.userId, deviceId: current.grant.deviceId, kind, capturedAt, keyId,
          payloadHash: hash(canonical(payload)), encryptedPayload: encryptStorage(payload, storage.keys.get(keyId), `LOCAL_OPERATION:${command.operationId}`),
          dependsOn: [...new Set([dependency?.id, clinical?.visit.diagnoses[0]?.id, financial?.completion?.operationId,
            financial?.bill?.revisions[0]?.operationId, financial?.bill?.createdByOperationId].filter(Boolean))] };
        await appendJournal(database, envelope,
        async transaction => {
          // A lifecycle seal uses the same lock; losing ownership never commits a
          // domain change without its immutable operation and receipt.
          await takeover.authorizeWrite(transaction, { scopeId: current.scope.id, epoch: current.scope.epoch });
          result = await applyQueueCommand(transaction, current, state, data, command, capturedAt, storage);
          const retained = { ...payload, result, ...(financial ? { financial: await financialJournalFacts(transaction, current.scope, command.visitId, storage) } : {}) };
          envelope.payloadHash = hash(canonical(retained));
          envelope.encryptedPayload = encryptStorage(retained, storage.keys.get(keyId), `LOCAL_OPERATION:${command.operationId}`);
          healthy();
        }, () => new Date(Math.ceil(clock.now().latest)), { transaction: tx });
        await tx.localQueueCommand.create({ data: { operationId: command.operationId, ...scopeWhere(current.scope), payloadHash, result } });
        change = { scopeId: current.scope.id, epoch: String(current.scope.epoch), revision: result.revision };
        return { state: "COMMITTED", result };
      });
      if (change) for (const listener of listeners) void Promise.resolve().then(() => listener(change)).catch(() => {});
      return committed;
    },
  };
}
