import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { decryptToStream, encryptToFile } from "./offsiteBackupCrypto.js";
import { resolvePostgresTool } from "./postgresBackupTools.js";

const format = "e-opd-hospital-backup";
const version = 1;
const catalogName = "catalog.json";
const manifestName = "manifest.enc";
const databaseName = "database.enc";
const storageRoot = fileURLToPath(new URL("../../storage/", import.meta.url));
const snapshotIdPattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9-]{36}$/;
const sha256Pattern = /^[a-f0-9]{64}$/;
const documentInventorySql = [
  'SELECT "documentStoragePath" AS path, "documentFileSize" AS size, \'medicalRequest\' AS kind FROM public."MedicalRequest"',
  'UNION SELECT "documentStoragePath", NULL, \'certificate\' FROM public."MedicalCertificate"',
  'UNION SELECT "documentStoragePath", NULL, \'certificateVersion\' FROM public."MedicalCertificateVersion"',
  'UNION SELECT "documentStoragePath", "documentFileSize", \'priorityId\' FROM public."PriorityRequest"',
].join("\n");

export function newHospitalBackupId(createdAt = new Date()) {
  return createdAt.toISOString().replace(/[:.]/g, "-") + "-" + randomUUID();
}

export function isHospitalBackupId(value) {
  return typeof value === "string" && snapshotIdPattern.test(value);
}

function isBelow(directory, file) {
  const relative = path.relative(directory, file);
  return relative !== "" && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

function validIntegrity(entry) {
  return entry && Number.isSafeInteger(entry.encryptedSize) && entry.encryptedSize >= 36 &&
    sha256Pattern.test(entry.encryptedSha256 ?? "");
}

function assertCatalog(catalog) {
  if (catalog?.format !== format || catalog.version !== version ||
      !isHospitalBackupId(catalog.snapshotId) || catalog.manifest?.name !== manifestName ||
      !validIntegrity(catalog.manifest)) {
    throw new Error("The backup catalog is invalid.");
  }
}

async function verifyComponent(directory, entry, key, write = (_chunk, _encoding, done) => done()) {
  if (!validIntegrity(entry) || !/^[a-z][a-z0-9-]*\.enc$/.test(entry.name ?? "")) {
    throw new Error("The backup component metadata is invalid.");
  }
  const file = path.join(directory, entry.name);
  if (!(await fs.lstat(file)).isFile()) throw new Error("A backup component is not a regular file.");
  await decryptToStream(file, () => new Writable({ write }), key, entry);
}

async function readPackageManifest(directory, catalog, key) {
  assertCatalog(catalog);
  const chunks = [];
  await verifyComponent(directory, catalog.manifest, key, (chunk, _encoding, done) => {
    chunks.push(chunk);
    done();
  });
  const manifest = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (manifest?.format !== format || manifest.version !== version ||
      manifest.snapshotId !== catalog.snapshotId || manifest.createdAt !== catalog.createdAt ||
      !manifest.applicationVersion || !Array.isArray(manifest.schema?.migrations) || !manifest.schema.migrations.length ||
      manifest.database?.name !== databaseName || !Array.isArray(manifest.documents) ||
      !Array.isArray(manifest.doctorPictures)) {
    throw new Error("The backup manifest is invalid.");
  }
  const components = [manifest.database, ...manifest.documents, ...manifest.doctorPictures];
  const componentNames = new Set([manifestName]);
  for (const component of components) {
    if (!component || !Number.isSafeInteger(component.plaintextSize) || component.plaintextSize < 0 ||
        !sha256Pattern.test(component.plaintextSha256 ?? "") || componentNames.has(component.name)) {
      throw new Error("The backup manifest contains invalid or duplicate file metadata.");
    }
    componentNames.add(component.name);
    if (!validIntegrity(component) || !/^[a-z][a-z0-9-]*\.enc$/.test(component.name ?? "")) {
      throw new Error("The backup manifest contains invalid file metadata.");
    }
  }
  return manifest;
}

async function verifyPackage(directory, catalog, key) {
  const manifest = await readPackageManifest(directory, catalog, key);
  for (const component of [manifest.database, ...manifest.documents, ...manifest.doctorPictures]) {
    await verifyComponent(directory, component, key);
  }
  return manifest;
}

export async function verifyHospitalBackup(directory, key) {
  const catalog = JSON.parse(await fs.readFile(path.join(directory, catalogName), "utf8"));
  return verifyPackage(directory, catalog, key);
}

export async function readHospitalBackupManifest(directory, key) {
  const catalog = JSON.parse(await fs.readFile(path.join(directory, catalogName), "utf8"));
  return readPackageManifest(directory, catalog, key);
}

export async function verifiedHospitalBackupFiles(directory, key) {
  const catalogPath = path.join(directory, catalogName);
  if (!(await fs.lstat(catalogPath)).isFile()) throw new Error("The recovery catalog is not a regular file.");
  const bytes = await fs.readFile(catalogPath);
  const catalog = JSON.parse(bytes.toString("utf8"));
  const manifest = await verifyPackage(directory, catalog, key);
  const files = [
    manifest.database,
    ...manifest.documents,
    ...manifest.doctorPictures,
    catalog.manifest,
    { name: catalogName, encryptedSize: bytes.length, encryptedSha256: createHash("sha256").update(bytes).digest("hex") },
  ].map(({ name, encryptedSize, encryptedSha256 }) => ({ name, size: encryptedSize, sha256: encryptedSha256 }));
  return { catalog, files };
}

export async function listHospitalBackups(directory) {
  const snapshots = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isHospitalBackupId(entry.name)) continue;
    const catalog = JSON.parse(await fs.readFile(path.join(directory, entry.name, catalogName), "utf8"));
    assertCatalog(catalog);
    if (catalog.snapshotId !== entry.name) {
      throw new Error("The backup catalog does not match its snapshot directory.");
    }
    snapshots.push(catalog);
  }
  return snapshots.sort((a, b) => b.snapshotId.localeCompare(a.snapshotId));
}

