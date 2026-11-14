import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { extractLatestOffsiteSnapshot } from "./offsiteBackupService.js";
import { validateRecoveredDoctorPictures } from "./doctorPictureBackup.js";

const execFileAsync = promisify(execFile);

export function validateLocalRehearsalUrl(value) {
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    !url.pathname || url.pathname === "/" ||
    url.search || url.hash
  ) {
    throw new Error("Restore rehearsal requires a local PostgreSQL maintenance database.");
  }
  return url;
}

export function validateRecoveredMedicalReferences(manifest, references) {
  const prefix = `supabase://${manifest.medicalBucket}/`;
  const recoveredPaths = new Set(
    manifest.medicalFiles.map((file) => `${prefix}${file.objectPath}`),
  );
  for (const reference of references) {
    if (!recoveredPaths.has(reference)) {
      throw new Error("A restored medical request points to a file missing from the backup.");
    }
  }
  return references.length;
}

export async function rehearseLatestOffsiteSnapshot(maintenanceUrl) {
  const url = validateLocalRehearsalUrl(maintenanceUrl);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "e-opd-rehearsal-"));
  const extracted = path.join(root, "recovery");
  const databaseName = `eopd_rehearsal_${crypto.randomBytes(8).toString("hex")}`;
  const maintenance = new pg.Client({ connectionString: url.toString() });
  let created = false;
  let outcome;
  let failure;
  try {
    const snapshot = await extractLatestOffsiteSnapshot(extracted);
    const manifest = JSON.parse(await fs.readFile(path.join(extracted, "manifest.json"), "utf8"));
    await maintenance.connect();
    await maintenance.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    const restoredUrl = new URL(url);
    restoredUrl.pathname = `/${databaseName}`;
    const freshDatabase = new pg.Client({ connectionString: restoredUrl.toString() });
    try {
      await freshDatabase.connect();
      await freshDatabase.query("DROP SCHEMA IF EXISTS public CASCADE");
    } finally {
      await freshDatabase.end().catch(() => {});
    }
    const args = [
      "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges",
      "--host", url.hostname, "--port", url.port || "5432",
      "--username", decodeURIComponent(url.username), "--dbname", databaseName,
      path.join(extracted, "database.dump"),
    ];
    try {
      await execFileAsync(process.env.PG_RESTORE_PATH || "pg_restore", args, {
        env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
        timeout: 10 * 60 * 1000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
    } catch {
      const error = new Error("PostgreSQL restore rehearsal failed.");
      error.code = "RESTORE_REHEARSAL_FAILED";
      throw error;
    }
    const restored = new pg.Client({ connectionString: restoredUrl.toString() });
    try {
      await restored.connect();
      const result = await restored.query(
        "SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public'",
      );
      if (result.rows[0].count === 0) throw new Error("Restored database has no public tables.");
      const references = await restored.query(
        'SELECT "documentStoragePath" AS path FROM public."MedicalRequest" WHERE "documentStoragePath" IS NOT NULL',
      );
      // Older snapshots predate certificate versions and remain recoverable.
      const certificateTable = await restored.query(
        `SELECT to_regclass('public."MedicalCertificateVersion"') AS name`,
      );
      if (certificateTable.rows[0].name) {
        const versions = await restored.query(
          'SELECT "documentStoragePath" AS path FROM public."MedicalCertificateVersion"',
        );
        references.rows.push(...versions.rows);
      }
      const verifiedMedicalReferenceCount = validateRecoveredMedicalReferences(
        manifest,
        references.rows.map((row) => row.path),
      );
      const photoColumn = await restored.query(
        `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
         AND table_name = 'DoctorProfile' AND column_name = 'profilePicture'`,
      );
      const pictures = photoColumn.rowCount ? await restored.query(
        'SELECT id AS "doctorId", "profilePicture" AS picture FROM public."DoctorProfile" WHERE "profilePicture" IS NOT NULL',
      ) : { rows: [] };
      const verifiedDoctorPictureCount = validateRecoveredDoctorPictures(manifest, pictures.rows);
      outcome = {
        snapshotId: snapshot.snapshotId,
        restoredTableCount: result.rows[0].count,
        verifiedMedicalFileCount: snapshot.medicalFileCount,
        verifiedMedicalReferenceCount,
        verifiedDoctorPictureCount,
      };
    } finally {
      await restored.end().catch(() => {});
    }
  } catch (error) {
    failure = error;
  } finally {
    let dropError;
    if (created) {
      try {
        await maintenance.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
      } catch (error) {
        dropError = error;
      }
    }
    await maintenance.end().catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
    if (dropError) {
      const error = new Error(`Temporary restore database ${databaseName} could not be removed.`, {
        cause: dropError,
      });
      error.code = "REHEARSAL_CLEANUP_FAILED";
      failure = error;
    }
  }
  if (failure) throw failure;
  return outcome;
}
