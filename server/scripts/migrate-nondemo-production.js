import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { insertionOrder, recordKey, selectNonDemoRecords } from "./lib/selectNonDemoRecords.js";
import { importNonDemoRecords } from "./lib/importNonDemoRecords.js";
import { PRODUCTION_PROJECT_REF } from "./lib/productionEmptyPreflight.js";

const quote = (value) => `"${value.replaceAll('"', '""')}"`;
const bucketName = "e-opd-medical-requests";
const apply = process.argv.slice(2).includes("--apply");
if (process.argv.slice(2).some((argument) => argument !== "--apply")) throw new Error("Unknown migration option.");
const sourcePath = process.env.EOPD_SOURCE_ENV;
if (!sourcePath) throw new Error("Set EOPD_SOURCE_ENV to the private source environment file.");

const sourceEnv = dotenv.parse(await fs.readFile(sourcePath));
const url = new URL(sourceEnv.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
  throw new Error("The source must be the local clinic database.");
}
if (process.env.EOPD_SOURCE_DATABASE_NAME) {
  if (!/^e_opd_migration_snapshot_\d{8}$/.test(process.env.EOPD_SOURCE_DATABASE_NAME)) {
    throw new Error("The source snapshot database name is invalid.");
  }
  url.pathname = `/${process.env.EOPD_SOURCE_DATABASE_NAME}`;
  sourceEnv.DATABASE_URL = url.toString();
}

const database = new pg.Client({
  connectionString: sourceEnv.DATABASE_URL,
  connectionTimeoutMillis: 10000,
  application_name: "e-opd-nondemo-migration-source",
});

async function schemaShape(client) {
  const columns = (await client.query(`
    SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `)).rows;
  const constraints = (await client.query(`
    SELECT relation.relname AS table_name, con.conname, con.contype,
      CASE WHEN con.contype = 'c' THEN NULL ELSE pg_get_constraintdef(con.oid) END AS definition
    FROM pg_constraint con
    JOIN pg_class relation ON relation.oid = con.conrelid
    WHERE con.connamespace = 'public'::regnamespace
    ORDER BY relation.relname, con.conname
  `)).rows;
  return JSON.stringify({ columns, constraints });
}

async function targetConnection() {
  const targetPath = process.env.EOPD_TARGET_ENV;
  if (!targetPath) throw new Error("Set EOPD_TARGET_ENV to the private production environment file.");
  const targetEnv = dotenv.parse(await fs.readFile(targetPath));
  const targetUrl = new URL(targetEnv.DATABASE_URL);
  if (decodeURIComponent(targetUrl.username) !== `postgres.${PRODUCTION_PROJECT_REF}` ||
      !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(targetUrl.hostname) ||
      targetUrl.pathname !== "/postgres" || !targetUrl.password) {
    throw new Error("The destination is not the pinned production database.");
  }
  return new pg.Client({
    connectionString: targetEnv.DATABASE_URL,
    connectionTimeoutMillis: 10000,
    application_name: "e-opd-nondemo-migration-target",
  });
}

