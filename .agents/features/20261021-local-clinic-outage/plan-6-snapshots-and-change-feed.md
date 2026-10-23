---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 6: Prepared records and complete cloud checkpoints

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D3, D7, D10, D12, D14, D18
- Spec revision: 1
- Roadmap phase: 3 — Daily online preparation
- Depends on: Plan 5
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 3).
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate consistent snapshot preparation from the guarded change-feed consumer. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Prepared records and complete cloud checkpoints exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:1148`: Bills persist amount, revision and gateway evidence.
- `server/prisma/schema.prisma:1265`: Doctor-owned price rules are distinct from global rules.
- `server/src/services/walkInService.js:215`: Registration can mutate multiple patient/visit/queue entities.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T6.1

1. Prepare selected permitted existing patients, current eligible appointments/queue and schedule/check-in prerequisites, role assignments, rates/discount prerequisites, and bill/gateway history eligibility. Explicitly exclude unsupported patients, drafts and incomplete transactions.
2. Build a consistent snapshot and signed manifest bound to an exact scope checkpoint; atomically import it locally. Bound records/bytes and show excluded/unfinished prerequisites instead of a false Ready state.
3. Implement a contiguous durable delta/checkpoint feed and readiness invalidation contract covering every fact later used by local authorization, queue or billing. Coordinate acknowledgment with Plan 7: a locally stale snapshot cannot silently survive a newly admitted cloud writer.
4. Reject gaps, reordered versions, incomplete batches, schema mismatch and missing external-payment status. Keep previous verified snapshots and unresolved journal evidence separate; re-preparation may not wipe pending work.

### Part B: Verify and prepare independent review — T6.2

- Mutate a patient, appointment, queue, rate and checkout during preparation; only one complete consistent checkpoint can become eligible.
- Drop one delta, lose its acknowledgment or cut the network immediately after a cloud commit; readiness must not claim that missing state.
- Assert no broad directory, full history, passwords or credentials enter the snapshot/cache.
- Record actual commands, fixtures, database identity and results in `impl-6-snapshots-and-change-feed.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T6.1 | Plan 5 | cloud scoped snapshot/change-feed services; local import/checkpoint services; preparation status UI | AC08, AC09, AC10 | snapshot race, delta gap and minimized-projection integration tests |
| T6.2 | T6.1 | Focused tests, implementation report and review evidence | Verification only; T6.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Mutate a patient, appointment, queue, rate and checkout during preparation; only one complete consistent checkpoint can become eligible.
- Drop one delta, lose its acknowledgment or cut the network immediately after a cloud commit; readiness must not claim that missing state.
- Assert no broad directory, full history, passwords or credentials enter the snapshot/cache.
- Proposed focused evidence: snapshot race, delta gap and minimized-projection integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Ownership enforcement Plans 7-9; domain application Plans 11-16.

## Acceptance

- Spec: AC08, AC09, AC10.
- AC08: THE SYSTEM SHALL prepare only authorized selected data with exact doctor rates, bill versions, gateway eligibility and a complete manifest.
- AC09: WHEN a snapshot is prepared, THE SYSTEM SHALL bind it to a consistent protected-scope checkpoint rather than combining records from unrelated versions.
- AC10: IF subsequent cloud changes cannot be accounted for through a contiguous checkpoint at takeover, THEN THE SYSTEM SHALL refuse local write readiness.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-preparation`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- A periodic download alone cannot satisfy takeover freshness. If gap-free proof is unavailable, failover must remain Paused.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

