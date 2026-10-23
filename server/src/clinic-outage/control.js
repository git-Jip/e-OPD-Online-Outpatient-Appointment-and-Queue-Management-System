import { canonical, hash, verifyEnvelope } from "../lan/security/envelopes.js";
import { controlReadSchema, sealRequestSchema } from "./controlProtocol.js";
import { enrolledServerKeys, signedControl } from "./authorityProtocol.js";
import { pausedClinic } from "./authority.js";
import { writerBarrier } from "./barrier.js";
import { qualifyWriterCoverage } from "./writerCoverage.js";

export function createCloudControl({ database, signer, authority, arm, coverageHash, now = Date.now, qualify = qualifyWriterCoverage }) {
  async function authenticate(request, schema, kind) {
    const server = await database.lanServer.findUnique({ where: { id: request?.payload?.serverId } });
    const p = schema.parse(verifyEnvelope(request, enrolledServerKeys(server), { kind, issuer: server?.id, audience: "eopd-cloud", serverId: server?.id }, now() + 2000));
    if (p.expiresAt - p.issuedAt > 30000) throw pausedClinic("Control request expired.");
    return { server, p };
  }
  async function current(tx, p) {
    await writerBarrier(tx); await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
    if (await qualify(tx) !== coverageHash) throw pausedClinic("Writer coverage changed.");
    await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${p.scopeId}::uuid FOR UPDATE`;
    const scope = await tx.lanClinicScope.findUnique({ where: { id: p.scopeId }, include: { fence: true, server: true } });
    if (!coverageHash || scope?.serverId !== p.serverId || scope.epoch !== BigInt(p.epoch) || scope.server.revokedAt ||
        scope.fence?.epoch !== scope.epoch || scope.fence.coverageHash !== coverageHash) throw pausedClinic("Current clinic control is unavailable.");
    return scope;
  }
  return {
    async read({ proof }) {
      const { p } = await authenticate(proof, controlReadSchema, "CONTROL_READ");
      return database.$transaction(async tx => {
        const scope = await current(tx, p);
        let row = await tx.lanWriteIntent.findFirst({ where: { scopeId: scope.id, state: { in: ["RESERVED", "ACKNOWLEDGED"] } } });
        if (row && scope.state === "CLOUD" && now() - +row.createdAt >= 30000) {
          // The scope lock has drained any owning transaction before this
          // recovery. Age alone never proves a transaction was aborted.
          await authority.recoverAbort(row.id, tx); row = null;
        }
        // Signing the message is read-only. No WAN request crosses this lock.
        const intent = row?.state === "RESERVED" ? await authority.intentMessage(row.id, tx) : null;
        verifyEnvelope(proof, enrolledServerKeys(scope.server), { kind: "CONTROL_READ", issuer: p.serverId, audience: "eopd-cloud" }, now() + 2000);
        const { kind: _kind, issuer: _issuer, audience: _audience, protocolVersion: _protocol, keyId: _key, issuedAt: _issued, expiresAt: _expires, ...binding } = p;
        return { intent, head: signedControl({ ...binding, checkpoint: String(scope.checkpoint), kind: "CONTROL_HEAD", issuer: "eopd-cloud", audience: scope.server.localOrigin,
          state: scope.state, controlSequence: String(scope.fence.controlSequence), coverageHash, requestHash: hash(canonical(proof)), intentHash: hash(canonical(intent)) }, signer, now()) };
      });
    },
    acknowledge: ({ intentId, acknowledgment }) => authority.acknowledge(intentId, acknowledgment).then(() => ({ accepted: true })),
    arm: ({ proof }) => arm(proof),
    async seal({ proof }) {
      const { p } = await authenticate(proof, sealRequestSchema, "LOCAL_SEAL"), record = { ...p.sealed };
      delete record.sealHash;
      if (p.sealed.sealHash !== hash(canonical(record)) || ["serverId", "scopeId", "epoch", "checkpoint"].some(name => p[name] !== p.sealed[name])) throw pausedClinic("Local seal binding changed.");
      return database.$transaction(async tx => {
        const scope = await current(tx, p);
        // Stop every writer before later sync transport or handover exists.
        // Retained local seal and journal are the reconciliation authority.
        if (!["CLOUD", "LOCAL", "RECONCILING"].includes(scope.state) || scope.checkpoint !== BigInt(p.checkpoint)) throw pausedClinic("Sealed checkpoint requires reconciliation.");
        const pending = await tx.lanWriteIntent.findMany({ where: { scopeId: scope.id, state: { in: ["RESERVED", "ACKNOWLEDGED"] } } });
        for (const row of pending) await authority.recoverAbort(row.id, tx);
        const prior = await tx.lanEpochSeal.findUnique({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } } });
        if (prior && prior.sealHash !== p.sealed.sealHash) throw pausedClinic("Sealed journal identity changed.");
        if (!prior) await tx.lanEpochSeal.create({ data: { scopeId: scope.id, serverId: scope.serverId, epoch: scope.epoch,
          checkpoint: BigInt(p.sealed.checkpoint), journalSequence: BigInt(p.sealed.journalSequence), sealHash: p.sealed.sealHash, signedEvidence: proof } });
        await tx.lanScopeFence.update({ where: { scopeId: scope.id }, data: { desiredState: "RECONCILING" } });
        await tx.lanClinicScope.update({ where: { id: scope.id }, data: { state: "RECONCILING" } });
        verifyEnvelope(proof, enrolledServerKeys(scope.server), { kind: "LOCAL_SEAL", issuer: p.serverId, audience: "eopd-cloud" }, now() + 2000);
        return { state: "RECONCILING", cloudWriteReady: false };
      });
    },
  };
}