async function verifyEmptyTarget(source, target, selected, expectedObjects = [], lockTables = false) {
  if (await schemaShape(source) !== await schemaShape(target)) {
    throw new Error("Source and destination schemas differ.");
  }
  const operational = (await target.query(`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
      AND tablename NOT IN ('_prisma_migrations', 'Role', 'Permission', 'RolePermission', 'AuditLog')
    ORDER BY tablename
  `)).rows.map((row) => row.tablename);
  if (lockTables) {
    for (const table of operational) {
      await target.query(`LOCK TABLE public.${quote(table)} IN SHARE ROW EXCLUSIVE MODE`);
    }
    await target.query('LOCK TABLE public."AuditLog" IN SHARE ROW EXCLUSIVE MODE');
  }
  for (const table of operational) {
    const count = Number((await target.query(`SELECT count(*)::int AS n FROM public.${quote(table)}`)).rows[0].n);
    if (count !== 0) throw new Error(`Destination already contains ${table} records.`);
  }
  const existingAudits = Number((await target.query('SELECT count(*)::int AS n FROM "AuditLog"')).rows[0].n);
  const selectedAudits = (selected.get("AuditLog") ?? []).map((row) => row.id);
  if (selectedAudits.length) {
    const collision = await target.query('SELECT count(*)::int AS n FROM "AuditLog" WHERE id = ANY($1::uuid[])', [selectedAudits]);
    if (Number(collision.rows[0].n) !== 0) throw new Error("Destination audit IDs overlap the source.");
  }
  const bucket = await target.query(`
    SELECT b.id, b.public, o.name
    FROM storage.buckets b LEFT JOIN storage.objects o ON o.bucket_id = b.id
    WHERE b.id = $1 ORDER BY o.name
  `, [bucketName]);
  const objects = bucket.rows.map((row) => row.name).filter(Boolean);
  if (!bucket.rows.length || bucket.rows.some((row) => row.public) ||
      objects.length !== expectedObjects.length ||
      objects.some((name, index) => name !== [...expectedObjects].sort()[index])) {
    throw new Error("Production private document storage differs from the expected migration state.");
  }
  return { status: "passed", operationalTablesEmpty: operational.length,
    existingAuditRowsPreserved: existingAudits, privateStorageObjects: objects.length };
}

async function targetPreflight(source, selected) {
  const target = await targetConnection();
  try {
    await target.connect();
    await target.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await verifyEmptyTarget(source, target, selected);
  } finally {
    await target.query("ROLLBACK").catch(() => {});
    await target.end().catch(() => {});
  }
}

async function documentPreflight(selected) {
  const sourceRoot = path.resolve(path.dirname(sourcePath), "storage");
  const root = process.env.EOPD_SOURCE_STORAGE_ROOT
    ? path.resolve(process.env.EOPD_SOURCE_STORAGE_ROOT) : sourceRoot;
  const sources = [
    ["MedicalRequest", "medical-requests"],
    ["PriorityRequest", "priority-ids"],
  ];
  let count = 0;
  let bytes = 0;
  const items = [];
  for (const [table, subdirectory] of sources) {
    const directory = path.join(root, subdirectory);
    const realDirectory = await fs.realpath(directory);
    for (const row of selected.get(table) ?? []) {
      if (!row.documentStoragePath) continue;
      if (path.dirname(path.resolve(row.documentStoragePath)) !== path.join(sourceRoot, subdirectory)) {
        throw new Error(`A ${table} database path is outside the clinic storage directory.`);
      }
      const actual = await fs.realpath(path.join(directory, path.basename(row.documentStoragePath)));
      if (path.dirname(actual).toLowerCase() !== realDirectory.toLowerCase()) {
        throw new Error(`A ${table} document is outside the clinic storage directory.`);
      }
      const stat = await fs.stat(actual);
      if (!stat.isFile() || !stat.size) throw new Error(`A ${table} document is empty.`);
      if (row.documentFileSize != null && Number(row.documentFileSize) !== stat.size) {
        throw new Error(`A ${table} document differs from its recorded size.`);
      }
      const mime = row.documentMimeType;
      const extension = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" }[mime];
      if (!extension) throw new Error(`A ${table} document has an unsupported type.`);
      const body = await fs.readFile(actual);
      const hash = crypto.createHash("sha256").update(body).digest("hex");
      const objectPath = table === "MedicalRequest"
        ? `medical-requests/${row.id}/${hash}${extension}`
        : `priority-ids/${row.id}${extension}`;
      items.push({ table, id: row.id, actual, mime, hash, objectPath });
      count += 1;
      bytes += stat.size;
    }
  }
  const digest = crypto.createHash("sha256").update(JSON.stringify(items
    .map(({ table, id, hash }) => ({ table, id, hash }))
    .sort((a, b) => `${a.table}:${a.id}`.localeCompare(`${b.table}:${b.id}`)))).digest("hex");
  return { files: count, bytes, allReadable: true, digest, items };
}

