import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { env } from "../config/env.js";
import { doctorPictureInventory, doctorPictureBackupBytes } from "./doctorPictureBackup.js";
import { decryptToFile, encryptToFile } from "./offsiteBackupCrypto.js";
import {
  getSnapshotFile,
  ensureSnapshotCapacity,
  listSnapshotManifests,
  offsiteBackupBucket,
  putSnapshotFile,
  removeSnapshot,
  retireOldSnapshots,
  snapshotObjectKey,
} from "./offsiteBackupStore.js";

const execFileAsync = promisify(execFile);
const projectRef = "khqovdlsgzjyfzmuckyy";
const medicalBucket = "e-opd-medical-requests";
const maxRunMs = 10 * 60 * 1000;
const advisoryLockId = 7462371982381;

async function withCategory(code, action) {
  try {
    return await action();
  } catch (error) {
    if (!error.code || typeof error.code !== "string" || !error.code.startsWith("B2_")) {
      error.code = code;
    }
    throw error;
  }
}

async function postgresConnection() {
  const url = new URL(env.DATABASE_URL);
  const processEnvironment = {
    ...process.env,
    PGPASSWORD: decodeURIComponent(url.password),
  };
  const sslMode = url.searchParams.get("sslmode");
  if (sslMode) processEnvironment.PGSSLMODE = sslMode;
  if (!processEnvironment.PGSSLROOTCERT && processEnvironment.NODE_EXTRA_CA_CERTS) {
    processEnvironment.PGSSLROOTCERT = path.resolve(processEnvironment.NODE_EXTRA_CA_CERTS);
  }
  const args = [
    "--host", url.hostname,
    "--port", url.port || "5432",
    "--username", decodeURIComponent(url.username),
    "--dbname", decodeURIComponent(url.pathname.slice(1)),
  ];
  url.searchParams.delete("sslmode");
  const clientOptions = { connectionString: url.toString() };
  if (sslMode && sslMode !== "disable") {
    clientOptions.ssl = {
      ca: processEnvironment.PGSSLROOTCERT
        ? await fs.readFile(processEnvironment.PGSSLROOTCERT, "utf8")
        : undefined,
      rejectUnauthorized: true,
    };
  }
  return { args, processEnvironment, clientOptions };
}

async function connectSnapshotClient(connection) {
  const client = new pg.Client(connection.clientOptions);
  await client.connect();
  return client;
}

async function runPgTool(toolName, args, processEnvironment) {
  try {
    await execFileAsync(toolName, args, {
      env: processEnvironment,
      timeout: maxRunMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
  } catch (cause) {
    const error = new Error(`${path.basename(toolName)} failed during offsite backup.`, { cause });
    error.code = path.basename(toolName).includes("pg_dump")
      ? "POSTGRES_DUMP_FAILED"
      : "POSTGRES_RESTORE_CHECK_FAILED";
    throw error;
  }
}

async function inTemporaryDirectory(callback) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "e-opd-offsite-"));
  try {
    return await callback(directory);
  } finally {
    const relative = path.relative(os.tmpdir(), directory);
    if (relative.startsWith("e-opd-offsite-") && !relative.includes(path.sep)) {
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
}

function medicalStorage() {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  }).storage.from(medicalBucket);
}

async function medicalResponse(storage, objectPath) {
  const { data, error } = await storage.createSignedUrl(objectPath, 120);
  if (error || !data?.signedUrl) throw new Error("Medical file could not be signed for backup.");
  const response = await fetch(data.signedUrl, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok || !response.body) {
    throw new Error("Medical file could not be downloaded for backup.");
  }
  return Readable.fromWeb(response.body);
}

async function inventory(client) {
  const objects = await client.query(
    "SELECT name, metadata->>'size' AS recorded_size FROM storage.objects WHERE bucket_id = $1 ORDER BY name",
    [medicalBucket],
  );
  const references = await client.query(
    `SELECT "documentStoragePath" FROM public."MedicalRequest" WHERE "documentStoragePath" IS NOT NULL
     UNION SELECT "documentStoragePath" FROM public."MedicalCertificateVersion"`,
  );
  const names = new Set(objects.rows.map((row) => row.name));
  for (const row of references.rows) {
    const prefix = `supabase://${medicalBucket}/`;
    if (!row.documentStoragePath?.startsWith(prefix)) {
      throw new Error("A medical document has an unsupported storage path.");
    }
    if (!names.has(row.documentStoragePath.slice(prefix.length))) {
      throw new Error("A referenced medical document is missing from storage inventory.");
    }
  }
  return objects.rows;
}

function newSnapshotId() {
  return `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().replaceAll("-", "")}`;
}

