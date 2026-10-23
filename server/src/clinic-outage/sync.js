import { randomUUID } from "node:crypto";
import { canonical, hash, verifyEnvelope, encryptStorage, decryptStorage } from "../lan/security/envelopes.js";
import { enrolledServerKeys, signedControl } from "./authorityProtocol.js";
import { syncInput, syncRequestSchema, MAX_SYNC_BYTES, MAX_OPERATION_BYTES, validateCaptureRole } from "../lan/sync/contracts.js";
import { principalActive } from "./checkpoints.js";
import { writerBarrier } from "./barrier.js";

const outcome = row => ({ operationId: row.operationId, payloadHash: row.payloadHash, receiptId: row.id,
  state: row.work.state, receivedAt: row.receivedAt.toISOString() });
export function createCloudSync({ database, signer, storage, now = Date.now, onStored = () => {} }) {
  const authenticate = (proof, server, kind) => {
    const p = syncRequestSchema.parse(verifyEnvelope(proof, enrolledServerKeys(server), { kind, issuer: server?.id,
      serverId: server?.id, audience: "eopd-cloud:lan-sync" }, now() + 2000));
    if (p.expiresAt - p.issuedAt > 30000) throw new Error("Sync request lifetime exceeds the bound.");
    return p;
  };
  async function retain(tx, scope, operation) {
    const body = canonical(operation), payload = operation.payload, at = new Date(operation.capturedAt);
    if (Buffer.byteLength(body) > MAX_OPERATION_BYTES || hash(canonical(payload)) !== operation.payloadHash || at > new Date(now())) throw new Error("Invalid operation size/hash/time.");
    const prior = await tx.lanOperationReceipt.findUnique({ where: { serverId_operationId: { serverId: scope.serverId, operationId: operation.operationId } }, include: { work: true } });
    if (prior) {
      if (prior.scopeId !== scope.id || prior.epoch !== BigInt(payload.epoch) || body !== decryptStorage(prior.encryptedEnvelope,
        storage.keys.get(prior.keyId), `LAN_RECEIPT:${prior.id}`).toString()) throw new Error("Operation identity has different content.");
      return outcome(prior);
    }
    const prep = await tx.lanPreparation.findUnique({ where: { id: operation.grantId }, include: { scope: true, access: true } });
    const cap = prep?.access?.capability?.payload;
    if (!prep || !cap || cap.accessOnly !== false || !prep.access.consumedAt || prep.scopeId !== scope.id || prep.serverId !== scope.serverId ||
      prep.epoch !== BigInt(payload.epoch) || prep.epoch > scope.epoch || prep.protocolVersion !== 1 || prep.snapshotVersion !== 1 ||
      prep.preparedAt > at || prep.expiresAt <= at || prep.userId !== payload.userId || prep.deviceId !== payload.deviceId ||
      cap.grantId !== prep.id || cap.userId !== prep.userId || cap.deviceId !== prep.deviceId || cap.roleCode !== prep.roleCode ||
      cap.serverId !== scope.serverId || cap.scopeId !== scope.id || cap.epoch !== payload.epoch ||
      cap.doctorId !== payload.doctorId || scope.doctorId !== payload.doctorId || payload.clinicDate !== scope.clinicDate.toISOString().slice(0, 10)) {
      throw new Error("Captured operation is outside its prepared provenance.");
    }
    validateCaptureRole(cap, operation);
    const sealed = await tx.lanEpochSeal.findUnique({ where: { scopeId_epoch: { scopeId: scope.id, epoch: prep.epoch } } });
    if (sealed && BigInt(operation.sequence) > sealed.journalSequence) throw new Error("Operation is beyond the sealed journal boundary.");
    const previous = await tx.lanOperationReceipt.findFirst({ where: { scopeId: scope.id, epoch: prep.epoch }, orderBy: { sequence: "desc" } });
    if (BigInt(operation.sequence) !== (previous?.sequence ?? 0n) + 1n) throw new Error("Receipt sequence has a gap.");
    const dependencies = await tx.lanOperationReceipt.count({ where: { serverId: scope.serverId, scopeId: scope.id, epoch: prep.epoch,
      operationId: { in: operation.dependsOn }, sequence: { lt: BigInt(operation.sequence) } } });
    if (dependencies !== operation.dependsOn.length) throw new Error("Receipt dependency is missing or outside this epoch.");
    const review = Boolean(prep.revokedAt) || !await principalActive(tx, prep), id = randomUUID();
    const row = await tx.lanOperationReceipt.create({ data: { id, serverId: scope.serverId, scopeId: scope.id, epoch: prep.epoch,
      preparationId: prep.id, operationId: operation.operationId, sequence: BigInt(operation.sequence), payloadHash: operation.payloadHash,
      kind: operation.kind,
      capturedAt: at, receivedAt: new Date(now()), keyId: storage.activeKeyId,
      encryptedEnvelope: encryptStorage(operation, storage.keys.get(storage.activeKeyId), `LAN_RECEIPT:${id}`),
      work: { create: { state: review ? "REVIEW" : "RECEIVED", ...(review ? { lastErrorCode: "CAPTURE_ACTOR_REQUIRES_REVIEW" } : {}) } } }, include: { work: true } });
    return outcome(row);
  }
  const run = action => async input => {
    if (Buffer.byteLength(JSON.stringify(input)) > MAX_SYNC_BYTES) throw new Error("Sync batch exceeds the byte bound.");
    const { proof, operations } = syncInput(action).parse(input), kind = action === "submit" ? "LAN_SYNC_SUBMIT" : "LAN_SYNC_STATUS";
    const server = await database.lanServer.findUnique({ where: { id: proof.payload.serverId } }), p = authenticate(proof, server, kind);
    if (hash(canonical(operations)) !== p.dataHash || new Set(operations.map(row => row.operationId)).size !== operations.length) throw new Error("Batch content mismatch.");
    const response = await database.$transaction(async tx => {
      await writerBarrier(tx); await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.$queryRaw`SELECT id FROM "LanServer" WHERE id=${server.id}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${p.scopeId}::uuid FOR UPDATE`;
      const enrolled = await tx.lanServer.findUnique({ where: { id: server.id } }); authenticate(proof, enrolled, kind);
      const scope = await tx.lanClinicScope.findUnique({ where: { id: p.scopeId } });
      if (!scope || scope.serverId !== server.id || BigInt(p.epoch) > scope.epoch) throw new Error("Unknown prepared scope epoch.");
      const results = [];
      for (const operation of operations) {
        if (action === "submit") {
          if (operation.payload.scopeId !== scope.id || operation.payload.epoch !== p.epoch) throw new Error("Operation scope differs from signed batch.");
          results.push(await retain(tx, scope, operation));
        } else {
          const row = await tx.lanOperationReceipt.findUnique({ where: { serverId_operationId: { serverId: server.id, operationId: operation.operationId } }, include: { work: true } });
          if (row && (row.scopeId !== scope.id || row.epoch !== BigInt(p.epoch) || row.payloadHash !== operation.payloadHash)) throw new Error("Receipt lookup binding differs.");
          results.push(row ? outcome(row) : { ...operation, state: "UNKNOWN" });
        }
      }
      authenticate(proof, enrolled, kind);
      return { results, head: signedControl({ kind: "LAN_SYNC_RECEIPTS", schemaVersion: 1, issuer: "eopd-cloud", audience: enrolled.localOrigin,
        serverId: server.id, scopeId: scope.id, epoch: p.epoch, bootId: p.bootId, requestNonce: p.requestNonce,
        requestHash: hash(canonical(proof)), dataHash: hash(canonical(results)) }, signer, now()) };
    }, { timeout: 15000 });
    void Promise.resolve().then(() => onStored({ scopeId: p.scopeId, epoch: p.epoch })).catch(() => {});
    return response;
  };
  return { submit: run("submit"), status: run("status") };
}
