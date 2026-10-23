import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import pg from "pg";
import { insertionOrder, recordKey, selectNonDemoRecords } from "./lib/selectNonDemoRecords.js";
import { importNonDemoRecords } from "./lib/importNonDemoRecords.js";

const sourcePath = process.env.EOPD_SOURCE_ENV;
const sourceName = process.env.EOPD_SOURCE_DATABASE_NAME;
const rehearsalName = "e_opd_migration_rehearsal_20261021";
if (!sourcePath || sourceName !== "e_opd_migration_snapshot_20261021") {
  throw new Error("Rehearsal requires the frozen local source snapshot.");
}
const sourceEnv = dotenv.parse(await fs.readFile(sourcePath));
const sourceUrl = new URL(sourceEnv.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(sourceUrl.hostname)) throw new Error("Local source required.");
const connect = (name) => {
  const url = new URL(sourceUrl);
  url.pathname = `/${name}`;
  return new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10000 });
};
const quote = (name) => `"${name.replaceAll('"', '""')}"`;
const admin = connect("postgres");
const source = connect(sourceName);
let target;
try {
  await admin.connect();
  const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [rehearsalName]);
  if (existing.rowCount) await admin.query(`DROP DATABASE ${quote(rehearsalName)} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${quote(rehearsalName)} TEMPLATE ${quote(sourceName)}`);
  target = connect(rehearsalName);
  await source.connect();
  await target.connect();
  await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const tables = (await source.query(`SELECT tablename FROM pg_tables WHERE schemaname='public'
    AND tablename NOT IN ('_prisma_migrations','Role','Permission','RolePermission') ORDER BY tablename`))
    .rows.map((row) => row.tablename);
  const foreignKeys = (await source.query(`
    SELECT child.relname AS "childTable", parent.relname AS "parentTable",
      to_json(ARRAY(SELECT a.attname::text FROM unnest(fk.conkey) WITH ORDINALITY AS item(num, pos)
        JOIN pg_attribute a ON a.attrelid=fk.conrelid AND a.attnum=item.num ORDER BY item.pos)) AS "childColumns",
      to_json(ARRAY(SELECT a.attname::text FROM unnest(fk.confkey) WITH ORDINALITY AS item(num, pos)
        JOIN pg_attribute a ON a.attrelid=fk.confrelid AND a.attnum=item.num ORDER BY item.pos)) AS "parentColumns"
    FROM pg_constraint fk JOIN pg_class child ON child.oid=fk.conrelid
    JOIN pg_class parent ON parent.oid=fk.confrelid
    WHERE fk.contype='f' AND fk.connamespace='public'::regnamespace
  `)).rows;
  const rowsByTable = new Map();
  for (const table of tables) rowsByTable.set(table,
    (await source.query(`SELECT * FROM public.${quote(table)}`)).rows);
  const selected = selectNonDemoRecords(rowsByTable, foreignKeys);
  const order = insertionOrder(selected, foreignKeys);
  const sourceRoles = (await source.query('SELECT id, code::text AS code FROM "Role"')).rows;
  const targetRoles = (await target.query('SELECT id, code::text AS code FROM "Role"')).rows;
  const jsonTypes = (await source.query(`SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema='public' AND data_type IN ('json','jsonb')`)).rows;
  const jsonColumns = new Map();
  for (const row of jsonTypes) {
    if (!jsonColumns.has(row.table_name)) jsonColumns.set(row.table_name, new Set());
    jsonColumns.get(row.table_name).add(row.column_name);
  }
  const documentPaths = new Map();
  const originalStorage = path.resolve(path.dirname(sourcePath), "storage");
  const snapshotStorage = process.env.EOPD_SOURCE_STORAGE_ROOT;
  if (!snapshotStorage) throw new Error("Rehearsal requires the frozen document snapshot.");
  for (const [table, folder] of [["MedicalRequest", "medical-requests"], ["PriorityRequest", "priority-ids"]]) {
    for (const row of selected.get(table) ?? []) {
      if (!row.documentStoragePath) continue;
      if (path.dirname(path.resolve(row.documentStoragePath)) !== path.join(originalStorage, folder)) {
        throw new Error("An original document path differs from the source storage root.");
      }
      const body = await fs.readFile(path.join(snapshotStorage, folder, path.basename(row.documentStoragePath)));
      const mimeExtension = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" }[row.documentMimeType];
      if (!mimeExtension || body.length !== Number(row.documentFileSize)) throw new Error("Document metadata mismatch.");
      const objectPath = table === "MedicalRequest"
        ? `medical-requests/${row.id}/${crypto.createHash("sha256").update(body).digest("hex")}${mimeExtension}`
        : `priority-ids/${row.id}${mimeExtension}`;
      documentPaths.set(`${table}:${row.id}`, `supabase://e-opd-medical-requests/${objectPath}`);
    }
  }
  await target.query("BEGIN");
  try {
    await target.query(`TRUNCATE TABLE ${tables.map((table) => `public.${quote(table)}`).join(",")} CASCADE`);
    const imported = await importNonDemoRecords(target, selected, order, foreignKeys, {
      roleIds: new Map(targetRoles.map((row) => [row.code, row.id])),
      sourceRoleCodes: new Map(sourceRoles.map((row) => [row.id, row.code])),
      documentPaths,
      jsonColumns,
    });
    for (const [table, rows] of selected) {
      const actual = (await target.query(`SELECT * FROM public.${quote(table)}`)).rows;
      if (actual.length !== rows.length) throw new Error(`Rehearsal count mismatch for ${table}.`);
      const byKey = new Map(actual.map((row) => [recordKey(table, row), row]));
      for (const sourceRow of rows) {
        const expected = { ...sourceRow };
        if (table === "User") {
          expected.firebaseUid = null;
          expected.passwordHash = null;
          expected.emailVerifiedAt = null;
          expected.lastLoginAt = null;
          if (expected.isDemo) expected.status = "INACTIVE";
        }
        if ((table === "MedicalRequest" || table === "PriorityRequest") && expected.documentStoragePath) {
          expected.documentStoragePath = documentPaths.get(`${table}:${expected.id}`);
        }
        assert.deepStrictEqual(byKey.get(recordKey(table, sourceRow)), expected,
          `Rehearsal data mismatch for ${table}`);
      }
    }
    await target.query("COMMIT");
    console.log(JSON.stringify({ rehearsal: "passed", imported, documentsMapped: documentPaths.size,
      selectedTables: selected.size, selectedUsers: (selected.get("User") ?? []).length }));
  } catch (error) {
    await target.query("ROLLBACK").catch(() => {});
    throw error;
  }
} finally {
  await source.query("ROLLBACK").catch(() => {});
  await target?.end().catch(() => {});
  await source.end().catch(() => {});
  await admin.end().catch(() => {});
}
