import { pausedClinic } from "./authority.js";
import { qualifyWriterCoverage } from "./writerCoverage.js";

// Called only inside the dedicated preparation barrier, before selecting facts.
// The fence is sticky; flags, expired grants and failed later handoffs cannot remove it.
export function createScopeActivation({ qualify = qualifyWriterCoverage, now = Date.now } = {}) {
  return async (tx, scope) => {
    if (!["UNPREPARED", "CLOUD"].includes(scope.state)) throw pausedClinic("Current clinic ownership cannot be prepared.");
    const coverageHash = await qualify(tx);
    const [backend] = await tx.$queryRaw`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid()
      AND locktype='advisory' AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) AS held`;
    if (!backend.held) throw pausedClinic("Exclusive preparation barrier is required.");
    const fence = await tx.lanScopeFence.findUnique({ where: { scopeId: scope.id } });
    if (fence && (fence.serverId !== scope.serverId || fence.epoch !== scope.epoch || fence.coverageHash !== coverageHash || fence.desiredState !== "CLOUD")) {
      throw pausedClinic("Current clinic ownership cannot be prepared.");
    }
    if (await tx.lanWriteIntent.count({ where: { scopeId: scope.id, state: { in: ["RESERVED", "ACKNOWLEDGED"] } } })) {
      throw pausedClinic("A cloud writer must finish before preparation.");
    }
    if (!fence) {
      // Earlier access-only preparations have no authority provenance. Starting
      // their replacement needs a fresh daily scope, never an inferred handover.
      if (await tx.lanPreparation.count({ where: { scopeId: scope.id, epoch: scope.epoch } })) throw pausedClinic("A fresh daily scope is required for first activation.");
      await tx.lanScopeFence.create({ data: { scopeId: scope.id, serverId: scope.serverId, epoch: scope.epoch,
        coverageHash, protectedAt: new Date(now()) } });
    }
    if (scope.state === "UNPREPARED") await tx.lanClinicScope.update({ where: { id: scope.id }, data: { state: "CLOUD" } });
    return coverageHash;
  };
}
