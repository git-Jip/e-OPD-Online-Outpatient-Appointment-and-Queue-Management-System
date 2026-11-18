import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { AppError } from "../common/utils/AppError.js";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";
import { assertOnlineOnlyBackupArchive } from "../security/onlineOnlyBackup.js";
import { resolvePostgresTool } from "./postgresBackupTools.js";
import { tryHospitalBackupLock } from "./hospitalBackupLock.js";
import { isCloudArtifactPath, retainedArtifactStorage } from "./retainedArtifactStorage.js";

const execFileAsync = promisify(execFile);
const backupMagic = Buffer.from("EOPDBAK1", "ascii");
const initializationVectorLength = 12;
const authenticationTagLength = 16;
let maintenanceOperationInProgress = false;

function backupDirectory() {
  return path.resolve(process.cwd(), env.BACKUP_DIRECTORY);
}

async function createTemporaryDumpPath(fileName) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "e-opd-backup-"));
  return {
    directory,
    filePath: path.join(directory, fileName),
  };
}

function encryptionKey() {
  const keyMaterial = env.BACKUP_ENCRYPTION_KEY ?? env.JWT_SECRET;
  return crypto
    .createHash("sha256")
    .update(`e-opd-database-backup:${keyMaterial}`)
    .digest();
}

function connectionOptions() {
  const databaseUrl = new URL(env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol)) {
    throw new AppError("DATABASE_URL must use PostgreSQL.", 500);
  }

  const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  const args = [
    "--host",
    databaseUrl.hostname,
    "--port",
    databaseUrl.port || "5432",
    "--username",
    decodeURIComponent(databaseUrl.username),
    "--dbname",
    databaseName,
  ];
  const processEnvironment = {
    ...process.env,
    PGPASSWORD: decodeURIComponent(databaseUrl.password),
  };
  const sslMode = databaseUrl.searchParams.get("sslmode");
  if (sslMode) {
    processEnvironment.PGSSLMODE = sslMode;
  }
  if (!processEnvironment.PGSSLROOTCERT && processEnvironment.NODE_EXTRA_CA_CERTS) {
    processEnvironment.PGSSLROOTCERT = path.resolve(processEnvironment.NODE_EXTRA_CA_CERTS);
  }

  return { args, processEnvironment };
}

async function runPostgresTool(executable, args, processEnvironment) {
  try {
    return await execFileAsync(executable, args, {
      env: processEnvironment,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    });
  } catch (error) {
    const detail = String(error.stderr || error.message)
      .trim()
      .slice(0, 1000);
    throw new AppError(
      `PostgreSQL backup operation failed${detail ? `: ${detail}` : "."}`,
      500,
    );
  }
}

async function encryptDump(sourcePath, destinationPath) {
  const plainText = await fs.readFile(sourcePath);
  const initializationVector = crypto.randomBytes(initializationVectorLength);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    encryptionKey(),
    initializationVector,
  );
  const cipherText = Buffer.concat([
    cipher.update(plainText),
    cipher.final(),
  ]);
  const authenticationTag = cipher.getAuthTag();
  const encryptedBackup = Buffer.concat([
    backupMagic,
    initializationVector,
    authenticationTag,
    cipherText,
  ]);
  await fs.writeFile(destinationPath, encryptedBackup, { mode: 0o600 });
  return encryptedBackup;
}

async function decryptDump(sourcePath, destinationPath) {
  const encryptedBackup = Buffer.isBuffer(sourcePath) ? sourcePath : await fs.readFile(sourcePath);
  const minimumLength =
    backupMagic.length +
    initializationVectorLength +
    authenticationTagLength +
    1;
  if (
    encryptedBackup.length < minimumLength ||
    !encryptedBackup.subarray(0, backupMagic.length).equals(backupMagic)
  ) {
    throw new AppError("The selected file is not an e-OPD backup.", 400);
  }

  const initializationVectorStart = backupMagic.length;
  const authenticationTagStart =
    initializationVectorStart + initializationVectorLength;
  const cipherTextStart = authenticationTagStart + authenticationTagLength;
  const initializationVector = encryptedBackup.subarray(
    initializationVectorStart,
    authenticationTagStart,
  );
  const authenticationTag = encryptedBackup.subarray(
    authenticationTagStart,
    cipherTextStart,
  );
  const cipherText = encryptedBackup.subarray(cipherTextStart);

  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      initializationVector,
    );
    decipher.setAuthTag(authenticationTag);
    const plainText = Buffer.concat([
      decipher.update(cipherText),
      decipher.final(),
    ]);
    await fs.writeFile(destinationPath, plainText, { mode: 0o600 });
  } catch {
    throw new AppError(
      "The backup could not be decrypted. Check the backup encryption key.",
      400,
    );
  }
}

