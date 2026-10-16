import assert from "node:assert/strict";
import test from "node:test";
import { migrationCommand } from "../scripts/deploy-schema.mjs";

const projectRef = "abcdefghijklmnopqrst";
const directUrl = `postgresql://postgres:encoded%24password@db.${projectRef}.supabase.co:5432/postgres?schema=public&sslmode=require`;

test("status targets only the explicitly named direct Supabase database", () => {
  assert.deepEqual(
    migrationCommand(["--status", "--project-ref", projectRef], {
      MIGRATION_DATABASE_URL: directUrl,
      DATABASE_URL: "postgresql://postgres:other@localhost:5433/e_opd",
    }),
    { prismaAction: "status", connectionString: directUrl, projectRef },
  );
});

test("deploy requires a second explicit confirmation of the project ref", () => {
  const args = ["--apply", "--project-ref", projectRef];
  assert.throws(
    () => migrationCommand(args, { MIGRATION_DATABASE_URL: directUrl }),
    /SCHEMA_MIGRATION_CONFIRM/,
  );
  assert.equal(
    migrationCommand(args, {
      MIGRATION_DATABASE_URL: directUrl,
      SCHEMA_MIGRATION_CONFIRM: projectRef,
    }).prismaAction,
    "deploy",
  );
});

test("wrong project, pooled connection, and local app URL fail closed", () => {
  const args = ["--status", "--project-ref", projectRef];
  for (const url of [
    directUrl.replace(projectRef, "differentprojectref1"),
    `postgresql://postgres.${projectRef}:secret@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
    "postgresql://postgres:secret@localhost:5433/e_opd",
  ]) {
    assert.throws(
      () => migrationCommand(args, { MIGRATION_DATABASE_URL: url }),
      /direct PostgreSQL URL/,
    );
  }
});

test("duplicate schema values and insecure TLS settings fail closed", () => {
  const args = ["--apply", "--project-ref", projectRef];
  for (const url of [
    `${directUrl}&schema=private`,
    directUrl.replace("sslmode=require", "sslmode=disable"),
    directUrl.replace("sslmode=require", "sslmode=prefer"),
    directUrl.replace("&sslmode=require", ""),
  ]) {
    assert.throws(
      () => migrationCommand(args, {
        MIGRATION_DATABASE_URL: url,
        SCHEMA_MIGRATION_CONFIRM: projectRef,
      }),
      /schema=public and sslmode=require/,
    );
  }
});

test("missing or malformed migration URL never falls back to DATABASE_URL or prints credentials", () => {
  const args = ["--status", "--project-ref", projectRef];
  assert.throws(
    () => migrationCommand(args, { DATABASE_URL: directUrl }),
    /MIGRATION_DATABASE_URL is required/,
  );
  assert.throws(
    () => migrationCommand(args, { MIGRATION_DATABASE_URL: "secret not-a-url" }),
    (error) => !error.message.includes("secret") && /not a valid database URL/.test(error.message),
  );
});
