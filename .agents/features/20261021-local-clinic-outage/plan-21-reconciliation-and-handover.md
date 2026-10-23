---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 21: Reconciliation and automatic return to cloud

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D3, D4, D13, D15, D16, D17, D18
- Spec revision: 1
- Roadmap phase: 9 — Reconciliation and automatic handover
- Depends on: Plan 20
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate journal sealing/authority handback from the review interface. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Reconciliation and automatic return to cloud exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/realtime.js:14`: Cloud clients refetch after committed mutation notifications.
- `server/src/services/staffOperationsService.js:481`: Existing checkout exception review provides a scoped review precedent.
- `docs/proposed-project.md:215`: Secretary payment authority is limited to the assigned doctor.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T21.1

1. On stable reconnection close local admission, drain active local transactions and seal a final sequence under a durable handover token. Synchronize through that sequence and resolve mandatory clinical/payment/provider conflicts.
2. Show per-scope counts for local saved, received, applied, waiting and review; provide permitted attributable resolutions and totals by collector/paper series. Keep original clinical/cash evidence read-only alongside resolution.
3. Cloud acknowledges the reconciled final checkpoint and atomically advances ownership epoch; only then enable affected cloud mutations. Local processes persist/observe the acknowledgment and cannot continue writing under the old epoch.
4. Lost final response must recover from durable status. New disconnects during reconciliation/handback never reopen both writers; unresolved integrity conflicts keep that scope paused. Re-preparation requires clean or explicitly retained unresolved state, not a reset button.

### Part B: Verify and prepare independent review — T21.2

- Test disconnect at every handover step and acknowledgment loss after cloud commit; one writer remains and browser state eventually follows durable ownership.
- Conflicting clinical/cash item blocks required scope handover while unrelated scopes progress.
- Compare local collected cash and canonical applied/review totals without hiding rejected or unresolved observations.
- Record actual commands, fixtures, database identity and results in `impl-21-reconciliation-and-handover.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T21.1 | Plan 20 | local/cloud handover protocol; scoped reconciliation service/UI; sync status and cash totals | AC34, AC35 | handover crash/partition and reconciliation authorization browser/integration tests |
| T21.2 | T21.1 | Focused tests, implementation report and review evidence | Verification only; T21.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Test disconnect at every handover step and acknowledgment loss after cloud commit; one writer remains and browser state eventually follows durable ownership.
- Conflicting clinical/cash item blocks required scope handover while unrelated scopes progress.
- Compare local collected cash and canonical applied/review totals without hiding rejected or unresolved observations.
- Proposed focused evidence: handover crash/partition and reconciliation authorization browser/integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Supervised rollout and hardware recovery qualification Plan 22.

## Acceptance

- Spec: AC34, AC35.
- AC34: WHEN safe synchronization finishes, THE SYSTEM SHALL seal and acknowledge the final local journal sequence before automatically granting cloud writes for a new epoch.
- AC35: WHILE a required conflict is unresolved or the final acknowledgment is lost, THE SYSTEM SHALL keep the affected ownership scope paused and expose an attributable reconciliation action.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-handover`
- `npm run test:e2e:lan`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- A zero network error count or empty sender queue is not sufficient to release authority; receipts and canonical/review outcomes must agree.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

