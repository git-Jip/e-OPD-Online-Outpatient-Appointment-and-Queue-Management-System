---
artifact: implementation
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: approved
risk: high-risk
---

# Implementation 1: Payment history and full-discount settlement

- Plan: `plan-1-foundation-and-zero-settlement.md`
- Part: all; guarded rollback dry run completed
- Date: 2026-10-05
- Spec revision: 2
- Plan approval: user, 2026-10-03

## Summary

The additive migration retains each hosted checkout and backfills existing checkout references without inventing their original amount or currency. A positive-subtotal bill fully offset by discounts settles as `VERIFIED` with method `FULL_DISCOUNT`, PHP 0 received, and a distinct audit entry. Bill posting and secretary review now keep the required audit insert in the same local transaction as the state change.

## Files changed

| File | Change |
| --- | --- |
| `docs/proposed-project.md`, `docs/modules/patient/modules.md`, `docs/modules/doctor-secretary/modules.md` | Record exact hosted charges, expiry, full-discount settlement, and reconciliation rules. |
| `server/prisma/schema.prisma`, `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/migration.sql`, `server/prisma/migrations/20261004110000_checkout_request_payload/migration.sql` | Add `FULL_DISCOUNT`, bill revision and operation fields, checkout history, legacy backfill, and persisted request payload. |
| `server/src/services/staffOperationsService.js`, `server/src/services/paymentService.js` | Settle fully discounted bills, retain checkout history, and keep payment audit writes atomic. |
| `client/src/pages/patient/PaymentPage.jsx`, `server/tests/integration/payment-foundation-flow.test.js`, `server/tests/integration/secretary-payment-qr-flow.test.js` | Show the full-discount method and cover zero settlement, history, and audit rollback. |
| `server/tests/integration/payment-checkout-migration-dry-run.js`, `migration-rollback.md` | Exercise both SQL migrations on a disposable local schema and document the data-preserving rollback guard. |

## Deviations from the plan

- The user prioritized code before Markdown, so the two role module descriptions were synchronized afterward on 2026-10-05. Their final wording now follows AC16; the plan's intended order was not followed.
- The second additive migration stores the exact request body for safe checkout replay. No destructive migration was added.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | Passed, exit 0, observed in this task after the concurrent checkout fix. |
| `npm --prefix server run test:payment-qr` | Passed, exit 0, observed in this task after the concurrent checkout fix. |
| `npm run build`, `npm run db:validate`, `npm run test:e2e` | Coordinating agent reported exit 0, exit 0, and 8 passed respectively in this branch on 2026-10-05. |
| `npm run db:generate`, local migration application, `npm --prefix server run test:payment-foundation` | Earlier task evidence records completion/pass; exact output was not rechecked while writing this report. |
| `node tests/integration/payment-checkout-migration-dry-run.js` (from `server`) | Passed, exit 0 on 2026-10-05. Legacy IDs/URLs remained, unknown expectations stayed null, `FULL_DISCOUNT` and `requestPayload` were available, guarded rollback refused contraction with live data, and zero-row contraction preserved original `Payment` references. The random local schema was removed. |
| `npm run check` | Passed, exit 0 in the coordinating task on 2026-10-05 after the final pagination and payment test changes; lint, build, db:validate, all server suites, and Playwright 8 passed. |

No pre-existing failure was proved on the previous commit. The first full-suite attempts exposed test fixtures and a report-download defect that were addressed separately; this report does not call them pre-existing.

## Manual checks

- Done: read the migration SQL, schema, test assertions, and affected role documentation.
- Not done: live PayMongo test-mode checkout, production database migration, destructive schema contraction, and signed-in receipt review. The rollback procedure deliberately refuses contraction while checkout history or `FULL_DISCOUNT` bills remain.

## Notes for the reviewer

- Confirm the migration backfills every non-null legacy session ID and routes unknown paid legacy amounts to reconciliation. Check the `requestPayload` migration against the generated Prisma client.
- The foundation test asserts PHP 0 paid, no gateway session, a distinct audit, medical-request bill eligibility, and rollback when audit insertion fails.
- `migration-rollback.md` records the safe rollback sequence. The disposable local dry run proves backfill, refusal with live data, and zero-row contraction. It does not prove production rollback or old-client compatibility with `FULL_DISCOUNT` rows.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: none observed in this branch.
- Review rounds: one independent pass recorded in `review-1-foundation-and-zero-settlement.md`.
- Automated acceptance coverage: AC2, AC4, AC13, and AC17 have focused assertions; AC16 is documented but needs independent review.
- Escaped defects: none identified in the independent local review; live PayMongo and production migration remain unverified.
