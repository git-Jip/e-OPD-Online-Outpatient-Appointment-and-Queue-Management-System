# Checkout-history rollback

This covers `20261004090000_add_checkout_history_and_full_discount` and the later
`20261004110000_checkout_request_payload` migration. Both are additive. The
preferred recovery is to keep their columns and table, reconcile gateway state,
and fix the application forward. A previous application version must not handle
payments while it could ignore a new checkout, exception, or full-discount row.

The SQL below is a **guarded schema down-path for a disposable local database**,
or the basis of a separately reviewed compensating migration. It refuses to run
if any checkout history, full-discount settlement, changed bill revision, or
gateway operation would be lost. Before using a compensating migration, stop
payment writers and webhooks, verify an encrypted database backup, and check
that no later migration or application release depends on these objects. If a
guard fails, preserve the expanded schema and reconcile the data; do not bypass
the guard or relabel `FULL_DISCOUNT` as money received.

```sql
BEGIN;
LOCK TABLE "Payment", "PaymentCheckoutSession" IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PaymentCheckoutSession") THEN
    RAISE EXCEPTION 'Checkout history exists; preserve and reconcile it before schema rollback';
  END IF;
  IF EXISTS (SELECT 1 FROM "Payment" WHERE "method" = 'FULL_DISCOUNT') THEN
    RAISE EXCEPTION 'Full-discount settlements exist; schema rollback is unsafe';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "Payment"
    WHERE "billRevision" <> 0
       OR "gatewayOperationToken" IS NOT NULL
       OR "gatewayOperationKind" IS NOT NULL
       OR "gatewayOperationStartedAt" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'New payment state exists; schema rollback is unsafe';
  END IF;
END $$;

ALTER TABLE "PaymentCheckoutSession" DROP COLUMN "requestPayload";
ALTER TABLE "PaymentCheckoutSession"
  DROP CONSTRAINT "PaymentCheckoutSession_reviewedById_fkey";
ALTER TABLE "PaymentCheckoutSession"
  DROP CONSTRAINT "PaymentCheckoutSession_paymentId_fkey";
DROP INDEX "PaymentCheckoutSession_reviewedById_idx";
DROP INDEX "PaymentCheckoutSession_reconciliationStatus_createdAt_idx";
DROP INDEX "PaymentCheckoutSession_paymentId_lifecycle_idx";
DROP INDEX "PaymentCheckoutSession_gatewayEventId_key";
DROP INDEX "PaymentCheckoutSession_gatewayPaymentId_key";
DROP INDEX "PaymentCheckoutSession_gatewaySessionId_key";
DROP INDEX "PaymentCheckoutSession_idempotencyKey_key";
DROP TABLE "PaymentCheckoutSession";
DROP INDEX "Payment_gatewayOperationToken_key";
ALTER TABLE "Payment"
  DROP COLUMN "gatewayOperationStartedAt",
  DROP COLUMN "gatewayOperationKind",
  DROP COLUMN "gatewayOperationToken",
  DROP COLUMN "billRevision";
COMMIT;
```

PostgreSQL cannot remove only the `FULL_DISCOUNT` enum value after `ALTER TYPE
... ADD VALUE`, so that label remains even after the guarded down-path. Do not
edit applied migration files or mark these successful migrations rolled back in
Prisma history. A real schema reversal needs a new compensating migration and
matching schema/application changes; test it on a disposable local database.
