import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import pg from "pg";
import { resolvePrivatePath } from "./lib/sourceFiles.js";
import { hospitalBackupConnection } from "../src/services/hospitalBackupConnection.js";

const repository = fileURLToPath(new URL("../../", import.meta.url));
let database;
let lease;
let offsite;
try {
  const [file, option, ...extra] = process.argv.slice(2);
  if (!file || extra.length || (option && !["--once", "--check"].includes(option))) {
    throw new Error("Pass the private worker.env path and optionally --once or --check.");
  }
  const location = await resolvePrivatePath(path.resolve(file), repository);
  const worker = parse(await fs.readFile(location));
  const source = parse(await fs.readFile(worker.WORKER_SOURCE_ENV));
  const connection = hospitalBackupConnection(worker.DATABASE_URL, { allowRemote: true, supabaseUrl: worker.SUPABASE_URL });
  if (!connection.remote || !worker.EOPD_HOSPITAL_BACKUP_CONFIG || !worker.SUPABASE_SERVICE_ROLE_KEY || !worker.SUPABASE_STORAGE_BUCKET) {
    throw new Error("The cloud backup worker configuration is incomplete.");
  }
  Object.assign(process.env, source, worker, { NODE_ENV: "development", STORAGE_DRIVER: "supabase",
    EOPD_HOSPITAL_BACKUP_REMOTE: "enabled", EOPD_OFFSITE_BACKUP_RELEASE: "disabled" });
  const { readHospitalBackupConfig } = await import("../src/services/hospitalBackupConfig.js");
  const { createHospitalB2Store } = await import("../src/services/hospitalBackupB2.js");
  const { tryHospitalBackupLock } = await import("../src/services/hospitalBackupLock.js");
  const { executeHospitalBackupRun } = await import("../src/services/hospitalBackupCycle.js");
  const { newHospitalBackupId, listHospitalBackups } = await import("../src/services/hospitalBackupService.js");
  const config = await readHospitalBackupConfig(worker.EOPD_HOSPITAL_BACKUP_CONFIG);
  offsite = createHospitalB2Store(config.b2, { requireProtection: true });
  await fs.access(config.localDirectory, constants.R_OK | constants.W_OK);
  const readiness = await offsite.readiness();
  if (!readiness.ready) throw new Error("Cloud backup storage readiness did not pass.");
  const probe = new pg.Client(connection.clientOptions);
  try {
    await probe.connect();
    if (!probe.connection.stream.encrypted || !probe.connection.stream.authorized) {
      throw new Error("The worker database connection is not verified TLS.");
    }
    await probe.query('SELECT count(*) FROM public."HospitalBackupRun"');
  } finally { await probe.end().catch(() => {}); }
  if (option === "--check") {
    console.log(JSON.stringify({ ready: true, remoteDatabase: true, databaseConnected: true, tlsVerified: true,
      externalDriveAccessible: true, offsiteProtection: readiness.protection }, null, 2));
  } else {
    const { prisma } = await import("../src/config/prisma.js"); database = prisma;
    const fresh = async () => {
      lease = await tryHospitalBackupLock();
      if (!lease) throw new Error("Another backup or recovery operation holds the backup lock.");
      try {
        const now = new Date();
        const run = await database.hospitalBackupRun.create({ data: { scheduledAt: now, snapshotId: newHospitalBackupId(now) } });
        const result = await executeHospitalBackupRun({ database, run, config, b2: offsite, clock: () => new Date(),
          assertLease: lease.assertLease, automaticRetry: false });
        console.log(JSON.stringify({ successful: Boolean(result.completedAt), snapshotId: result.snapshotId,
          localVerifiedAt: result.localVerifiedAt, offsiteVerifiedAt: result.offsiteVerifiedAt,
          failures: [result.captureFailure, result.localFailure, result.offsiteFailure, result.maintenanceFailure].filter(Boolean) }, null, 2));
        if (!result.completedAt) throw new Error("The cloud backup did not verify both copies.");
      } finally { await lease.release(); lease = null; }
    };
    if (option === "--once") await fresh();
    else {
      // Imported history must never substitute for this worker's first verified copy.
      if (!(await listHospitalBackups(config.localDirectory)).length) await fresh();
      const { startHospitalBackupScheduler, hospitalBackupSchedulerStatus } = await import("../src/services/hospitalBackupScheduler.js");
      const stop = startHospitalBackupScheduler();
      console.log("Hospital cloud backup worker is running every 30 minutes.");
      await new Promise(resolve => {
        const keepAlive = setInterval(() => {}, 60_000);
        const shutdown = async () => {
          stop(); clearInterval(keepAlive);
          while (hospitalBackupSchedulerStatus()) await delay(200);
          resolve();
        };
        process.once("SIGINT", () => void shutdown());
        process.once("SIGTERM", () => void shutdown());
      });
    }
  }
} catch (error) {
  console.error("Hospital cloud backup worker stopped.", { category: error.code ?? error.name });
  process.exitCode = 1;
} finally {
  await lease?.release().catch(() => {});
  offsite?.close();
  await database?.$disconnect();
}
