---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 2: Payment history foundation and full-discount settlement

- Plan: `plan-1-foundation-and-zero-settlement.md`
- Spec revision: 2
- Round: 2
- Date: 2026-10-14
- Verdict: **changes-requested**

## Independence and scope

I did not implement this fix round and changed no application code, test, configuration, spec, plan, or implementation report. The baseline for this fix round is HEAD `48b0cc7`: the payment schema and service implementation were already committed and were reviewed in round 1. The current uncommitted payment-specific diff is in `docs/proposed-project.md`, the patient and secretary module docs, `server/package.json` (the rollback test script), and the untracked `ROLLBACK.md`, `payment-rollback.test.js`, and implementation report. Other unrelated auth, storage, and document edits are present in the working tree and are excluded from this review. The exact pre-fix application-code baseline is unavailable; this round relies on current code inspection and review 1 for its earlier findings.

Expert skill applied: `migration` (review). The guarded down-path and its local proof preserve nonempty checkout and full-discount data by refusing destructive reversal. The live migration/cutover path remains unverified.

## Checks run by this reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Pass. |
| `npm run build` | Pass; Vite reported a >500 kB chunk warning. |
| `npm run db:validate` | Pass. |
| `npm run db:generate` | Pass; Prisma Client 7.10.0 generated. |
| `npx prisma migrate status` in `server` | Pass; 40 migrations and schema up to date on local `localhost:5433`. |
| `npm --prefix server run test:payment-rollback` | Pass; guarded reversal in a generated isolated local schema. |
| `npm --prefix server run test:payment-foundation` | Pass. |
| `npm --prefix server run test:payment-qr` | Pass; simulated error responses are intentional fixtures. |
| `npm --prefix server run test:secretary` | Pass. |
| `npm run test:e2e` | Pass; 33 tests. |
| `npm run test` | **Fail** at `server/tests/integration/patient-record-claim-flow.test.js:609`: cleanup `prisma.user.deleteMany()` raises P2003 on `Appointment_patientId_fkey` after the test's functional assertions. This failure's baseline is unconfirmed. The chain stops before later suites. |
| `git diff --check` | Pass; Git displayed line-ending warnings. |

## Prior findings and acceptance

| Plan task / AC | Result | Evidence |
| --- | --- | --- |
| T1.1 / AC16 | **Met in current text.** Timing of the original “before implementation” step cannot be reconstructed. | `docs/proposed-project.md:141,147-149`, `docs/modules/patient/modules.md:165,168`, and `docs/modules/doctor-secretary/modules.md:253,255` now describe exact PHP hosted net amount, PHP 0 `FULL_DISCOUNT`, expiry before conflict, and assigned-secretary outside-app reconciliation. They distinguish QR behavior. The older patient sentence saying a payment merely “covers” the bill was corrected. |
| T1.2 / AC4 | **Structure and guarded rollback met; migration backfill proof incomplete.** | `server/prisma/schema.prisma:795-824` and the first migration preserve expected amount/currency/lifecycle fields and backfill legacy session IDs without inventing amount. `ROLLBACK.md` covers both migrations and correctly leaves the `FULL_DISCOUNT` enum label in place. `payment-rollback.test.js` proves refusal with history, full discount, and new gateway state, then reversal when empty. Finding F1 covers the missing pre-migration legacy-row dry run. |
| T1.3 / AC2, AC17 | **Met.** | `server/src/services/staffOperationsService.js:615,653,700,841,879,929` and `payment-foundation-flow.test.js:97-134` show verified `FULL_DISCOUNT`, PHP 0 received, distinct audit entry, and no checkout session. |
| T1.4 / AC13 | **Met for Plan 1 writes.** | `server/src/services/staffOperationsService.js:156,707,936` passes the transaction client to required audit writes; forced audit-failure integration cases pass. Later plans must recheck their new writes. |
| Earlier Blocker 1 | **Cleared.** | `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/ROLLBACK.md` has the guarded reverse order for both migrations, a refusal for data-bearing state, and the enum limitation. Local rollback test passes. |
| Earlier Blocker 2 | **Cleared.** | AC16 documentation appears in the three required documents. |
| Earlier Major 3 | **Cleared.** | `impl-1-foundation-and-zero-settlement.md` records work and real checks; this feature's `tasks.md` line no longer says no code changed. |
| Earlier Major 4 | **Still open as F3.** | Plans 2–4 remain built but unreviewed and share payment files. |

## Findings

| # | Severity | Finding and evidence | Required fix |
| --- | --- | --- | --- |
| F1 | Major | The approved Plan 1 Phase 3 calls for a migration **backfill dry run with legacy references**. `server/tests/integration/payment-rollback.test.js` applies both migrations before inserting a Payment row (its first `INSERT INTO "Payment"` is after `client.query(firstMigration)`), so the migration's backfill `INSERT ... SELECT` never sees an existing checkout ID. Other payment tests create `LEGACY_UNVERIFIED` history rows directly (`payment-foundation-flow.test.js:157-163`, `secretary-payment-qr-flow.test.js:683-698`), not through the migration. | In the isolated local migration proof, insert at least an active and a paid pre-migration Payment with old checkout IDs before applying migration 1; assert both history rows retain the IDs, leave unprovable expected amount/currency/revision null, and route the paid row to `PAID_EXCEPTION` / `LEGACY_AMOUNT_UNKNOWN` / `PENDING`. Re-run the proof and ensure rollback refusal preserves those rows. |
| F2 | Major review gate | The full project test command fails at `server/tests/integration/patient-record-claim-flow.test.js:609` on P2003. The fixture query at `:581` includes all `walkin.` staff-registered users, while appointment cleanup at `:606` is limited to one `doctorId`; this is a plausible unrelated cause, not a proven baseline. | Isolate the local fixture failure in its own scope, establish whether it fails on the relevant baseline, and make `npm run test` pass or prove a pre-existing reason. Do not attribute it to payment code without evidence. |
| F3 | Major release gate | Plans 2–4 are already built and unreviewed. They share `server/prisma/schema.prisma`, `server/src/services/paymentService.js`, and `server/src/services/staffOperationsService.js` with Plan 1, so a Plan 1-only commit would carry unreviewed financial behavior (review 1, Major 4). | Independently review Plans 2–4 against spec r2 before shipping this shared code. Do not ship Plan 1 alone. |

Review 1's minor lifecycle-string and Prisma formatting findings remain nonblocking. No production gateway payment, production rollback, or real-record migration was attempted or verified.

## Verdict and next step

**Changes requested.** The original rollback, documentation, and missing-report findings are resolved. Plan 1 still needs the specified migration backfill proof, a green or baseline-proven full test gate, and independent review of the shared-file Plans 2–4 before any payment feature code ships. Next: `/sdd-implement` for F1; isolate F2 separately; then `/sdd-review` this plan and Plans 2–4.
