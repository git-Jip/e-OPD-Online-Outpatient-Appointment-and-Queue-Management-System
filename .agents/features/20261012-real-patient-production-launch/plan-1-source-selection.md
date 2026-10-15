---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: planned
risk: high-risk
---
# Plan 1: read-only source selection

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D2, D8, D10
- Spec revision: 1
- Depends on: none
- Estimate: about 300 lines of code and tests; split after manifest validation if larger.

## Goal
Produce a local-only inventory and review manifest for candidate users, patient records, related rows, and files. A dry run must identify excluded demo, unresolved, and dependency-missing records without exposing their details in ordinary logs. It must not connect to Supabase or Clerk.

## Evidence
- `docs/SUPABASE_MIGRATION_SCOPE.md:47`: the prior aggregate snapshot is stale and does not establish record authority.
- `server/prisma/schema.prisma:256`: User has identity, demo, and origin fields.
- `server/prisma/schema.prisma:346`: PatientProfile relates to User and downstream records.
- `server/scripts/migrate-users-to-clerk.js:43`: the existing script filters only some users and must not be reused as production selection.

## Design and phases
1. Create `design.md` before code: define a versioned, local-only approval manifest of UUIDs, approver and disposition; deny unknown fields and duplicates; keep PHI out of summary output.
2. Add a read-only inventory command with an explicit local source URL and no target/Clerk credentials. Walk foreign-key dependencies and produce redacted counts, reasons, and a deterministic manifest digest. Default to dry-run; no apply mode in this plan.
3. Add synthetic fixture tests for demo exclusions, role mismatch, missing relationships, duplicates, changed source snapshot, and log redaction.

## Tasks and traceability
| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | design.md manifest contract | AC4 | Review contract |
| T1.2 | T1.1 | server/scripts production inventory | AC4 | Synthetic unit tests and local read-only dry run |
| T1.3 | T1.2 | redacted report | AC4 | Check no identifiers/PHI or credentials in standard output |

## Out of scope
No hosted writes, live messages, payments, identity creation, automatic record linking, demo/staging data, or public traffic. The other spec exclusions remain in force.

## Acceptance and verification
- Spec: AC4. Exclusion is fail-closed and independently testable.
- Technical: read-only DB account or transaction; no target URL; no schema migration. Design contract exists before code.
- Run focused unit tests, `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`. Do not run fixture-writing integration suites against the local source.
- Manually inspect only redacted counts and manifest digest; hospital record-level approval is a later operational step.
- Expert skills: migration (preservation and rollback), investigate-first (do not infer data authenticity).
- Stop if source identity, classification, or read-only guarantee cannot be proven.