export function estimateSnapshotBytes(databaseBytes, objects) {
  if (!Number.isSafeInteger(databaseBytes) || databaseBytes < 0) {
    throw new Error("Database dump size is invalid.");
  }
  let estimate = databaseBytes + 36 + 1_000_000;
  for (const object of objects) {
    const size = Number(object.recorded_size);
    if (object.recorded_size == null || !Number.isSafeInteger(size) || size < 0) {
      throw new Error("Medical file size is unavailable for backup capacity check.");
    }
    estimate += size + 36 + 8192;
  }
  return estimate;
}

export async function createOffsiteSnapshot() {
  if (env.EOPD_OFFSITE_BACKUP_RELEASE !== "enabled") {
    throw new Error("Offsite backup is disabled.");
  }
  const connection = await withCategory("DATABASE_CONFIG_FAILED", postgresConnection);
  const client = await withCategory("DATABASE_CONNECT_FAILED", () => connectSnapshotClient(connection));
  let locked = false;
  try {
    const result = await client.query("SELECT pg_try_advisory_lock($1) AS acquired", [
      advisoryLockId,
    ]);
    if (!result.rows[0]?.acquired) return { skipped: "already-running" };
    locked = true;

    await withCategory("B2_RETENTION_FAILED", retireOldSnapshots);

    const latest = (await withCategory("B2_LIST_FAILED", listSnapshotManifests))[0];
    if (latest && Date.now() - latest.completedAt.getTime() < 24 * 60 * 60 * 1000) {
      return { skipped: "current", completedAt: latest.completedAt.toISOString() };
    }

    return await inTemporaryDirectory(async (directory) => {
      const snapshotId = newSnapshotId();
      let manifestCommitted = false;
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      let transactionOpen = true;
      try {
        const exported = await client.query("SELECT pg_export_snapshot() AS id");
        const snapshot = exported.rows[0].id;
        const objects = await withCategory("DATABASE_INVENTORY_FAILED", () => inventory(client));
        const pictures = await withCategory("DATABASE_INVENTORY_FAILED", () => doctorPictureInventory(client));
        const dumpPath = path.join(directory, "database.dump");
        await runPgTool(
          env.PG_DUMP_PATH || "pg_dump",
          [
            "--format=custom", "--no-owner", "--no-privileges", "--schema=public",
            "--snapshot", snapshot, "--file", dumpPath, ...connection.args,
          ],
          connection.processEnvironment,
        );
        await runPgTool(
          env.PG_RESTORE_PATH || "pg_restore",
          ["--list", dumpPath],
          connection.processEnvironment,
        );
        await client.query("COMMIT");
        transactionOpen = false;
        const dumpSize = (await fs.stat(dumpPath)).size;
        await withCategory("B2_CAPACITY_CHECK_FAILED", () =>
          ensureSnapshotCapacity(estimateSnapshotBytes(dumpSize, [...objects, ...pictures])));
        const databaseEncrypted = path.join(directory, "database.enc");
        const database = await encryptToFile(
          createReadStream(dumpPath), databaseEncrypted, env.BACKUP_ENCRYPTION_KEY,
        );
        await fs.unlink(dumpPath);
        await withCategory("B2_UPLOAD_FAILED", () =>
          putSnapshotFile(snapshotObjectKey(snapshotId, "database.enc"), databaseEncrypted));
        await fs.unlink(databaseEncrypted);

        const storage = medicalStorage();
        const medicalFiles = [];
        for (const object of objects) {
          const objectPath = object.name;
          const name = `medical-${crypto.randomUUID().replaceAll("-", "")}.enc`;
          const encryptedPath = path.join(directory, name);
          const metadata = await encryptToFile(
            await withCategory("MEDICAL_DOWNLOAD_FAILED", () => medicalResponse(storage, objectPath)),
            encryptedPath, env.BACKUP_ENCRYPTION_KEY,
          );
          if (
            object.recorded_size != null &&
            metadata.plaintextSize !== Number(object.recorded_size)
          ) {
            throw new Error("Medical file changed during offsite backup.");
          }
          await withCategory("B2_UPLOAD_FAILED", () =>
            putSnapshotFile(snapshotObjectKey(snapshotId, name), encryptedPath));
          await fs.unlink(encryptedPath);
          medicalFiles.push({ objectPath, name, ...metadata });
        }

        const doctorPictures = [];
        for (const picture of pictures) {
          const name = `picture-${crypto.randomUUID().replaceAll("-", "")}.enc`;
          const encryptedPath = path.join(directory, name);
          const bytes = await withCategory("PICTURE_DOWNLOAD_FAILED", () => doctorPictureBackupBytes(picture));
          const metadata = await encryptToFile(Readable.from([bytes]), encryptedPath, env.BACKUP_ENCRYPTION_KEY);
          await withCategory("B2_UPLOAD_FAILED", () =>
            putSnapshotFile(snapshotObjectKey(snapshotId, name), encryptedPath));
          await fs.unlink(encryptedPath);
          doctorPictures.push({ doctorId: picture.doctorId, bucket: picture.bucket, objectKey: picture.objectKey, name, ...metadata });
        }

        const manifest = {
          version: 2,
          snapshotId,
          projectRef,
          medicalBucket,
          backupBucket: offsiteBackupBucket,
          createdAt: new Date().toISOString(),
          database,
          medicalFiles,
          doctorPictures,
        };
        const manifestPath = path.join(directory, "manifest.enc");
        await encryptToFile(
          Readable.from([Buffer.from(JSON.stringify(manifest))]),
          manifestPath,
          env.BACKUP_ENCRYPTION_KEY,
        );
        await withCategory("B2_UPLOAD_FAILED", () =>
          putSnapshotFile(snapshotObjectKey(snapshotId, "manifest.enc"), manifestPath));
        manifestCommitted = true;
        return { snapshotId, medicalFileCount: medicalFiles.length, doctorPictureCount: doctorPictures.length };
      } catch (error) {
        if (!manifestCommitted) {
          try {
            await removeSnapshot(snapshotId);
          } catch (cleanupError) {
            const failure = new Error("Incomplete offsite snapshot could not be removed.", {
              cause: cleanupError,
            });
            failure.code = "B2_CLEANUP_FAILED";
            throw failure;
          }
        }
        throw error;
      } finally {
        if (transactionOpen) await client.query("ROLLBACK").catch(() => {});
      }
    });
  } finally {
    if (locked) {
      await client.query("SELECT pg_advisory_unlock($1)", [advisoryLockId]).catch(() => {});
    }
    await client.end();
  }
}