function encryptBytes(bytes, directory, name, key) {
  return encryptToFile(Readable.from([bytes]), path.join(directory, name), key);
}

export async function hospitalDocumentReferences(client) {
  const result = await client.query("SELECT * FROM (" + documentInventorySql + ") AS documents WHERE path IS NOT NULL ORDER BY path, kind");
  return result.rows;
}

async function dumpDatabase(url, executable, snapshot, directory, key) {
  const dump = spawn(executable, [
    "--format=custom", "--no-owner", "--no-privileges", "--schema=public", "--no-password",
    "--snapshot", snapshot, "--host", url.hostname.replace(/^\[|\]$/g, ""), "--port", url.port || "5432",
    "--username", decodeURIComponent(url.username), "--dbname", decodeURIComponent(url.pathname.slice(1)),
  ], {
    env: {
      ...process.env,
      PGPASSWORD: decodeURIComponent(url.password),
      PGSSLMODE: url.searchParams.get("sslmode") || "prefer",
    },
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    timeout: 10 * 60 * 1000,
  });
  const finished = once(dump, "close").then(([code]) => {
    if (code !== 0) throw new Error("pg_dump did not complete.");
  });
  const copy = encryptToFile(dump.stdout, path.join(directory, databaseName), key).catch(error => {
    dump.kill();
    throw error;
  });
  const [stored, exited] = await Promise.allSettled([copy, finished]);
  if (exited.status === "rejected") {
    throw new Error("PostgreSQL dump failed. Check the local connection and pg_dump configuration.", { cause: exited.reason });
  }
  if (stored.status === "rejected") throw stored.reason;
  if (!stored.value.plaintextSize) throw new Error("PostgreSQL produced an empty dump.");
  return { name: databaseName, archiveFormat: "pg-custom", ...stored.value };
}

async function captureDatabase(env, doctorPictureInventory, directory, key) {
  const url = new URL(env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname.length <= 1) {
    throw new Error("The hospital snapshot requires the configured local PostgreSQL database.");
  }
  const executable = await resolvePostgresTool(env.PG_DUMP_PATH, "pg_dump");
  const client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = await client.query("SELECT pg_export_snapshot() AS id");
    const migrations = await client.query([
      'SELECT migration_name AS name, checksum FROM public."_prisma_migrations"',
      "WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY started_at, migration_name",
    ].join(" "));
    if (!migrations.rows.length) throw new Error("The local database has no recorded Prisma migrations.");
    const documents = await hospitalDocumentReferences(client);
    const pictures = await doctorPictureInventory(client);
    const database = await dumpDatabase(url, executable, snapshot.rows[0].id, directory, key);
    await client.query("COMMIT");
    return { database, migrations: migrations.rows, documents, pictures };
  } finally {
    await client.end();
  }
}

export async function createHospitalDatabaseSafety(databaseUrl, directory, key) {
  const url = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Database safety copies require local PostgreSQL.");
  }
  const executable = await resolvePostgresTool(process.env.PG_DUMP_PATH, "pg_dump");
  const client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = await client.query("SELECT pg_export_snapshot() AS id");
    const metadata = await dumpDatabase(url, executable, snapshot.rows[0].id, directory, key);
    await client.query("COMMIT");
    return metadata;
  } finally {
    await client.end();
  }
}

function groupDocuments(references) {
  const documents = new Map();
  for (const reference of references) {
    if (!reference.path) throw new Error("A required document has an empty storage path.");
    let document = documents.get(reference.path);
    if (!document) {
      document = { storagePath: reference.path, kinds: [], sizes: [] };
      documents.set(reference.path, document);
    }
    if (!document.kinds.includes(reference.kind)) document.kinds.push(reference.kind);
    if (reference.size != null) document.sizes.push(Number(reference.size));
  }
  return Array.from(documents.values());
}

