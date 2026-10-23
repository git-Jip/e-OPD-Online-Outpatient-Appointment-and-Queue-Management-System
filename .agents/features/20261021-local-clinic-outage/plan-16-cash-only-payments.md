---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 16: Full cash collection with paper reference

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D12, D13, D14, D15, D16, D18
- Spec revision: 1
- Roadmap phase: 7 — Consultation billing and cash
- Depends on: Plan 15
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 350 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate cash transaction/deduplication from collection UI. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Full cash collection with paper reference exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/paymentService.js:485`: Existing checkout state can block cash eligibility.
- `server/prisma/schema.prisma:1162`: Payment amount and method are separate from posting/status.
- `docs/proposed-project.md:160`: Uncertain gateway state blocks cash changes; full discount is a separate method.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T16.1

1. Record positive full-amount cash only for an eligible posted consultation bill. Require collector identity, collection time and a paper receipt series/reference scoped according to design; keep original paper values separate from globally unique cloud reference formatting.
2. Commit cash evidence and journal in the same transaction with bill version and one-settlement uniqueness. Confirm Cash recorded locally only after durable commit.
3. Refuse partial/overpayment, zero/full-discount settlement, noncash methods, active/uncertain gateway transactions, stale eligibility, already-paid bills and duplicate receipt use. Do not attempt provider cancellation while offline.
4. Show paper reference and local pending-sync evidence without generating a second official cloud receipt. If a user is unsure whether save succeeded, resolve operation status before accepting another collection.

### Part B: Verify and prepare independent review — T16.2

- Two devices attempt to collect the same bill or reuse a paper reference; exactly one capture succeeds.
- Crash/storage exhaustion/response loss preserve accurate saved status and no duplicate cash record.
- Active QR, uncertain checkout, expired grant, wrong doctor and stale bill revisions fail safely.
- Record actual commands, fixtures, database identity and results in `impl-16-cash-only-payments.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T16.1 | Plan 15 | local cash schema/migration/service; cash dialog and local evidence view; shared bill/gateway eligibility projection | AC26, AC27 | cash concurrency, gateway block and durable-response tests |
| T16.2 | T16.1 | Focused tests, implementation report and review evidence | Verification only; T16.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Two devices attempt to collect the same bill or reuse a paper reference; exactly one capture succeeds.
- Crash/storage exhaustion/response loss preserve accurate saved status and no duplicate cash record.
- Active QR, uncertain checkout, expired grant, wrong doctor and stale bill revisions fail safely.
- Proposed focused evidence: cash concurrency, gateway block and durable-response tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Cloud financial application Plan 20 and cash totals/review Plan 21.

## Acceptance

- Spec: AC26, AC27.
- AC26: WHEN cash is recorded, THE SYSTEM SHALL commit the full exact cash amount, collector, collection time and unique scoped paper-receipt reference before reporting saved locally.
- AC27: IF a bill has active, uncertain, stale or unresolved gateway/payment eligibility, THEN THE SYSTEM SHALL refuse local cash and bill changes requiring online gateway cancellation.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-cash`
- `npm run test:e2e:lan`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- A cloud-returned error after reconnect does not undo physical cash collection; always preserve the original observation.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

