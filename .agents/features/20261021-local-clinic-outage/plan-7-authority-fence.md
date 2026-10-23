---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 7: Transactional ownership fencing

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D2, D3, D4, D10, D17, D18
- Spec revision: 1
- Roadmap phase: 4 — Exclusive ownership and automatic switching
- Depends on: Plan 6
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 4).
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate ownership state transactions from the guarded writer adapter. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Transactional ownership fencing exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/appointmentService.js:132`: Bookings mutate canonical clinic work.
- `server/src/services/paymentService.js:1740`: Checkout already uses serializable transactions.
- `server/prisma/schema.prisma:637`: Doctor/day is the existing queue-session boundary.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T7.1

1. Implement the reviewed CLOUD, PREPARING_TAKEOVER, LOCAL, RECONCILING, HANDOVER, PAUSED/EXPIRED state contract with monotonic epochs and the unique designated appliance. Represent desired state separately from durable authority.
2. Guard protected writes inside their domain transaction with scope locking and current authority, not only route middleware. Enforce in-flight drain and preparation invalidation/acknowledgment before a cloud transaction can become unsafe to the standby.
3. Validate local takeover against persisted evidence that no conflicting cloud write can still commit and the local checkpoint is complete. Use explicit bounded clock/lease uncertainty; restart/clock rollback cannot manufacture freshness.
4. Keep cloud writes fenced through local operation and reconciliation. A dead appliance or expired feature flag never automatically means its committed journal is empty.

### Part B: Verify and prepare independent review — T7.2

- Interleave cloud transaction begin, local partition, lease expiry, cloud commit and local write; demonstrate either one valid owner or a safe pause.
- Race two scopes, two appliances and repeated takeover messages; stale epochs and partially drained transactions fail.
- Move clocks forward/backward, suspend and restart processes; no early takeover or implicit cloud release.
- Record actual commands, fixtures, database identity and results in `impl-7-authority-fence.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T7.1 | Plan 6 | cloud scope authority service/transaction guard; local takeover validator; database guard support from design | AC11, AC12 | deterministic partition/interleaving and transactional fence integration tests |
| T7.2 | T7.1 | Focused tests, implementation report and review evidence | Verification only; T7.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Interleave cloud transaction begin, local partition, lease expiry, cloud commit and local write; demonstrate either one valid owner or a safe pause.
- Race two scopes, two appliances and repeated takeover messages; stale epochs and partially drained transactions fail.
- Move clocks forward/backward, suspend and restart processes; no early takeover or implicit cloud release.
- Proposed focused evidence: deterministic partition/interleaving and transactional fence integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: All domain guard call sites Plan 8; connection state orchestration Plan 9.

## Acceptance

- Spec: AC11, AC12.
- AC11: THE SYSTEM SHALL enforce ownership and epoch inside the same transaction as each protected cloud mutation, preventing a request admitted before a fence from committing after its write authority ends.
- AC12: IF lease expiry, drain completion, clock bounds or restart provenance cannot establish exclusive local ownership, THEN THE SYSTEM SHALL pause writes without a force-unlock shortcut.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-fence`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- No implementation using only navigator.onLine, an in-memory lock or heartbeat timeout may pass this phase.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

