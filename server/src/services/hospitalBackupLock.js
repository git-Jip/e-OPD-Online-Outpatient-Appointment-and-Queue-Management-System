import pg from "pg";
import { env } from "../config/env.js";
import { hospitalBackupConnection } from "./hospitalBackupConnection.js";

const advisoryLockId = "7462371982382";

export async function tryHospitalBackupLock() {
  const connection = hospitalBackupConnection(env.DATABASE_URL, {
    allowRemote: env.EOPD_HOSPITAL_BACKUP_REMOTE === "enabled", supabaseUrl: env.SUPABASE_URL,
  });
  const lease = new pg.Client(connection.clientOptions);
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
