import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  defaultRolePermissions, permissionDefinitions, systemRoles,
} from "../../src/services/roleService.js";

export const PRODUCTION_PROJECT_REF = "khqovdlsgzjyfzmuckyy";
const BUCKET = "e-opd-medical-requests";
const MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const SEED_TABLES = new Set(["Role", "Permission", "RolePermission"]);
const prismaRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../prisma");
const quote = (name) => `"${name.replaceAll('"', '""')}"`;

export class PreflightFailure extends Error {
  constructor(check) {
    super(`Production preflight failed: ${check}`);
    this.check = check;
  }
}

const requireCheck = (condition, check) => {
  if (!condition) throw new PreflightFailure(check);
};

export function productionConnection(raw) {
  try {
    const url = new URL(raw);
    const direct = url.hostname === `db.${PRODUCTION_PROJECT_REF}.supabase.co`
      && decodeURIComponent(url.username) === "postgres";
    const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname)
      && decodeURIComponent(url.username) === `postgres.${PRODUCTION_PROJECT_REF}`;
    const allowedOptions = [...url.searchParams].every(([key, value]) =>
      (key === "schema" && value === "public")
      || (key === "sslmode" && value === "verify-full"));
    requireCheck(
      ["postgres:", "postgresql:"].includes(url.protocol)
        && (direct || pooler)
        && ["5432", "6543"].includes(url.port || "5432")
        && decodeURIComponent(url.pathname) === "/postgres"
        && Boolean(url.password) && !url.hash && allowedOptions
        && new Set([...url.searchParams].map(([key]) => key)).size === url.searchParams.size,
      "production-target",
    );
    return {
      host: url.hostname,
      port: Number(url.port || 5432),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: "postgres",
      ssl: { rejectUnauthorized: true, servername: url.hostname },
      connectionTimeoutMillis: 10000,
      query_timeout: 10000,
      application_name: "e-opd-production-empty-preflight",
    };
  } catch {
    throw new PreflightFailure("production-target");
  }
}

export async function expectedRelease(prismaDir = prismaRoot) {
  const migrationDir = path.join(prismaDir, "migrations");
  const directories = (await fs.readdir(migrationDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name).sort();
  requireCheck(directories.length > 0
    && directories.every((name) => /^\d{14}_[a-z0-9_]+$/.test(name)), "release-migrations");
  const migrations = new Map();
  for (const name of directories) {
    const sql = await fs.readFile(path.join(migrationDir, name, "migration.sql"));
    requireCheck(sql.length > 0, "release-migrations");
    migrations.set(name, createHash("sha256").update(sql).digest("hex"));
  }
  const schema = await fs.readFile(path.join(prismaDir, "schema.prisma"), "utf8");
  const tables = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)]
    .map(([, model, body]) => body.match(/^\s*@@map\("([^"]+)"\)/m)?.[1] ?? model);
  requireCheck(tables.length > 0 && new Set(tables).size === tables.length
    && [...SEED_TABLES].every((table) => tables.includes(table)), "release-schema");
  return { migrations, tables: tables.sort() };
}

function sameMembers(actual, expected, check) {
  requireCheck(actual.length === expected.length
    && new Set(actual).size === actual.length
    && actual.every((value) => expected.includes(value)), check);
}

export function checkMigrations(rows, expected) {
  sameMembers(rows.map((row) => row.migration_name), [...expected.keys()], "migration-history");
  for (const row of rows) {
    requireCheck(row.finished_at && !row.rolled_back_at
      && row.checksum === expected.get(row.migration_name), "migration-history");
  }
}

export function checkTables(actual, expected) {
  sameMembers(actual, [...expected, "_prisma_migrations"], "public-schema");
}

export function checkSeed(roles, permissions, links) {
  sameMembers(roles.map((row) => row.code), systemRoles.map((role) => role.code), "role-seed");
  requireCheck(roles.every((row) => row.isActive === true), "role-seed");
  sameMembers(permissions.map((row) => row.code),
    permissionDefinitions.map((permission) => permission.code), "permission-seed");
  const expectedLinks = Object.entries(defaultRolePermissions)
    .flatMap(([role, codes]) => codes.map((code) => `${role}:${code}`));
  sameMembers(links.map((row) => `${row.roleCode}:${row.permissionCode}`),
    expectedLinks, "role-permission-seed");
}

export function checkBucket(rows, objectCount) {
  requireCheck(rows.length === 1 && rows[0].id === BUCKET
    && rows[0].public === false, "private-bucket");
  sameMembers(rows[0].allowed_mime_types ?? [], MIME_TYPES, "bucket-mime-types");
  requireCheck(objectCount === 0, "medical-objects-empty");
}

export async function runReadOnlyPreflight(client, release) {
  let check = "read-only-transaction";
  let started = false;
  let failure;
  let result;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    started = true;
    check = "statement-timeout";
    await client.query("SET LOCAL statement_timeout = '10s'");
    check = "migration-history";
    const migrations = (await client.query(
      "SELECT migration_name, checksum, finished_at, rolled_back_at FROM public._prisma_migrations",
    )).rows;
    checkMigrations(migrations, release.migrations);

    check = "public-schema";
    const tables = (await client.query(
      "SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'public'",
    )).rows.map((row) => row.tablename);
    checkTables(tables, release.tables);

    check = "role-seed";
    const roles = (await client.query('SELECT code::text AS code, "isActive" FROM public."Role"')).rows;
    check = "permission-seed";
    const permissions = (await client.query('SELECT code FROM public."Permission"')).rows;
    check = "role-permission-seed";
    const links = (await client.query(`
      SELECT r.code::text AS "roleCode", p.code AS "permissionCode"
      FROM public."RolePermission" rp
      JOIN public."Role" r ON r.id = rp."roleId"
      JOIN public."Permission" p ON p.id = rp."permissionId"
    `)).rows;
    checkSeed(roles, permissions, links);

    check = "operational-empty";
    const operational = release.tables.filter((table) => !SEED_TABLES.has(table));
    for (const table of operational) {
      const count = Number((await client.query(
        `SELECT count(*)::int AS total FROM public.${quote(table)}`,
      )).rows[0]?.total);
      requireCheck(Number.isSafeInteger(count) && count === 0, `operational-empty:${table}`);
    }

    check = "private-bucket";
    const bucket = (await client.query(
      "SELECT id, public, allowed_mime_types FROM storage.buckets WHERE id = $1", [BUCKET],
    )).rows;
    check = "medical-objects-empty";
    const objectCount = Number((await client.query(
      "SELECT count(*)::int AS total FROM storage.objects WHERE bucket_id = $1", [BUCKET],
    )).rows[0]?.total);
    requireCheck(Number.isSafeInteger(objectCount), "medical-objects-empty");
    checkBucket(bucket, objectCount);
    result = {
      status: "passed", projectRef: PRODUCTION_PROJECT_REF,
      migrations: migrations.length, publicTables: tables.length,
      roles: roles.length, permissions: permissions.length,
      rolePermissions: links.length, operationalTables: operational.length,
      operationalRows: 0, medicalObjects: 0,
    };
  } catch (error) {
    failure = error instanceof PreflightFailure ? error : new PreflightFailure(check);
  }
  if (started) {
    try { await client.query("ROLLBACK"); }
    catch { failure ??= new PreflightFailure("read-only-rollback"); }
  }
  if (failure) throw failure;
  return result;
}

export async function runConnectedPreflight(client, release) {
  try {
    try { await client.connect(); }
    catch { throw new PreflightFailure("connection"); }
    return await runReadOnlyPreflight(client, release);
  } finally {
    await client.end().catch(() => {});
  }
}
