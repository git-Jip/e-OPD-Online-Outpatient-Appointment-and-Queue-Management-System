import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultRolePermissions, permissionDefinitions, systemRoles,
} from "../../src/services/roleService.js";
import { reconcileProductionAccessSeed } from "../../scripts/lib/productionAccessSeed.js";
import { productionConnection } from "../../scripts/lib/productionEmptyPreflight.js";

const missing = new Set(["PATIENT_RECORD_CLAIM_REVIEW", "ARCHIVE_PATIENT_DIRECTORY"]);
const release = {
  migrations: new Map([["one", "checksum"]]),
  tables: ["Role", "Permission", "RolePermission", "User"],
};
const migration = { migration_name: "one", checksum: "checksum",
  finished_at: new Date(), rolled_back_at: null };

function fixture({ complete = false, userCount = 0, failOnInsert = 0,
  extraPermission = false, inactiveRole = false, extraLink = false,
  failOnLock = false, failRollback = false } = {}) {
  const roles = systemRoles.map(({ code }) => ({ id: `role-${code}`, code, isActive: true }));
  if (inactiveRole) roles[0].isActive = false;
  let permissions = permissionDefinitions.filter(({ code }) => complete || !missing.has(code))
    .map(({ code }) => ({ id: `permission-${code}`, code }));
  if (extraPermission) permissions.push({ id: "unexpected", code: "UNEXPECTED" });
  let links = Object.entries(defaultRolePermissions).flatMap(([roleCode, codes]) =>
    codes.filter((code) => complete || !missing.has(code))
      .map((permissionCode) => ({ roleCode, permissionCode })));
  if (extraLink) links.push({ roleCode: "PATIENT", permissionCode: "MANAGE_USERS" });
  const queries = [];
  let inserts = 0;
  let snapshot;
  return {
    queries,
    get permissions() { return permissions; },
    get links() { return links; },
    async query(sql, params = []) {
      queries.push(sql);
      if (sql.startsWith("BEGIN")) {
        snapshot = { permissions: [...permissions], links: [...links] };
      } else if (sql === "ROLLBACK") {
        if (failRollback) throw new Error("private rollback detail");
        permissions = snapshot.permissions;
        links = snapshot.links;
      } else if (sql.startsWith("LOCK TABLE") && failOnLock) {
        throw new Error("private lock detail");
      } else if (sql.includes("FROM public._prisma_migrations")) {
        return { rows: [migration] };
      } else if (sql.includes("FROM pg_catalog.pg_tables")) {
        return { rows: [...release.tables, "_prisma_migrations"]
          .map((tablename) => ({ tablename })) };
      } else if (sql.includes("count(*)::int")) {
        return { rows: [{ total: userCount }] };
      } else if (sql.includes('FROM public."RolePermission" rp')) {
        return { rows: links };
      } else if (sql.includes('FROM public."Permission"')) {
        return { rows: permissions };
      } else if (sql.includes('FROM public."Role"')) {
        return { rows: roles };
      } else if (sql.includes('INSERT INTO public."Permission"')) {
        if (++inserts === failOnInsert) throw new Error("private failure detail");
        permissions.push({ id: params[0], code: params[1] });
      } else if (sql.includes('INSERT INTO public."RolePermission"')) {
        if (++inserts === failOnInsert) throw new Error("private failure detail");
        links.push({ roleCode: params[0].slice(5),
          permissionCode: permissions.find((row) => row.id === params[1])?.code });
      }
      return { rows: [] };
    },
  };
}

test("production target remains pinned to the dedicated project", () => {
  assert.throws(() => productionConnection(
    "postgresql://postgres.cvztirltawmexeaymcht:password@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres",
  ), /production-target/);
});

test("preview reads the exact missing seed and writes nothing", async () => {
  const client = fixture();
  const result = await reconcileProductionAccessSeed(client, release);
  assert.equal(result.status, "ready-to-repair");
  assert.equal(result.permissionsPending, 2);
  assert.equal(result.grantsPending, 4);
  assert.equal(result.permissionsAdded, 0);
  assert.equal(client.permissions.length, 9);
  assert.equal(client.links.length, 13);
  assert.match(client.queries[0], /READ ONLY/);
  assert.equal(client.queries.at(-1), "ROLLBACK");
  assert.equal(client.queries.some((sql) => sql.includes("INSERT INTO")), false);
});

test("apply inserts only two permissions and four grants in one transaction", async () => {
  const client = fixture();
  const result = await reconcileProductionAccessSeed(client, release, { apply: true });
  assert.equal(result.status, "repaired");
  assert.equal(result.permissionsAdded, 2);
  assert.equal(result.grantsAdded, 4);
  assert.equal(client.permissions.length, 11);
  assert.equal(client.links.length, 17);
  assert.equal(client.queries.filter((sql) => sql.includes('INSERT INTO public."Permission"')).length, 2);
  assert.equal(client.queries.filter((sql) => sql.includes('INSERT INTO public."RolePermission"')).length, 4);
  assert.equal(client.queries.at(-1), "COMMIT");
  const again = await reconcileProductionAccessSeed(client, release, { apply: true });
  assert.equal(again.status, "already-ready");
  assert.equal(again.permissionsAdded, 0);
});

test("role, permission, grant, and operational drift stop before any insert", async () => {
  for (const options of [{ inactiveRole: true }, { extraPermission: true },
    { extraLink: true }, { userCount: 1 }]) {
    const client = fixture(options);
    await assert.rejects(reconcileProductionAccessSeed(client, release, { apply: true }),
      /role-seed|seed-baseline|operational-empty:User/);
    assert.equal(client.queries.some((sql) => sql.includes("INSERT INTO")), false);
    assert.equal(client.queries.at(-1), "ROLLBACK");
  }
});

test("lock failure rolls back and rollback failure is named without details", async () => {
  const locked = fixture({ failOnLock: true });
  await assert.rejects(reconcileProductionAccessSeed(locked, release, { apply: true }),
    (error) => error.check === "seed-lock"
      && !error.message.includes("private lock detail"));
  assert.equal(locked.queries.at(-1), "ROLLBACK");

  const uncertain = fixture({ failOnInsert: 1, failRollback: true });
  await assert.rejects(reconcileProductionAccessSeed(uncertain, release, { apply: true }),
    (error) => error.check === "rollback-uncertain"
      && !error.message.includes("private rollback detail"));
});

test("failed insert rolls back all seed changes and redacts the database error", async () => {
  const client = fixture({ failOnInsert: 3 });
  await assert.rejects(reconcileProductionAccessSeed(client, release, { apply: true }),
    (error) => error.check === "seed-insert"
      && !error.message.includes("private failure detail"));
  assert.equal(client.permissions.length, 9);
  assert.equal(client.links.length, 13);
  assert.equal(client.queries.at(-1), "ROLLBACK");
});

test("already-complete seed is a no-op even when apply is requested", async () => {
  const client = fixture({ complete: true });
  const result = await reconcileProductionAccessSeed(client, release, { apply: true });
  assert.equal(result.status, "already-ready");
  assert.equal(result.permissionsAdded, 0);
  assert.equal(client.queries.some((sql) => sql.includes("INSERT INTO")), false);
});
