---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Architecture and safety contract

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D1, D2, D3, D4, D7, D8, D9, D10, D17, D18, D19, D20, D21
- Spec revision: 1
- Roadmap phase: 1 — Design and baseline
- Depends on: none; retirement is the required baseline
- Status: plan-approved
- Approved by: user, 2026-10-21 (instruction: do 1; focus on code).
- Estimate: about 300 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate the protocol prototype from source-of-truth alignment. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Architecture and safety contract exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `docs/proposed-project.md:89`: Current behavior requires live API access; document the future exception without describing it as delivered.
- `server/src/server.js:19`: The cloud entry point starts maintenance and external-service schedulers.
- `server/src/middleware/auth.js:214`: Active Clerk verification is part of ordinary runtime authentication.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T1.1

1. Write design.md from the project design template. Include current/proposed readers and writers, per-doctor/day state transitions, API/envelope schemas, key custody, local grant/device/session boundaries, checkpoint/operation identities, local/client/database version compatibility, and expand/rollback paths.
2. Prototype the partition protocol before production code: standby readiness invalidation before a cloud mutation, transaction drain, last fully replicated commit, owner epoch and bounded clock checks. An expiring heartbeat or lease by itself is not proof that cloud transactions drained or that local data is complete. Missing evidence must yield Paused.
3. Evaluate a stable, trusted LAN app entry that routes normal work to the cloud against a separately prepared local origin. Record the selected topology, Clerk online preparation handoff, origin/cookie/CSRF boundaries, private-network browser permissions, HTTPS/DNS provisioning, renewal without WAN and cold-start behavior. No raw bearer in URLs or broad localhost exceptions.
4. Fix concrete save/recovery/device/data targets, clinic-day calculation, receipt-series uniqueness, server storage encryption/key recovery, update window and backup retention. Inventory legacy evidence without opening/deleting it. Resolve application file ownership with pricing/production-launch work and establish the retirement baseline first.
5. Update only the intended future scope in docs/proposed-project.md after this plan is approved. Retain the truthful retirement/current-implementation distinction. Record that the LAN server is not the normal clinical primary.

### Part B: Verify and prepare independent review — T1.2

- Review a state/sequence diagram and injected partition trace showing no duplicate writer and no takeover from a checkpoint missing an acknowledged cloud change.
- Record chosen entry topology and a two-device asset/trust experiment with WAN removed; inventory secrets permitted on the appliance.
- Document how rollback keeps the cloud fenced when unresolved local work exists.
- Record actual commands, fixtures, database identity and results in `impl-1-scope-and-design.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | retirement baseline | feature design.md; docs/proposed-project.md; shared protocol design; no operational application changes | AC01 | design trace review; source-of-truth consistency check; nonclinical protocol prototype |
| T1.2 | T1.1 | Focused tests, implementation report and review evidence | Verification only; T1.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Review a state/sequence diagram and injected partition trace showing no duplicate writer and no takeover from a checkpoint missing an acknowledged cloud change.
- Record chosen entry topology and a two-device asset/trust experiment with WAN removed; inventory secrets permitted on the appliance.
- Document how rollback keeps the cloud fenced when unresolved local work exists.
- Proposed focused evidence: design trace review; source-of-truth consistency check; nonclinical protocol prototype. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: All application code and migrations belong to Plans 2-22. Design artifacts must pass review before those plans begin.

## Acceptance

- Spec: AC01.
- AC01: WHEN implementation starts, THE SYSTEM SHALL have a reviewed design covering ownership, clocks, checkpoint consistency, authentication, protocol compatibility, rollback and the source-of-truth exception.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: none in this design-only slice. Document the required future schema/migrations in design.md; do not apply them here.

## Verification

- `git diff --check`
- This is a design/docs slice; do not run integration tests or migrations merely to edit the plan. Run the prototype only against synthetic, isolated state.
- Manual: review the design proof, source-of-truth alignment and file ownership before any later code task starts.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: map current/proposed readers, writers, compatibility window, preservation and rollback in the design.


## Risks and stop points

- If safe automatic takeover requires a changed user-visible trade-off, report the exact trade-off and request that decision; do not quietly weaken ownership or draft-only registration.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

