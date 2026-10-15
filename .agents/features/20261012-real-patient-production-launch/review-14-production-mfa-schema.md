---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 14: production MFA schema

- Plan: `plan-14-production-mfa-schema.md`, approved by the user on 2026-10-16.
- Spec: approved `spec.md` revision 5; D3, D8, D11-D12, AC2 and AC14.
- Reviewer: independent `mfa_schema_review` agent; did not implement Plan 14.
- Baseline: `e7982de6d9d53655326be94eb3594b9265ad8939`.
- Real local diff: modified `prompts.md` and the feature line in `tasks.md`; new Plan 14 and implementation report. No application, Prisma schema, or migration file changed locally. The hosted schema and Render maintenance setting are the operational changes under review.
- Expert skill: `migration` (review): checked expand-only SQL, the existing guarded rollback scripts, exact target, migration history, mixed-version state, and fail-closed maintenance. No other non-workflow repository skill matched this hosted schema operation.

## Round 1 (2026-10-16)

- Scope reviewed: all of Plan 14.
- Verdict: **pass** for the schema operation. This is not approval for application deployment or public cutover.

### Independent checks

| Check | Result |
| --- | --- |
| Render production service | Dashboard for `srv-db8f4lgm7kps73e5i4q0` displayed **Maintenance Mode Enabled**. Last successful live commit remained `94662fb`; the newer `e7982de` deploy was marked failed. |
| Render shell target | Read only the `DATABASE_URL` username, which was `postgres.khqovdlsgzjyfzmuckyy`, matching the approved production project. No password or connection string was printed. |
| Render shell Prisma status | `./node_modules/.bin/prisma migrate status` from the server directory reported 44 migrations and `Database schema is up to date!` against the configured Supabase pooler. |
| Supabase production migration rows | A read-only `SELECT` in project `khqovdlsgzjyfzmuckyy` returned exactly the two named MFA migrations, each `finished=true`, `rolled_back=false`. |
| Supabase production tables and foreign keys | A read-only catalog query returned `UserMfaFactor`, `UserMfaRecoveryCode`, `UserMfaSession`, and `UserMfaAttempt`; each had one foreign key to `public."User"`, named `*_userId_fkey`. |
| Production operational baseline | Counts-only SQL returned `User=0`, `Appointment=0`, `MedicalRequest=0`, and mapped `Payment=0`. No patient rows were viewed. |
| `git diff --check` | Passed, exit 0. |
| `npm run db:validate` | Passed, exit 0, with a fictional loopback `DATABASE_URL` placeholder; it made no database connection. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; existing large-chunk warning only. |

`npm run test` and `npm run test:e2e` were not run: Plan 14 changed no application code, and these suites need a separate local database/Clerk browser setup. Their absence is not evidence of hosted role behavior.

### Acceptance and traceability

| Plan task / criterion | Result | Evidence |
| --- | --- | --- |
| T14.1 / AC2, AC14: exact target and safe baseline | Met | Render shell username matched `khqovdlsgzjyfzmuckyy`; counts-only production query returned four zeroes; Render Maintenance Mode remained enabled. The pre-apply pending list is recorded in `impl-14-production-mfa-schema.md`; the reviewer could not reconstruct that prior state after application. |
| T14.2 / AC2: single Prisma apply | Met by implementation evidence plus independent post-state | `impl-14-production-mfa-schema.md` records one `prisma migrate deploy` invocation and both names applied. Independent Supabase history confirms both finished, with no rollback, but a post-state query cannot prove how many times the command was invoked. |
| T14.3 / AC2, AC14: schema and history verification | Met | Independent Supabase history and catalog queries found both migration rows, all four tables and their four `User` foreign keys; independent Prisma status reported current. Maintenance remained enabled. |
| D3, D8, D11-D12 | Preserved | Target is the dedicated production project; no development data was moved; SQL only expands MFA persistence; old live API remains behind maintenance. |

### Migration safety and scope

- The existing foundation SQL creates three MFA tables with indexes/checks and `User` foreign keys; the attempt-budget SQL creates the fourth table with a `User` foreign key. Their guarded rollback scripts refuse to drop nonempty security state. No rollback was run.
- The implementation report disclosed the first counts query's `PaymentRecord` SQL-name mistake (`42P01`) and its correction to the mapped `Payment` table before migration. Independent counts of the corrected table succeeded.
- The code diff contains no out-of-plan application changes. The only hosted setting change disclosed was enabling Render Maintenance Mode to satisfy the plan's closed-traffic precondition.

### Findings and limits

No blocker or major finding for Plan 14. The live API is still commit `94662fb`, and the `e7982de` deploy failed. Hosted MFA settings, production Clerk five-role behavior, backup/restore, payments, SMS, and public cutover remain unverified and outside this plan. Keep maintenance enabled; do not infer release readiness from this schema review.

Reviewer did not edit `tasks.md`; the parent implementer may mark the Plan 14 line approved after reading this verdict.