async function applyMigration(source, selected, order, foreignKeys, documents, sourceDigest) {
  if (!process.env.EOPD_SOURCE_DATABASE_NAME || !process.env.EOPD_SOURCE_STORAGE_ROOT ||
      !process.env.EOPD_EXPECTED_SOURCE_DIGEST || !process.env.EOPD_EXPECTED_DOCUMENT_DIGEST ||
      sourceDigest !== process.env.EOPD_EXPECTED_SOURCE_DIGEST ||
      documents.digest !== process.env.EOPD_EXPECTED_DOCUMENT_DIGEST) {
    throw new Error("Apply requires the verified frozen source database, document snapshot, and matching preview digests.");
  }
  const supabaseUrl = process.env.EOPD_SUPABASE_URL;
  const serviceKey = process.env.EOPD_SUPABASE_SERVICE_ROLE_KEY;
  if (supabaseUrl !== `https://${PRODUCTION_PROJECT_REF}.supabase.co` || !serviceKey) {
    throw new Error("The production Supabase Storage service credentials are unavailable.");
  }
  if (!/^sb_secret_[A-Za-z0-9_-]+$/.test(serviceKey) &&
      !/^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(serviceKey)) {
    throw new Error("The Supabase Storage server key is malformed. Check the API Keys setting; a database URL is not an API key.");
  }
  const storage = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from(bucketName);
  const accessCheck = await storage.list("", { limit: 1 });
  if (accessCheck.error) {
    throw new Error(`The Supabase Storage server key could not read the private bucket: ${accessCheck.error.status ?? "unknown"}`);
  }
  const uploaded = [];
  let committed = false;
  try {
    for (const item of documents.items) {
      const body = await fs.readFile(item.actual);
      if (crypto.createHash("sha256").update(body).digest("hex") !== item.hash) {
        throw new Error("A source document changed after preflight.");
      }
      const result = await storage.upload(item.objectPath, body, { contentType: item.mime, upsert: false });
      if (result.error) throw new Error(`A production document upload failed: ${result.error.status ?? "unknown"}
        ${result.error.code ?? "unknown"} ${String(result.error.message ?? "").slice(0, 200)}`);
      uploaded.push(item.objectPath);
      const downloaded = await storage.download(item.objectPath);
      if (downloaded.error || !downloaded.data ||
          crypto.createHash("sha256").update(Buffer.from(await downloaded.data.arrayBuffer())).digest("hex") !== item.hash) {
        throw new Error("A production document did not verify after upload.");
      }
    }
    const target = await targetConnection();
    try {
      await target.connect();
      await target.query("BEGIN");
      const preflight = await verifyEmptyTarget(source, target, selected,
        documents.items.map((item) => item.objectPath), true);
      const sourceRoles = (await source.query('SELECT id, code::text AS code FROM "Role"')).rows;
      const targetRoles = (await target.query('SELECT id, code::text AS code FROM "Role"')).rows;
      const jsonTypes = (await source.query(`SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema='public' AND data_type IN ('json','jsonb')`)).rows;
      const jsonColumns = new Map();
      for (const row of jsonTypes) {
        if (!jsonColumns.has(row.table_name)) jsonColumns.set(row.table_name, new Set());
        jsonColumns.get(row.table_name).add(row.column_name);
      }
      const context = {
        sourceRoleCodes: new Map(sourceRoles.map((row) => [row.id, row.code])),
        roleIds: new Map(targetRoles.map((row) => [row.code, row.id])),
        documentPaths: new Map(documents.items.map((item) =>
          [`${item.table}:${item.id}`, `supabase://${bucketName}/${item.objectPath}`])),
        jsonColumns,
      };
      const imported = await importNonDemoRecords(target, selected, order, foreignKeys, context);
      for (const [table, rows] of selected) {
        const expected = rows.length + (table === "AuditLog" ? preflight.existingAuditRowsPreserved : 0);
        const actual = Number((await target.query(`SELECT count(*)::int AS n FROM public.${quote(table)}`)).rows[0].n);
        if (actual !== expected) throw new Error(`Post-import row count mismatch for ${table}.`);
      }
      const identities = (await target.query(`
        SELECT count(*)::int AS n FROM "User"
        WHERE "firebaseUid" IS NOT NULL OR "passwordHash" IS NOT NULL
          OR "emailVerifiedAt" IS NOT NULL OR "lastLoginAt" IS NOT NULL
      `)).rows[0].n;
      if (identities !== 0) throw new Error("Development identity state remains on an imported user.");
      await target.query("COMMIT");
      committed = true;
      return { imported, documentsVerified: documents.items.length,
        existingAuditRowsPreserved: preflight.existingAuditRowsPreserved };
    } catch (error) {
      if (!committed) await target.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      await target.end().catch(() => {});
    }
  } finally {
    if (!committed && uploaded.length) {
      const { error } = await storage.remove(uploaded);
      if (error) console.error("Migration failed and uploaded storage objects need manual cleanup.");
    }
  }
}

