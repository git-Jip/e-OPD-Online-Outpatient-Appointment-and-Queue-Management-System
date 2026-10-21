import { performance } from "node:perf_hooks";
import { canonical, hash, randomSecret, decryptStorage, verifyEnvelope } from "../security/envelopes.js";
import { signedControl } from "../../clinic-outage/authorityProtocol.js";
import { recordAcknowledgment } from "../journal.js";
import { MAX_SYNC_BYTES, MAX_OPERATION_BYTES, SYNC_BATCH, operationSchema, syncHeadSchema, syncResults } from "./contracts.js";

export function exportOperation(row, storage) {
  const payload = JSON.parse(decryptStorage(row.encryptedPayload, storage.keys.get(row.keyId), `LOCAL_OPERATION:${row.id}`));
  if (hash(canonical(payload)) !== row.payloadHash) throw new Error("Local evidence hash differs.");
  const operation = operationSchema.parse({ schemaVersion: 1, operationId: row.id, grantId: row.grantId, sequence: String(row.sequence), kind: row.kind,
    capturedAt: row.capturedAt.toISOString(), payloadHash: row.payloadHash, dependsOn: row.dependencies.map(item => item.dependsOnId).sort(), payload });
  if (Buffer.byteLength(canonical(operation)) > MAX_OPERATION_BYTES) throw new Error("Operation requires compatible bounded recovery.");
  return operation;
}
export function createSyncSender({ database, identity, cloudKeys, storage, bootId, exchange, isAlive, wall = Date.now, monotonic = () => performance.now() }) {
  const running = new Map(), deferred = new Map(), cursors = new Map(); let closed = false, timer;
  const healthy = () => { if (closed || !isAlive()) throw new Error("Local sync process is unavailable."); };
  async function send(expected) {
    const key = `${expected.scopeId}:${expected.epoch}`;
    if (closed || (deferred.get(key)?.until ?? 0) > monotonic()) return;
    try {
      healthy();
      const scope = await database.localScope.findUnique({ where: { id_epoch: { id: expected.scopeId, epoch: BigInt(expected.epoch) } }, include: { authority: true } });
      if (!scope || scope.serverId !== identity.id || scope.state !== "SEALED" || scope.authority?.sealedSequence !== scope.journalSequence) return;
      if (scope.protocolVersion !== 1 || scope.snapshotVersion !== 1) throw new Error("Pending evidence requires compatible recovery.");
      const where = { scopeId: scope.id, epoch: scope.epoch }, include = { dependencies: true };
      let rows = await database.localOperation.findMany({ where: { ...where, acknowledgment: { is: null } }, orderBy: { sequence: "asc" }, take: SYNC_BATCH, include });
      let action = "submit";
      if (!rows.length) {
        action = "status";
        const unsettled = { ...where, acknowledgment: { is: { state: { notIn: ["APPLIED", "RESOLVED"] } } } };
        rows = await database.localOperation.findMany({ where: { ...unsettled, sequence: { gt: cursors.get(key) ?? 0n } }, orderBy: { sequence: "asc" }, take: SYNC_BATCH, include });
        if (!rows.length) rows = await database.localOperation.findMany({ where: unsettled, orderBy: { sequence: "asc" }, take: SYNC_BATCH, include });
      }
      if (!rows.length) return;
      const operations = [];
      for (const row of rows) {
        const operation = action === "submit" ? exportOperation(row, storage) : { operationId: row.id, payloadHash: row.payloadHash };
        if (Buffer.byteLength(canonical([...operations, operation])) + 2048 > MAX_SYNC_BYTES) break;
        operations.push(operation);
      }
      if (!operations.length) throw new Error("Pending evidence exceeds transport bounds.");
      const proof = signedControl({ kind: action === "submit" ? "LAN_SYNC_SUBMIT" : "LAN_SYNC_STATUS", schemaVersion: 1,
        issuer: identity.id, audience: "eopd-cloud:lan-sync", serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), bootId,
        requestNonce: randomSecret(), dataHash: hash(canonical(operations)) }, identity.signer, wall());
      const response = await exchange(action, { proof, operations }); healthy();
      const head = syncHeadSchema.parse(verifyEnvelope(response.head, cloudKeys, { kind: "LAN_SYNC_RECEIPTS", issuer: "eopd-cloud", audience: identity.origin,
        serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), bootId, requestNonce: proof.payload.requestNonce,
        requestHash: hash(canonical(proof)), dataHash: hash(canonical(response.results)) }, wall() + 2000));
      if (head.expiresAt - head.issuedAt > 30000) throw new Error("Receipt lifetime exceeds bound.");
      const results = syncResults.parse(response.results);
      if (results.length !== operations.length || results.some((row, index) => row.operationId !== operations[index].operationId || row.payloadHash !== operations[index].payloadHash || row.state === "UNKNOWN")) {
        throw new Error("Cloud receipt identity/outcome requires recovery.");
      }
      for (const result of results) {
        healthy();
        await recordAcknowledgment(database, { operationId: result.operationId, receiptId: result.receiptId, payloadHash: result.payloadHash,
          state: result.state, receivedAt: new Date(result.receivedAt) }, new Date(wall()));
      }
      if (action === "status") cursors.set(key, rows[operations.length - 1].sequence);
      deferred.delete(key);
      return { received: results.length, action };
    } catch {
      const delay = Math.min(30000, (deferred.get(key)?.delay ?? 1000) * 2);
      deferred.set(key, { delay, until: monotonic() + delay });
      return { paused: true }; // Preserve every operation and receipt identity.
    }
  }
  const tick = expected => {
    const key = `${expected.scopeId}:${expected.epoch}`;
    if (running.has(key)) return running.get(key);
    const work = send(expected).finally(() => running.delete(key)); running.set(key, work); return work;
  };
  return {
    tick,
    start() {
      if (timer || closed) throw new Error("Sync sender cannot start twice.");
      const cycle = async () => {
        try {
          healthy();
          const scopes = await database.localScope.findMany({ where: { serverId: identity.id, state: "SEALED" }, orderBy: [{ id: "asc" }, { epoch: "asc" }], take: 1001 });
          if (scopes.length > 1000) throw new Error("Retained scope bound exceeded.");
          await Promise.all(scopes.map(scope => tick({ scopeId: scope.id, epoch: String(scope.epoch) })));
        } catch { /* No evidence is removed and no ownership is released. */ }
        if (!closed) { timer = setTimeout(cycle, 2000); timer.unref(); }
      };
      timer = setTimeout(cycle, 0); timer.unref();
    },
    async close() { closed = true; clearTimeout(timer); await Promise.allSettled([...running.values()]); },
  };
}
