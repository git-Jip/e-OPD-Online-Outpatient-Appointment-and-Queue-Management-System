import { randomUUID } from "node:crypto";
import {
  defaultRolePermissions, permissionDefinitions, systemRoles,
} from "../../src/services/roleService.js";
import {
  checkMigrations, checkSeed, checkTables, PreflightFailure,
} from "./productionEmptyPreflight.js";

const MISSING_CODES = ["PATIENT_RECORD_CLAIM_REVIEW", "ARCHIVE_PATIENT_DIRECTORY"];
const SEED_TABLES = new Set(["Role", "Permission", "RolePermission"]);
const quote = (name) => `"${name.replaceAll('"', '""')}"`;

function sameSet(actual, expected) {
  return actual.length === expected.length && new Set(actual).size === actual.length
    && actual.every((value) => expected.includes(value));
}

function inspectSeed(roles, permissions, links) {
  if (!sameSet(roles.map((row) => row.code), systemRoles.map((role) => role.code))
      || roles.some((row) => row.isActive !== true)) {
    throw new PreflightFailure("role-seed");
  }

  const allCodes = permissionDefinitions.map((permission) => permission.code);
  const allLinks = Object.entries(defaultRolePermissions)
    .flatMap(([role, codes]) => codes.map((code) => `${role}:${code}`));
  const currentCodes = permissions.map((row) => row.code);
  const currentLinks = links.map((row) => `${row.roleCode}:${row.permissionCode}`);
  if (sameSet(currentCodes, allCodes) && sameSet(currentLinks, allLinks)) {
    checkSeed(roles, permissions, links);
    return "complete";
  }

  const baselineCodes = allCodes.filter((code) => !MISSING_CODES.includes(code));
  const baselineLinks = allLinks.filter((link) =>
    !MISSING_CODES.some((code) => link.endsWith(`:${code}`)));
  if (sameSet(currentCodes, baselineCodes) && sameSet(currentLinks, baselineLinks)) {
    return "missing-known-seed";
  }
  throw new PreflightFailure("seed-baseline");
}

async function readSeed(client) {
  const roles = (await client.query(
    'SELECT id, code::text AS code, "isActive" FROM public."Role"',
  )).rows;
  const permissions = (await client.query(
    'SELECT id, code FROM public."Permission"',
  )).rows;
  const links = (await client.query(`
    SELECT r.code::text AS "roleCode", p.code AS "permissionCode"
    FROM public."RolePermission" rp
    JOIN public."Role" r ON r.id = rp."roleId"
    JOIN public."Permission" p ON p.id = rp."permissionId"
  `)).rows;
  return { roles, permissions, links };
}

export async function reconcileProductionAccessSeed(client, release, { apply = false } = {}) {
  let check = "transaction";
  let transactionOpen = false;
  try {
    await client.query(apply
      ? "BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE"
      : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionOpen = true;
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL lock_timeout = '5s'");
    const operational = release.tables.filter((table) => !SEED_TABLES.has(table));
    if (apply) {
      check = "seed-lock";
      await client.query('LOCK TABLE public."Role", public."Permission", public."RolePermission" IN SHARE ROW EXCLUSIVE MODE');
      await client.query(`LOCK TABLE ${operational.map((table) => `public.${quote(table)}`).join(", ")} IN SHARE MODE`);
    }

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

    check = "operational-empty";
    for (const table of operational) {
      const total = Number((await client.query(
        `SELECT count(*)::int AS total FROM public.${quote(table)}`,
      )).rows[0]?.total);
      if (!Number.isSafeInteger(total) || total !== 0) {
        throw new PreflightFailure(`operational-empty:${table}`);
      }
    }

    check = "seed-baseline";
    const before = await readSeed(client);
    const state = inspectSeed(before.roles, before.permissions, before.links);
    if (apply && state === "missing-known-seed") {
      const roleIds = new Map(before.roles.map((role) => [role.code, role.id]));
      const permissionIds = new Map(before.permissions.map((permission) =>
        [permission.code, permission.id]));
      check = "seed-insert";
      for (const code of MISSING_CODES) {
        const definition = permissionDefinitions.find((permission) => permission.code === code);
        const id = randomUUID();
        await client.query(`
          INSERT INTO public."Permission"
            (id, code, name, description, "createdAt", "updatedAt")
          VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `, [id, definition.code, definition.name, definition.description]);
        permissionIds.set(code, id);
      }
      for (const [roleCode, codes] of Object.entries(defaultRolePermissions)) {
        for (const code of codes.filter((value) => MISSING_CODES.includes(value))) {
          await client.query(`
            INSERT INTO public."RolePermission" ("roleId", "permissionId", "grantedAt")
            VALUES ($1, $2, CURRENT_TIMESTAMP)
          `, [roleIds.get(roleCode), permissionIds.get(code)]);
        }
      }
      check = "seed-verify";
      const after = await readSeed(client);
      checkSeed(after.roles, after.permissions, after.links);
    }

    check = apply ? "commit-uncertain" : "rollback";
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    transactionOpen = false;
    return {
      status: apply ? (state === "complete" ? "already-ready" : "repaired")
        : (state === "complete" ? "already-ready" : "ready-to-repair"),
      projectRef: "khqovdlsgzjyfzmuckyy",
      roles: before.roles.length,
      permissionsBefore: before.permissions.length,
      grantsBefore: before.links.length,
      permissionsAdded: apply && state !== "complete" ? 2 : 0,
      grantsAdded: apply && state !== "complete" ? 4 : 0,
      permissionsPending: !apply && state !== "complete" ? 2 : 0,
      grantsPending: !apply && state !== "complete" ? 4 : 0,
      operationalRows: 0,
    };
  } catch (error) {
    if (transactionOpen) {
      try { await client.query("ROLLBACK"); }
      catch { throw new PreflightFailure("rollback-uncertain"); }
    }
    throw error instanceof PreflightFailure ? error : new PreflightFailure(check);
  }
}
