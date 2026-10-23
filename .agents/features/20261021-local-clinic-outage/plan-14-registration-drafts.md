---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 14: Draft-only new-patient registration

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D5, D6, D7, D15, D16
- Spec revision: 1
- Roadmap phase: 6 — Diagnosis and registration drafts
- Depends on: Plan 13
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 280 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate durable draft route from OPD form integration. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Draft-only new-patient registration exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/walkInService.js:102`: Patient creation performs duplicate checks.
- `server/src/services/walkInService.js:215`: The combined flow would also create a visit/queue.
- `client/src/pages/doctor-secretary/SecretaryWalkInPage.jsx:40`: First-time registration is not a secretary action.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T14.1

1. Provide OPD Staff with a validated new-patient information draft on the shared local server. Store creator/time/stable identity and only the required fields; save atomically with journal evidence.
2. Label it Draft registration, awaiting cloud confirmation. Keep the draft visible for correction by authorized staff while preserving recorded revisions.
3. Explicitly reject a draft identity in patient lookup, arrival/queue, clinical and billing endpoints. Hide invitation/account-connection actions until normal cloud flow is available; no patient-only draft should silently become a local visit.

### Part B: Verify and prepare independent review — T14.2

- Save/reopen a draft from an authorized OPD device; wrong role/device cannot read or change it.
- Attempt direct API queue, diagnosis and bill operations with a draft ID; all fail.
- Unsaved field state vs committed draft and storage-error messages are unambiguous.
- Record actual commands, fixtures, database identity and results in `impl-14-registration-drafts.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T14.1 | Plan 13 | local registration draft schema/migration; local draft routes; StaffWalkInPage.jsx local form adapter | AC24 | draft persistence, scope isolation and downstream refusal tests |
| T14.2 | T14.1 | Focused tests, implementation report and review evidence | Verification only; T14.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Save/reopen a draft from an authorized OPD device; wrong role/device cannot read or change it.
- Attempt direct API queue, diagnosis and bill operations with a draft ID; all fail.
- Unsaved field state vs committed draft and storage-error messages are unambiguous.
- Proposed focused evidence: draft persistence, scope isolation and downstream refusal tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Online duplicate resolution and patient-only import Plan 18; no offline clinical care for these drafts.

## Acceptance

- Spec: AC24.
- AC24: WHEN OPD Staff save a new-patient draft, THE SYSTEM SHALL preserve it durably and keep it out of local queues, diagnoses and billing.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-registration-drafts`
- `npm run test:e2e:lan`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- The UI must state the restriction before saving so staff do not assume a queue place was created.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

