---
artifact: spec
schema: 1
feature: 20261011-supabase-staging-rehearsal
revision: 1
status: spec-approved
risk: high-risk
---

# Isolated Supabase staging rehearsal

- Feature id: 20261011-supabase-staging-rehearsal
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-11, through the requested migration steps 1-4 and continuation after project creation
- Related decisions: none

## Problem

The app still uses local PostgreSQL for development. A cloud deployment needs proof that the existing Prisma schema can be installed on an isolated Supabase project without copying local patient data. The first staging project has now been created, but its application schema has not been installed.

Facts found in the code and project:

- `server/prisma.config.ts:6-10` points Prisma migrations at `DATABASE_URL`.
- `server/prisma/seed.js:5` calls `ensureSystemRoles()`; `server/src/services/roleService.js` defines the five roles, eleven permissions, and default links.
- `server/src/services/documentStorageService.js:108` uses a named Supabase bucket for document uploads.
- `server/src/config/env.js:46-49` keeps Supabase Storage configuration on the server.
- `docs/SUPABASE_MIGRATION_SCOPE.md` records the pinned commit, source inventory, protected local backups, and excluded data.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What moves first? | Apply only the reviewed 42-file Prisma migration history, then seed system roles and permissions. | Proves compatibility without transferring local clinical or operational records. |
| D2 | Which target? | Use the new `e-opd-staging` Supabase Free project in Singapore; leave the older paused project untouched. | Isolates the rehearsal and avoids an unapproved paid plan. |
| D3 | How is database access protected? | Use a password supplied privately by the user; use the IPv4 session pooler because the local direct IPv6 endpoint is unreachable. Keep the Data API off and secrets out of Git and client code. | Prisma connects from the server; direct browser database access is unnecessary. |
| D4 | What document storage is needed? | Create only the private, empty `e-opd-medical-requests` bucket. | Allows later backend tests without exposing files or copying local documents. |
| D5 | How does a failure stop? | Inspect the migration history and error; do not reset, drop schemas, overwrite the local database, or copy source data. | Preserves evidence and makes correction reviewable. |

## Out of scope

- Moving local patients, accounts, appointments, queues, bills, payments, documents, backups, or audit records.
- Running the demo seed, creating live Clerk identities, sending SMS or email, taking payments, or deploying the application.
- Production traffic, real-data migration, and public Data API access.
- Committing or pushing this branch.

## Acceptance criteria

- AC1: WHEN staging is inspected before migration, THE SYSTEM SHALL show no e-OPD public tables or Prisma migration history.
- AC2: WHEN the reviewed migration history is deployed to staging, THE SYSTEM SHALL record all 42 migrations as applied and expose the expected application tables.
- AC3: WHEN the system seed runs, THE SYSTEM SHALL create the five defined roles, eleven permissions, and default links without creating patient or operational rows.
- AC4: THE SYSTEM SHALL keep the medical document bucket private and empty during this rehearsal.
- AC5: THE SYSTEM SHALL keep the staging database password and service-role key out of tracked files, command output, and client variables.
- AC6: IF a hosted migration or seed fails, THEN THE SYSTEM SHALL stop and preserve the failure evidence for a reviewed correction instead of resetting the project.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Data API disabled; private bucket; server-only secrets. | Dashboard settings, bucket settings, Git status. |
| Privacy | No local records or documents copied. | Staging row counts and empty bucket. |
| Accessibility | Not applicable; no new UI. | No UI change. |
| Performance | Free staging tier is for rehearsal only. | Project plan and resource status. |
| Observability | Capture migration count, status, seed result, and table/row counts. | Implementation report. |
| Rollback | Stop on error; preserve staging state and local source; no automatic reset. | `design.md` and implementation report. |

## Follow-ups

- Prepare a separate production cutover plan with hospital authorization, independent backup recovery, hosting, domain, Clerk, payment, and SMS checks.
- Test private document upload/download and authorization with fictional records after schema readiness.

## Change log

- 2026-10-11: Approved staging scope recorded from the user's sequential migration requests; no real-data move authorized.
