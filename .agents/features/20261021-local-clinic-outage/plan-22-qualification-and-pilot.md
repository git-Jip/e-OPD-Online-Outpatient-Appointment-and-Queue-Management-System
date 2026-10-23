---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 22: Outage qualification, recovery and pilot readiness

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D1, D3, D7, D8, D14, D15, D16, D18, D19, D20, D21
- Spec revision: 1
- Roadmap phase: 10 — Outage qualification and pilot readiness
- Depends on: Plan 21
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 350 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate automated failure matrix from operator runbook and pilot readiness evidence. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Outage qualification, recovery and pilot readiness exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `playwright.pwa.config.js:9`: Built-preview checks are already separate from dev browser checks.
- `server/src/routes/retiredOfflineRoutes.js:11`: Retirement responses preserve old evidence.
- `server/tests/run-integration-test.js:13`: Tests require explicit DB isolation beyond test mode.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T22.1

1. Run a reproducible synthetic multi-device scenario: normal cloud work, verified preparation, WAN outage, local shared queue/diagnosis/consultation billing/full cash, new-patient draft, reconnect, reconciliation, seal and automatic return. Capture exact code/protocol/schema versions and expected totals.
2. Inject power loss, full disk, write failure, clock skew, missing delta, stale process, revoked account, expired/day-boundary grant, lost acknowledgment, active/late gateway payment, LAN loss and incompatible app version. Include a disconnected browser that reopens from the prepared local origin.
3. Perform encrypted backup/restore and key recovery on a replacement isolated machine without promoting a second owner; restore must verify cloud epoch before enabling writes. Test retained unsynced work, canonical receipt identity and legacy evidence counts/hashes.
4. Measure the Phase 1 device/dataset/save/recovery targets on designated hardware. Document service startup, trusted DNS/TLS renewal, firewall/router, UPS/power expectations, daily readiness, cash end-of-day and manual fallback.
5. Keep the feature disabled for real records until independently reviewed and a separately authorized supervised pilot names the clinical, cash, support and rollback owners. If authority is uncertain, preserve the fence and evidence during rollback.
6. Update the actual implemented role/module documentation only after implementation exists; apply document-module then. Do not state a real-record rehearsal or deployment passed without recorded evidence.

### Part B: Verify and prepare independent review — T22.2

- Full matrix reconciles visit/diagnosis/bill/cash totals and preserves durable operations across restart and expiry.
- Retired endpoint test and old vault sentinel preservation still pass; no automatic legacy import occurs.
- Inspect API caches/logs, cross-role sockets, storage/backups and key custody; complete hardware/certificate/restore manual evidence before pilot.
- Record actual commands, fixtures, database identity and results in `impl-22-qualification-and-pilot.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T22.1 | Plan 21 | LAN Playwright/integration qualification; built PWA checks; local service/backup/recovery runbook; future-aligned project/module docs | AC36, AC37, AC38, AC39, AC40, AC42 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |
| T22.2 | T22.1 | Focused tests, implementation report and review evidence | Verification only; T22.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Full matrix reconciles visit/diagnosis/bill/cash totals and preserves durable operations across restart and expiry.
- Retired endpoint test and old vault sentinel preservation still pass; no automatic legacy import occurs.
- Inspect API caches/logs, cross-role sockets, storage/backups and key custody; complete hardware/certificate/restore manual evidence before pilot.
- Proposed focused evidence: end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Actual clinic pilot, production migrations, deployment and external effects remain separately authorized activities.

## Acceptance

- Spec: AC36, AC37, AC38, AC39, AC40, AC42.
- AC36: WHEN a process or device loses power after a committed save, THE SYSTEM SHALL recover that operation and safely retry synchronization without reporting an uncommitted save as durable.
- AC37: WHEN access expires or a clinic day ends before synchronization, THE SYSTEM SHALL stop new local work, retain and later accept authorized evidence for reconciliation without blindly expiring the cloud visit first.
- AC38: BEFORE a real-record pilot, THE SYSTEM SHALL pass a documented multi-device outage, reconnect, cash-total, restart and restore rehearsal on the designated deployment configuration.
- AC39: THE SYSTEM SHALL keep legacy encrypted vaults, old server evidence and migrations unchanged and continue returning retirement responses on the former offline API.
- AC40: THE SYSTEM SHALL exclude sensitive records and credentials from ordinary browser caches, public logs and exports, and demonstrate scoped authorization, storage encryption, key recovery and redacted diagnostics.
- AC42: BEFORE release, THE SYSTEM SHALL meet written device-count, dataset-size, recovery-time and durable-save targets measured on the designated clinic hardware.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-qualification`
- `npm run test:e2e:lan`
- `npm run test`
- `npm run test:e2e`
- `npm run test:e2e:pwa`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: record designated machine, network, browser, certificate, power, backup and recovery evidence before a real-record pilot.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.
- `document-module`: inspect actual implemented role/module behavior before synchronizing module documentation.

## Risks and stop points

- Known baseline staff billing assertion failure must be reproduced/triaged independently rather than counted as a new regression or hidden as green.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

