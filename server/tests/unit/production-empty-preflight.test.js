import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import {
  defaultRolePermissions, permissionDefinitions, systemRoles,
} from "../../src/services/roleService.js";
import {
  checkBucket, checkMigrations, checkSeed, checkTables, expectedRelease,
  PreflightFailure, productionConnection, runConnectedPreflight, runReadOnlyPreflight,
} from "../../scripts/lib/productionEmptyPreflight.js";

const ref = "khqovdlsgzjyfzmuckyy";
const direct = `postgresql://postgres:private-value@db.${ref}.supabase.co:5432/postgres`;
const pooler = `postgresql://postgres.${ref}:private-value@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`;
const roles = systemRoles.map((role) => ({ code: role.code, isActive: true }));
const permissions = permissionDefinitions.map((permission) => ({ code: permission.code }));
const links = Object.entries(defaultRolePermissions)
  .flatMap(([roleCode, codes]) => codes.map((permissionCode) => ({ roleCode, permissionCode })));

test("production target accepts only the pinned project with verified TLS", () => {
  for (const url of [direct, pooler]) {
    const config = productionConnection(url);
    assert.equal(config.ssl.rejectUnauthorized, true);
    assert.equal(config.ssl.servername, config.host);
    assert.equal(config.query_timeout, 10000);
  }
  for (const url of [
    direct.replace(ref, "cvztirltawmexeaymcht"),
    pooler.replace(ref, "cvztirltawmexeaymcht"),
    direct.replace("db.", "localhost."),
    direct.replace("private-value", ""),
    `${direct}?sslmode=require`,
    `${direct}?options=-c%20default_transaction_read_only%3Doff`,
    `${direct}#fragment`,
  ]) {
    assert.throws(() => productionConnection(url), (error) =>
      error instanceof PreflightFailure && error.check === "production-target"
        && !error.message.includes("private-value"));
  }
});

test("release expectations come from the checked-out schema and migration files", async () => {
  const release = await expectedRelease();
  assert.equal(release.migrations.size, 77);
  assert.equal(release.migrations.has("20261023010000_retire_operational_offline"), true);
  assert.equal(release.migrations.has("20261022010000_lan_sync_transport_bounds"), true);
  assert.equal(release.migrations.has("20261022020000_lan_registration_application"), true);
  assert.equal(release.tables.length, 74);
  assert.equal(release.tables.includes("UserAuthSession"), true);
  assert.equal(release.tables.includes("LanWriteIntent"), true);
  assert.equal(release.tables.includes("LanGatewayEvidence"), true);
  assert.equal(release.tables.includes("PatientProfile"), true);
  assert.equal(release.tables.includes("User"), true);
});

test("migration history rejects altered, missing, extra, failed, or rolled-back entries", () => {
  const expected = new Map([["first", "abc"], ["second", "def"]]);
  const rows = ["first", "second"].map((name) => ({
    migration_name: name, checksum: expected.get(name),
    finished_at: new Date(), rolled_back_at: null,
  }));
  assert.doesNotThrow(() => checkMigrations(rows, expected));
  for (const bad of [
    rows.slice(0, 1),
    [...rows, { ...rows[0], migration_name: "extra" }],
    [{ ...rows[0], checksum: "changed" }, rows[1]],
    [{ ...rows[0], finished_at: null }, rows[1]],
    [{ ...rows[0], rolled_back_at: new Date() }, rows[1]],
  ]) assert.throws(() => checkMigrations(bad, expected), /migration-history/);
});

test("schema and access seed require exact expected sets", () => {
  checkTables(["Role", "User", "_prisma_migrations"], ["Role", "User"]);
  assert.throws(() => checkTables(["Role", "_prisma_migrations"], ["Role", "User"]),
    /public-schema/);
  checkSeed(roles, permissions, links);
  assert.throws(() => checkSeed([{ ...roles[0], isActive: false }, ...roles.slice(1)],
    permissions, links), /role-seed/);
  assert.throws(() => checkSeed(roles, permissions.slice(1), links), /permission-seed/);
  assert.throws(() => checkSeed(roles, permissions, links.slice(1)), /role-permission-seed/);
});

