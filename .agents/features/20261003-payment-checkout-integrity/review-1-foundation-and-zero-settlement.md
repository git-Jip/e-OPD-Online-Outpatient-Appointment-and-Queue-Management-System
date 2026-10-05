---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Payment history foundation and full-discount settlement

- Plan: `plan-1-foundation-and-zero-settlement.md`
- Spec revision: 2
- Round: 1
- Date: 2026-10-05
- Verdict: **changes-requested**

## Reviewer independence

I did not implement this work. It was built by an earlier session that left no
implementation report. I wrote nothing in this feature before reviewing it, and
I changed no code, test, config, spec or plan while reviewing.

## Baseline

**The baseline is unavailable in the usual sense.** Nothing in this working tree
is committed: `git status` shows most of `client/` and `server/` as `A` (staged
as added) with further unstaged modifications, and the two migrations for this
plan are **untracked** directories. `git diff` therefore spans several features
at once and cannot isolate this plan's work. I established what was built by
reading the tree directly against the plan.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run db:validate` | **pass** -- "The schema at prisma\schema.prisma is valid" |
| `npm run lint` | **pass**, exit 0, no output |
| `npm run build` | **pass**, built in 910ms |
| `npx prisma migrate status` | **"Database schema is up to date!"**, 40 migrations found, local Postgres at `localhost:5433` |
| `npm run test` (all 24 suites) | **pass, exit code 0** |
| `npm run test:payment-foundation` | **pass** -- "Payment foundation and atomic audit flow passed." |
| `npm run test:payment-qr` | **pass** |
| `npm run test:secretary` | **pass** |

The `Error: Forced PAYMONGO_CHECKOUT_EXCEPTION_REVIEWED audit failure`,
`Error: Forced PATIENT_RESTORED audit failure` and
`Error: Simulated lost checkout response` lines in the suite output are
**deliberate fixtures** from
`server/tests/integration/support/posted-bill-audit-failure.js:12`, which exist
to prove the rollback path. The suite exits 0.

`npm run test:e2e` was **not run**: it needs Clerk keys and an installed Chrome
channel, and this plan changes no client file.

## What was verified correct

Recorded because it is good work and a later round should not re-litigate it.

- **The backfill refuses to invent history.** `migration.sql` leaves
  `expectedAmountCentavos`, `expectedCurrency` and `billRevision` NULL for every
  legacy row, marks a paid legacy session `PAID_EXCEPTION` with
  `LEGACY_AMOUNT_UNKNOWN` and `reconciliationStatus = 'PENDING'`, and credits
  nothing. That is exactly D4 and the plan's own stop point, "Never silently
  assign the current bill amount to an old checkout".
- **The backfill cannot collide.** The new table carries four unique indexes but
  the INSERT guards only `gatewaySessionId`. That looked like a migration-abort
  risk; it is not. `paymongoCheckoutSessionId`, `paymongoPaymentId` and
  `paymongoWebhookEventId` are **already `@unique` on `PaymentRecord`**
  (`server/prisma/schema.prisma:757,759,763`) and the SELECT emits one row per
  Payment, so `gatewayPaymentId` and `gatewayEventId` cannot duplicate.
  `ON CONFLICT DO NOTHING` makes a re-run idempotent.
- **AC2 and AC17 are met and tested.**
  `server/src/services/staffOperationsService.js:615,653,841,879` set
  `FULL_DISCOUNT`; `:700,:929` write the distinct
  `PAYMENT_FULL_DISCOUNT_SETTLED` audit action.
  `server/tests/integration/payment-foundation-flow.test.js:97-106,126-133`
  asserts `VERIFIED`, `FULL_DISCOUNT`, `amountPaid 0`, `amountDue 0`,
  `paidAt null` and `paymongoCheckoutSessionId null` -- the last being the
  evidence that no gateway call was made.
- **AC13 is met.** `writeAudit(…, transaction)` at
  `staffOperationsService.js:707` and `:936` passes the transaction client into
  the local wrapper, whose signature is
  `writeAudit(userId, action, entityType, entityId, values, database = prisma)`
  at `:156`. The audit insert is therefore inside the transaction, and the
  forced-failure fixtures prove the local state rolls back.
- **AC4's structure is present.** `PaymentCheckoutSession`
  (`schema.prisma:795-824`) carries the expected amount, currency and bill
  revision, the gateway identifiers, the lifecycle and the reconciliation
  evidence, with the payment link and the three indexes the plan described.

## Findings

### Blocker 1 -- the migration has no documented rollback

`server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/`
contains only `migration.sql`. There is no rollback file and no rollback section
in any document; searching `docs/` and `server/prisma/migrations/` for
"rollback" returns only an unrelated 2026-09-25 migration.

This is required three separate ways:

- Plan 1 Phase 1: "Write an additive SQL migration **and a documented
  data-preserving rollback sequence**."
- Plan 1 Acceptance: "additive data-preserving migration **and rollback
  procedure**."
- `.agents/rules/project.md`: "Database changes: additive migrations **with a
  rollback**, applied locally only."

**Required fix.** Add a documented rollback sequence covering both migrations,
in the correct order: drop the two foreign keys, then the seven indexes, then
`PaymentCheckoutSession`, then the four `Payment` columns and the unique index
on `gatewayOperationToken`.

It must also state plainly that **`ALTER TYPE "PaymentMethod" ADD VALUE
'FULL_DISCOUNT'` cannot be reversed**: PostgreSQL provides no `DROP VALUE`, so
the enum value is permanent once committed. A rollback document that implies
full reversibility would be wrong. Say what is recoverable and what is not, and
note that any row already written with `method = 'FULL_DISCOUNT'` must be dealt
with before the column's meaning changes.

### Blocker 2 -- AC16 is not met; the documentation task was skipped

Plan 1 T1.1 is the plan's **first** task and its evidence is "doc diff review
**before code**". It required updating `docs/proposed-project.md` and the
affected patient and secretary payment module docs for four things. None of the
four is present:

| Required | Found |
| --- | --- |
| Exact positive hosted net amount and currency | Absent. `docs/proposed-project.md:91` still describes only the QR exact-amount rule and hosted checkout generally. |
| Zero-balance full-discount settlement | **Absent entirely.** No match for "full discount", "fully offset", "zero balance" or "PHP 0" anywhere in `docs/`. |
| Gateway expiry before conflicts | Absent. |
| Outside-app reconciliation notes | Absent. The only two "reconcil" matches in `docs/proposed-project.md` (`:166`, `:306`) are about merging duplicate **patient records**, not payments. `docs/modules/doctor-secretary/modules.md` contains **zero** mentions, although D6 places reconciliation in the secretary's workspace. |

**Required fix.** Make the four documentation updates. This matters beyond
process: `docs/proposed-project.md` is the scope of record, and `FULL_DISCOUNT`
is now a payment method that can mark a bill verified with no money received.
That is a financial behaviour no document currently describes.

### Major 3 -- no implementation report exists, and `tasks.md` is false

`.agents/rules/sdd-workflow.md` requires `impl-N-<slug>.md` per plan. The
feature folder holds only `spec.md`, `design.md`, `plan-1..4` and `prompts.md`.

`.agents/state/tasks.md` currently asserts this feature has "no application code
changed", contradicted by two applied migrations, a new model, reconciliation
routes and large diffs in `paymentService.js` and `staffOperationsService.js`.

The practical cost is that I could not check deviations, could not know which
checks were run or when, and had to reconstruct scope from the tree.

**Required fix.** Write `impl-1-foundation-and-zero-settlement.md` recording
what was actually built, any deviations from the plan, and real check results.
Correct the `tasks.md` line.

### Major 4 -- plans 2, 3 and 4 are also built, unreviewed, and share these files

- `server/src/routes/doctorModuleRoutes.js:127,132` expose
  `/payments/reconciliation` and `/payments/reconciliation/:id/review` -- plan 4
  and D10.
- `client/src/pages/common/PaymentWorkspacePage.jsx` and
  `client/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx` contain
  reconciliation UI -- plan 4 and D6.
- `server/src/services/paymentService.js:245,253,357,398-399` implement the
  `PREPARING` / `PAID` / `PAID_EXCEPTION` lifecycle -- plan 2.

A `pass` on plan 1 therefore **cannot be isolated**. `/sdd-ship` commits by
explicit path, and these plans share `server/prisma/schema.prisma`,
`server/src/services/paymentService.js` and
`server/src/services/staffOperationsService.js`. Shipping "plan 1" would carry
unreviewed financial code for three other plans into the same commit.

**Required fix.** Either review plans 2-4 before anything here ships, or have
the implementer state exactly which paths belong to plan 1 -- while accepting
that the three shared files cannot be split. My recommendation is to review
2-4, because the shared files make the alternative mostly fictional.

### Minor 5 -- lifecycle and reconciliation status are unvalidated strings

`schema.prisma:805` `lifecycle String @default("PREPARING") @db.VarChar(30)` and
`:812` `reconciliationStatus String? @db.VarChar(20)` carry the values
`PREPARING`, `PAID`, `PAID_EXCEPTION`, `LEGACY_UNVERIFIED` and `PENDING` as
magic strings with no database or type-level validation, on a table that records
money that may have been taken.

The codebase uses Prisma enums extensively for exactly this
(`PaymentMethod`, `PaymentStatus`, `NotificationType`, `NotificationChannel`). A
typo in a lifecycle comparison such as `paymentService.js:398` fails silently and
would read as "not an exception".

Not a blocker: the behaviour is correct today and the suites cover it. Worth a
follow-up before this table grows more consumers.

### Minor 6 -- schema formatting drift

`schema.prisma:801-802` (`idempotencyKey`, `requestPayload`) are indented four
spaces where every other field in the model uses two. `npx prisma format` fixes
it.

## Acceptance criteria mapping

| AC | Plan task | Verdict | Evidence |
| --- | --- | --- | --- |
| AC2 | T1.3 | **met** | `staffOperationsService.js:615,653,841,879`; `payment-foundation-flow.test.js:97-100,126-128` |
| AC4 | T1.2 | **met in structure** | `schema.prisma:795-824`; backfill in `migration.sql`. Its rollback requirement is Blocker 1. |
| AC13 | T1.4 | **met** | `staffOperationsService.js:707,936` pass the transaction; forced-failure fixtures pass |
| AC16 | T1.1 | **NOT MET** | Blocker 2 -- none of the four required documentation updates exists |
| AC17 | T1.3 | **met** | distinct `PAYMENT_FULL_DISCOUNT_SETTLED` audit action; `amountPaid 0`, `paidAt null` asserted |

## Unverified

- **The migration's rollback was not exercised**, because none is documented to
  exercise. T1.2's evidence line requires a "down-path review"; there is no down
  path to review.
- **The backfill was not observed against real legacy rows.** The local database
  reports the migration applied, but I did not confirm it encountered any
  pre-existing `paymongoCheckoutSessionId` values, so the `PAID_EXCEPTION`
  branch may never have executed on real data.
- `npm run test:e2e` was not run: no client file in this plan, and it needs
  Clerk keys and an installed Chrome channel.
- Whether the earlier session applied the migration to anything other than the
  local database. `prisma migrate status` reports only `localhost:5433`, and I
  have no evidence of a non-local apply -- but no evidence against it either.

## Verdict

**changes-requested.** Two blockers: the migration has no documented rollback
(Blocker 1), and the plan's first task, the documentation that defines what
`FULL_DISCOUNT` means, was never done (Blocker 2). Two majors: there is no
implementation report and `tasks.md` is false (Major 3), and three further
unreviewed plans share these files so this cannot ship in isolation (Major 4).

The code itself is in good shape. The settlement logic, the audit atomicity and
the deliberately-uncertain backfill are all correct, and every check I ran
passes. What is missing is the paperwork that makes a financial migration safe
to commit -- which is precisely what was being asked for here, since the reason
for this review was to settle the schema so another feature can add its own
migration.

Next step: `/sdd-implement` for a fix round addressing Blockers 1 and 2 and
Major 3, and a decision from the user on Major 4.
