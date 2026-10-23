---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 5: Daily staff and device preparation

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D5, D7, D8, D9, D18
- Spec revision: 1
- Roadmap phase: 3 — Daily online preparation
- Depends on: Plan 4
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 3).
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate signed capability issuance from local session/device enforcement. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Daily staff and device preparation exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/middleware/auth.js:214`: Cloud authorization requires an active Clerk session.
- `server/src/realtime.js:66`: Current socket login is cloud-dependent.
- `server/src/common/utils/date.js:1`: Business dates use Asia/Manila.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T5.1

1. Through an authenticated cloud preparation endpoint, verify active staff, existing permissions, current application MFA, assigned doctor and designated appliance/device identity. Issue purpose-bound signed capabilities for the approved scope and earlier-of-day-end/12-hour expiry.
2. Implement the reviewed online handoff to a prepared local origin using one-use short-lived authorization codes or equivalent design; redeem over trusted channels, bind identity to device possession, and use HttpOnly/Secure/SameSite scoped local sessions with CSRF and rate limits.
3. Do not copy Clerk secrets, password hashes, authenticator seeds, recovery codes or reusable bearer tokens into snapshots. Local capabilities never authenticate ordinary cloud routes.
4. Enforce access expiry on reads, writes and sockets independently of browser timers. Logout/account changes lock the corresponding local session; pending work remains. Fresh online revocation is incorporated during preparation/reconnect and never claimed immediate during disconnection.

### Part B: Verify and prepare independent review — T5.2

- Cross-device/user/doctor/epoch substitution, expired/altered grants, replayed handoff codes and CSRF all fail.
- Test 12-hour and Asia/Manila midnight boundaries, logout and disconnected socket expiry; preserved journal counts remain unchanged.
- Unprepared accounts and patients cannot open local personnel workflows.
- Record actual commands, fixtures, database identity and results in `impl-5-daily-access.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T5.1 | Plan 4 | new cloud LAN preparation auth; server/src/lan/security; prepared-device bootstrap and local scoped sessions | AC06, AC07 | capability/session HTTP tests and expiry boundary tests |
| T5.2 | T5.1 | Focused tests, implementation report and review evidence | Verification only; T5.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Cross-device/user/doctor/epoch substitution, expired/altered grants, replayed handoff codes and CSRF all fail.
- Test 12-hour and Asia/Manila midnight boundaries, logout and disconnected socket expiry; preserved journal counts remain unchanged.
- Unprepared accounts and patients cannot open local personnel workflows.
- Proposed focused evidence: capability/session HTTP tests and expiry boundary tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Dataset preparation Plan 6 and production Clerk/origin provisioning in final qualification.

## Acceptance

- Spec: AC06, AC07.
- AC06: WHEN staff prepare online, THE SYSTEM SHALL require active permitted accounts, device binding, assigned-doctor scope and current personnel MFA before issuing bounded local authority.
- AC07: WHEN local access reaches the earlier of preparation plus 12 hours or clinic-day end, THE SYSTEM SHALL reject further operational reads/writes while preserving unsynchronized evidence and preventing access by another account.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-access`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- If the chosen bootstrap cannot reopen securely after browser restart without online Clerk, stop and repair the design before clinical work.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