try {
  await database.connect();
  await database.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const tables = (await database.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'Role', 'Permission', 'RolePermission') ORDER BY tablename",
  )).rows.map((row) => row.tablename);
  const foreignKeys = (await database.query(`
    SELECT child.relname AS "childTable", parent.relname AS "parentTable",
      to_json(ARRAY(SELECT a.attname::text FROM unnest(fk.conkey) WITH ORDINALITY AS item(num, pos)
        JOIN pg_attribute a ON a.attrelid = fk.conrelid AND a.attnum = item.num
        ORDER BY item.pos)) AS "childColumns",
      to_json(ARRAY(SELECT a.attname::text FROM unnest(fk.confkey) WITH ORDINALITY AS item(num, pos)
        JOIN pg_attribute a ON a.attrelid = fk.confrelid AND a.attnum = item.num
        ORDER BY item.pos)) AS "parentColumns"
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_class parent ON parent.oid = fk.confrelid
    WHERE fk.contype = 'f' AND fk.connamespace = 'public'::regnamespace
  `)).rows;
  const rowsByTable = new Map();
  for (const table of tables) {
    rowsByTable.set(table, (await database.query(`SELECT * FROM public.${quote(table)}`)).rows);
  }
  const selected = selectNonDemoRecords(rowsByTable, foreignKeys);
  const order = insertionOrder(selected, foreignKeys);
  const documents = await documentPreflight(selected);
  const target = await targetPreflight(database, selected);
  const selectedUsers = selected.get("User") ?? [];
  const sourceUsers = rowsByTable.get("User") ?? [];
  const nonDemoUsers = sourceUsers.filter((row) => !row.isDemo);
  const historicalDemoActors = selectedUsers.filter((row) => row.isDemo);
  const pendingOffline = (selected.get("OfflineActionReceipt") ?? []).filter(
    (row) => !["APPLIED", "RESOLVED"].includes(row.state),
  );
  const selfReferences = foreignKeys.filter((fk) => fk.childTable === fk.parentTable)
    .map((fk) => ({ table: fk.childTable,
      rows: (selected.get(fk.childTable) ?? []).filter((row) =>
        fk.childColumns.every((column) => row[column] != null)).length }))
    .filter((entry) => entry.rows > 0);
  const counts = Object.fromEntries([...selected].map(([table, rows]) => [table, rows.length]));
  const sourceDigest = crypto.createHash("sha256")
    .update(JSON.stringify([...selected].sort(([a], [b]) => a.localeCompare(b))
      .map(([table, rows]) => [table, rows.toSorted((a, b) =>
        recordKey(table, a).localeCompare(recordKey(table, b)))])))
    .digest("hex");
  const result = apply ? await applyMigration(database, selected, order, foreignKeys, documents, sourceDigest) : null;
  console.log(JSON.stringify({
    mode: apply ? "applied" : "read-only-preview",
    sourceUsers: sourceUsers.length,
    nonDemoUsers: nonDemoUsers.length,
    historicalDemoActors: historicalDemoActors.length,
    pendingOfflineActions: pendingOffline.length,
    selfReferences,
    sourceDigest,
    documents: { files: documents.files, bytes: documents.bytes,
      allReadable: documents.allReadable, digest: documents.digest },
    target,
    result,
    insertionOrder: order,
    counts,
  }, null, 2));
} finally {
  await database.query("ROLLBACK").catch(() => {});
  await database.end().catch(() => {});
}
