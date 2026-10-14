---
artifact: plan
schema: 1
feature: 20261011-supabase-staging-rehearsal
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Rehearse schema and private storage

- Feature: `.agents/features/20261011-supabase-staging-rehearsal/spec.md`
- Implements decisions: D1-D5
- Spec revision: 1
- Depends on: local source inventory and verified backups in `docs/SUPABASE_MIGRATION_SCOPE.md`
- Status: plan-approved; user requested step 4 and continuation
- Estimate: no application-code diff; a short implementation report and staging resources

## Goal

The new Supabase staging project contains the reviewed e-OPD schema, only the app's system role/permission seed rows, and one empty private medical document bucket. No local operational data is transferred.

## Evidence

- `server/prisma.config.ts:6-10`: migration path and environment URL.
- `server/prisma/schema.prisma:6`: PostgreSQL datasource.
- `server/prisma/seed.js:5`: system-only seed entry point.
- `server/src/services/documentStorageService.js:108`: bucket name used by server uploads.
- `.gitignore:13-15`: server environment files are ignored.
- `docs/SUPABASE_MIGRATION_SCOPE.md`: source backup and target boundary.

## Phases

### Phase 1: Validate target and connectivity

- Confirm target reference `cvztirltawmexeaymcht`, Singapore region, Free plan, Data API disabled, zero public tables, no Prisma history.
- Confirm bucket `e-opd-medical-requests` is private and empty.
- Use the documented session-pooler host on port 5432 and TLS. Obtain the database password from the user through a hidden terminal prompt; do not save or print it.
- Run `npx prisma validate` and `npx prisma migrate status` against this staging target. Stop if the target differs from the expected fresh state.

### Phase 2: Apply and verify

- Run `npx prisma migrate deploy` once from `server/`.
- Read migration history and public table count; require 42 applied migrations.
- Run `npm run seed` with a process-only staging JWT secret.
- Check defined system role/permission counts and that user, patient, and appointment tables have zero rows.
- Write an implementation report with exact outcomes and errors. Stop without reset on failure.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Supabase project and Storage | AC1, AC4 | Read-only SQL; bucket settings and empty contents. |
| T1.2 | T1.1 | Staging connection and Prisma | AC2, AC5 | Validation/status/deploy outputs; migration count; Git status. |
| T1.3 | T1.2 | System seed | AC3 | Seed exit code and role/permission/operational row counts. |
| T1.4 | all | Failure handling | AC6 | Report failure and retained state; no reset command. |

## Tests

- Fresh-target safety → read-only public table and migration-history query.
- Migration completeness → Prisma status and `_prisma_migrations` count.
- Seed isolation → role/permission counts and zero patient/appointment/user rows.
- Storage privacy → dashboard switch and `storage.buckets.public = false`.

## Out of scope

All out-of-scope items in the spec, including local data/files, demo seed, live integrations, deployment, and commit/push.

## Acceptance

- Spec: AC1-AC6.
- Technical: no new migration or application code; no secret persisted or logged; no unmanaged Supabase schemas modified.

## Verification

- Commands: `npx prisma validate`, `npx prisma migrate status`, `npx prisma migrate deploy`, `npm run seed`, read-only Postgres queries, `git status --short`.
- Manual: inspect the project identity, Data API setting, and bucket privacy in the Supabase dashboard.

## Expert skills to apply

- `migration`: preserve the local source, use a forward/rollback sequence, stop on partial failure, verify target state.
- `verify-and-stop`: check the stated acceptance conditions without adding deployment work.

## Risks and stop points

- Credential missing or wrong → stop; no password disclosure or guessed reset.
- Migration fails or target is no longer empty → inspect and report; no reset or automatic retry.
- Project asks for a paid upgrade → stop before spending.
