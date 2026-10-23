import { verifyEnvelope } from "../lan/security/envelopes.js";
import { blockedAckSchema, signedControl, enrolledServerKeys } from "./authorityProtocol.js";
import { appendPreparedCheckpoint } from "./checkpoints.js";

export const pausedClinic = reason => Object.assign(new Error(reason), { statusCode: 409, code: "CLINIC_SCOPE_PAUSED" });
export function createCloudAuthority({ database, signer, buildSnapshot, now = Date.now, globalGuard = async () => {} }) {
  async function lock(tx, ids) {
    await globalGuard(tx);
    await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
    const unique = [...new Set(ids)].sort();
    if (!unique.length || unique.length > 100 || unique.length !== ids.length) throw pausedClinic("Invalid scope reservation.");
    for (const id of unique) await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${id}::uuid FOR UPDATE`;
  }
  async function current(tx, intentId) {
    const row = await tx.lanWriteIntent.findUnique({ where: { id: intentId }, include: { scope: { include: { server: true, fence: true } } } });
    if (!row || row.scope.epoch !== row.epoch || row.scope.state !== "CLOUD" || row.scope.server.revokedAt || row.scope.fence?.epoch !== row.epoch) throw pausedClinic("Current cloud authority is not available.");
    return row;
  }
  const binding = row => ({ serverId: row.serverId, scopeId: row.scopeId, doctorId: row.scope.doctorId,
    clinicDate: row.scope.clinicDate.toISOString().slice(0, 10), epoch: String(row.epoch), controlSequence: String(row.controlSequence),
    checkpoint: String(row.checkpoint), intentId: row.id, payloadHash: row.payloadHash });
  return {
    async reserve(requests, payloadHash) {
      return database.$transaction(async tx => {
        await lock(tx, requests.map(row => row.scopeId));
        const rows = [];
        for (const request of [...requests].sort((a, b) => a.scopeId.localeCompare(b.scopeId))) {
          const prior = await tx.lanWriteIntent.findUnique({ where: { id: request.intentId } });
          if (prior) {
            if (prior.scopeId !== request.scopeId || prior.payloadHash !== payloadHash) throw pausedClinic("Intent identity changed.");
            rows.push(prior); continue;
          }
          const scope = await tx.lanClinicScope.findUnique({ where: { id: request.scopeId }, include: { server: true, fence: true } });
          if (!scope?.fence || scope.state !== "CLOUD" || scope.server.revokedAt || scope.fence.epoch !== scope.epoch ||
              await tx.lanWriteIntent.count({ where: { scopeId: scope.id, state: { in: ["RESERVED", "ACKNOWLEDGED"] } } })) throw pausedClinic("Clinic ownership is paused or reserved.");
          rows.push(await tx.lanWriteIntent.create({ data: { id: request.intentId, scopeId: scope.id, serverId: scope.serverId, epoch: scope.epoch,
            controlSequence: scope.fence.controlSequence + 1n, checkpoint: scope.checkpoint, payloadHash } }));
        }
        return rows;
      });
    },
    async intentMessage(intentId, reader = database) {
      const row = await current(reader, intentId);
      if (row.state !== "RESERVED") throw pausedClinic("Intent already admitted or terminal.");
      return signedControl({ kind: "WRITE_INTENT", issuer: "eopd-cloud", audience: row.scope.server.localOrigin, ...binding(row) }, signer, now());
    },
    async acknowledge(intentId, acknowledgment) {
      const found = await database.lanWriteIntent.findUnique({ where: { id: intentId } });
      if (!found) throw pausedClinic("Unknown intent.");
      return database.$transaction(async tx => {
        await lock(tx, [found.scopeId]); const row = await current(tx, intentId);
        const p = blockedAckSchema.parse(verifyEnvelope(acknowledgment, enrolledServerKeys(row.scope.server), {
          kind: "BLOCKED_ACK", issuer: row.serverId, audience: "eopd-cloud", ...binding(row),
        }, now() + 2000));
        if (p.expiresAt - p.issuedAt > 30000 || !["RESERVED", "ACKNOWLEDGED"].includes(row.state)) throw pausedClinic("Intent cannot be admitted.");
        if (row.state === "ACKNOWLEDGED") return row;
        return tx.lanWriteIntent.update({ where: { id: intentId }, data: { state: "ACKNOWLEDGED", blockedAck: acknowledgment } });
      });
    },
    async claim(tx, intentIds, expectedPayloadHash) {
      const found = await tx.lanWriteIntent.findMany({ where: { id: { in: intentIds } } });
      if (found.length !== intentIds.length) throw pausedClinic("Missing admitted transaction.");
      await lock(tx, found.map(row => row.scopeId));
      for (const id of intentIds) {
        const row = await current(tx, id);
        if (row.state !== "ACKNOWLEDGED" || row.scope.checkpoint !== row.checkpoint ||
            expectedPayloadHash !== undefined && row.payloadHash !== expectedPayloadHash) throw pausedClinic("Write authority changed before transaction start.");
        await tx.$executeRaw`UPDATE "LanWriteIntent" SET "ownerXid"=pg_current_xact_id()::text WHERE id=${id}::uuid`;
      }
      await tx.$executeRaw`SELECT set_config('eopd.lan_intents', ${JSON.stringify(intentIds)}, true)`;
    },
    async complete(tx, intentIds) {
      const receipts = [];
      for (const id of intentIds) {
        const row = await current(tx, id);
        const [owner] = await tx.$queryRaw`SELECT pg_current_xact_id()::text AS xid`;
        if (row.state !== "ACKNOWLEDGED" || row.ownerXid !== owner.xid) throw pausedClinic("Owning transaction required.");
        receipts.push(await appendPreparedCheckpoint(tx, { scopeId: row.scopeId, epoch: row.epoch, intentId: id, payloadHash: row.payloadHash, committed: true }, { buildSnapshot, now }));
        await tx.lanWriteIntent.update({ where: { id }, data: { state: "COMMITTED", terminalAt: new Date(now()) } });
      }
      return receipts;
    },
    async recoverAbort(intentId, existingTransaction) {
      const found = await (existingTransaction ?? database).lanWriteIntent.findUnique({ where: { id: intentId } });
      if (!found) throw pausedClinic("Unknown intent.");
      const recover = async tx => {
        // SAME scope lock waits for any owning domain transaction to finish.
        await lock(tx, [found.scopeId]); const row = await current(tx, intentId);
        if (["COMMITTED", "ABORTED"].includes(row.state)) return row;
        if (row.ownerXid) throw pausedClinic("Transaction drain could not be established.");
        await appendPreparedCheckpoint(tx, { scopeId: row.scopeId, epoch: row.epoch, intentId, payloadHash: row.payloadHash, committed: false }, { buildSnapshot, now });
        return tx.lanWriteIntent.update({ where: { id: intentId }, data: { state: "ABORTED", terminalAt: new Date(now()) } });
      };
      return existingTransaction ? recover(existingTransaction) : database.$transaction(recover);
    },
  };
}