function serializeBackup(record) {
  return {
    id: record.id,
    fileName: record.fileName,
    fileSize: record.fileSize ? record.fileSize.toString() : null,
    checksum: record.checksum,
    status: record.status,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt.toISOString(),
    completedAt: record.completedAt?.toISOString() ?? null,
    restoredAt: record.restoredAt?.toISOString() ?? null,
  };
}

async function findBackupFile(backupId) {
  const record = await prisma.backupRecord.findUnique({
    where: { id: backupId },
  });
  if (!record || !["COMPLETED", "RESTORED"].includes(record.status)) {
    throw new AppError("Completed backup not found.", 404);
  }

  if (isCloudArtifactPath(record.storagePath)) {
    const body = await retainedArtifactStorage.read("backups", record.storagePath, record);
    return { record, resolvedPath: record.storagePath, body };
  }

  const directory = backupDirectory();
  const resolvedPath = path.resolve(record.storagePath);
  const relativePath = path.relative(directory, resolvedPath);
  if (
    relativePath.startsWith("..") ||
    path.isAbsolute(relativePath) ||
    relativePath === ""
  ) {
    throw new AppError("The backup path is invalid.", 400);
  }

  try {
    await fs.access(resolvedPath);
  } catch {
    throw new AppError("The backup file is no longer available.", 404);
  }

  return { record, resolvedPath };
}

function beginMaintenanceOperation() {
  if (maintenanceOperationInProgress) {
    throw new AppError(
      "Another backup operation is already running.",
      409,
    );
  }
  maintenanceOperationInProgress = true;
}

export async function createBackup(actor) {
  beginMaintenanceOperation();
  let operationLease;

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `e-opd-database-${timestamp}.dump.enc`;
  const directory = backupDirectory();
  const storagePath = path.join(directory, fileName);
  let record;
  let temporaryDumpPath;
  let temporaryDumpDirectory;
  let retainedPath;

  try {
    operationLease = await tryHospitalBackupLock();
    if (!operationLease) throw new AppError("Another backup operation is already running.", 409);
    await fs.mkdir(directory, { recursive: true });
    record = await prisma.backupRecord.create({
      data: {
        fileName,
        storagePath,
        status: "PENDING",
        createdById: actor.actorUserId,
      },
    });
    const temporaryDump = await createTemporaryDumpPath(
      `${record.id}.temporary.dump`,
    );
    temporaryDumpDirectory = temporaryDump.directory;
    temporaryDumpPath = temporaryDump.filePath;

    const pgDump = await resolvePostgresTool(env.PG_DUMP_PATH, "pg_dump");
    const connection = connectionOptions();
    await runPostgresTool(
      pgDump,
      [
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--schema=public",
        "--file",
        temporaryDumpPath,
        ...connection.args,
      ],
      connection.processEnvironment,
    );
    const pgRestore = await resolvePostgresTool(
      env.PG_RESTORE_PATH,
      "pg_restore",
    );
    const archive = await runPostgresTool(
      pgRestore,
      ["--list", temporaryDumpPath],
      connection.processEnvironment,
    );
    // Only advertise backups compatible with the online-only runtime.
    assertOnlineOnlyBackupArchive(archive.stdout);

    const encryptedBackup = await encryptDump(
      temporaryDumpPath,
      storagePath,
    );
    const checksum = crypto
      .createHash("sha256")
      .update(encryptedBackup)
      .digest("hex");
    retainedPath = await retainedArtifactStorage.store("backups", storagePath, record, "application/octet-stream");
    const updated = await prisma.backupRecord.update({
      where: { id: record.id },
      data: {
        status: "COMPLETED",
        storagePath: retainedPath,
        fileSize: BigInt(encryptedBackup.length),
        checksum,
        completedAt: new Date(),
        errorMessage: null,
      },
    });

    await writeAuditTrail({
      ...actor,
      action: "BACKUP_CREATED",
      entityType: "BACKUP",
      entityId: updated.id,
      newValues: {
        fileName,
        checksum,
        encrypted: true,
        format: "postgresql-custom",
      },
    });
    return serializeBackup(updated);
  } catch (error) {
    if (isCloudArtifactPath(retainedPath)) {
      await retainedArtifactStorage.remove("backups", retainedPath, record).catch(() => {});
    }
    if (record) {
      await prisma.backupRecord
        .update({
          where: { id: record.id },
          data: {
            status: "FAILED",
            errorMessage: error.message.slice(0, 500),
          },
        })
        .catch(() => {});
    }
    await fs.unlink(storagePath).catch(() => {});
    throw error;
  } finally {
    if (isCloudArtifactPath(retainedPath)) await fs.unlink(storagePath).catch(() => {});
    maintenanceOperationInProgress = false;
    await operationLease?.release();
    if (temporaryDumpPath) {
      await fs.unlink(temporaryDumpPath).catch(() => {});
    }
    if (temporaryDumpDirectory) {
      await fs.rm(temporaryDumpDirectory, { force: true, recursive: true });
    }
  }
}

