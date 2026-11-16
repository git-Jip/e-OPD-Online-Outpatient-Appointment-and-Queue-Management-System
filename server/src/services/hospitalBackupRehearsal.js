import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import pg from "pg";
import { createHospitalB2Store } from "./hospitalBackupB2.js";
import { hospitalDocumentReferences, verifyHospitalBackup } from "./hospitalBackupService.js";
import { decryptToFile } from "./offsiteBackupCrypto.js";
import { resolvePostgresTool, validateLocalRehearsalUrl } from "./postgresBackupTools.js";

const execFileAsync = promisify(execFile);
const documentTables = ["MedicalRequest", "MedicalCertificate", "MedicalCertificateVersion", "PriorityRequest"];
const moduleTables = {
  patients: "PatientProfile",
  visits: "Appointment",
  queueEntries: "QueueEntry",
  payments: "Payment",
  medicalRequests: "MedicalRequest",
  certificates: "MedicalCertificate",
  certificateVersions: "MedicalCertificateVersion",
  feedback: "PatientFeedback",
  doctors: "DoctorProfile",
};

function assertContent(bytes, file) {
  if (bytes.length !== file.plaintextSize ||
      createHash("sha256").update(bytes).digest("hex") !== file.plaintextSha256) {
    throw new Error("A recovered file did not match its backup.");
  }
}

async function recordReport(reportPath, result, initial = false) {
  const pending = initial ? reportPath : reportPath + ".tmp";
  await fs.writeFile(pending, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600, flush: true });
  if (!initial) await fs.rename(pending, reportPath);
}

