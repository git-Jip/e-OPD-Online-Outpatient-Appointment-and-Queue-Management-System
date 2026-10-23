---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 15: Local consultation bill preparation

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D11, D12, D13, D14, D16
- Spec revision: 1
- Roadmap phase: 7 — Consultation billing and cash
- Depends on: Plan 14
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 370 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate bill arithmetic/model from the compact secretary bill interface. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Local consultation bill preparation exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/staffOperationsService.js:217`: Billing resolves doctor-owned rates and arithmetic.
- `server/src/services/staffOperationsService.js:616`: Secretary billing requires a completed appointment.
- `server/prisma/schema.prisma:1153`: Canonical payment links the doctor rate and stores exact money.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T15.1

1. Add local consultation bill/line item snapshots with exact minor-unit/decimal arithmetic, source doctor rate identity/revision, discount, total and bill revision. Keep rate editing online.
2. Create a draft only for an eligible prepared or locally completed consultation under the assigned doctor. Reuse existing charge review/posting form and validation without enabling unrelated medical-request or payment-provider controls.
3. Allow eligible bill posting/editing before cash only when the prepared financial state is complete and no gateway cancellation is needed. Freeze captured bill amounts after cash evidence exists.
4. Clearly identify local bill status and pending cloud reconciliation; no generated cloud receipt or patient online paid state is implied.

### Part B: Verify and prepare independent review — T15.2

- Check base/additional services/discount totals and exact cents, changed rate revisions and historical bill snapshot preservation.
- Reject unfinished visit, wrong doctor, unsynchronized new-patient draft, stale gateway state and bill edit after cash.
- A repeated save/posted bill operation has one local bill effect.
- Record actual commands, fixtures, database identity and results in `impl-15-consultation-bills.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T15.1 | Plan 14 | local bill/line-item schema and migration; local billing service; existing payment form components via a local adapter | AC25 | local bill arithmetic, eligibility and revision integration tests |
| T15.2 | T15.1 | Focused tests, implementation report and review evidence | Verification only; T15.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Check base/additional services/discount totals and exact cents, changed rate revisions and historical bill snapshot preservation.
- Reject unfinished visit, wrong doctor, unsynchronized new-patient draft, stale gateway state and bill edit after cash.
- A repeated save/posted bill operation has one local bill effect.
- Proposed focused evidence: local bill arithmetic, eligibility and revision integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Cash capture Plan 16 and canonical bill application Plan 20.

## Acceptance

- Spec: AC25.
- AC25: WHEN a secretary creates or posts a local consultation bill, THE SYSTEM SHALL validate completed-visit scope, prepared doctor rates, line items, discount arithmetic and immutable billed amounts after cash capture.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-billing`
- `npm run test:e2e:lan`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Do not recalculate already captured amounts from new cloud rates during later synchronization.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

