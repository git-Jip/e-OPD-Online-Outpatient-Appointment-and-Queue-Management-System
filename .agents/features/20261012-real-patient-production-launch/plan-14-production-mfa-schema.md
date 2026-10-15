---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 14: apply the existing MFA schema to production

- Feature: `spec.md`, approved revision 5; decisions D3, D8, D11–D12; AC2 and AC14.
- Depends on: reviewed and pushed Plans 10–13. This is one guarded database operation, not a public rollout.
- Target: Supabase project `khqovdlsgzjyfzmuckyy` through the paid Render API shell.
- Approved by the user on 2026-10-16 for the single hosted migration operation.

## Evidence

- `server/prisma/migrations/20261015120000_add_application_mfa_foundation/migration.sql:1` adds three MFA tables, indexes, and foreign keys; its `rollback.sql:1` refuses to drop enrolled data.
- `server/prisma/migrations/20261015123000_add_application_mfa_attempt_budget/migration.sql:1` adds the fourth MFA table and a foreign key.
- `server/prisma.config.ts:1-12` reads `DATABASE_URL`; `render.yaml:6-13` runs the server from `server` with maintenance mode enabled and automatic deploys off.
- Read-only production checks on 2026-10-16: Render shell `DATABASE_URL` username resolves to `postgres.khqovdlsgzjyfzmuckyy`; `prisma migrate status` finds 44 local migrations and exactly the two above pending. Supabase `_prisma_migrations` has neither row; all four MFA tables are absent. `User`, `Appointment`, `MedicalRequest`, and mapped `Payment` each have zero rows.

## Operation

1. Recheck the Render shell target project and `prisma migrate status`. Stop if the target or pending list changed, the API is no longer in maintenance mode, or operational rows have appeared.
2. From `/opt/render/project/src/server`, run the installed CLI once: `./node_modules/.bin/prisma migrate deploy`. Do not use `migrate dev`, `db push`, SQL-editor DDL, or manual inserts into `_prisma_migrations`.
3. Verify `prisma migrate status` reports no pending migrations. Independently read `_prisma_migrations` for both finished and not rolled-back rows and confirm the four tables and their foreign keys exist. Record only names and counts, no patient data or credentials.
4. If the command fails or verification differs, leave public traffic closed, preserve database state, and diagnose the failed migration before any retry or `migrate resolve`. Do not run rollback SQL automatically. No application deploy, secret change, or public traffic in this plan.

## Traceability and acceptance

| Task | Criterion | Evidence |
| --- | --- | --- |
| T14.1 target and baseline recheck | AC2, AC14 | Project ref, exact pending list, zero operational counts |
| T14.2 single Prisma apply | AC2 | CLI exit and migration names |
| T14.3 independent verification | AC2, AC14 | Migration rows, four tables, foreign keys, no pending migrations |

Out of scope: any fictional data import, Clerk identity migration, API/client deployment, public registration, live payment or SMS, and public cutover. The spec's remaining ACs stay with later rollout checks. Existing `design.md` defines the closed-traffic rollback contract.

Expert skill: `migration` — preserve mixed-version compatibility, stop on partial failure, and do not drop enrolled data. The skill's normal local-only migration guidance is narrowed by the user's explicit production rollout request; this plan still requires separate approval before the hosted write.
