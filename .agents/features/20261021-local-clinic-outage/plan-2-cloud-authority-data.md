---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: Cloud authority and preparation metadata

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D1, D3, D4, D7, D10, D17, D19
- Spec revision: 1
- Roadmap phase: 2 — Local server and durable data
- Depends on: Plan 1
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 2).
- Estimate: about 320 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate checkpoint/change-feed persistence from authority persistence. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Cloud authority and preparation metadata exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:637`: Queue sessions are doctor/day scoped.
- `server/prisma/schema.prisma:666`: Retained legacy offline device and capture models must not be repurposed in place.
- `server/tests/run-integration-test.js:13`: The existing test runner sets test mode; this does not prove database isolation.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T2.1

1. Add new namespaced server enrollment, protected scope, owner/epoch, prepared day/capability metadata and snapshot/checkpoint/change-feed identities from the reviewed design. Use restrictive foreign keys and transactional uniqueness for one designated appliance per scope.
2. Create an expand-only Prisma migration and preserve all old enums/tables/rows. Define checkpoint sequence allocation and indexes; do not yet enable cloud/local ownership transfer.
3. Add a dedicated disposable-local-database harness which verifies the resolved host is loopback and database name is generated and isolated before create/drop or migration execution. Never reuse a configured clinic database simply because NODE_ENV=test.
4. Write rollback instructions: old cloud version can run only with the new feature unprepared/unowned; refuse reversal that discards dependent evidence.

### Part B: Verify and prepare independent review — T2.2

- Apply migration to a fresh disposable database and to a fixture with legacy offline, queue and payment rows; compare preserved keys/counts.
- Race two enrollments/claims and verify the uniqueness failure is deterministic; foreign scopes cannot reference one another.
- Record actual commands, fixtures, database identity and results in `impl-2-cloud-authority-data.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | Plan 1 | server/prisma/schema.prisma; new additive migration; server/tests/integration/support/lan-test-database.js (new) | AC02 | disposable migration + uniqueness integration test |
| T2.2 | T2.1 | Focused tests, implementation report and review evidence | Verification only; T2.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Apply migration to a fresh disposable database and to a fixture with legacy offline, queue and payment rows; compare preserved keys/counts.
- Race two enrollments/claims and verify the uniqueness failure is deterministic; foreign scopes cannot reference one another.
- Proposed focused evidence: disposable migration + uniqueness integration test. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Journal/local schema in Plan 3; guards in Plans 7-8; feature remains disabled.

## Acceptance

- Spec: AC02.
- AC02: THE SYSTEM SHALL persist one active designated server and monotonic ownership epoch per protected doctor/clinic-day scope with transactional uniqueness.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run test:lan-authority-data`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- The task index still lists shared schema consumers; establish an explicit sequential baseline before editing schema.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