async function captureDocuments(references, readers, directory, key) {
  const files = [];
  for (const document of groupDocuments(references)) {
    const { storagePath, kinds, sizes } = document;
    const priority = kinds.includes("priorityId");
    let relativePath;
    let bytes;
    try {
      if (!storagePath.startsWith("supabase://")) {
        const expectedRoot = path.join(storageRoot, priority ? "priority-ids" : "medical-requests");
        const actualPath = await fs.realpath(storagePath);
        if (!isBelow(expectedRoot, path.resolve(storagePath)) ||
            !isBelow(await fs.realpath(expectedRoot), actualPath) || !(await fs.stat(actualPath)).isFile()) {
          throw new Error("Document path is outside managed storage.");
        }
        relativePath = path.relative(storageRoot, storagePath).split(path.sep).join("/");
      }
      bytes = priority
        ? await readers.readPriorityDocument(storagePath)
        : (await readers.getMedicalRequestDocument(storagePath)).body;
    } catch (cause) {
      throw new Error("A required " + kinds.join("/") + " file could not be read.", { cause });
    }
    if (sizes.some(size => size !== bytes.length)) throw new Error("A required document size differs from the database.");
    const name = "document-" + files.length + ".enc";
    const metadata = await encryptBytes(bytes, directory, name, key);
    files.push({ name, storagePath, relativePath, kinds, ...metadata });
  }
  return files;
}

async function captureDoctorPictures(references, readPicture, directory, key) {
  const files = [];
  for (const picture of references) {
    const bytes = await readPicture(picture);
    const name = "doctor-picture-" + files.length + ".enc";
    const metadata = await encryptBytes(bytes, directory, name, key);
    const { doctorId, bucket, objectKey, contentType } = picture;
    files.push({ name, doctorId, bucket, objectKey, contentType, ...metadata });
  }
  return files;
}

async function discardStagedSnapshot(directory) {
  for (const file of await fs.readdir(directory)) {
    await fs.unlink(path.join(directory, file));
  }
  await fs.rmdir(directory);
}

export async function createHospitalBackup(destination, key, { snapshotId = newHospitalBackupId() } = {}) {
  if (typeof key !== "string" || key.length < 32) throw new Error("A dedicated backup encryption key is required.");
  if (!isHospitalBackupId(snapshotId)) throw new Error("The hospital snapshot identifier is invalid.");
  // Verification and catalog access can run without the live application environment.
  const [{ env }, medical, priority, pictures] = await Promise.all([
    import("../config/env.js"),
    import("./documentStorageService.js"),
    import("./priorityDocumentStorageService.js"),
    import("./doctorPictureBackup.js"),
  ]);

  await fs.mkdir(destination, { recursive: true, mode: 0o700 });
  const root = await fs.realpath(destination);
  const staging = path.join(root, ".partial-" + snapshotId);
  await fs.mkdir(staging, { mode: 0o700 });
  const createdAt = new Date().toISOString();
  try {
    const captured = await captureDatabase(env, pictures.doctorPictureInventory, staging, key);
    const documents = await captureDocuments(captured.documents, {
      getMedicalRequestDocument: medical.getMedicalRequestDocument,
      readPriorityDocument: priority.readPriorityDocument,
    }, staging, key);
    const doctorPictures = await captureDoctorPictures(captured.pictures, pictures.doctorPictureBackupBytes, staging, key);
    const appPackage = JSON.parse(await fs.readFile(new URL("../../package.json", import.meta.url), "utf8"));
    const manifest = {
      format, version, snapshotId, createdAt, applicationVersion: appPackage.version,
      schema: { name: "public", migrations: captured.migrations },
      database: captured.database, documents, doctorPictures,
    };
    const metadata = await encryptBytes(Buffer.from(JSON.stringify(manifest)), staging, manifestName, key);
    const catalog = {
      format, version, snapshotId, createdAt,
      manifest: { name: manifestName, encryptedSize: metadata.encryptedSize, encryptedSha256: metadata.encryptedSha256 },
    };
    await verifyPackage(staging, catalog, key);
    catalog.verifiedAt = new Date().toISOString();
    await fs.writeFile(path.join(staging, catalogName), JSON.stringify(catalog, null, 2) + "\n", {
      flag: "wx", mode: 0o600, flush: true,
    });
    await fs.rename(staging, path.join(root, snapshotId));
    return { ...catalog, documentCount: documents.length, doctorPictureCount: doctorPictures.length };
  } catch (error) {
    try {
      await discardStagedSnapshot(staging);
    } catch (cause) {
      throw new Error("Backup failed and an incomplete encrypted snapshot could not be removed.", { cause });
    }
    throw error;
  }
}
