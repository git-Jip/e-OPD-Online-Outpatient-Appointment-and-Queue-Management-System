---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 8: Fence every conflicting cloud writer

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D4, D10, D14, D17, D18
- Spec revision: 1
- Roadmap phase: 4 — Exclusive ownership and automatic switching
- Depends on: Plan 7
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 4).
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: review clinical/background writers separately from payment/gateway writers. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Fence every conflicting cloud writer exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/appointmentService.js:493`: Patient cancellation is another writer beyond booking.
- `server/src/services/doctorModuleService.js:1302`: Secretary queue transitions write clinical state.
- `server/src/services/paymentService.js:2384`: Provider webhooks remain an independent writer.
- `server/src/services/appointmentExpiryService.js:17`: Expiry is a scheduled writer; closure also runs from server startup.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T8.1

1. Inventory all scoped writers including bookings/check-ins, reviews/cancellations, queue/priority, diagnoses, schedules/absences, patient/archive changes, price/bill/payment actions, internal jobs and sync/admin paths. Add the transaction fence and change-feed record at each owning mutation boundary.
2. For shared patient/rate changes affecting prepared scopes, invalidate or serialize every relevant scope rather than guarding only the currently displayed doctor. Define deterministic lock order for multi-scope transactions.
3. Return a structured paused-clinic response for affected cloud actions while leaving unrelated doctors/dates functional and read views clearly stale/paused.
4. Accept authenticated gateway callbacks into durable evidence while local ownership exists; gate canonical financial application until reconciliation can resolve it. Do not fail a valid callback merely because clinic mutation is paused.
5. Make expiry/closure jobs skip unresolved owned scopes and record the reason; late recovery must reconcile captured same-day work before ordinary day-rollover housekeeping.

### Part B: Verify and prepare independent review — T8.2

- Exercise each writer from the inventory via actual route/service/job entry, including an admitted request racing a fence.
- Verify unrelated dates/doctors continue; callback retry is idempotent and provider evidence survives.
- Attempt direct old app writer behavior during mixed-version rollout; readiness must stay disabled unless all relevant writers are covered.
- Record actual commands, fixtures, database identity and results in `impl-8-cloud-writer-coverage.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T8.1 | Plan 7 | appointment/walk-in/queue/doctor/payment/admin services; expiry/closure jobs; provider-evidence staging | AC13, AC14 | writer coverage matrix plus gateway ingestion/maintenance integration tests |
| T8.2 | T8.1 | Focused tests, implementation report and review evidence | Verification only; T8.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Exercise each writer from the inventory via actual route/service/job entry, including an admitted request racing a fence.
- Verify unrelated dates/doctors continue; callback retry is idempotent and provider evidence survives.
- Attempt direct old app writer behavior during mixed-version rollout; readiness must stay disabled unless all relevant writers are covered.
- Proposed focused evidence: writer coverage matrix plus gateway ingestion/maintenance integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Cash eligibility and canonical application Plans 16 and 20; operator explanation Plan 21.

## Acceptance

- Spec: AC13, AC14.
- AC13: WHILE a scope is local-owned or reconciling, THE SYSTEM SHALL reject conflicting cloud booking, queue, diagnosis, bill, payment, cancellation, schedule, archive and scheduled-job mutations for that scope.
- AC14: WHEN a valid gateway event arrives during local ownership, THE SYSTEM SHALL preserve its provider evidence without discarding it or treating it as local cash confirmation.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-cloud-coverage`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Any unfenced writer or mixed deployment running unguarded code blocks operational readiness.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

