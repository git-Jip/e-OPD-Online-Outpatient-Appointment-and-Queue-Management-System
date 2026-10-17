---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: pass
risk: high-risk
---

# Review 3: Payment history foundation and full-discount settlement

- Plan: `plan-1-foundation-and-zero-settlement.md`
- Spec revision: 2
- Date: 2026-10-14
- Verdict: **pass for Plan 1; the shared payment feature must not ship until Plans 2–4 pass independent review**

## Independence and scope

I did not implement this fix round and changed no application code, tests, configuration, spec, plan, or implementation report. The baseline is HEAD `48b0cc7`: Plan 1's application implementation is already committed there, so its original isolated diff is unavailable. This round inspected the current code, the untracked rollback proof and procedure, the documentation diff, the two fixture-test diffs, the implementation report, and Reviews 1–2. Unrelated auth, storage, and manuscript work in the working tree is excluded. Expert skill applied: `migration` (review).

## Checks

| Check | Result |
| --- | --- |
| `npm --prefix server run test:payment-rollback` | Passed on an isolated local schema. |
| `npm --prefix server run test:payment-foundation` | Passed. |
| `npm --prefix server run test:record-claim` | Passed. |
| `npm --prefix server run test:staff` | Passed. |
| `npm run lint` | Passed. |
| `npm run build` | Passed; Vite's >500 kB chunk warning remains. |
| `npm run db:validate` | Passed. |
| `git diff --check` | Passed; Git emitted line-ending warnings. |
| `npm run test` | The implementer reran the full 25-suite chain with exit 0 after the fixture fixes; I inspected its saved output at `%TEMP%\eopd-full-test-20261014.log`, which ends with the administrator suite passing. I did not rerun the entire chain. |
| `npm run test:e2e`, `npm run db:generate`, local `prisma migrate status`, other focused payment suites | Passed in Review 2 before this test-only fix round; not rerun here. |

## Review 2 findings

| Finding | Result | Evidence |
| --- | --- | --- |
| F1: no legacy-row migration dry run | **Resolved.** | `server/tests/integration/payment-rollback.test.js:58-99` inserts active and paid legacy Payment rows before applying migration 1, retains session IDs and URLs, leaves unknown expected amount/currency/revision null, and routes the paid row to `PAID_EXCEPTION` / `LEGACY_AMOUNT_UNKNOWN` / `PENDING`. The rejected rollback leaves both legacy rows and the additional history row intact (`:102-114`). The focused proof passed. |
| F2: full test failure in record-claim cleanup | **Resolved on the current tree.** | `server/tests/integration/patient-record-claim-flow.test.js:581-588` limits walk-in cleanup to this test's doctor; `server/tests/integration/staff-flow.test.js:12,272-282,474` uses a unique patient name and selects the matching ID rather than assuming the first search result. Both focused suites passed and the subsequent full suite completed. The fixture failures were not shown to be payment regressions. |
| F3: Plans 2–4 share unreviewed financial code | **Still a feature-level release hold.** | `server/src/services/paymentService.js`, `server/src/services/staffOperationsService.js`, and `server/prisma/schema.prisma` contain work for several plans. Plan 1's acceptance can be judged independently, but shipping those shared files would include unreviewed Plans 2–4. Review each plan before committing or deploying this payment feature. |

## Plan 1 acceptance and traceability

| Task / AC | Result | Evidence |
| --- | --- | --- |
| T1.1 / AC16 | Met in current text. Original before-code timing cannot be reconstructed. | `docs/proposed-project.md:141,147-149`, `docs/modules/patient/modules.md:164,168`, `docs/modules/doctor-secretary/modules.md:253-255` specify exact PHP hosted charge, PHP 0 full discount, expiry before conflict, and outside-app review note. QR remains separate. |
| T1.2 / AC4 | Met. | `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/migration.sql` backfills legacy checkout references without inventing amount or bill revision. The local legacy-row proof passed. `ROLLBACK.md` refuses destructive reversal when history, full-discount rows, or new gateway state exist, and states the enum limitation. |
| T1.3 / AC2, AC17 | Met. | `server/src/services/staffOperationsService.js:545-555,615,653,700,771-781,841,879,929` and `server/tests/integration/payment-foundation-flow.test.js:97-134` show `FULL_DISCOUNT`, verified PHP 0 received, a distinct audit entry, and no checkout session. |
| T1.4 / AC13 | Met for Plan 1 local writes. | `server/src/services/staffOperationsService.js:156,700,929` passes the transaction to required audit writes; forced audit failure tests in the payment foundation suite passed. Later plans must verify their new writes. |

## Scope and remaining checks

The two fixture-test changes are outside Plan 1 behavior but were needed to remove unrelated local-test interference and establish a green project gate. They do not change application behavior. Review 1's minor lifecycle-string and Prisma-formatting observations remain nonblocking. No live PayMongo expiry, paid race, production rollback, or real-record cutover was tested. The isolated rollback test proves its guarded local sequence, not a production data reversal.

**Plan 1 passes this review.** Next step: independently review Plans 2–4, including their shared payment files, before shipping any payment feature code. Do not treat this Plan 1 pass as release approval for the complete feature.
