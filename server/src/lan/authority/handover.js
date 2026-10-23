import { canonical, hash, randomSecret, verifyEnvelope } from "../security/envelopes.js";
import { signedControl } from "../../clinic-outage/authorityProtocol.js";
import { handoverResponse } from "../../clinic-outage/handoverProtocol.js";
import { lockPreparation } from "../preparation/store.js";

export async function controlOnlyScope(tx, scope) {
  const row = await tx.localHandover.findUnique({ where: { scopeId_newEpoch: { scopeId: scope.id, newEpoch: scope.epoch } } });
  return Boolean(row?.cloudReceipt &&
    !await tx.localGrant.count({ where: { scopeId: scope.id, epoch: scope.epoch } }));
}
export function createLocalHandover({ database, identity, cloudKeys, bootId, coverageHash, exchange, isAlive, wall = Date.now }) {
  const healthy = () => { if (!isAlive()) throw new Error("Handover storage unavailable."); };
  const proof = (kind, scope, sealed, extra = {}) => signedControl({ kind, issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
    scopeId: scope.id, epoch: String(scope.epoch), bootId, requestNonce: randomSecret(), sealHash: sealed.sealHash, finalSequence: sealed.journalSequence, ...extra }, identity.signer, wall());
  function verify(response, request) {
    const p = handoverResponse.parse(verifyEnvelope(response, cloudKeys, { issuer: "eopd-cloud", audience: identity.origin, serverId: identity.id,
      scopeId: request.payload.scopeId, epoch: request.payload.epoch, bootId, requestNonce: request.payload.requestNonce, requestHash: hash(canonical(request)) }, wall() + 2000));
    if (p.expiresAt - p.issuedAt > 30000 || p.record && (hash(canonical(p.record)) !== p.recordHash || p.record.serverId !== identity.id ||
      p.record.scopeId !== p.scopeId || p.record.epoch !== p.epoch || BigInt(p.record.newEpoch) !== BigInt(p.epoch) + 1n)) throw new Error("Invalid handover identity.");
    return p;
  }
  return {
    controlOnly: scope => controlOnlyScope(database, scope),
    async status(expected) {
      healthy();
      const scope = await database.localScope.findUnique({ where: { id_epoch: { id: expected.scopeId, epoch: BigInt(expected.epoch) } }, select: { serverId: true, state: true } });
      if (!scope || scope.serverId !== identity.id) throw new Error("Handover scope unavailable.");
      const row = await database.localHandover.findUnique({ where: { scopeId_epoch: { scopeId: expected.scopeId, epoch: BigInt(expected.epoch) } } });
      let pendingOutcome = null;
      if (row?.completed && expected.operationId && expected.payloadHash) {
        const command = await database.localQueueCommand.findUnique({ where: { operationId: expected.operationId } });
        pendingOutcome = !command ? "NOT_SAVED" : command.scopeId === expected.scopeId && command.epoch === BigInt(expected.epoch) && command.payloadHash === expected.payloadHash ? "COMMITTED" : "UNVERIFIED";
      }
      healthy();
      return { scopeId: expected.scopeId, epoch: expected.epoch, state: row ? row.cloudReceipt ? "CLOUD" : "HANDOVER" : scope.state === "SEALED" ? "SEALED" : "PENDING", handoverComplete: Boolean(row?.cloudReceipt), pendingOutcome };
    },
    async advance(expected) {
      healthy();
      let row = await database.localHandover.findUnique({ where: { scopeId_epoch: { scopeId: expected.scopeId, epoch: BigInt(expected.epoch) } } });
      if (!row) { const pending = await database.localHandover.findUnique({ where: { scopeId_newEpoch: { scopeId: expected.scopeId, newEpoch: BigInt(expected.epoch) } } }); if (pending && !pending.cloudReceipt) row = pending; }
      if (row?.cloudReceipt) return row.epoch === BigInt(expected.epoch);
      const oldEpoch = row?.epoch ?? BigInt(expected.epoch);
      const scope = await database.localScope.findUnique({ where: { id_epoch: { id: expected.scopeId, epoch: oldEpoch } }, include: { authority: true } });
      if (!scope || scope.serverId !== identity.id || scope.state !== "SEALED") return false;
      const sealed = scope.authority?.armedEvidence?.sealed;
      if (!sealed || scope.authority.sealedSequence !== scope.journalSequence || sealed.journalSequence !== String(scope.journalSequence)) throw new Error("Complete local seal required.");
      if (!row) {
        const request = proof("HANDOVER_REQUEST", scope, sealed), response = await exchange("handover/prepare", { proof: request });
        const p = verify(response, request); healthy();
        if (p.kind === "HANDOVER_WAITING") return true;
        const record = p.record;
        if (!record || record.sealHash !== sealed.sealHash || record.finalSequence !== String(scope.journalSequence) ||
          record.doctorId !== scope.doctorId || record.clinicDate !== scope.clinicDate.toISOString().slice(0, 10) || BigInt(record.checkpoint) !== scope.checkpoint + 1n) throw new Error("Handover sealed checkpoint differs.");
        row = await database.$transaction(async tx => {
          await lockPreparation(tx, scope.id, scope.epoch);
          const current = await tx.localScope.findUniqueOrThrow({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, include: { authority: true } });
          if (current.state !== "SEALED" || current.journalSequence !== scope.journalSequence || current.authority.sealedSequence !== current.journalSequence) throw new Error("Sealed epoch changed.");
          let stored = await tx.localHandover.findUnique({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } } });
          if (stored && stored.recordHash !== p.recordHash) throw new Error("Handover token changed.");
          if (!stored) {
            stored = await tx.localHandover.create({ data: { id: record.id, scopeId: scope.id, epoch: scope.epoch, newEpoch: BigInt(record.newEpoch), recordHash: p.recordHash,
              signedOffer: response, validatedAt: new Date(wall()) } });
            await tx.localScope.create({ data: { id: scope.id, serverId: scope.serverId, doctorId: scope.doctorId, clinicDate: scope.clinicDate,
              epoch: BigInt(record.newEpoch), checkpoint: BigInt(record.checkpoint), manifestHash: p.recordHash, keyId: scope.keyId,
              preparedAt: scope.preparedAt, expiresAt: scope.expiresAt, state: "BLOCKED" } });
            await tx.localAuthority.create({ data: { scopeId: scope.id, epoch: BigInt(record.newEpoch), bootId, controlSequence: BigInt(record.controlSequence), coverageHash,
              desiredState: "CLOUD", armedEvidence: { handoverId: record.id } } });
          }
          healthy(); return stored;
        });
      }
      const request = proof("HANDOVER_ACCEPT", scope, sealed, { handoverId: row.id, recordHash: row.recordHash });
      const response = await exchange("handover/accept", { proof: request }), p = verify(response, request); healthy();
      if (p.kind === "HANDOVER_WAITING") return true;
      if (p.kind !== "HANDOVER_COMMITTED" || p.recordHash !== row.recordHash) throw new Error("Cloud handover is not committed.");
      await database.$transaction(async tx => {
        await lockPreparation(tx, scope.id, scope.epoch);
        const current = await tx.localHandover.findUniqueOrThrow({ where: { id: row.id } });
        if (!current.cloudReceipt) await tx.localHandover.update({ where: { id: row.id }, data: { cloudReceipt: response, completed: true } });
        healthy();
      });
      return true;
    },
  };
}