export async function listBackups() {
  const records = await prisma.backupRecord.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  return records.map(serializeBackup);
}

async function managedBackupDeletionPath(record) {
  if (isCloudArtifactPath(record.storagePath)) {
    retainedArtifactStorage.validate("backups", record.storagePath, record);
    return record.storagePath;
  }
  const directory = backupDirectory();
  const resolvedPath = path.resolve(record.storagePath);
  const isWithin = (parent, candidate) => {
    const relative = path.relative(parent, candidate);
    return relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };
  if (!isWithin(directory, resolvedPath) || path.basename(resolvedPath) !== record.fileName) {
    throw new AppError("The backup path is invalid.", 400);
  }
  try {
    const canonicalDirectory = await fs.realpath(directory);
    const canonicalParent = await fs.realpath(path.dirname(resolvedPath));
    if (!isWithin(canonicalDirectory, path.join(canonicalParent, path.basename(resolvedPath)))) {
      throw new AppError("The backup path is invalid.", 400);
    }
    const file = await fs.lstat(resolvedPath);
    if (!file.isFile() || file.isSymbolicLink()) throw new AppError("The backup path is invalid.", 400);
  } catch (error) {
    // A failed backup, or a file already removed from disk, can still be
    // removed from the register. Never remove a directory or follow a link.
    if (error.code !== "ENOENT") throw error;
  }
  return resolvedPath;
}

async function deleteBackup(actor, backupId) {
  let removedFile = false;
  try {
    await prisma.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "BackupRecord" WHERE id = ${backupId}::uuid FOR UPDATE`;
      const record = await transaction.backupRecord.findUnique({ where: { id: backupId } });
      if (!record) throw new AppError("This backup is no longer in the list. Refresh and try again.", 404);
      if (!["COMPLETED", "RESTORED", "FAILED"].includes(record.status)) {
        throw new AppError("A backup still being created cannot be deleted.", 409);
      }
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${record.storagePath}))::text`;
      const storagePath = await managedBackupDeletionPath(record);
      const sharedFile = await transaction.backupRecord.count({ where: { id: { not: backupId }, storagePath: record.storagePath } });
      await writeAuditTrail({ ...actor, database: transaction, action: "BACKUP_DELETED", entityType: "BACKUP", entityId: backupId,
        oldValues: { fileName: record.fileName, status: record.status, checksum: record.checksum } });
      await transaction.backupRecord.delete({ where: { id: backupId } });
      if (!sharedFile) {
        try {
          // Persist the audit and delete statement first. Filesystem errors
          // roll back their transaction, and missing files allow safe retries.
          if (isCloudArtifactPath(storagePath)) await retainedArtifactStorage.remove("backups", storagePath, record);
          else await fs.unlink(storagePath);
          removedFile = true;
        } catch (error) {
          if (error.code !== "ENOENT") throw new AppError("The backup file could not be removed. This backup was kept; try again.", 503);
        }
      }
    });
  } catch (error) {
    if (removedFile) throw new AppError("The backup file was removed, but deleting its list entry could not finish. Retry deleting this backup.", 503);
    throw error;
  }
}