export async function latestOffsiteBackupStatus() {
  if (env.EOPD_OFFSITE_BACKUP_RELEASE !== "enabled") {
    return { enabled: false, completedAt: null, healthy: false };
  }
  const latest = (await listSnapshotManifests())[0];
  const completedAt = latest?.completedAt?.toISOString() ?? null;
  return {
    enabled: true,
    completedAt,
    healthy: Boolean(latest && Date.now() - latest.completedAt.getTime() <= 36 * 60 * 60 * 1000),
  };
}

async function materializeLatestSnapshot(directory) {
  const latest = (await listSnapshotManifests())[0];
  if (!latest) throw new Error("No completed offsite snapshot exists.");
  const snapshotId = latest.key.split("/").at(-2);
  const encryptedManifest = path.join(directory, "manifest.enc");
  const plainManifest = path.join(directory, "manifest.json");
  await getSnapshotFile(latest.key, encryptedManifest);
  await decryptToFile(encryptedManifest, plainManifest, env.BACKUP_ENCRYPTION_KEY);
  await fs.unlink(encryptedManifest);
  const manifest = JSON.parse(await fs.readFile(plainManifest, "utf8"));
  if (
    ![1, 2].includes(manifest.version) || manifest.snapshotId !== snapshotId ||
    manifest.projectRef !== projectRef || manifest.medicalBucket !== medicalBucket ||
    manifest.backupBucket !== offsiteBackupBucket || !Array.isArray(manifest.medicalFiles) ||
    !manifest.database?.encryptedSha256 ||
    (manifest.version === 2 && !Array.isArray(manifest.doctorPictures))
  ) {
    throw new Error("Offsite backup manifest is invalid.");
  }
  const entries = [
    { ...manifest.database, name: "database.enc" },
    ...manifest.medicalFiles,
    ...(manifest.doctorPictures ?? []),
  ];
  for (const item of entries) {
    const key = snapshotObjectKey(snapshotId, item.name);
    const encrypted = path.join(directory, item.name);
    const plainName = item.name === "database.enc"
      ? "database.dump"
      : item.name.replace(/\.enc$/, ".bin");
    const plain = path.join(directory, plainName);
    await getSnapshotFile(key, encrypted);
    await decryptToFile(encrypted, plain, env.BACKUP_ENCRYPTION_KEY, item);
    if (item.name === "database.enc") {
      await runPgTool(env.PG_RESTORE_PATH || "pg_restore", ["--list", plain], process.env);
    }
    await fs.unlink(encrypted);
  }
  return {
    snapshotId,
    completedAt: latest.completedAt.toISOString(),
    medicalFileCount: manifest.medicalFiles.length,
    doctorPictureCount: manifest.doctorPictures?.length ?? 0,
  };
}

export async function verifyLatestOffsiteSnapshot() {
  return inTemporaryDirectory(materializeLatestSnapshot);
}

export async function extractLatestOffsiteSnapshot(destinationDirectory) {
  const directory = path.resolve(destinationDirectory);
  await fs.mkdir(directory, { mode: 0o700 });
  try {
    return { directory, ...(await materializeLatestSnapshot(directory)) };
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
}
