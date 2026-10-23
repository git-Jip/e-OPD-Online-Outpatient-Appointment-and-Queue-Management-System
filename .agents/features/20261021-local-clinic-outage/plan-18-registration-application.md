---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 18: Cloud registration and duplicate review

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D6, D15, D16
- Spec revision: 1
- Roadmap phase: 8 — Cloud synchronization and application
- Depends on: Plan 17
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 280 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate patient-only import from duplicate review actions. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Cloud registration and duplicate review exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/walkInService.js:41`: The shared duplicate-candidate search can be reused.
- `server/src/services/walkInService.js:102`: Patient creation exists separately from visit creation.
- `server/src/services/walkInService.js:215`: The full walk-in function creates effects outside draft-only import.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T18.1

1. Apply each approved registration draft as a patient-only operation using current duplicate detection, patient creation validation, original staff attribution and stable mapping.
2. Hold possible duplicates or changed staff permission for an authorized review; require the current permitted reviewer to confirm a valid resolution. Keep original capture separate from the decision audit.
3. Do not create a visit or replay no-longer-valid invitation/counter-link steps; do not map a draft to a guessed patient merely from matching name, phone or email.

### Part B: Verify and prepare independent review — T18.2

- Repeated import creates one patient and mapping, with zero appointment/queue/payment records.
- Possible duplicate produces a retained review item, and unauthorized resolution fails.
- A permitted exact resolution is idempotent, preserves old evidence and does not merge histories.
- Record actual commands, fixtures, database identity and results in `impl-18-registration-application.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T18.1 | Plan 17 | cloud LAN registration application adapter; existing patient duplicate checker; canonical mapping/review records | AC30 | registration retry, duplicate and no-implicit-visit integration tests |
| T18.2 | T18.1 | Focused tests, implementation report and review evidence | Verification only; T18.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Repeated import creates one patient and mapping, with zero appointment/queue/payment records.
- Possible duplicate produces a retained review item, and unauthorized resolution fails.
- A permitted exact resolution is idempotent, preserves old evidence and does not merge histories.
- Proposed focused evidence: registration retry, duplicate and no-implicit-visit integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Reconciliation UI Plan 21; clinical import handles existing-patient visits only.

## Acceptance

- Spec: AC30.
- AC30: WHEN registration drafts synchronize, THE SYSTEM SHALL run current patient duplicate/authorization checks and either create one patient-only record or retain a review item without automatically creating a visit.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-registration-apply`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- The draft remains excluded from the local episode even when another later sync creates its official patient record.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

