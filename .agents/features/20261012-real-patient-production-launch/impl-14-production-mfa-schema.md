---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: approved
risk: high-risk
---

# Implementation 14: production MFA schema

- Plan: `plan-14-production-mfa-schema.md`, approved by the user on 2026-10-16.
- Scope: one hosted database migration operation; no application code, secrets, service deploy, or public traffic change beyond enabling maintenance mode.

## Outcome

1. Render's actual service setting showed Maintenance Mode **disabled** despite `render.yaml` saying enabled. Enabled it before the migration. A public request to `/api/health` afterward showed Render's maintenance page.
2. Rechecked the Render shell database username: `postgres.khqovdlsgzjyfzmuckyy`. `./node_modules/.bin/prisma migrate status` showed 44 local migrations and exactly `20261015120000_add_application_mfa_foundation` and `20261015123000_add_application_mfa_attempt_budget` pending.
3. Rechecked Supabase production counts: `User=0`, `Appointment=0`, `MedicalRequest=0`, mapped `Payment=0`. No patient rows were read.
4. Ran `./node_modules/.bin/prisma migrate deploy` once in `/opt/render/project/src/server`. It reported both named migrations applied and `All migrations have been successfully applied.`
5. Reran `prisma migrate status`: `Database schema is up to date!`. Independent Supabase SQL inspection found both `_prisma_migrations` rows with `finished=true`, `rolled_back=false`; `UserMfaFactor`, `UserMfaRecoveryCode`, `UserMfaSession`, and `UserMfaAttempt` all exist and each has one foreign key.

## Deviations and failed checks

- Maintenance was disabled in Render's live settings, so it was enabled before proceeding. It remains enabled.
- The first read-only baseline count query used Prisma model `PaymentRecord` instead of its mapped SQL table `Payment`; it failed with PostgreSQL `42P01`. The corrected read-only query succeeded with all four counts zero. No migration command was run until after this correction and all other preconditions passed.
- No application lint/build/test command was run because this plan changed only the hosted schema and Render's maintenance setting. The plan-specific Prisma and independent SQL checks above passed; `git diff --check` passed for the local report changes.

## Remaining gates

The live API still serves the older `94662fb` commit; reviewed Plan 13 commit `e7982de` is pushed but not deployed. MFA encryption key and matching client/server release settings are not verified on hosted services. Real Clerk five-role enrollment, sign-in, recovery, revocation, and protected-action checks are not done. Maintenance must remain enabled until these later gates and the separate cutover decision pass.
