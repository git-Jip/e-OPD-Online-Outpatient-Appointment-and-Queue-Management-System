---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 20: Cloud bills, cash and provider reconciliation

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D12, D13, D14, D15, D16, D17
- Spec revision: 1
- Roadmap phase: 8 — Cloud synchronization and application
- Depends on: Plan 19
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate canonical bill application from cash/provider reconciliation. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Cloud bills, cash and provider reconciliation exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:1148`: One canonical payment record belongs to a visit and stores bill revision.
- `server/prisma/schema.prisma:1204`: Checkout history retains expected amounts/revision and reconciliation state.
- `server/src/services/paymentService.js:2384`: Provider events can arrive after an outage begins.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T20.1

1. Apply eligible local bill snapshots only after clinical dependencies and canonical version checks pass. Preserve captured doctor rate/line-item/discount amounts rather than rerunning current pricing.
2. Apply cash once with exact amount, collector, original collection time and paper reference mapping; produce one canonical payment/receipt using existing verification rules. Keep original cash observation durable even when official application is held.
3. Reconcile provider evidence accumulated during local ownership before any bill becomes newly cash-eligible or cloud writes resume. Late paid events, old QR/checkout, amount/currency/revision mismatch, duplicate references and already-paid bills become explicit review items.
4. Never silently mark a second paid state, alter the captured cash amount, manufacture a refund or discard provider evidence to make totals match.

### Part B: Verify and prepare independent review — T20.2

- Retry bill/cash imports after lost acknowledgments and crashes: one bill, one settlement and one receipt.
- Race an already-started gateway paid callback with local cash import; preserve both trails and block duplicate credit.
- Changed rate/bill revision, duplicate paper reference, missing clinical dependency and denied reviewer retain captured amount and attribution.
- Record actual commands, fixtures, database identity and results in `impl-20-financial-application.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T20.1 | Plan 19 | cloud LAN finance application adapter; PaymentRecord and checkout evidence; cash/paper reference mapping | AC32, AC33 | money invariants, duplicate settlement and late gateway evidence integration tests |
| T20.2 | T20.1 | Focused tests, implementation report and review evidence | Verification only; T20.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Retry bill/cash imports after lost acknowledgments and crashes: one bill, one settlement and one receipt.
- Race an already-started gateway paid callback with local cash import; preserve both trails and block duplicate credit.
- Changed rate/bill revision, duplicate paper reference, missing clinical dependency and denied reviewer retain captured amount and attribution.
- Proposed focused evidence: money invariants, duplicate settlement and late gateway evidence integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Operator review UI, totals and safe handover Plan 21.

## Acceptance

- Spec: AC32, AC33.
- AC32: WHEN bills and cash synchronize, THE SYSTEM SHALL create at most one canonical bill/payment effect and retain the original cash evidence if eligibility or dependency checks fail.
- AC33: IF a late provider event, changed bill revision, duplicate paper reference or already-paid bill conflicts with captured cash, THEN THE SYSTEM SHALL retain both evidence trails for review without marking a second payment or changing the captured amount.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-finance-apply`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Cash drawer evidence remains true even when the canonical bill cannot accept it; a review queue is mandatory.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

