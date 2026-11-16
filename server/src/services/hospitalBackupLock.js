import pg from "pg";
import { env } from "../config/env.js";

const advisoryLockId = "7462371982382";

export async function tryHospitalBackupLock() {
  const url = new URL(env.DATABASE_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Hospital backup operations require local PostgreSQL.");
  }
  const lease = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10_000 });
  let lost = false;
  lease.on("error", () => { lost = true; });
  try {
    await lease.connect();
    const result = await lease.query("SELECT pg_try_advisory_lock($1::bigint) AS acquired", [advisoryLockId]);
    if (!result.rows[0]?.acquired) {
      await lease.end();
      return null;
    }
    return {
      pid: lease.processID,
      async assertLease() {
        if (lost) throw new Error("The hospital backup lock was lost.");
        await lease.query("SELECT 1");
      },
      release: () => lease.end(),
    };
  } catch (error) {
    await lease.end().catch(() => {});
    throw error;
  }
}
