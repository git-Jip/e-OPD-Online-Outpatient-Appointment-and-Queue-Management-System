---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 10: Prepared local client and clear connection states

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D1, D2, D3, D5, D7, D9, D18, D19
- Spec revision: 1
- Roadmap phase: 4 — Exclusive ownership and automatic switching
- Depends on: Plan 9
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction to implement Phase 5; Plan 10 is its missing prerequisite).
- Estimate: about 370 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate local bootstrap/API routing from status and unsent-form handling. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Prepared local client and clear connection states exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `client/src/main.jsx:11`: ConnectivityGate currently encloses lazy application loading.
- `client/src/OnlineApplication.jsx:6`: The normal app starts the live Clerk/AuthProvider path.
- `client/src/services/api.js:10`: The existing Axios client has one configured API base URL.
- `playwright.pwa.config.js:9`: PWA checks use a built preview rather than a dev service worker.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T10.1

1. Implement the Phase 1 selected entry topology and separate prepared local application context before live Clerk bootstrap. Route only an explicit allowed set of local capabilities; keep normal cloud authentication unchanged.
2. Add clear Online, Preparing, Local clinic, Paused, Syncing, Needs review and Expired states with text/glyphs. Show current scope, checkpoint age, pending count and blocked reason without technical implementation clutter.
3. Preserve unsent form content during transitions. Resolve a request whose response was lost through stable operation status; never blindly replay a cloud mutation to the local API or report browser-only form state as saved.
4. Keep API responses/clinical content out of service-worker caches and ordinary localStorage. Provide a built two-origin/two-context browser harness and package test:e2e:lan script, with HTTPS trust matching the approved design.

### Part B: Verify and prepare independent review — T10.2

- Prepare online then block all WAN, close/reopen browser and open from two supported devices: local assets/access do not require Clerk or CDN availability.
- Drop a response after server commit; the UI resolves one result without duplicate save.
- Unprepared or expired device sees an explanatory block; installed old clients remain retired.
- Record actual commands, fixtures, database identity and results in `impl-10-client-entry-and-switching.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T10.1 | Plan 9 | client/src/main.jsx; OnlineApplication.jsx; PwaExperience.jsx; API/realtime adapters; new client/src/lan; new LAN browser harness | AC05, AC17, AC18 | built LAN entry, switch, response-loss and cold-start Playwright tests |
| T10.2 | T10.1 | Focused tests, implementation report and review evidence | Verification only; T10.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Prepare online then block all WAN, close/reopen browser and open from two supported devices: local assets/access do not require Clerk or CDN availability.
- Drop a response after server commit; the UI resolves one result without duplicate save.
- Unprepared or expired device sees an explanatory block; installed old clients remain retired.
- Proposed focused evidence: built LAN entry, switch, response-loss and cold-start Playwright tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Clinical and payment forms arrive in Plans 12-16; this phase exposes only readiness/status and authorized shell.

## Acceptance

- Spec: AC05, AC17, AC18.
- AC05: WHEN two prepared devices reopen the local application with WAN access blocked, THE SYSTEM SHALL serve the required application assets and authenticated local API over a trusted clinic HTTPS origin.
- AC17: WHEN the cloud or Clerk cannot be reached, THE SYSTEM SHALL open the prepared local workspace without bootstrapping live Clerk and display local, paused, syncing, review or expired state explicitly.
- AC18: WHEN a request loses its response during switching, THE SYSTEM SHALL resolve its stable operation identity before offering resubmission or reporting a successful save.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm run test:e2e:lan`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Do not replace the entire existing AuthContext or enable a generic local JWT/password path to make cold-start pass.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

