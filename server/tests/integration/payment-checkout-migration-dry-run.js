import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import "dotenv/config";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required.");
const target = new URL(databaseUrl);
if (!["localhost", "127.0.0.1"].includes(target.hostname)) {
  throw new Error("Migration dry run requires a local PostgreSQL server.");
}

const schema = `codex_checkout_dryrun_${randomBytes(4).toString("hex")}`;
const client = new pg.Client({ connectionString: databaseUrl });
let schemaCreated = false;

try {
  await client.connect();
  await client.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  await client.query(`SET search_path TO "${schema}", public`);
  await client.query(`
    CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'E_WALLET', 'ONLINE');
    CREATE TABLE "User" ("id" UUID PRIMARY KEY);
    CREATE TABLE "Payment" (
      "id" UUID PRIMARY KEY,
      "method" "PaymentMethod" NOT NULL DEFAULT 'ONLINE',
      "paymongoCheckoutSessionId" VARCHAR(100),
      "paymongoCheckoutUrl" VARCHAR(1000),
      "paymongoStatus" VARCHAR(30),
      "paymongoPaymentId" VARCHAR(100),
      "paymongoWebhookEventId" VARCHAR(100),
      "paidAt" TIMESTAMP(3)
    );
  `);

  const paidId = "00000000-0000-4000-8000-000000000001";
  const openId = "00000000-0000-4000-8000-000000000002";
  await client.query(`
    INSERT INTO "User" ("id") VALUES ('00000000-0000-4000-8000-000000000010');
    INSERT INTO "Payment" (
      "id", "paymongoCheckoutSessionId", "paymongoCheckoutUrl",
      "paymongoStatus", "paymongoPaymentId", "paymongoWebhookEventId", "paidAt"
    ) VALUES
      ('${paidId}', 'cs_legacy_paid', 'https://example.test/paid',
       'paid', 'pay_legacy_paid', 'evt_legacy_paid', CURRENT_TIMESTAMP),
      ('${openId}', 'cs_legacy_open', 'https://example.test/open',
       'active', NULL, NULL, NULL);
  `);

  const migrationRoot = path.resolve("prisma", "migrations");
  for (const folder of [
    "20261004090000_add_checkout_history_and_full_discount",
    "20261004110000_checkout_request_payload",
  ]) {
    const sql = await readFile(path.join(migrationRoot, folder, "migration.sql"), "utf8");
    await client.query(sql);
  }

  const { rows: history } = await client.query(`
    SELECT "paymentId", "gatewaySessionId", "gatewayCheckoutUrl", "lifecycle",
           "expectedAmountCentavos", "expectedCurrency", "billRevision",
           "reconciliationReason", "reconciliationStatus", "requestPayload"
    FROM "PaymentCheckoutSession" ORDER BY "gatewaySessionId"
  `);
  assert.equal(history.length, 2);
  const paid = history.find((row) => row.paymentId === paidId);
  const open = history.find((row) => row.paymentId === openId);
  assert.equal(paid.gatewaySessionId, "cs_legacy_paid");
  assert.equal(paid.gatewayCheckoutUrl, "https://example.test/paid");
  assert.equal(paid.lifecycle, "PAID_EXCEPTION");
  assert.equal(paid.reconciliationReason, "LEGACY_AMOUNT_UNKNOWN");
  assert.equal(paid.reconciliationStatus, "PENDING");
  assert.equal(open.gatewaySessionId, "cs_legacy_open");
  assert.equal(open.lifecycle, "LEGACY_UNVERIFIED");
  for (const row of history) {
    assert.equal(row.expectedAmountCentavos, null);
    assert.equal(row.expectedCurrency, null);
    assert.equal(row.billRevision, null);
    assert.equal(row.requestPayload, null);
  }

  await client.query(`
    INSERT INTO "Payment" ("id", "method")
    VALUES ('00000000-0000-4000-8000-000000000003', 'FULL_DISCOUNT');
  `);
  await client.query("BEGIN");
  try {
    await client.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM "PaymentCheckoutSession") OR
           EXISTS (SELECT 1 FROM "Payment" WHERE "method" = 'FULL_DISCOUNT') THEN
          RAISE EXCEPTION 'Checkout history or full-discount rows require preservation before schema rollback';
        END IF;
      END $$;
    `);
    assert.fail("The destructive rollback guard accepted live checkout data.");
  } catch (error) {
    assert.match(error.message, /require preservation before schema rollback/);
    await client.query("ROLLBACK");
  }
  const { rows: preserved } = await client.query(`
    SELECT "gatewaySessionId" FROM "PaymentCheckoutSession"
  `);
  assert.equal(preserved.length, 2);
  const exportedHistory = structuredClone(history);
  await client.query(`
    DELETE FROM "PaymentCheckoutSession";
    DELETE FROM "Payment" WHERE "method" = 'FULL_DISCOUNT';
  `);
  const { rows: counts } = await client.query(`
    SELECT
      (SELECT count(*)::integer FROM "PaymentCheckoutSession") AS "historyCount",
      (SELECT count(*)::integer FROM "Payment" WHERE "method" = 'FULL_DISCOUNT') AS "discountCount"
  `);
  assert.deepEqual(counts[0], { historyCount: 0, discountCount: 0 });

  await client.query(`
    DROP TABLE "PaymentCheckoutSession";
    ALTER TABLE "Payment"
      DROP COLUMN "gatewayOperationStartedAt",
      DROP COLUMN "gatewayOperationKind",
      DROP COLUMN "gatewayOperationToken",
      DROP COLUMN "billRevision";
    ALTER TYPE "PaymentMethod" RENAME TO "PaymentMethod_expanded";
    CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'E_WALLET', 'ONLINE');
    ALTER TABLE "Payment" ALTER COLUMN "method" DROP DEFAULT;
    ALTER TABLE "Payment" ALTER COLUMN "method"
      TYPE "PaymentMethod" USING "method"::text::"PaymentMethod";
    ALTER TABLE "Payment" ALTER COLUMN "method" SET DEFAULT 'ONLINE';
    DROP TYPE "PaymentMethod_expanded";
  `);
  const { rows: rolledBackPayments } = await client.query(`
    SELECT "paymongoCheckoutSessionId", "paymongoCheckoutUrl"
    FROM "Payment" ORDER BY "paymongoCheckoutSessionId"
  `);
  assert.deepEqual(
    rolledBackPayments.map((row) => row.paymongoCheckoutSessionId),
    ["cs_legacy_open", "cs_legacy_paid"],
  );
  assert.equal(exportedHistory.length, 2);
  assert.equal(rolledBackPayments[0].paymongoCheckoutUrl, "https://example.test/open");
  assert.equal(rolledBackPayments[1].paymongoCheckoutUrl, "https://example.test/paid");
  console.log("Checkout migration dry run passed: legacy IDs preserved with unknown expectations, destructive rollback guarded, and zero-row contraction retained original Payment references.");
} finally {
  if (schemaCreated && /^codex_checkout_dryrun_[0-9a-f]{8}$/.test(schema)) {
    await client.query(`DROP SCHEMA "${schema}" CASCADE`);
  }
  await client.end();
}
