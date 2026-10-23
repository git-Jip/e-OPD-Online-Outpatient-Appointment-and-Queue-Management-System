---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 9: Automatic outage and reconnect controller

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D2, D3, D10, D15, D17, D18
- Spec revision: 1
- Roadmap phase: 4 — Exclusive ownership and automatic switching
- Depends on: Plan 8
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 4).
- Estimate: about 340 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate reachability detection from ownership-transition orchestration. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Automatic outage and reconnect controller exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `client/src/components/common/PwaExperience.jsx:72`: Current client health probing is reachability, not authority.
- `server/src/app.js:60`: The public health endpoint reports API process health only.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T9.1

1. Run the switch/sync supervisor on the local server, with authenticated cloud readiness probes, consecutive observation/backoff, local database health and durable state. Browser network hints may trigger checks but cannot select a writer.
2. Automatically enter local operation only when Plans 6-8 prove readiness/ownership. Otherwise expose a specific paused reason and manual fallback text. A cloud authentication rejection is not an internet outage.
3. On reconnection enter RECONCILING, preserve the local owner while journal capture is safely sealed/drained, and invoke later sync stages. Do not resume cloud writes yet.
4. Reject stale requests and competing local processes using persisted epoch/sequence; restart reads authority from durable state and requires uncertainty checks. Do not add an automatic second server.

### Part B: Verify and prepare independent review — T9.2

- Test cloud outage vs captive portal, wrong health response, expired Clerk, LAN-only device loss, flapping WAN and stalled database.
- A restarted or stale process cannot create a second writer; missing checkpoint or expired capability yields Paused.
- Browser closed does not stop the local supervisor; server down never displays a saved state.
- Record actual commands, fixtures, database identity and results in `impl-9-automatic-state-machine.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T9.1 | Plan 8 | new server/src/lan/connection and authority controllers; durable lifecycle state and status endpoint | AC15, AC16 | fault-injected durable state-machine unit/integration tests |
| T9.2 | T9.1 | Focused tests, implementation report and review evidence | Verification only; T9.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Test cloud outage vs captive portal, wrong health response, expired Clerk, LAN-only device loss, flapping WAN and stalled database.
- A restarted or stale process cannot create a second writer; missing checkpoint or expired capability yields Paused.
- Browser closed does not stop the local supervisor; server down never displays a saved state.
- Proposed focused evidence: fault-injected durable state-machine unit/integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: UI routing Plan 10; synchronization transport Plan 17 and final handover Plan 21.

## Acceptance

- Spec: AC15, AC16.
- AC15: WHEN a prepared scope loses cloud reachability and all authority and checkpoint checks pass, THE SYSTEM SHALL automatically enter local operation without changing ownership solely from browser online/offline hints.
- AC16: WHEN connectivity flaps, a stale process restarts or a second local process starts, THE SYSTEM SHALL preserve one writer and reject stale epochs and requests.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-state`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- The feature must describe paused operation honestly; it cannot promise instant fallback under every abrupt partition.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

