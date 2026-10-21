import { canonical, hash, encryptStorage, decryptStorage } from "../security/envelopes.js";
import { MAX_BYTES, projectionSchema } from "./contracts.js";
import { snapshotAad, verifySnapshot } from "./bindings.js";
import { controlOnlyScope } from "../authority/handover.js";

export async function lockPreparation(tx, scopeId, epoch) {
  // Serializes absent-scope creation and the appliance-wide storage/device caps.
  await lockLocalWrites(tx);
  await tx.$queryRaw`SELECT id FROM "LocalScope" WHERE id=${scopeId}::uuid AND epoch=${BigInt(epoch)} FOR UPDATE`;
}

export async function lockLocalWrites(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(636154341583::bigint)`;
}

export function createSnapshotStore({ identity, cloudKeys, storage, clock, clinicalEnabled = false }) {
  const keyId = storage.activeKeyId;
  return {
    async persist(tx, snapshot, cap, checkpoint = cap.checkpoint, initial = true) {
      const verified = verifySnapshot(snapshot, cap, cloudKeys, clock.now().latest, checkpoint, initial), p = verified.binding;
      const existing = await tx.localPreparedSnapshot.findUnique({ where: { grantId_checkpoint: { grantId: cap.grantId, checkpoint: BigInt(checkpoint) } } });
      if (existing) {
        if (hash(canonical(existing.manifest)) !== hash(canonical(snapshot.manifest)) || existing.dataHash !== p.dataHash) throw new Error("Prepared snapshot identity changed.");
        return verified;
      }
      const bytes = Buffer.from(canonical(verified.projection));
      const [usage] = await tx.$queryRaw`SELECT COALESCE(sum(octet_length("encryptedPayload")),0)::bigint AS bytes FROM "LocalPreparedSnapshot"`;
      if (usage.bytes + BigInt(bytes.length + 28) > BigInt(MAX_BYTES)) throw new Error("Retained preparation storage limit reached; existing evidence was kept.");
      await tx.localPreparedSnapshot.create({ data: { grantId: cap.grantId, scopeId: cap.scopeId, epoch: BigInt(cap.epoch),
        checkpoint: BigInt(checkpoint), manifest: snapshot.manifest, dataHash: p.dataHash,
        encryptedPayload: encryptStorage(bytes, storage.keys.get(keyId), snapshotAad(p)), keyId } });
      return verified;
    },
    async importInitial(tx, snapshot, cap) {
      await lockPreparation(tx, cap.scopeId, cap.epoch);
      const verified = verifySnapshot(snapshot, cap, cloudKeys, clock.now().latest);
      if (cap.serverId !== identity.id || cap.audience !== identity.origin) throw new Error("Wrong local server.");
      if (await tx.localScope.count({ where: { id: cap.scopeId, epoch: { gt: BigInt(cap.epoch) } } })) throw new Error("A newer ownership epoch exists.");
      let scope = await tx.localScope.findUnique({ where: { id_epoch: { id: cap.scopeId, epoch: BigInt(cap.epoch) } } });
      if (scope) {
        if (scope.state === "BLOCKED" && await controlOnlyScope(tx, scope)) {
          scope = await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } },
            data: { preparedAt: new Date(cap.issuedAt), expiresAt: new Date(cap.expiresAt), manifestHash: cap.manifestHash, keyId } });
        }
        if (!["PREPARING", "BLOCKED"].includes(scope.state) || scope.serverId !== cap.serverId || scope.doctorId !== cap.doctorId ||
            scope.clinicDate.toISOString().slice(0, 10) !== cap.clinicDate || scope.checkpoint !== BigInt(cap.checkpoint) ||
            +scope.expiresAt <= clock.now().latest || await tx.localOperation.count({ where: { scopeId: cap.scopeId, epoch: BigInt(cap.epoch) } })) {
          throw new Error("Re-preparation cannot replace an active scope or pending evidence.");
        }
        const prior = await tx.localPreparedSnapshot.findFirst({ where: { scopeId: cap.scopeId, epoch: BigInt(cap.epoch), checkpoint: scope.checkpoint } });
        if (prior && prior.dataHash !== verified.binding.dataHash) throw new Error("Same checkpoint has different prepared facts.");
      } else {
        if (await tx.localScope.count({ where: { expiresAt: { gt: new Date(clock.now().latest) } } }) >= 5) throw new Error("Prepared scope limit reached.");
        scope = await tx.localScope.create({ data: { id: cap.scopeId, epoch: BigInt(cap.epoch), serverId: cap.serverId, doctorId: cap.doctorId,
          clinicDate: new Date(`${cap.clinicDate}T00:00:00Z`), checkpoint: BigInt(cap.checkpoint), state: "BLOCKED",
          manifestHash: cap.manifestHash, keyId, preparedAt: new Date(cap.issuedAt), expiresAt: new Date(cap.expiresAt) } });
      }
      const devices = new Set((await tx.localGrant.findMany({ where: { revokedAt: null, expiresAt: { gt: new Date(clock.now().latest) } }, select: { deviceId: true } })).map(row => row.deviceId));
      if (!devices.has(cap.deviceId) && devices.size >= 10) throw new Error("Prepared device limit reached.");
      await this.persist(tx, snapshot, cap);
      return scope;
    },
    async load(tx, grantId, checkpoint) {
      const row = await tx.localPreparedSnapshot.findUnique({ where: { grantId_checkpoint: { grantId, checkpoint: BigInt(checkpoint) } } });
      if (!row || !storage.keys.has(row.keyId)) throw new Error("Verified prepared snapshot unavailable.");
      const bytes = decryptStorage(row.encryptedPayload, storage.keys.get(row.keyId), snapshotAad(row.manifest.payload));
      if (bytes.length > MAX_BYTES || hash(bytes) !== row.dataHash) throw new Error("Retained snapshot integrity failed.");
      return { manifest: row.manifest, projection: projectionSchema.parse(JSON.parse(bytes)) };
    },
    async status(current, tx) {
      const snapshot = await this.load(tx, current.grant.id, current.scope.checkpoint);
      const data = verifySnapshot(snapshot, current.cap, cloudKeys, clock.now().latest, current.scope.checkpoint,
        current.scope.checkpoint === BigInt(current.cap.checkpoint)).projection;
      const authority = await tx.localAuthority.findUnique({ where: { scopeId_epoch: { scopeId: current.scope.id, epoch: current.scope.epoch } } });
      const pendingCount = await tx.localOperation.count({ where: { scopeId: current.scope.id, epoch: current.scope.epoch,
        OR: [{ acknowledgment: { is: null } }, { acknowledgment: { is: { state: { in: ["RECEIVED", "WAITING", "REVIEW"] } } } }] } });
      return { scopeId: current.scope.id, epoch: String(current.scope.epoch), roleCode: current.cap.roleCode,
        doctorId: current.scope.doctorId, doctorName: data.doctorName, clinicDate: current.cap.clinicDate, checkpointAt: new Date(snapshot.manifest.payload.issuedAt).toISOString(),
        pendingCount, checkpoint: String(current.scope.checkpoint), patients: data.patients.length,
        appointments: data.appointments.length, exclusions: data.exclusions.length, uncertainBills: data.bills.filter(row => row.gatewayUncertain).length,
        dataReady: data.patients.length > 0 && data.blockers.length === 0,
        writeReady: clinicalEnabled && current.cap.accessOnly === false && current.scope.state === "LOCAL" && authority?.desiredState === "LOCAL" &&
          authority.pendingIntentId === null && authority.sealedSequence === null && data.blockers.length === 0,
        blockers: [...data.blockers, ...(!authority ? ["CLOUD_FENCE_NOT_IMPLEMENTED"] : []),
          ...(current.cap.accessOnly || !clinicalEnabled ? ["CLINICAL_ACCESS_NOT_PREPARED"] : [])], expiresAt: current.row.expiresAt.toISOString() };
    },
  };
}
