// Internal transaction seam. Future routes must verify signed capabilities,
// ownership and domain permissions before calling it; no route exposes it yet.
import { lockPreparation } from "./preparation/store.js";
const progress = { RECEIVED: 0, WAITING: 1, REVIEW: 2, APPLIED: 3, RESOLVED: 3 };
const sameBytes = (a, b) => Buffer.from(a).equals(Buffer.from(b));

export async function appendJournal(prisma, input, mutate, clock = () => new Date(), { transaction } = {}) {
  if (typeof mutate !== "function") throw new Error("A domain mutation transaction is required.");
  const dependencies = [...new Set(input.dependsOn ?? [])].sort();
  if (dependencies.length > 100 || !/^[a-f0-9]{64}$/.test(input.payloadHash)) throw new Error("Invalid journal envelope.");
  const work = async tx => {
    await lockPreparation(tx, input.scopeId, input.epoch);
    const scopes = await tx.$queryRaw`SELECT * FROM "LocalScope" WHERE id = ${input.scopeId}::uuid AND epoch = ${input.epoch}::bigint FOR UPDATE`;
    const scope = scopes[0];
    if (!scope) throw new Error("Unknown scope epoch.");
    const prior = await tx.localOperation.findUnique({ where: { id: input.id }, include: { dependencies: true } });
    if (prior) {
      const unchanged = ["scopeId", "grantId", "kind", "payloadHash", "keyId"].every(key => prior[key] === input[key]) &&
        prior.epoch === BigInt(input.epoch) && +prior.capturedAt === +input.capturedAt &&
        sameBytes(prior.encryptedPayload, input.encryptedPayload) &&
        JSON.stringify(prior.dependencies.map(row => row.dependsOnId).sort()) === JSON.stringify(dependencies);
      if (!unchanged) throw new Error("Operation identity reused with a different envelope.");
      const originalGrant = await tx.localGrant.findUnique({ where: { id: prior.grantId } });
      if (originalGrant.userId !== input.userId || originalGrant.deviceId !== input.deviceId) throw new Error("Actor mismatch.");
      return prior; // Recovery remains possible after access expiry; no new mutation.
    }
    const grant = await tx.localGrant.findUnique({ where: { id: input.grantId } });
    const now = clock(); // Lock waits must not preserve an earlier access window.
    if (scope.state !== "LOCAL" || now < scope.preparedAt || now >= scope.expiresAt ||
        !grant || grant.scopeId !== scope.id || grant.epoch !== scope.epoch || grant.revokedAt || now >= grant.expiresAt ||
        grant.userId !== input.userId || grant.deviceId !== input.deviceId ||
        input.capturedAt < scope.preparedAt || input.capturedAt > now) {
      throw new Error("Local operation is outside prepared authority.");
    }
    await mutate(tx, input.id);
    // A lost process lease, suspend or expired access during the mutation rolls
    // back its facts as well as the journal entry.
    if (clock() >= scope.expiresAt || clock() >= grant.expiresAt) throw new Error("Local authority expired before journal commit.");
    const { userId: _user, deviceId: _device, dependsOn: _dependencies, ...envelope } = input;
    const operation = await tx.localOperation.create({ data: {
      ...envelope, epoch: BigInt(input.epoch), sequence: scope.journalSequence + 1n,
    } });
    if (dependencies.length) await tx.localDependency.createMany({ data: dependencies.map(dependsOnId => ({
      operationId: operation.id, scopeId: scope.id, epoch: scope.epoch, dependsOnId,
    })) });
    if (clock() >= scope.expiresAt || clock() >= grant.expiresAt) throw new Error("Local authority expired before journal commit.");
    return operation;
  };
  return transaction ? work(transaction) : prisma.$transaction(work, { maxWait: 10000, timeout: 10000 });
}

export async function recordAcknowledgment(prisma, input, now = new Date()) {
  if (!Object.hasOwn(progress, input.state)) throw new Error("Unknown acknowledgment state.");
  return prisma.$transaction(async tx => {
    const operations = await tx.$queryRaw`SELECT id, "payloadHash" FROM "LocalOperation" WHERE id = ${input.operationId}::uuid FOR UPDATE`;
    if (!operations.length) throw new Error("Unknown local operation.");
    if (operations[0].payloadHash !== input.payloadHash) throw new Error("Receipt payload differs from the local operation.");
    const prior = await tx.localSyncAck.findUnique({ where: { operationId: input.operationId } });
    if (prior) {
      if (prior.receiptId !== input.receiptId || prior.payloadHash !== input.payloadHash) throw new Error("Receipt identity mismatch.");
      if (progress[input.state] <= progress[prior.state]) {
        if (progress[input.state] === progress[prior.state] && input.state !== prior.state) throw new Error("Conflicting terminal outcome.");
        return prior; // Delayed receipt responses cannot erase applied/review state.
      }
      return tx.localSyncAck.update({ where: { operationId: input.operationId }, data: { state: input.state, updatedAt: now } });
    }
    return tx.localSyncAck.create({ data: { ...input, receivedAt: input.receivedAt ?? now, updatedAt: now } });
  });
}