async function restorePostgres(url, databaseName, archive) {
  const restoredUrl = new URL(url);
  restoredUrl.pathname = "/" + databaseName;
  const client = new pg.Client({ connectionString: restoredUrl.toString(), connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    const identity = await client.query("SELECT current_database() AS name");
    if (identity.rows[0].name !== databaseName) throw new Error("The restore target has changed.");
    // This schema belongs to the database created for this rehearsal.
    await client.query("DROP SCHEMA public");
    const executable = await resolvePostgresTool(process.env.PG_RESTORE_PATH, "pg_restore");
    await execFileAsync(executable, [
      "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", "--no-password",
      "--host", url.hostname.replace(/^\[|\]$/g, ""), "--port", url.port || "5432",
      "--username", decodeURIComponent(url.username), "--dbname", databaseName, archive,
    ], {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
      windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 2 * 1024 * 1024,
    });
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}

export async function checkHospitalRestoredDatabase(client, manifest) {
  const migrations = await client.query([
    'SELECT migration_name AS name, checksum FROM public."_prisma_migrations"',
    "WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name",
  ].join(" "));
  const expected = [...manifest.schema.migrations].sort((a, b) => a.name.localeCompare(b.name));
  if (JSON.stringify(migrations.rows) !== JSON.stringify(expected)) {
    throw new Error("The restored schema version differs from the backup manifest.");
  }
  const counts = {};
  for (const [module, table] of Object.entries(moduleTables)) {
    const result = await client.query('SELECT count(*)::int AS count FROM public."' + table + '"');
    counts[module] = result.rows[0].count;
  }
  return counts;
}

export async function recoverHospitalDocuments(client, manifest, source, destination, key, onCreate = async () => {}) {
  const medicalDirectory = destination.medicalDirectory ?? path.join(destination.root, "medical-requests");
  const priorityDirectory = destination.priorityDirectory ?? path.join(destination.root, "priority-ids");
  await fs.mkdir(medicalDirectory, { recursive: true, mode: 0o700 });
  await fs.mkdir(priorityDirectory, { recursive: true, mode: 0o700 });
  const originals = new Map(manifest.documents.map(file => [file.storagePath, file]));
  const references = await hospitalDocumentReferences(client);
  if (references.some(reference => !originals.has(reference.path))) {
    throw new Error("A current or retained document is missing from the backup manifest.");
  }

  const recovered = new Map();
  for (const file of manifest.documents) {
    const isPriority = file.kinds?.includes("priorityId");
    const extension = path.extname(file.storagePath).toLowerCase();
    if (isPriority && ![".pdf", ".jpg", ".png"].includes(extension)) {
      throw new Error("A priority document has an unsupported format.");
    }
    const filePath = path.join(isPriority ? priorityDirectory : medicalDirectory,
      randomUUID() + (extension || ".bin"));
    await onCreate(filePath);
    await decryptToFile(path.join(source, file.name), filePath, key, file);
    for (const table of documentTables) {
      await client.query('UPDATE public."' + table + '" SET "documentStoragePath" = $1 WHERE "documentStoragePath" = $2',
        [filePath, file.storagePath]);
    }
    recovered.set(filePath, file);
  }

  const [medical, priority] = await Promise.all([
    import("./documentStorageService.js"), import("./priorityDocumentStorageService.js"),
  ]);
  const mapped = await hospitalDocumentReferences(client);
  for (const reference of mapped) {
    const file = recovered.get(reference.path);
    if (!file) throw new Error("A restored document still points outside the test storage.");
    const bytes = reference.kind === "priorityId"
      ? await priority.readPriorityDocument(reference.path, { localDirectory: priorityDirectory })
      : (await medical.getMedicalRequestDocument(reference.path, { localDirectory: medicalDirectory })).body;
    assertContent(bytes, file);
  }
  return { files: manifest.documents.length, references: mapped.length };
}

export async function recoverHospitalDoctorPictures(client, manifest, source, destination, key, createdObjects,
  { namespace = randomUUID(), onCreate = async () => {} } = {}) {
  const rows = (await client.query(
    'SELECT id AS "doctorId", "profilePicture" AS picture FROM public."DoctorProfile" WHERE "profilePicture" IS NOT NULL',
  )).rows;
  const { validateRecoveredDoctorPictures } = await import("./doctorPictureBackup.js");
  validateRecoveredDoctorPictures(manifest, rows);
  const { env } = await import("../config/env.js");
  const storage = await import("./doctorPictureStorage.js");

  for (const [index, row] of rows.entries()) {
    const file = manifest.doctorPictures.find(item => item.doctorId === row.doctorId);
    const recoveredFile = path.join(destination, "doctor-picture-" + index + ".webp");
    await decryptToFile(path.join(source, file.name), recoveredFile, key, file);
    const bytes = await fs.readFile(recoveredFile);
    const reference = {
      ...row.picture,
      bucket: env.R2_PROFILE_PICTURE_BUCKET,
      objectKey: "doctor-profile-pictures/" + namespace + "/" + randomUUID() + ".webp",
    };
    createdObjects.push(reference);
    await onCreate(reference);
    await storage.putDoctorPicture(reference, bytes);
    await client.query('UPDATE public."DoctorProfile" SET "profilePicture" = $1 WHERE id = $2',
      [JSON.stringify(reference), row.doctorId]);
  }

  const restored = await client.query('SELECT "profilePicture" AS picture FROM public."DoctorProfile" WHERE "profilePicture" IS NOT NULL');
  for (const { picture } of restored.rows) {
    const file = manifest.doctorPictures.find(item =>
      item.plaintextSha256 === picture.sha256 && item.plaintextSize === picture.size);
    if (!file || !createdObjects.some(item => item.objectKey === picture.objectKey)) {
      throw new Error("A restored doctor picture still points outside the test namespace.");
    }
    assertContent(await storage.readDoctorPicture(picture), file);
  }
  return restored.rows.length;
}

export async function rehearseHospitalBackup({ source, key, maintenanceUrl, reportDirectory, rehearsalId = randomUUID() }) {
  if (!/^[a-f0-9-]{36}$/.test(rehearsalId)) throw new Error("Invalid rehearsal identifier.");
  const started = performance.now();
  const result = {
    version: 1, rehearsalId, source: source.type, snapshotId: source.snapshotId ?? null,
    startedAt: new Date().toISOString(), completedAt: null, durationMs: null,
    successful: null, checks: {}, errors: [],
  };
  await fs.mkdir(reportDirectory, { recursive: true, mode: 0o700 });
  const reportPath = path.join(reportDirectory, rehearsalId + ".json");
  await recordReport(reportPath, result, true);
  const databaseName = "eopd_rehearsal_" + randomBytes(12).toString("hex");
  let root;
  let temporaryRoot;
  let maintenance;
  let restored;
  let databaseCreated = false;
  let offsite;
  let stage = "BACKUP_VERIFICATION";
  const testPictures = [];
  try {
    const url = validateLocalRehearsalUrl(maintenanceUrl);
    temporaryRoot = await fs.realpath(os.tmpdir());
    root = await fs.mkdtemp(path.join(temporaryRoot, "eopd-hospital-rehearsal-"));
    let snapshot = source.directory;
    if (source.type === "b2") {
      snapshot = path.join(root, "download");
      offsite = createHospitalB2Store(source.config);
      await offsite.download(source.snapshotId, snapshot, key);
    } else if (source.type !== "local") {
      throw new Error("The rehearsal source must be a local snapshot or Backblaze B2.");
    }
    const manifest = await verifyHospitalBackup(snapshot, key);
    if (source.snapshotId && manifest.snapshotId !== source.snapshotId) {
      throw new Error("The selected snapshot identifier does not match the recovery catalog.");
    }
    result.snapshotId = manifest.snapshotId;
    const archive = path.join(root, "database.dump");
    await decryptToFile(path.join(snapshot, manifest.database.name), archive, key, manifest.database);
    stage = "TEST_DATABASE_CREATE";
    maintenance = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10_000 });
    await maintenance.connect();
    await maintenance.query('CREATE DATABASE "' + databaseName + '"');
    databaseCreated = true;
    stage = "DATABASE_RESTORE";
    restored = await restorePostgres(url, databaseName, archive);
    stage = "SCHEMA_VERIFICATION";
    result.checks.schemaAndModules = await checkHospitalRestoredDatabase(restored, manifest);

    stage = "DOCUMENT_RECOVERY";
    const documents = await recoverHospitalDocuments(restored, manifest, snapshot, { root }, key);
    result.checks.documents = documents;
    stage = "PICTURE_RECOVERY";
    result.checks.doctorPictures = await recoverHospitalDoctorPictures(restored, manifest, snapshot, root, key, testPictures);
  } catch {
    result.errors.push(stage);
  } finally {
    offsite?.close();
    if (restored) await restored.end().catch(() => result.errors.push("TEST_DATABASE_CONNECTION_CLEANUP"));
    if (databaseCreated) {
      try {
        if (/^eopd_rehearsal_[a-f0-9]{24}$/.test(databaseName)) {
          await maintenance.query('DROP DATABASE "' + databaseName + '" WITH (FORCE)');
        } else {
          result.errors.push("TEST_DATABASE_CLEANUP");
        }
      } catch {
        result.errors.push("TEST_DATABASE_CLEANUP");
      }
    }
    if (maintenance) await maintenance.end().catch(() => result.errors.push("MAINTENANCE_CONNECTION_CLEANUP"));
    if (testPictures.length) {
      const { deleteDoctorPicture } = await import("./doctorPictureStorage.js");
      for (const picture of testPictures) {
        try {
          await deleteDoctorPicture(picture);
        } catch {
          result.errors.push("TEST_PICTURE_CLEANUP");
        }
      }
    }
    if (root) {
      try {
        const resolved = await fs.realpath(root);
        if (path.dirname(resolved) === temporaryRoot && path.basename(resolved).startsWith("eopd-hospital-rehearsal-")) {
          await fs.rm(resolved, { recursive: true, force: true });
        } else {
          result.errors.push("TEST_STORAGE_CLEANUP");
        }
      } catch {
        result.errors.push("TEST_STORAGE_CLEANUP");
      }
    }
    result.successful = result.errors.length === 0;
    result.durationMs = Math.round(performance.now() - started);
    result.completedAt = new Date().toISOString();
    await recordReport(reportPath, result);
  }
  return { ...result, reportPath };
}