export async function deleteBackups(actor, backupIds) {
  beginMaintenanceOperation();
  const deletedIds = [];
  const failures = [];
  try {
    for (const id of new Set(backupIds)) {
      try {
        await deleteBackup(actor, id);
        deletedIds.push(id);
      } catch (error) {
        failures.push({ id, message: error instanceof AppError ? error.message : "This backup could not be deleted. Try again." });
        await writeAuditTrail({ ...actor, action: "BACKUP_DELETE_FAILED", entityType: "BACKUP", entityId: id,
          outcome: "FAILED", newValues: { statusCode: error.statusCode ?? 500 } })
          .catch(() => console.error("Unable to record backup deletion failure.", { backupId: id }));
      }
    }
    return { deletedIds, failures };
  } finally {
    maintenanceOperationInProgress = false;
  }
}

export async function getBackupDownload(backupId) {
  const { record, resolvedPath, body } = await findBackupFile(backupId);
  return {
    fileName: record.fileName,
    storagePath: resolvedPath,
    ...(body ? { body } : {}),
  };
}

export async function restoreBackup(actor, backupId) {
  beginMaintenanceOperation();

  let operationLease;
  let temporaryDumpPath;
  let temporaryDumpDirectory;
  try {
    if (["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.DATABASE_URL).hostname)) {
      throw new AppError("Use a tested complete hospital backup for production recovery. It includes maintenance, files, and a safety copy.", 409);
    }
    operationLease = await tryHospitalBackupLock();
    if (!operationLease) throw new AppError("Another backup operation is already running.", 409);
    const { record, resolvedPath, body } = await findBackupFile(backupId);
    const encryptedBackup = body ?? await fs.readFile(resolvedPath);
    const checksum = crypto
      .createHash("sha256")
      .update(encryptedBackup)
      .digest("hex");
    if (checksum !== record.checksum) {
      throw new AppError(
        "The backup checksum does not match. Restore was cancelled.",
        400,
      );
    }

    const temporaryDump = await createTemporaryDumpPath(
      `${record.id}.restore.dump`,
    );
    temporaryDumpDirectory = temporaryDump.directory;
    temporaryDumpPath = temporaryDump.filePath;
    await decryptDump(encryptedBackup, temporaryDumpPath);

    const pgRestore = await resolvePostgresTool(
      env.PG_RESTORE_PATH,
      "pg_restore",
    );
    const connection = connectionOptions();
    const archive = await runPostgresTool(
      pgRestore,
      ["--list", temporaryDumpPath],
      connection.processEnvironment,
    );
    // Reject old operational guards before --clean can replace live tables.
    assertOnlineOnlyBackupArchive(archive.stdout);
    await runPostgresTool(
      pgRestore,
      [
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
        "--exit-on-error",
        "--single-transaction",
        ...connection.args,
        temporaryDumpPath,
      ],
      connection.processEnvironment,
    );

    const restoredAt = new Date();
    const actorStillExists = await prisma.user.findUnique({
      where: { id: actor.actorUserId },
      select: { id: true },
    });
    const restoredById = actorStillExists?.id ?? record.createdById;
    const restoredRecord = await prisma.backupRecord.upsert({
      where: { id: record.id },
      update: {
        fileName: record.fileName,
        storagePath: record.storagePath,
        fileSize: record.fileSize,
        checksum: record.checksum,
        status: "RESTORED",
        errorMessage: null,
        completedAt: record.completedAt,
        restoredById,
        restoredAt,
      },
      create: {
        id: record.id,
        fileName: record.fileName,
        storagePath: record.storagePath,
        fileSize: record.fileSize,
        checksum: record.checksum,
        status: "RESTORED",
        createdById: record.createdById,
        completedAt: record.completedAt,
        restoredById,
        restoredAt,
      },
    });

    await writeAuditTrail({
      actorUserId: restoredById,
      action: "BACKUP_RESTORED",
      entityType: "BACKUP",
      entityId: restoredRecord.id,
      newValues: {
        fileName: restoredRecord.fileName,
        checksum: restoredRecord.checksum,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return serializeBackup(restoredRecord);
  } finally {
    maintenanceOperationInProgress = false;
    await operationLease?.release();
    if (temporaryDumpPath) {
      await fs.unlink(temporaryDumpPath).catch(() => {});
    }
    if (temporaryDumpDirectory) {
      await fs.rm(temporaryDumpDirectory, { force: true, recursive: true });
    }
  }
}
