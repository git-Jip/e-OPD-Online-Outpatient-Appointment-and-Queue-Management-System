import { canonical, hash, verifyEnvelope } from "../lan/security/envelopes.js";
import { armRequestSchema, enrolledServerKeys, signedControl } from "./authorityProtocol.js";
import { pausedClinic } from "./authority.js";

export function createCloudArming({ database, signer, buildSnapshot, coverageHash, now = Date.now, globalGuard = async () => {} }) {
  return async request => {
    const server = await database.lanServer.findUnique({ where: { id: request?.payload?.serverId } });
    const expected = { kind: "ARM_REQUEST", issuer: server?.id, audience: "eopd-cloud", serverId: server?.id };
    const p = armRequestSchema.parse(verifyEnvelope(request, enrolledServerKeys(server), expected, now() + 2000));
    if (p.expiresAt - p.issuedAt > 30000) throw pausedClinic("Invalid arming proof lifetime.");
    return database.$transaction(async tx => {
      await globalGuard(tx);
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.$queryRaw`SELECT id FROM "LanClinicScope" WHERE id=${p.scopeId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "LanServer" WHERE id=${server.id}::uuid FOR SHARE`;
      const scope = await tx.lanClinicScope.findUnique({ where: { id: p.scopeId }, include: { fence: true, server: true } });
      if (!coverageHash || !scope?.fence || scope.server.revokedAt || scope.state !== "CLOUD" || scope.serverId !== p.serverId ||
          scope.epoch !== BigInt(p.epoch) || scope.fence.epoch !== scope.epoch || scope.checkpoint !== BigInt(p.checkpoint) ||
          scope.fence.controlSequence !== BigInt(p.controlSequence) || scope.fence.coverageHash !== coverageHash ||
          await tx.lanWriteIntent.count({ where: { scopeId: scope.id, state: { in: ["RESERVED", "ACKNOWLEDGED"] } } })) throw pausedClinic("Complete exclusive standby authority is unavailable.");
      const ids = p.manifests.map(row => row.grantId);
      if (ids.join() !== [...new Set(ids)].sort().join()) throw pausedClinic("Arming grant set must be unique and sorted.");
      for (const manifest of p.manifests) {
        const grant = await tx.lanPreparation.findUnique({ where: { id: manifest.grantId }, include: { access: true } });
        if (!grant || grant.scopeId !== scope.id || grant.epoch !== scope.epoch || grant.serverId !== server.id || grant.revokedAt ||
            +grant.preparedAt < +scope.fence.protectedAt || +grant.expiresAt <= now() || !grant.access?.consumedAt) throw pausedClinic("An arming grant is not current.");
        const snapshot = await buildSnapshot.load(tx, grant.id, scope.checkpoint);
        if (hash(canonical(snapshot.manifest)) !== manifest.hash) throw pausedClinic("Arming snapshot differs from cloud checkpoint.");
      }
      verifyEnvelope(request, enrolledServerKeys(scope.server), expected, now() + 2000);
      const { kind: _kind, issuer: _issuer, audience: _audience, keyId: _key, protocolVersion: _version, issuedAt: _issued, expiresAt: _expires, ...binding } = p;
      return signedControl({ ...binding, kind: "STANDBY_ARMED", issuer: "eopd-cloud", audience: scope.server.localOrigin,
        coverageHash, requestHash: hash(canonical(request)) }, signer, now());
    }, { isolationLevel: "RepeatableRead", timeout: 10000 });
  };
}
