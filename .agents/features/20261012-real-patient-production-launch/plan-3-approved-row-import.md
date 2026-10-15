---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: planned
risk: high-risk
---
# Plan 3: isolated database and approved-row import

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D1, D2, D3, D4, D9, D10
- Spec revision: 1
- Depends on: Plans 1 and 2; approved record manifest
- Estimate: two reviewable slices under 400 lines each; split between target preflight and row import.

## Goal
Provision a fresh production Supabase database with the reviewed 42-migration schema and system roles, then import only approved local rows with referential and financial integrity. Historical development Clerk IDs/password hashes are never production credentials.

## Evidence
- `server/prisma/schema.prisma:256`: User has unique email and external identity fields.
- `server/prisma/schema.prisma:516`, `:705`, `:778`: appointments, medical requests, and payments depend on patient/user relationships.
- `server/prisma/seed.js:1`: system-role seed is separate from demo seed.
- `docs/SUPABASE_READINESS.md:57`: deploy migration history, not `migrate dev`, against Supabase.
- `server/src/services/authService.js:358`: sign-in must not bind a counter record on email alone.

## Phases
1. In design.md, define the FK closure, import ordering, identity sanitization, account-origin handling, batch journal, idempotency keys, and rollback/restore boundary. Resolve ambiguous roles or duplicate identities by excluding them for hospital review.
2. Preflight a new production project ID, empty e-OPD schema, verified TLS, and migration history. Apply 42 reviewed migrations and system-role seed only after target identity is recorded. Do not reuse staging or run demo seed.
3. Implement a dry-run-first importer that requires the approved manifest digest and a second explicit apply flag. Preserve row IDs/relationships/statuses/amounts/audit provenance; remove development Clerk IDs and password hashes; leave historical patient records unlinked until the verified connection workflow. Fail closed on missing dependencies or source drift.
4. Reconcile imported counts and sample protected reads in a disposable target before any production import. Review the real target preflight immediately before its write.

## Tasks and traceability
| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T3.1 | T2.2 | target preflight and schema | AC1 | New project identity, empty baseline, 42 migration records |
| T3.2 | T1.2, T3.1 | import dry run and apply | AC3 | Synthetic FK/finance fixtures and before/after counts |
| T3.3 | T3.2 | import journal and rollback proof | AC3 | Resume/duplicate tests; restore rehearsal |

## Out of scope
No demo/staging rows, dev identities as credentials, email-based linking, live services, or public traffic. All spec exclusions apply.

## Acceptance and verification
- Spec: AC1 and AC3.
- Technical: only additive reviewed migrations; rollback via tested restore; no schema drop/reset; dry run is default; no PHI in ordinary logs.
- Run focused importer tests, `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`; compare counts and FK integrity on a disposable target.
- Expert skills: migration (compatibility, preservation, rollback).
- Stop if target has unexpected data, TLS fails, manifest changes, or any approved row cannot be imported without guessing.
