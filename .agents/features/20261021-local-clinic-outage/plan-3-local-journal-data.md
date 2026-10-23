---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 3: Local storage and synchronization evidence

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D10, D15, D16, D18, D19
- Spec revision: 1
- Roadmap phase: 2 — Local server and durable data
- Depends on: Plan 2
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 2).
- Estimate: about 350 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: review local schema/config separately from cloud receipt schema. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Local storage and synchronization evidence exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/prisma.config.ts:4`: The existing config owns the cloud schema/migration path.
- `server/src/config/prisma.js:5`: The ordinary Prisma client is bound to DATABASE_URL.
- `server/prisma/schema.prisma:1430`: Generic SyncOperation does not provide a shared-server epoch/dependency/application contract.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T3.1

1. Create an isolated LAN Prisma schema/config/client output and LAN_DATABASE_URL with explicit local migrations; avoid importing the cloud env module just to access local storage. Start with preparation manifest/checkpoint, local actor/capability reference, per-scope durable sequence, journal, dependency, sync acknowledgment and canonical mapping records.
2. Add cloud receipt/review/application-work storage separate from old offline tables, with stable server/scope/epoch/operation identity, authenticated payload hash, protocol version, statuses and deduplication constraints. Bound raw payload size and retry state.
3. Require each local domain mutation and its journal append to share one database transaction; retain unresolved clinical/cash data and replay identity beyond access expiry.
4. Add explicit LAN schema validation/generation/migration scripts targeting prisma.lan.config.ts, plus local-only rollback procedures. Do not run generic cloud migrations against the LAN database.

### Part B: Verify and prepare independent review — T3.2

- Crash before commit gives neither mutation nor journal; crash after commit leaves a recoverable operation.
- Duplicate identity and mismatched hash are distinct; lost acknowledgments and late retries preserve evidence.
- Cloud/local schema generation and migration commands point at different configs and databases.
- Record actual commands, fixtures, database identity and results in `impl-3-local-journal-data.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | Plan 2 | new server/prisma/lan/schema.prisma and server/prisma.lan.config.ts; cloud Prisma schema; new migrations and journal tests | AC03 | local journal atomicity + migration isolation integration test |
| T3.2 | T3.1 | Focused tests, implementation report and review evidence | Verification only; T3.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Crash before commit gives neither mutation nor journal; crash after commit leaves a recoverable operation.
- Duplicate identity and mismatched hash are distinct; lost acknowledgments and late retries preserve evidence.
- Cloud/local schema generation and migration commands point at different configs and databases.
- Proposed focused evidence: local journal atomicity + migration isolation integration test. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Domain-specific local tables are added with their owning later plans; transport/application are Plans 17-20.

## Acceptance

- Spec: AC03.
- AC03: THE SYSTEM SHALL durably distinguish local operations, dependencies, acknowledgments, review outcomes and canonical mappings without changing retained legacy evidence.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-journal`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Encryption, backup custody and preservation must be settled in design before any real snapshot is stored.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

