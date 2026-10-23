import { randomUUID } from "node:crypto";
import { canonical, hash, verifyEnvelope } from "../lan/security/envelopes.js";
import { enrolledServerKeys, signedControl } from "./authorityProtocol.js";
import { handoverRequest } from "./handoverProtocol.js";
import { writerBarrier } from "./barrier.js";
import { financeGate } from "./application/financeGate.js";
import { reconciliationSummary } from "./reconciliation/summary.js";
import { pausedClinic } from "./authority.js";

export function createCloudHandover({ database, signer, storage, coverageHash, qualify, now = Date.now, onCommitted = () => {} }) {
  async function run({ proof }, accept) {
    const enrolled = await database.lanServer.findUnique({ where: { id: proof?.payload?.serverId } });
    const expected = { kind: accept ? "HANDOVER_ACCEPT" : "HANDOVER_REQUEST", issuer: enrolled?.id, serverId: enrolled?.id, audience: "eopd-cloud" };
    const p = handoverRequest.parse(verifyEnvelope(proof, enrolledServerKeys(enrolled), expected, now() + 2000));
    if (p.expiresAt - p.issuedAt > 30000 || accept && (!p.handoverId || !p.recordHash)) throw pausedClinic("Invalid handover proof.");
    const result = await database.$transaction(async tx => {
      await writerBarrier(tx); await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1818324556,18)`;
      await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${p.scopeId}::uuid FOR UPDATE`;
      await financeGate(tx, [p.scopeId]);
      if (await qualify(tx) !== coverageHash) throw pausedClinic("Handover writer coverage changed.");
      const scope = await tx.lanClinicScope.findUnique({ where: { id: p.scopeId }, include: { server: true, fence: true } });
      if (!scope || scope.serverId !== p.serverId || scope.server.revokedAt || scope.fence?.coverageHash !== coverageHash) throw pausedClinic("Handover scope unavailable.");
      let row = await tx.lanHandover.findUnique({ where: { scopeId_epoch: { scopeId: scope.id, epoch: BigInt(p.epoch) } } });
      if (row && (row.sealHash !== p.sealHash || String(row.finalSequence) !== p.finalSequence || accept && (row.id !== p.handoverId || hash(canonical(row.record)) !== p.recordHash))) throw pausedClinic("Handover identity changed.");
      let kind = "HANDOVER_WAITING";
      if (row?.acceptedAt) kind = "HANDOVER_COMMITTED";
      else {
        if (scope.epoch !== BigInt(p.epoch) || !["RECONCILING", "HANDOVER"].includes(scope.state) || scope.fence.epoch !== scope.epoch) throw pausedClinic("Sealed handover ownership required.");
        const summary = await reconciliationSummary(tx, scope, scope.epoch, storage);
        if (!summary.seal || summary.seal.sealHash !== p.sealHash || String(summary.seal.journalSequence) !== p.finalSequence) throw pausedClinic("Final local sequence changed.");
        if (summary.ready && !await tx.lanWriteIntent.count({ where: { scopeId: scope.id, state: { in: ["RESERVED", "ACKNOWLEDGED"] } } })) {
          if (!row) {
            const record = { id: randomUUID(), serverId: scope.serverId, scopeId: scope.id, doctorId: scope.doctorId, clinicDate: summary.clinicDate,
              epoch: String(scope.epoch), newEpoch: String(scope.epoch + 1n), checkpoint: String(scope.checkpoint + 1n), controlSequence: String(scope.fence.controlSequence),
              finalSequence: p.finalSequence, sealHash: p.sealHash, outcomeHash: summary.outcomeHash };
            row = await tx.lanHandover.create({ data: { id: record.id, scopeId: scope.id, serverId: scope.serverId, epoch: scope.epoch, newEpoch: scope.epoch + 1n,
              checkpoint: scope.checkpoint + 1n, finalSequence: summary.seal.journalSequence, sealHash: p.sealHash, outcomeHash: summary.outcomeHash, record } });
            await tx.lanScopeFence.update({ where: { scopeId: scope.id }, data: { desiredState: "HANDOVER" } });
            await tx.lanClinicScope.update({ where: { id: scope.id }, data: { state: "HANDOVER" } });
          }
          if (row.outcomeHash !== summary.outcomeHash) throw pausedClinic("Handover outcomes changed.");
          kind = "HANDOVER_OFFER";
          if (accept) {
            await tx.lanHandover.update({ where: { id: row.id }, data: { acceptedProof: proof, acceptedAt: new Date(now()) } });
            await tx.lanScopeFence.update({ where: { scopeId: scope.id }, data: { epoch: row.newEpoch, desiredState: "CLOUD" } });
            await tx.lanClinicScope.update({ where: { id: scope.id }, data: { epoch: row.newEpoch, checkpoint: row.checkpoint, state: "CLOUD" } });
            await tx.auditTrail.create({ data: { action: "LAN_HANDOVER_COMMITTED", entityType: "LAN_SCOPE", entityId: scope.id,
              newValues: { handoverId: row.id, epoch: String(row.epoch), newEpoch: String(row.newEpoch), outcomeHash: row.outcomeHash, sealHash: row.sealHash } } });
            kind = "HANDOVER_COMMITTED";
          }
        }
      }
      verifyEnvelope(proof, enrolledServerKeys(scope.server), expected, now() + 2000);
      return signedControl({ kind, issuer: "eopd-cloud", audience: scope.server.localOrigin, serverId: scope.serverId, scopeId: scope.id,
        epoch: p.epoch, bootId: p.bootId, requestNonce: p.requestNonce, requestHash: hash(canonical(proof)), record: row?.record ?? null,
        recordHash: row ? hash(canonical(row.record)) : null }, signer, now());
    }, { isolationLevel: "ReadCommitted", timeout: 15000 });
    if (result.payload.kind === "HANDOVER_COMMITTED") onCommitted();
    return result;
  }
  return { prepare: input => run(input, false), accept: input => run(input, true) };
}
