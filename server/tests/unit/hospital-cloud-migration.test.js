import assert from "node:assert/strict";
import { test } from "node:test";
import { hospitalBackupConnection } from "../../src/services/hospitalBackupConnection.js";
import { testMigrationTarget } from "../../scripts/lib/hospitalMigrationConfig.js";

const reference = "abcdefghijklmnopqrst";
const project = "https://" + reference + ".supabase.co";
const database = "postgresql://postgres." + reference + ":example-password@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";

test("cloud backups require an explicit worker, matching project and verified session connection", () => {
  const local = hospitalBackupConnection("postgresql://fixture:password@localhost:5433/fixture_test");
  assert.equal(local.remote, false);
  assert.throws(() => hospitalBackupConnection(database));
  const settings = { allowRemote: true, supabaseUrl: project };
  const remote = hospitalBackupConnection(database, settings);
  assert.equal(remote.clientOptions.ssl.rejectUnauthorized, true);
  assert.equal(remote.pgEnvironment.PGSSLMODE, "verify-full");
  assert(remote.pgEnvironment.PGSSLROOTCERT.endsWith("supabase-root-2021.crt"));
  for (const invalid of [
    database.replace(":5432/", ":6543/"),
    database.replace("sslmode=verify-full", "sslmode=require"),
    database.replace(".pooler.supabase.com", ".pooler.supabase.com.attacker.test"),
    database + "&sslmode=disable", database + "&schema=private", database + "&pgbouncer=true",
  ]) assert.throws(() => hospitalBackupConnection(invalid, settings));
  assert.throws(() => hospitalBackupConnection(database, { ...settings, supabaseUrl: "https://otherprojectabcdefgh.supabase.co" }));
});

test("test migrations reject production and preserve special characters in private passwords", () => {
  const values = {
    MIGRATION_TEST_PROJECT_REF: reference, MIGRATION_TARGET_SUPABASE_URL: project,
    MIGRATION_TARGET_DATABASE_URL: database.replace("example-password", "[YOUR-PASSWORD]"),
    MIGRATION_TARGET_DATABASE_PASSWORD: "example:@#% password", MIGRATION_TARGET_SUPABASE_SECRET_KEY: "sb_secret_fixture",
    MIGRATION_TARGET_STORAGE_BUCKET: "e-opd-migration-test",
  };
  const target = testMigrationTarget(values);
  assert.equal(target.connection.pgEnvironment.PGPASSWORD, values.MIGRATION_TARGET_DATABASE_PASSWORD);
  assert.throws(() => testMigrationTarget({ ...values, MIGRATION_TEST_PROJECT_REF: "khqovdlsgzjyfzmuckyy" }));
  assert.throws(() => testMigrationTarget({ ...values, MIGRATION_TARGET_SUPABASE_URL: "https://khqovdlsgzjyfzmuckyy.supabase.co" }));
  assert.throws(() => testMigrationTarget({ ...values, MIGRATION_TARGET_DATABASE_URL: "postgresql://fixture:password@localhost:5433/hospital" }));
});
