import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const require = createRequire(import.meta.url);
const serverDirectory = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const prismaCli = require.resolve("prisma/build/index.js");
const sourceRoot = process.env.EOPD_MFA_SOURCE_REPO ??
  join(homedir(), "Desktop", "e-OPD");
const sourceUrl = process.env.EOPD_TEST_DATABASE_SOURCE_URL ??
  dotenv.parse(readFileSync(join(sourceRoot, "server", ".env"))).DATABASE_URL;
if (!sourceUrl) throw new Error("EOPD_TEST_DATABASE_SOURCE_URL is required.");
const parsed = new URL(sourceUrl);
if (!["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
  throw new Error("The MFA browser fixture requires loopback PostgreSQL.");
}
const administratorUrl = new URL(sourceUrl);
administratorUrl.pathname = "/postgres";
const namePattern = /^eopd_mfa_browser_[a-f0-9]{12}$/;
const mode = process.argv[2];

async function insertRows(database, table, rows) {
  for (const row of rows) {
    const columns = Object.keys(row);
    const identifiers = columns.map((column) => `"${column.replaceAll('"', '""')}"`);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    await database.query(
      `INSERT INTO "${table}" (${identifiers.join(", ")}) VALUES (${placeholders.join(", ")})`,
      Object.values(row),
    );
  }
}

async function copyLinkedAccounts(source, target) {
  const users = (await source.query(`
    SELECT * FROM "User"
    WHERE "firebaseUid" LIKE $1 AND status = $2 AND "deletedAt" IS NULL
  `, ["clerk:%", "ACTIVE"])).rows;
  const roles = (await source.query('SELECT * FROM "Role"')).rows;
  const targetRoles = (await target.query('SELECT id, code FROM "Role"')).rows;
  const targetRoleByCode = new Map(targetRoles.map((role) => [role.code, role.id]));
  const sourceRoleById = new Map(roles.map((role) => [role.id, role.code]));
  await insertRows(target, "User", users.map((user) => ({
    ...user,
    roleId: targetRoleByCode.get(sourceRoleById.get(user.roleId)),
  })));
  const userIds = users.map((user) => user.id);
  for (const table of [
    "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile",
    "StaffProfile", "Administrator",
  ]) {
    const rows = (await source.query(
      `SELECT * FROM "${table}" WHERE "userId" = ANY($1::uuid[])`,
      [userIds],
    )).rows;
    await insertRows(target, table, rows);
  }
  const codes = new Set(users.map((user) =>
    roles.find((role) => role.id === user.roleId)?.code));
  for (const required of [
    "PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN",
  ]) {
    if (!codes.has(required)) throw new Error(`No active linked ${required} test account.`);
  }
  return users.length;
}

async function main() {
  const admin = new pg.Client({ connectionString: administratorUrl.toString() });
  await admin.connect();
  try {
    if (mode === "cleanup") {
      const name = process.argv[3];
      if (!namePattern.test(name ?? "")) throw new Error("Invalid fixture database name.");
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      console.log(`fixture_removed=${name}`);
      return;
    }
    if (mode !== "prepare") throw new Error("Use prepare or cleanup <fixture name>.");

    const name = `eopd_mfa_browser_${randomBytes(6).toString("hex")}`;
    const targetUrl = new URL(sourceUrl);
    targetUrl.pathname = `/${name}`;
    let created = false;
    let source;
    let target;
    let phase = "database creation";
    try {
      await admin.query(`CREATE DATABASE "${name}"`);
      created = true;
      phase = "schema migration";
      const migration = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
        cwd: serverDirectory,
        env: { ...process.env, DATABASE_URL: targetUrl.toString() },
        encoding: "utf8",
        timeout: 120_000,
      });
      if (migration.status !== 0) {
        throw new Error(`Disposable migration failed (exit ${migration.status ?? "unknown"}).`);
      }
      source = new pg.Client({ connectionString: sourceUrl });
      target = new pg.Client({ connectionString: targetUrl.toString() });
      phase = "database connection";
      await Promise.all([source.connect(), target.connect()]);
      await target.query("BEGIN");
      phase = "linked-account fixture copy";
      const linked = await copyLinkedAccounts(source, target);
      await target.query("COMMIT");
      console.log(`fixture_database=${name} linked_test_accounts=${linked}`);
    } catch (error) {
      if (target) await target.query("ROLLBACK").catch(() => {});
      await Promise.allSettled([source?.end(), target?.end()]);
      source = null;
      target = null;
      if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      throw new Error(
        `Fixture setup failed at ${phase} (${error.code ?? "unknown"}, ${error.constraint ?? "no constraint"}).`,
        { cause: error },
      );
    } finally {
      await Promise.allSettled([source?.end(), target?.end()]);
    }
  } finally {
    await admin.end();
  }
}

await main();
