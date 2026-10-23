import { randomUUID, createPublicKey } from "node:crypto";
import { canonical, hash, signEnvelope, verifyEnvelope } from "../lan/security/envelopes.js";
import { feedRequestSchema, checkpointSchema } from "../lan/preparation/feedContracts.js";
import { MAX_BYTES } from "../lan/preparation/contracts.js";

export async function principalActive(tx, prep) {
  const user = await tx.user.findUnique({ where: { id: prep.userId }, select: {
    status: true, deletedAt: true, role: { select: { code: true, isActive: true, permissions: { select: { permission: { select: { code: true } } } } } },
    doctor: { select: { id: true } }, doctorSecretary: { select: { isActive: true, assignedDoctorId: true } }, opdStaff: { select: { isActive: true } },
    mfaFactor: { select: { version: true, confirmedAt: true } },
  } });
  const permission = prep.access?.capability.payload.permission;
  const assigned = prep.roleCode === "DOCTOR" ? user?.doctor?.id === prep.scope.doctorId : prep.roleCode === "DOCTOR_SECRETARY"
    ? user?.doctorSecretary?.isActive && user.doctorSecretary.assignedDoctorId === prep.scope.doctorId : user?.opdStaff?.isActive;
  const assurance = prep.access && await tx.userMfaSession.findUnique({ where: { userId_clerkSessionId: { userId: prep.userId, clerkSessionId: prep.access.clerkSessionId } } });
  const doctor = await tx.doctor.findUnique({ where: { id: prep.scope.doctorId }, select: { user: { select: { status: true, deletedAt: true, role: { select: { code: true, isActive: true } } } } } });
  return Boolean(user?.status === "ACTIVE" && !user.deletedAt && user.role.isActive && user.role.code === prep.roleCode && assigned &&
    user.role.permissions.some(row => row.permission.code === permission) && user.mfaFactor?.confirmedAt && assurance && !assurance.revokedAt &&
    assurance.factorVersion === user.mfaFactor.version && doctor?.user.status === "ACTIVE" && !doctor.user.deletedAt && doctor.user.role.isActive && doctor.user.role.code === "DOCTOR");
}

// Internal seam for Plans7-8: caller must already have admitted that exact intent
// and performed the protected mutation in THIS transaction. No legacy writer uses it yet.
export async function appendPreparedCheckpoint(tx, { scopeId, epoch, intentId, payloadHash, committed }, { buildSnapshot, now = Date.now }) {
  await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  const [isolation] = await tx.$queryRaw`SELECT current_setting('transaction_isolation') AS isolation`;
  // An abort has no projection; its locked control rows provide the complete outcome.
  if (committed && !["repeatable read", "serializable"].includes(isolation.isolation)) throw new Error("Consistent protected transaction required.");
  const [scope] = await tx.$queryRaw`SELECT * FROM "LanClinicScope" WHERE id=${scopeId}::uuid FOR UPDATE`;
  if (!scope || scope.epoch !== BigInt(epoch) || !["UNPREPARED", "CLOUD"].includes(scope.state)) throw new Error("Wrong checkpoint ownership scope.");
  const previous = await tx.lanCloudCheckpoint.findUnique({ where: { scopeId_epoch_intentId: { scopeId, epoch: BigInt(epoch), intentId } } });
  if (previous) {
    if (previous.payloadHash !== payloadHash || previous.committed !== committed) throw new Error("Checkpoint intent content changed.");
    return previous;
  }
  const sequence = scope.checkpoint + (committed ? 1n : 0n), changes = [];
  if (committed) {
    const preparations = await tx.lanPreparation.findMany({ where: { scopeId, epoch: BigInt(epoch), revokedAt: null, expiresAt: { gt: new Date(now()) } },
      include: { scope: true, access: true }, orderBy: { id: "asc" }, take: 101 });
    if (preparations.length > 100) throw new Error("Prepared checkpoint exceeds grant bound.");
    let bytes = 0;
    for (const prep of preparations) {
      if (!await principalActive(tx, prep)) {
        await tx.lanPreparation.update({ where: { id: prep.id }, data: { revokedAt: new Date(now()) } });
        changes.push({ kind: "REVOKE", grantId: prep.id }); continue;
      }
      const original = await buildSnapshot.load(tx, prep.id, prep.checkpoint), cap = prep.access.capability.payload;
      const snapshot = await buildSnapshot(tx, { scope: { ...scope, checkpoint: sequence }, actor: { userId: prep.userId, roleCode: prep.roleCode, permission: cap.permission },
        grantId: prep.id, deviceId: prep.deviceId, selectedPatientIds: original.manifest.payload.selectedPatientIds, issuedAt: now(), expiresAt: +prep.expiresAt });
      bytes += Buffer.byteLength(canonical({ manifest: snapshot.manifest, projection: snapshot.projection }));
      if (bytes > MAX_BYTES) throw new Error("Prepared checkpoint exceeds byte bound.");
      await snapshot.persist(tx);
      changes.push({ kind: "SNAPSHOT", grantId: prep.id, manifestHash: snapshot.manifestHash });
    }
  }
  return tx.lanCloudCheckpoint.create({ data: { id: randomUUID(), scopeId, serverId: scope.serverId, epoch: BigInt(epoch), intentId,
    previousSequence: scope.checkpoint, sequence, committed, payloadHash, changes } });
}

