---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: Restricted LAN application service

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D1, D5, D9, D18, D19
- Spec revision: 1
- Roadmap phase: 2 — Local server and durable data
- Depends on: Plan 3
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 2).
- Estimate: about 350 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate process lifecycle/TLS bootstrap from app/static routing. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Restricted LAN application service exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/server.js:19`: Normal startup launches expiry, closure, SMS, backup and notification schedulers.
- `server/src/app.js:66`: Legacy /api/offline is retired before identity/body parsing.
- `client/vite.config.js:111`: The current build prepares static shell assets.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T4.1

1. Add an explicit LAN runtime entry that serves the built app and an allowlisted /api/lan/v1 surface using only local configuration/database. Keep it disabled and deny operational endpoints until preparation, authority and capability checks exist.
2. Never import unrestricted cloud app startup; local runtime cannot run Clerk account creation, PayMongo, SMS, cloud expiry/closure, invitation, document or report side effects. Keep health/readiness distinct from write authority.
3. Implement supported trusted HTTPS/LAN DNS launch and firewall/service supervision instructions from design; no certificate-warning bypass, development tunnel or browser security disable flags.
4. Use the existing Node/Express/Postgres stack. Add dependencies only if the reviewed lifecycle requires one and document that trade-off. Provide graceful shutdown and single-process locks without deleting journal data.

### Part B: Verify and prepare independent review — T4.2

- Boot the LAN process with cloud integrations unavailable; cloud credentials are neither required nor read.
- Attempt every unallowed route and scheduler path; no cloud connection or external effect occurs.
- Two devices reach the trusted local shell and health without WAN; an unprepared device cannot read patient data.
- Record actual commands, fixtures, database identity and results in `impl-4-local-runtime.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T4.1 | Plan 3 | new server/src/lan/server.js, app.js, config.js and database.js; local runtime scripts and operator setup notes | AC04 | HTTP route allowlist and no-external-service smoke test |
| T4.2 | T4.1 | Focused tests, implementation report and review evidence | Verification only; T4.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Boot the LAN process with cloud integrations unavailable; cloud credentials are neither required nor read.
- Attempt every unallowed route and scheduler path; no cloud connection or external effect occurs.
- Two devices reach the trusted local shell and health without WAN; an unprepared device cannot read patient data.
- Proposed focused evidence: HTTP route allowlist and no-external-service smoke test. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Personnel capabilities Plan 5; prepared records Plan 6; operational routes Plans 11-16.

## Acceptance

- Spec: AC04.
- AC04: WHILE running locally, THE SYSTEM SHALL use the designated local database and deny unauthorized routes and external side effects rather than importing the unrestricted cloud startup.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-runtime`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- A server-ready health response is not a claim that the clinic can safely write.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

