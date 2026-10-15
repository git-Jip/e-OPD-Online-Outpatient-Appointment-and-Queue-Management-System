---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: planned
risk: high-risk
---
# Plan 2: compatibility and recovery rehearsal

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D2, D3, D8
- Spec revision: 1
- Depends on: Plan 1
- Estimate: about 300 lines of tooling and checks; split after disposable restore if larger.

## Goal
Prove that a protected copy of the 40-migration local source can be brought to the selected 42-migration release schema and recovered, without changing the local source or production.

## Evidence
- `docs/SUPABASE_MIGRATION_SCOPE.md:47`: local has 40 applied migrations and two same-computer backups.
- `server/prisma/migrations/20261006060341_add_patient_account_pairing/migration.sql:1` and `server/prisma/migrations/20261008090000_add_registration_pairing_provenance/migration.sql:1`: the two later migrations.
- `server/src/services/backupService.js:30`: local backup key may fall back to JWT_SECRET.
- `docs/SUPABASE_READINESS.md:66`: production TLS certificate verification is still open.

## Phases
1. Establish a fresh encrypted database and medical-file backup with an independent off-device copy. Do not overwrite the old snapshots; test restore to a disposable local target.
2. Validate and apply only the reviewed two pending migrations to that disposable copy. Compare schema, migration history, and source/restore aggregates.
3. Rehearse a file restore by path, length, and SHA-256. Record source freeze/delta method and rollback commands in design.md; never print secrets or patient details.

## Tasks and traceability
| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T2.1 | T1.3 | backup and off-device copy | AC12 | Checksums and restore proof |
| T2.2 | T2.1 | disposable DB migration | AC2 | Prisma status and schema comparison |
| T2.3 | T2.1 | medical-file restore | AC12 | Path, size, SHA-256 comparison |

## Out of scope
No production import, public traffic, live services, identity creation, automatic linking, or demo/staging promotion. All spec exclusions apply.

## Acceptance and verification
- Spec: AC2 and AC12.
- Technical: source remains untouched; migration retry never resets/baselines a populated target; rollback is a tested restore, not destructive reversal.
- Run `npm run db:validate`, disposable-target `prisma migrate status`, focused tests, `git diff --check`; record exact commands and outputs.
- Expert skills: migration (reversibility and data preservation).
- Stop on any schema mismatch, failed restore, or unverified off-device backup.
