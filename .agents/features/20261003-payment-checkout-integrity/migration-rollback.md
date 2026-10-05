# Checkout-history migration: preservation and rollback

The two additive migrations are `20261004090000_add_checkout_history_and_full_discount` and `20261004110000_checkout_request_payload`. They leave the existing mutable `Payment` checkout columns in place. The backfill copies each existing checkout ID and URL into history with **unknown** expected amount, currency, and bill revision. Paid legacy rows require reconciliation.

## Safe rollback sequence

1. Stop new hosted checkout, payment posting, and webhook processing at the application boundary. Keep the expanded schema while deciding how to handle any in-flight PayMongo sessions.
2. Export and securely retain `PaymentCheckoutSession` and the affected `Payment` rows, including `id`, `method`, checkout identifiers, bill revision, operation token, paid amount, status, and audit references. Verify row counts and restore the export into a disposable local database before relying on it. Do not commit the export.
3. Run the guard below. If either query returns a nonzero count, **stop the schema rollback**. Deploy a compatible forward fix that continues to understand checkout history and `FULL_DISCOUNT`; an old client cannot safely infer legacy amounts or read a fully discounted bill as cash.

```sql
SELECT count(*) AS checkout_history_rows FROM "PaymentCheckoutSession";
SELECT count(*) AS full_discount_rows FROM "Payment" WHERE "method" = 'FULL_DISCOUNT';
```

4. Only when both counts are zero, no checkout operation is in flight, the export is verified, and a compatible application version is ready, use a separately reviewed compensating migration to remove `PaymentCheckoutSession`, `gatewayOperationToken`, `gatewayOperationKind`, `gatewayOperationStartedAt`, and `billRevision`. `requestPayload` leaves with the history table. Rebuild the `PaymentMethod` enum without `FULL_DISCOUNT` only after confirming no row uses it. Do not delete the original `Payment` checkout references or audit trail. Keep the export for recovery. The disposable test exercises this zero-row SQL path; it is **not** a production down migration to run unreviewed.
5. Verify original payment row counts, checkout references, and audit rows before resuming payment writes. If any check differs, restore the export and use the expanded schema with the compatible application.

This is deliberately a guarded rollback. Removing the new table or enum while it contains live history or full-discount bills would lose payment evidence or misstate received money. The schema must remain expanded in that case.

## Local dry run, 2026-10-05

`node tests/integration/payment-checkout-migration-dry-run.js` ran against a random disposable schema in the local `e_opd` PostgreSQL database and removed that schema afterward. It applied both exact migration SQL files to a minimal pre-migration fixture. The fixture had one paid and one active legacy checkout. Both IDs and URLs were retained; expected amount, currency, and revision remained null. The paid legacy row became a pending `LEGACY_AMOUNT_UNKNOWN` exception. `FULL_DISCOUNT` and `requestPayload` were available. A guarded destructive rollback raised the expected error with history and a full-discount row present, and both history rows remained afterward. The test then copied the history rows into an in-memory export, removed the disposable history and full-discount rows, proved both counts zero, and exercised the table/column/enum contraction SQL. The original `Payment` checkout IDs and URLs remained. The command exited 0. No production database or PayMongo account was accessed.
