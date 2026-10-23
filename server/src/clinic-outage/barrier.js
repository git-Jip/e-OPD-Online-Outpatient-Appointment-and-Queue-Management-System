import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";

export const writerBarrier = tx => tx.$executeRaw`SELECT public."LanFence_shared"()`;
// One dedicated backend retains the SESSION lock across the generation commit
// and a genuinely new RR snapshot. No external request runs under this lock.
export async function withPreparationBarrier(url, prepare, { timeoutMs = 10000 } = {}) {
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 3000,
    options: `-c timezone=UTC -c lock_timeout=${timeoutMs} -c statement_timeout=${timeoutMs}` });
  const database = new PrismaClient({ adapter: new PrismaPg(pool) });
  let pid, locked = false;
  try {
    await database.$executeRaw`SELECT pg_advisory_lock(1818324556,42)`; locked = true;
    [{ pid }] = await database.$queryRaw`SELECT pg_backend_pid() AS pid`;
    await database.$executeRaw`SELECT public."LanFence_bump"()`;
    return await database.$transaction(async tx => {
      const assertPinned = async () => {
        const [current] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid,
          EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) AS held`;
        if (current.pid !== pid || !current.held) throw new Error("Preparation barrier backend changed.");
      };
      await assertPinned();
      const [deployment] = await tx.$queryRaw`SELECT to_jsonb(d)->>'maintenance' AS restoring FROM "LanFenceDeployment" d WHERE id=1`;
      if (!deployment || deployment.restoring === "true") throw new Error("CLINIC_SCOPE_PAUSED: deployment maintenance");
      const result = await prepare(tx);
      await assertPinned();
      // Also invalidate snapshots opened DURING the callback window. The new
      // fence/preparation and this final generation become visible atomically.
      await tx.$executeRaw`SELECT public."LanFence_bump"()`;
      return result;
    }, { isolationLevel: "RepeatableRead", maxWait: timeoutMs, timeout: timeoutMs });
  } finally {
    if (locked) await database.$executeRaw`SELECT pg_advisory_unlock(1818324556,42)`.catch(() => {});
    await database.$disconnect().catch(() => {});
    await pool.end().catch(() => {});
  }
}
