---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 11: Shared local queue transactions

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D3, D5, D10, D11, D18
- Spec revision: 1
- Roadmap phase: 5 — Shared queue
- Depends on: Plan 10
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 5; Plan 10 is its missing prerequisite).
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate local visit/number allocation from queue transition/priority handling. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Shared local queue transactions exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:947`: Queue is one entry per appointment and numbers are unique within session.
- `server/src/services/queueService.js:46`: Ordinary assignment owns queue number creation.
- `server/src/services/doctorModuleService.js:1302`: Existing secretary transitions define permitted state changes.
- `server/src/services/doctorModuleService.js:1087`: Appointment check-in is a separate operation.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T11.1

1. Add typed local visits/queue/session state with canonical ID provenance and atomic local number allocation. Accept only prepared existing patients within the prepared doctor/day and recorded schedule rules.
2. Reuse shared ordering and pure validation where suitable; preserve appointment vs schedule lanes, check-in windows, priority review permissions and every-third interleaving. No new scheduling or hospital-wide patient search.
3. Execute each status/arrival/priority mutation plus journal append under authority/epoch and optimistic version/transaction locks. Refuse duplicate arrivals and two serving patients under the applicable current rules.
4. Publish only committed revisions; a stale client gets a structured version conflict and refetches.

### Part B: Verify and prepare independent review — T11.2

- Race two secretaries calling/serving the same or different patients and allocating a walk-in number; no duplicate visit/number or invalid serving state.
- Compare queue ordering and check-in-window behavior with existing shared online tests.
- Storage failure, scope mismatch, expiry and draft patient IDs produce no committed queue effect.
- Record actual commands, fixtures, database identity and results in `impl-11-shared-local-queue.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T11.1 | Plan 10 | local Prisma domain additions/migration; server/src/lan/queue service/routes; shared/queueOrder.js and reusable validators | AC19, AC20 | local queue concurrency and policy equivalence integration tests |
| T11.2 | T11.1 | Focused tests, implementation report and review evidence | Verification only; T11.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Race two secretaries calling/serving the same or different patients and allocating a walk-in number; no duplicate visit/number or invalid serving state.
- Compare queue ordering and check-in-window behavior with existing shared online tests.
- Storage failure, scope mismatch, expiry and draft patient IDs produce no committed queue effect.
- Proposed focused evidence: local queue concurrency and policy equivalence integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Diagnosis-gated completion implementation Plan 13; realtime client Plan 12. Completion stays unavailable until that gate is implemented.

## Acceptance

- Spec: AC19, AC20.
- AC19: WHEN multiple prepared devices change the same local queue, THE SYSTEM SHALL serialize authorized transitions and show the same committed visit state to all participating devices.
- AC20: THE SYSTEM SHALL retain existing queue numbers, allocate new local numbers only under proven exclusive authority and preserve the existing lane, check-in-window and every-third priority rules.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-queue`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Allocate official-looking numbers only with proven exclusive scope ownership and complete prior numbers; otherwise no write.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