function enrolledKeys(server) {
  if (!server || server.revokedAt || !server.localOrigin) throw new Error("Designated server unavailable.");
  return new Map([[server.publicKeyId, { publicKey: createPublicKey({ key: server.publicKey, format: "jwk" }), notBefore: 0, notAfter: 8640000000000000 }]]);
}
export function createCloudCheckpointFeed({ database, signer, buildSnapshot, now = Date.now }) {
  return async ({ proof }) => {
    const enrolled = await database.lanServer.findUnique({ where: { id: proof?.payload?.serverId } });
    const expected = { kind: "CHECKPOINT_FEED_REQUEST", issuer: enrolled?.id, audience: "eopd-cloud", serverId: enrolled?.id };
    const request = feedRequestSchema.parse(verifyEnvelope(proof, enrolledKeys(enrolled), expected, now() + 2000));
    if (request.expiresAt - request.issuedAt > 30000) throw new Error("Invalid feed request lifetime.");
    return database.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.$queryRaw`SELECT id FROM "LanServer" WHERE id=${enrolled.id}::uuid FOR SHARE`;
      const server = await tx.lanServer.findUnique({ where: { id: enrolled.id } });
      const scope = await tx.lanClinicScope.findUnique({ where: { id: request.scopeId } });
      if (!scope || scope.serverId !== server.id || scope.epoch !== BigInt(request.epoch) || scope.checkpoint < BigInt(request.from)) throw new Error("Feed scope/cursor mismatch.");
      const rows = await tx.lanCloudCheckpoint.findMany({ where: { scopeId: scope.id, epoch: scope.epoch, OR: [
        { committed: true, sequence: { gt: BigInt(request.from) } }, { committed: false, previousSequence: { gte: BigInt(request.from) } }] },
        orderBy: [{ previousSequence: "asc" }, { committed: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 101 });
      if (rows.length > 100) throw new Error("Complete feed exceeds bound; re-preparation required.");
      const snapshots = [], checkpoints = []; let bytes = 0;
      for (const row of rows) {
        for (const change of row.changes) if (change.kind === "SNAPSHOT") {
          const snapshot = await buildSnapshot.load(tx, change.grantId, row.sequence);
          if (hash(canonical(snapshot.manifest)) !== change.manifestHash || snapshot.manifest.payload.expiresAt <= now()) throw new Error("Referenced prepared snapshot unavailable.");
          bytes += Buffer.byteLength(canonical(snapshot)); if (bytes > MAX_BYTES) throw new Error("Complete feed exceeds byte bound.");
          snapshots.push(snapshot);
        }
        const payload = { kind: "CLOUD_CHECKPOINT", issuer: "eopd-cloud", audience: server.localOrigin, serverId: server.id,
          scopeId: scope.id, epoch: String(row.epoch), id: row.id, intentId: row.intentId, previousSequence: String(row.previousSequence),
          sequence: String(row.sequence), committed: row.committed, payloadHash: row.payloadHash, changes: row.changes, issuedAt: now(), expiresAt: now() + 30000 };
        const envelope = signEnvelope(payload, signer); checkpointSchema.parse(envelope.payload); checkpoints.push(envelope);
      }
      verifyEnvelope(proof, enrolledKeys(server), expected, now() + 2000);
      const body = { checkpoints, snapshots };
      if (Buffer.byteLength(canonical(body)) > MAX_BYTES) throw new Error("Complete feed exceeds byte bound.");
      return { ...body, head: signEnvelope({ kind: "CLOUD_FEED_HEAD", issuer: "eopd-cloud", audience: server.localOrigin, serverId: server.id,
        scopeId: scope.id, epoch: String(scope.epoch), from: request.from, to: String(scope.checkpoint), requestNonce: request.requestNonce,
        dataHash: hash(canonical(body)), issuedAt: now(), expiresAt: now() + 30000 }, signer) };
    }, { isolationLevel: "RepeatableRead", timeout: 10000 });
  };
}
