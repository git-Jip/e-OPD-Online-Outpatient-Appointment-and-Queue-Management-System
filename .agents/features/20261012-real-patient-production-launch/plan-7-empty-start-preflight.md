---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 7: Empty-start production preflight

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D2, D3, D8
- Spec revision: 2
- Depends on: production schema and system-role seed already applied; no source import
- Status: plan-approved (approved by user, 2026-10-14)
- Estimate: about 300 lines of code and tests; split before any live-service check if larger.

## Goal

Add a standalone, read-only server command that reports whether the dedicated production Supabase project has the selected release migrations, required public tables and access seed, zero operational records, and an empty private medical-document bucket. A failed or incomplete check exits nonzero. Running the command never opens public traffic or modifies hosted state.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:221`: the data model starts with Role, Permission, and RolePermission; operational models follow.
- `server/src/services/roleService.js:3`: five system roles and the permission definitions are declared in code.
- `server/src/services/roleService.js:109`: the role seed uses upserts, so preflight must inspect rather than run it.
- `server/prisma/migrations/20261008090000_add_registration_pairing_provenance/migration.sql:1`: the last of 42 release migrations.
- `server/package.json:69`: `pg` is already installed; no dependency is needed.
- `server/scripts/production-source-inventory.js:139`: the local inventory already uses a read-only PostgreSQL transaction, but is intentionally restricted to local source data.
- `docs/SUPABASE_READINESS.md:31`: the intended private medical bucket is `e-opd-medical-requests`.
- `docs/proposed-project.md:83`: its legacy local-account migration sentence conflicts with approved spec D2; the preflight follows spec revision 2 and does not import accounts.

## Design and phases

1. Add a dedicated server-side preflight and a small pure validation module. Require the known production project ref `khqovdlsgzjyfzmuckyy` in the connection target, reject local/staging/unknown targets, use certificate-verifying TLS, a statement timeout, and a read-only repeatable-read transaction. Accept credentials only through environment variables, not CLI arguments; never print them.
2. Compare `_prisma_migrations` with the local migration directories and file checksums; reject missing, failed, altered, or unexpected migrations. Check that the public tables required by `schema.prisma` exist. Report that these checks do not by themselves prove every column has no drift.
3. Count every application public table except Role, Permission, RolePermission, and `_prisma_migrations`; require zero. Compare the seeded role codes, permission codes, and role-permission links with `roleService.js` without modifying the database. Check `storage.buckets` for a private `e-opd-medical-requests` bucket with the approved PDF/JPEG/PNG types and `storage.objects` for zero objects in it.
4. Add offline unit tests for target rejection, migration mismatch, nonempty tables or bucket, bad seed, query/connection failure, and redacted failure output. Add one no-secrets, explicit invocation example to the plan or code help. Do not connect to production during implementation tests.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T7.1 | none | standalone preflight target and read-only connection | AC1, AC14, AC15 | offline target/connection tests |
| T7.2 | T7.1 | migration, schema, seed checks | AC2 | offline exact-history/table/seed tests |
| T7.3 | T7.1 | operational row and bucket checks | AC3, AC11 | offline nonempty/missing/private-bucket tests; later hosted read-only run |

## Tests and verification

- Run focused `node --test` tests, `npm run db:validate`, `git diff --check`, and lint for the changed script. Record actual output and any skipped hosted check.
- Review the exact script and tests independently before a production credential is supplied.
- A later hosted read-only execution is separate from implementation and does not authorize launch.

## Out of scope

- No source rows/files, local or staging Clerk identities, automatic record linking, public traffic, live PayMongo or PhilSMS, hosting choice, backup configuration, migration application, seed writes, or deployment.
- No new clinical module or change to five-role workflows. All exclusions in spec revision 2 apply.

## Acceptance and stop points

- Spec: AC1, AC2, AC3, AC11, AC14, AC15 for this preflight slice only. Other release criteria remain separate gates.
- Stop on an unknown project target, TLS failure, permission-denied query, missing/unexpected migration, public table mismatch, bad seed, any operational row, missing/public/nonempty bucket, or unreadable result. Exit nonzero with safe check names and counts only.
- No schema migration is required because this adds a read-only command and tests.
- Expert skill: migration, for compatibility and non-destructive verification. The repository skill index has no matching additional expert skill.
