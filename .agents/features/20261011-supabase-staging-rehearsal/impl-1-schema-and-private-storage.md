---
artifact: implementation
schema: 1
feature: 20261011-supabase-staging-rehearsal
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Isolated Supabase staging rehearsal

- Plan: `plan-1-schema-and-private-storage.md`
- Part: all
- Date: 2026-10-11
- Spec revision: 1
- Expert skills: migration, verify-and-stop, investigate-first

## Summary

The user-created `e-opd-staging` project in Singapore now has all 42 reviewed Prisma migrations, the five application roles, eleven permissions, seventeen default role-permission links, and an empty private medical document bucket. Staging has zero users, patient profiles, and appointments. No local data or files were transferred, and no application code was changed.

## Files changed

| File | Change |
| --- | --- |
| `docs/SUPABASE_MIGRATION_SCOPE.md` | Record scope, backup evidence, staging project, actual rehearsal results, failures, and remaining production connection-security work. |
| `docs/SUPABASE_READINESS.md` | Correct hosted migration command and document direct versus Session pooler access and certificate verification. |
| `.agents/features/20261011-supabase-staging-rehearsal/` | Add approved spec, design, plan, prompts, and this factual report. |
| `.agents/state/tasks.md` | Record staging plan status and checks. |

No schema, migration, seed, client, server, or environment file was edited. The temporary password form and command helpers were created outside the repository under the current user's temporary directory.

## Staging execution and evidence

1. The target was the new Free `e-opd-staging` project, reference `cvztirltawmexeaymcht`, Singapore `ap-southeast-1`. Before migration, a read-only query returned zero public tables and no `_prisma_migrations` table. The private `e-opd-medical-requests` bucket existed and was empty.
2. The local direct IPv6 endpoint was unreachable; the documented IPv4 Session pooler on port 5432 was reachable. The user entered the database password in a loopback-only local form. The password was passed in process memory and was not included in the repository, command arguments, or command output.
3. Prisma validation passed. Before deployment, `prisma migrate status` found 42 pending migrations and exited 1, as expected for the fresh target. `prisma migrate deploy` exited 0 and reported all 42 applied.
4. The first post-migration guard returned `42|35|t|f` because the guard checked for `Patient`; the Prisma model is mapped to the `PatientProfile` table. It stopped before seed. A corrected guard returned `42|35|t|t`.
5. The first seed attempt stopped before its first role write with Prisma `P1011`, `self-signed certificate in certificate chain`. Supabase's published root certificate was downloaded from the project's Database Settings page. An independent Node TLS handshake authorized the Session pooler certificate and hostname, and a Node `pg` connection with an intentionally invalid password reached authentication rather than failing TLS. A subsequent Prisma migration-status call with `sslrootcert` returned a schema-engine error; no migration was rerun. One later password entry was rejected at authentication; no seed ran on that attempt.
6. The final seed attempt used `verify-full` and the Supabase root certificate. Verified-TLS `psql` guards found 42 completed migrations, 35 public tables, both expected tables, zero users/patients/appointments, and the private bucket. `npm run seed` exited 0 with `System roles are ready.` The final query returned `5|11|17|0|0|0|1` for roles, permissions, links, users, patient profiles, appointments, and private bucket. The Storage dashboard subsequently displayed an empty bucket.

## Deviations from the plan

- A temporary local browser form replaced the planned hidden terminal prompt because the Codex terminal was queued and not visible to the user. The form bound only to `127.0.0.1`; it did not save the password or log its value.
- The migration command used TLS `sslmode=require`. Full CA and hostname verification for the Prisma migration CLI was not proved in this Windows Session-pooler setup. The seed and final database checks used `verify-full` with the official Supabase root certificate. Production migration must resolve the CLI verification gap.
- The initial verification expected `Patient` instead of the actual `PatientProfile` table; it stopped before seed. The corrected verification was run before seeding. The two TLS and password failures likewise stopped without reset or automatic retry.

## Checks actually run

| Command or check | Result |
| --- | --- |
| Fresh target inventory | `0|f|1`: zero public tables, no Prisma history, one private bucket. |
| `prisma validate` against staging URL | Pass. |
| `prisma migrate status` before deployment | Exit 1; exactly 42 pending migrations shown. |
| `prisma migrate deploy` | Exit 0; all 42 migrations applied. |
| Final verified-TLS schema and seed SQL | `42|35|t|t`, pre-seed `0|0|0|1`, post-seed `5|11|17|0|0|0|1`. |
| `npm run seed` | Exit 0; `System roles are ready.` |
| `npm run lint` | Pass. |
| `npm run build` | Pass; expected warning for a JavaScript chunk over 500 kB. |
| `npm run db:validate` | First run failed because this worktree had no `DATABASE_URL`; rerun with a nonconnecting placeholder URL passed. |
| `scripts/sync-skills.ps1 -CheckOnly` | Pass; indexed 11 skills, no file changed. |
| `git diff --check` | Pass; Git reported only line-ending conversion warnings. |

`npm run test` and `npm run test:e2e` were not run: this plan changes no application code, and the integration/e2e suites would use the local development services and database. The hosted migration and seed were checked directly against the isolated staging project instead. No pre-existing check failure was established.

## Manual checks

- Done: project name, reference, Free plan, Singapore region, Healthy status, disabled Data API, empty private bucket before migration, empty bucket after seed, and no GitHub connection.
- Not done: private document upload/download or cross-patient authorization, application sign-in against staging, real-data transfer, production hosting, SMS, payment, and email. They are outside this plan.

## Notes for the reviewer

- Review the actual hosted outcome and this report against AC1-AC6. No review, commit, push, or deployment has been done by the implementer.
- The certificate was obtained from the project dashboard's `Download certificate` link and kept only in the user's temporary directory; it is public trust material, not a secret. A later production connection plan should prove CA verification for the Prisma migration CLI.
- The Session pooler returned 42 completed migration rows. The local source database and its protected backups were not changed during this rehearsal.

## Fix round 1 after independent review

- Review 1 requested one scope correction: `docs/SUPABASE_MIGRATION_SCOPE.md` had placed fictional test accounts and records in the “Move in the first rehearsal” list. The list now contains only schema migration and system role/permission seed; a separate paragraph says fictional records require a later stage that this rehearsal does not authorize, with controlled integration checks.
- No hosted resource or application code was changed in this fix round.
- Rechecks after the edit: `npm run lint` exit 0; `npm run build` exit 0 with the existing chunk-size warning; `npm run db:validate` exit 0 with a nonconnecting placeholder URL; `scripts/sync-skills.ps1 -CheckOnly` exit 0; `git diff --check` exit 0 with line-ending warnings only.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1 completed; focused fix ready for a second independent review.
- Automated acceptance coverage: hosted migration and seed count guards; no application-code test added.
- Escaped defects: unknown.