test("medical bucket must be private, type-limited, and empty", () => {
  const bucket = [{ id: "e-opd-medical-requests", public: false,
    allowed_mime_types: ["application/pdf", "image/jpeg", "image/png"] }];
  checkBucket(bucket, 0);
  assert.throws(() => checkBucket([], 0), /private-bucket/);
  assert.throws(() => checkBucket([{ ...bucket[0], public: true }], 0), /private-bucket/);
  assert.throws(() => checkBucket([{ ...bucket[0], allowed_mime_types: null }], 0),
    /bucket-mime-types/);
  assert.throws(() => checkBucket(bucket, 1), /medical-objects-empty/);
});

function fixtureClient(userCount = 0, failureAt = -1) {
  const queries = [];
  const migration = { migration_name: "one", checksum: "abc", finished_at: new Date(),
    rolled_back_at: null };
  const answers = [
    { rows: [] }, { rows: [] }, { rows: [migration] },
    { rows: ["Role", "Permission", "RolePermission", "User", "_prisma_migrations"]
      .map((tablename) => ({ tablename })) },
    { rows: roles }, { rows: permissions }, { rows: links },
    { rows: [{ total: userCount }] },
    { rows: [{ id: "e-opd-medical-requests", public: false,
      allowed_mime_types: ["application/pdf", "image/jpeg", "image/png"] }] },
    { rows: [{ total: 0 }] }, { rows: [] },
  ];
  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (queries.length - 1 === failureAt) throw new Error("private connection detail");
      return answers[queries.length - 1] ?? { rows: [] };
    },
  };
}

const release = { migrations: new Map([["one", "abc"]]),
  tables: ["Role", "Permission", "RolePermission", "User"] };

test("read-only preflight succeeds with zero rows and always rolls back", async () => {
  const client = fixtureClient();
  const result = await runReadOnlyPreflight(client, release);
  assert.equal(result.status, "passed");
  assert.equal(result.operationalRows, 0);
  assert.match(client.queries[0], /READ ONLY/);
  assert.equal(client.queries[1], "SET LOCAL statement_timeout = '10s'");
  assert.equal(client.queries.at(-1), "ROLLBACK");
  assert.equal(client.queries.slice(2, -1).every((sql) => /^\s*SELECT/i.test(sql)), true);
});

test("nonempty table and query failure fail closed with rollback", async () => {
  const populated = fixtureClient(1);
  await assert.rejects(runReadOnlyPreflight(populated, release),
    (error) => error.check === "operational-empty:User");
  assert.equal(populated.queries.at(-1), "ROLLBACK");
  const broken = fixtureClient(0, 2);
  await assert.rejects(runReadOnlyPreflight(broken, release),
    (error) => error.check === "migration-history"
      && !error.message.includes("private connection detail"));
  assert.equal(broken.queries.at(-1), "ROLLBACK");
  const rollbackFails = fixtureClient(0, 10);
  await assert.rejects(runReadOnlyPreflight(rollbackFails, release),
    (error) => error.check === "read-only-rollback");
});

test("connection failure is redacted and closes the client", async () => {
  let ended = false;
  const client = {
    async connect() { throw new Error("private connection detail"); },
    async end() { ended = true; },
  };
  await assert.rejects(runConnectedPreflight(client, release), (error) =>
    error.check === "connection" && !error.message.includes("private connection detail"));
  assert.equal(ended, true);
});

test("CLI rejects a wrong target without printing the credential", () => {
  const secret = "do-not-print-this";
  const child = spawnSync(process.execPath, ["scripts/production-empty-preflight.js"], {
    cwd: new URL("../..", import.meta.url), encoding: "utf8",
    env: { ...process.env, EOPD_PRODUCTION_DATABASE_URL:
      `postgresql://postgres:${secret}@db.cvztirltawmexeaymcht.supabase.co:5432/postgres` },
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /production-target/);
  assert.equal((child.stdout + child.stderr).includes(secret), false);
});

test("CLI help gives a no-secret invocation", () => {
  const child = spawnSync(process.execPath,
    ["scripts/production-empty-preflight.js", "--help"], {
      cwd: new URL("../..", import.meta.url), encoding: "utf8",
    });
  assert.equal(child.status, 0);
  assert.match(child.stdout, /EOPD_PRODUCTION_DATABASE_URL/);
  assert.match(child.stdout, /node server\/scripts\/production-empty-preflight\.js/);
});
