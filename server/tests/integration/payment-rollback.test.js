import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const databaseUrl = new URL(process.env.DATABASE_URL);
assert.ok(
  ["localhost", "127.0.0.1"].includes(databaseUrl.hostname),
  "Rollback proof is restricted to local PostgreSQL.",
);

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationRoot = resolve(serverRoot, "prisma/migrations");
const firstMigration = await readFile(
  resolve(migrationRoot, "20261004090000_add_checkout_history_and_full_discount/migration.sql"),
  "utf8",
);
const secondMigration = await readFile(
  resolve(migrationRoot, "20261004110000_checkout_request_payload/migration.sql"),
  "utf8",
);
const rollbackDocument = await readFile(
  resolve(migrationRoot, "20261004090000_add_checkout_history_and_full_discount/ROLLBACK.md"),
  "utf8",
);
const rollbackSql = /```sql\r?\n([\s\S]*?)\r?\n```/.exec(rollbackDocument)?.[1];
assert.ok(rollbackSql, "The rollback document must contain executable SQL.");

const schema = `rollback_probe_${randomUUID().replaceAll("-", "")}`;
assert.match(schema, /^rollback_probe_[0-9a-f]{32}$/);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
let created = false;

try {
  await client.connect();
  await client.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  await client.query(`SET search_path TO "${schema}", public`);
  assert.equal((await client.query("SELECT current_schema() AS name")).rows[0].name, schema);

  await client.query(`CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'ONLINE')`);
  await client.query(`CREATE TABLE "User" ("id" UUID PRIMARY KEY)`);
  await client.query(`
    CREATE TABLE "Payment" (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "method" "PaymentMethod",
      "paymongoCheckoutSessionId" VARCHAR(100),
      "paymongoCheckoutUrl" VARCHAR(1000),
      "paymongoStatus" VARCHAR(50),
      "paymongoPaymentId" VARCHAR(100),
      "paymongoWebhookEventId" VARCHAR(100),
      "paidAt" TIMESTAMP(3)
    )
  `);
  const activeLegacyId = (await client.query(
    `INSERT INTO "Payment" (
      "method", "paymongoCheckoutSessionId", "paymongoCheckoutUrl", "paymongoStatus"
    ) VALUES ('ONLINE', 'cs_legacy_active', 'https://checkout.example/active', 'active')
    RETURNING "id"`,
  )).rows[0].id;
  const paidLegacyId = (await client.query(
    `INSERT INTO "Payment" (
      "method", "paymongoCheckoutSessionId", "paymongoCheckoutUrl",
      "paymongoStatus", "paymongoPaymentId", "paymongoWebhookEventId", "paidAt"
    ) VALUES (
      'ONLINE', 'cs_legacy_paid', 'https://checkout.example/paid',
      'paid', 'pay_legacy_paid', 'evt_legacy_paid', '2026-01-01T00:00:00Z'
    ) RETURNING "id"`,
  )).rows[0].id;
  await client.query(firstMigration);
  await client.query(secondMigration);

  const activeLegacy = (await client.query(
    `SELECT * FROM "PaymentCheckoutSession" WHERE "paymentId" = $1`,
    [activeLegacyId],
  )).rows[0];
  assert.equal(activeLegacy.gatewaySessionId, "cs_legacy_active");
  assert.equal(activeLegacy.gatewayCheckoutUrl, "https://checkout.example/active");
  assert.equal(activeLegacy.lifecycle, "LEGACY_UNVERIFIED");
  assert.equal(activeLegacy.expectedAmountCentavos, null);
  assert.equal(activeLegacy.expectedCurrency, null);
  assert.equal(activeLegacy.billRevision, null);

  const paidLegacy = (await client.query(
    `SELECT * FROM "PaymentCheckoutSession" WHERE "paymentId" = $1`,
    [paidLegacyId],
  )).rows[0];
  assert.equal(paidLegacy.gatewaySessionId, "cs_legacy_paid");
  assert.equal(paidLegacy.gatewayCheckoutUrl, "https://checkout.example/paid");
  assert.equal(paidLegacy.gatewayPaymentId, "pay_legacy_paid");
  assert.equal(paidLegacy.gatewayEventId, "evt_legacy_paid");
  assert.equal(paidLegacy.lifecycle, "PAID_EXCEPTION");
  assert.equal(paidLegacy.reconciliationReason, "LEGACY_AMOUNT_UNKNOWN");
  assert.equal(paidLegacy.reconciliationStatus, "PENDING");
  assert.equal(paidLegacy.expectedAmountCentavos, null);
  assert.equal(paidLegacy.expectedCurrency, null);
  assert.equal(paidLegacy.billRevision, null);

  const paymentId = (await client.query(`INSERT INTO "Payment" ("method") VALUES ('CASH') RETURNING "id"`)).rows[0].id;
  await client.query(
    `INSERT INTO "PaymentCheckoutSession" ("paymentId") VALUES ($1)`,
    [paymentId],
  );

  await assert.rejects(client.query(rollbackSql), /Checkout history exists/);
  await client.query("ROLLBACK");
  assert.equal(
    (await client.query(`SELECT count(*)::int AS count FROM "PaymentCheckoutSession"`)).rows[0].count,
    3,
    "A rejected rollback must preserve both legacy rows and the new checkout row.",
  );

  await client.query(`DELETE FROM "PaymentCheckoutSession"`);
  await client.query(`UPDATE "Payment" SET "method" = 'FULL_DISCOUNT' WHERE "id" = $1`, [paymentId]);
  await assert.rejects(client.query(rollbackSql), /Full-discount settlements exist/);
  await client.query("ROLLBACK");
  assert.equal(
    (await client.query(`SELECT "method" FROM "Payment" WHERE "id" = $1`, [paymentId])).rows[0].method,
    "FULL_DISCOUNT",
  );

  await client.query(`UPDATE "Payment" SET "method" = 'CASH', "billRevision" = 1 WHERE "id" = $1`, [paymentId]);
  await assert.rejects(client.query(rollbackSql), /New payment state exists/);
  await client.query("ROLLBACK");
  assert.equal(
    (await client.query(`SELECT "billRevision" FROM "Payment" WHERE "id" = $1`, [paymentId])).rows[0].billRevision,
    1,
  );

  await client.query(`UPDATE "Payment" SET "billRevision" = 0 WHERE "id" = $1`, [paymentId]);
  await client.query(rollbackSql);
  assert.equal(
    (await client.query(
      `SELECT count(*)::int AS count FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relname = 'PaymentCheckoutSession'`,
      [schema],
    )).rows[0].count,
    0,
  );
  assert.equal(
    (await client.query(
      `SELECT count(*)::int AS count FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = 'Payment' AND column_name = 'billRevision'`,
      [schema],
    )).rows[0].count,
    0,
  );
  assert.equal(
    (await client.query(
      `SELECT count(*)::int AS count FROM pg_enum e
       JOIN pg_type t ON t.oid = e.enumtypid
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = $1 AND t.typname = 'PaymentMethod' AND e.enumlabel = 'FULL_DISCOUNT'`,
      [schema],
    )).rows[0].count,
    1,
    "The PostgreSQL enum label cannot be removed by this rollback.",
  );

  console.log("Guarded payment rollback passed on an isolated local schema.");
} finally {
  if (created) {
    await client.query("RESET search_path");
    await client.query(`DROP SCHEMA "${schema}" CASCADE`);
  }
  await client.end();
}
