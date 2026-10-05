---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: pass
risk: high-risk
---

# Review 1: Payment history and full-discount settlement

- Plan: `plan-1-foundation-and-zero-settlement.md`, approved for spec revision 2
- Spec: `spec.md` revision 2; accepted reverification decision 0001
- Reviewer: independent payment reviewer agent; did not implement these changes
- Baseline: `dd8a0f5`; code and docs are in the uncommitted working tree, while both new migrations and focused tests are untracked
- Diff scope: payment sections of `docs/proposed-project.md` and patient/secretary module docs; `server/prisma/schema.prisma`; both `20261004*` payment migrations; `server/src/services/staffOperationsService.js`; `server/src/services/paymentService.js`; `client/src/pages/patient/PaymentPage.jsx`; `client/src/pages/common/PaymentWorkspacePage.jsx`; `server/tests/integration/payment-foundation-flow.test.js`; `server/tests/integration/payment-checkout-migration-dry-run.js`; and `migration-rollback.md`

## Round 1 (2026-10-05)

- Scope reviewed: all of Plan 1, including the later added guarded rollback evidence
- Verdict: **pass** for the local implementation; production migration and live gateway behavior are unverified
- Expert skills: `sdd-review`, `migration` (legacy preservation, expansion, refusal guard and rollback review). The repository skill index/folder scan showed no additional matching review expert.

### Checks

| Command/evidence | Result |
| --- | --- |
| `npm run lint` | Reviewer ran; exit 0 before the latest focused test additions. |
| `npm run build` | Reviewer ran; exit 0, with the known chunk-size warning. |
| `npm run db:validate` | Reviewer ran; exit 0. |
| `git -c core.safecrlf=false diff --check -- <payment paths>` | Reviewer ran; exit 0. |
| `node tests/integration/payment-checkout-migration-dry-run.js` (server directory) | Coordinating implementer reported exit 0 against a random disposable local PostgreSQL schema. Reviewer inspected the script; did not rerun while the shared DB was in use. |
| `npm --prefix server run test:payment-foundation`, `npm --prefix server run test:payment-qr` | Earlier/coordinating task reports exit 0; not rerun by this reviewer to avoid DB contention. |
| `npm run test`, `npm run test:e2e` | Coordinating agent reports a prior full-suite exit 0 and 8 browser smoke passes; final combined run is separate. Browser smoke does not prove signed-in payment receipt. |

### Acceptance and traceability

| Criterion/task | Result and evidence |
| --- | --- |
| AC16 / T1.1 | Requirements and both role module descriptions now state net hosted charge, confirmed expiry, full discount and reconciliation (`docs/proposed-project.md:147-149`; relevant payment sections under `docs/modules/patient/modules.md` and `docs/modules/doctor-secretary/modules.md`). The user explicitly prioritized code before Markdown, so the plan's original order was superseded. |
| AC4 / T1.2 | Additive SQL backfills every non-null checkout ID/URL without assigning a present-day amount/currency/revision; paid legacy rows become pending `LEGACY_AMOUNT_UNKNOWN` (`server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/migration.sql:56-77`). A second additive migration adds the saved request JSON. Disposable dry-run script checks two legacy rows and nullable expectations (`server/tests/integration/payment-checkout-migration-dry-run.js:62-86`). |
| AC2, AC17 / T1.3 | Positive-subtotal full discount posts `VERIFIED`, `FULL_DISCOUNT`, PHP 0 paid, null `paidAt`, and a distinct audit in the bill transaction (`server/src/services/staffOperationsService.js:540-706,765-935`; `server/tests/integration/payment-foundation-flow.test.js:84-143`). No checkout is available for zero amount. Patient and secretary receipt copy identifies full discount rather than funds received. |
| AC13 / T1.4 | Bill posting and payment review audits are inside their local transactions (`server/src/services/staffOperationsService.js:700,929,1010`); forced audit failures leave posting/review unchanged (`server/tests/integration/payment-foundation-flow.test.js:173-208`). Later plan reviews recheck new history/evidence audits. |
| Rollback / T1.2 | `migration-rollback.md` documents export, count guard, compatible forward fix with live data, and conditional contraction. Disposable dry-run first proves the guard rejects live history and full-discount rows, then tests a zero-row contraction while preserving original `Payment` checkout IDs/URLs (`server/tests/integration/payment-checkout-migration-dry-run.js:88-147`). |

### Findings and limits

- No blocker or major finding after the rollback proof was added. The dry run uses a minimal pre-migration fixture and a disposable local schema; it does not establish full historical production-shape compatibility or authorize a production down migration.
- The rollback procedure deliberately keeps the expanded schema when live history or `FULL_DISCOUNT` rows exist. An actual production contraction needs a separately reviewed compensating migration and verified export; no production database was touched.
- Live PayMongo test mode and signed-in receipt rendering remain unverified. The scope includes adjacent archive and appointment edits by other plans; this review judges only the payment foundation paths listed above.
