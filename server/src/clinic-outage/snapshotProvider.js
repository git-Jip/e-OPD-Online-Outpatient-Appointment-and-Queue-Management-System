import { canonical, hash, signEnvelope, encryptStorage, decryptStorage } from "../lan/security/envelopes.js";
import { MAX_BYTES, manifestSchema, projectionSchema } from "../lan/preparation/contracts.js";
import { selectedProjection } from "./projection.js";
import { snapshotAad } from "../lan/preparation/bindings.js";

export function createSnapshotProvider({ signer, storage }) {
  const build = async (tx, context) => {
    const { scope, actor, grantId, deviceId, issuedAt, expiresAt } = context;
    const projection = await selectedProjection(tx, context), data = canonical(projection);
    if (Buffer.byteLength(data) > MAX_BYTES) throw new Error("Selected preparation exceeds byte bound.");
    const enrolled = await tx.lanServer.findUnique({ where: { id: scope.serverId } });
    const manifest = signEnvelope({ kind: "PREPARED_SNAPSHOT", issuer: "eopd-cloud", audience: enrolled.localOrigin,
      snapshotVersion: 1, serverId: scope.serverId, scopeId: scope.id, doctorId: scope.doctorId,
      clinicDate: scope.clinicDate.toISOString().slice(0, 10), epoch: String(scope.epoch), checkpoint: String(scope.checkpoint),
      grantId, userId: actor.userId, deviceId, roleCode: actor.roleCode, permission: actor.permission,
      selectedPatientIds: projection.selectedPatientIds, dataHash: hash(data), issuedAt, expiresAt }, signer);
    manifestSchema.parse(manifest.payload);
    const keyId = storage.activeKeyId, encryptedPayload = encryptStorage(Buffer.from(data), storage.keys.get(keyId), snapshotAad(manifest.payload));
    return { manifestHash: hash(canonical(manifest)), manifest, projection,
      persist: async transaction => transaction.lanPreparedSnapshot.create({ data: {
        preparationId: grantId, checkpoint: scope.checkpoint, manifest, encryptedPayload, keyId } }) };
  };
  build.load = async (tx, grantId, checkpoint) => {
    // A handoff binds its initial version; feed references bind exact later versions.
    const version = checkpoint ?? (await tx.lanPreparation.findUnique({ where: { id: grantId }, select: { checkpoint: true } }))?.checkpoint;
    const stored = version == null ? null : await tx.lanPreparedSnapshot.findUnique({ where: { preparationId_checkpoint: { preparationId: grantId, checkpoint: BigInt(version) } } });
    if (!stored || !storage.keys.has(stored.keyId)) throw new Error("Prepared snapshot unavailable.");
    const bytes = decryptStorage(stored.encryptedPayload, storage.keys.get(stored.keyId), snapshotAad(stored.manifest.payload));
    if (bytes.length > MAX_BYTES || hash(bytes) !== stored.manifest.payload.dataHash) throw new Error("Prepared snapshot corrupted.");
    return { manifest: stored.manifest, projection: projectionSchema.parse(JSON.parse(bytes)) };
  };
  return build;
}
