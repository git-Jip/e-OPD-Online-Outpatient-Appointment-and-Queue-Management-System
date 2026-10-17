---
artifact: implementation
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Payment foundation and full-discount settlement

- Plan: `plan-1-foundation-and-zero-settlement.md`
- Part: Review 1 fixes; original application implementation predates this report
- Date: 2026-10-14
- Spec revision: 2

## Summary

The existing implementation has checkout history, zero-amount full-discount settlement, and atomic payment audit writes. This fix round documents the exact payment rules, adds a guarded rollback procedure for the two checkout-history migrations, and proves that procedure in an isolated local PostgreSQL schema. No production database, PayMongo charge, or patient record was changed for this plan.

## Files changed in this fix round

| File | Change |
| --- | --- |
| `docs/proposed-project.md` | Exact PHP hosted amount, full-discount settlement, gateway expiry, exception review. |
| `docs/modules/patient/modules.md` | Patient checkout and full-discount rules; corrected exact-amount wording. |
| `docs/modules/doctor-secretary/modules.md` | Secretary exception and expiry rules; corrected short-payment wording. |
| `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/ROLLBACK.md` | Guarded reverse DDL for both migrations; data and enum limits. |
| `server/tests/integration/payment-rollback.test.js` | Isolated local-schema legacy backfill and guarded rollback proof. |
| `server/package.json` | Manual `test:payment-rollback` command. |

## Deviations and limits

- The original code and migrations were built before this report; their original implementer did not record checks or deviations. This report does not invent that history.
- The rollback refuses to drop tables or columns if checkout history, full-discount rows, or nondefault gateway-operation state exists. A data-bearing environment needs preservation/reconciliation and a separate compensating migration. PostgreSQL cannot remove the committed `FULL_DISCOUNT` enum label in place.
- Plans 2–4 share payment files and remain unreviewed. Plan 1 cannot ship alone.

## Checks actually run on 2026-10-14

| Command | Result |
| --- | --- |
| `npm run lint` | Passed. |
| `npm run build` | Passed; existing large-chunk warning. |
| `npm run db:validate` | Passed. |
| `npm run db:generate` | Passed; Prisma Client 7.10.0 generated. |
| `npx prisma migrate status` (server) | Passed; 40 local migrations, schema up to date. |
| `npm --prefix server run test:payment-rollback` | Passed in generated isolated local schema; active and paid legacy references, guard cases, and empty rollback checked. |
| `npm --prefix server run test:payment-foundation` | Passed. |
| `npm --prefix server run test:payment-qr` | Passed. Intentional simulated failure responses appear in output. |
| `npm --prefix server run test:secretary` | Passed. |
| `npm run test:e2e` | Passed: 33 tests. |
| `npm run test` | First run failed in `patient-record-claim-flow.test.js:609` with P2003; second run stopped at the staff search's first-result assertion. After two isolated fixture fixes, the full chain passed (25 suites). Both faulty assertions were present in HEAD. |
| `git diff --check` | Passed; Git emitted line-ending warnings only. |

## Manual checks and reviewer notes

- An independent read-only reviewer confirmed the previous rollback and AC16 documentation blockers are cleared after the wording corrections. This is not a review of plans 2–4.
- No live payment, production database rollback, or medical-record cutover was tested. The isolated rollback test uses a minimal schema and does not prove a full production rollback.
- Expert skills applied: `sdd-implement`, `migration`.

## Fix round 2 (Review 2)

- Added pre-migration active and paid checkout references to the isolated local proof. The migration retains gateway IDs and URLs, leaves unprovable expected amount/currency/revision null, and sends the paid row to `PAID_EXCEPTION` with pending reconciliation. Guarded rollback preserves both rows.
- Fixed two pre-existing test isolation faults outside payment code: record-claim cleanup now scopes walk-ins to its doctor, and staff search uses a unique name plus patient ID instead of assuming the first result. Focused tests and the full 25-suite chain passed after these corrections.
- Plans 2–4 still need independent reviews before the shared payment code can ship.
