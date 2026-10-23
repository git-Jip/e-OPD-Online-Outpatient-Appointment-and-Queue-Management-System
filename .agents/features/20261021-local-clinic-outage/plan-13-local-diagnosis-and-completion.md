---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 13: Doctor diagnosis and gated completion

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D5, D11, D12, D15, D16
- Spec revision: 1
- Roadmap phase: 6 — Diagnosis and registration drafts
- Depends on: Plan 12
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate diagnosis persistence/routes from completion and client integration. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Doctor diagnosis and gated completion exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/doctorModuleService.js:1026`: Diagnosis is restricted to the responsible serving appointment.
- `server/src/services/doctorModuleService.js:1356`: Completion requires a nonempty diagnosis.
- `server/prisma/schema.prisma:599`: Canonical diagnosis has a bounded field.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T13.1

1. Reuse diagnosis validation/limits and the existing doctor form in local context. Verify assigned doctor, serving appointment, current epoch and entity version before saving attributable content and a journal operation atomically.
2. Require the secretary to read the committed local diagnosis when completing the serving visit. Commit diagnosis-linked completion and billing eligibility in dependency order; do not require a browser-to-browser handoff.
3. Keep completed diagnoses read-only through this scope; conflicts preserve original text/version rather than silently replacing another author's record. Local completion is clearly pending cloud application.

### Part B: Verify and prepare independent review — T13.2

- Doctor saves on one device, secretary completes on another; completion before committed diagnosis fails.
- Another doctor, non-serving appointment, expired grant, stale version and oversized text all fail without journal side effects.
- Crash after diagnosis commit and before completion permits safe recovery, and no bill becomes eligible prematurely.
- Record actual commands, fixtures, database identity and results in `impl-13-local-diagnosis-and-completion.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T13.1 | Plan 12 | local clinical Prisma fields/migration; local clinical service; DoctorQueuePage and existing diagnosis form; queue completion hook | AC22, AC23 | multi-device diagnosis/completion and negative authorization tests |
| T13.2 | T13.1 | Focused tests, implementation report and review evidence | Verification only; T13.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Doctor saves on one device, secretary completes on another; completion before committed diagnosis fails.
- Another doctor, non-serving appointment, expired grant, stale version and oversized text all fail without journal side effects.
- Crash after diagnosis commit and before completion permits safe recovery, and no bill becomes eligible prematurely.
- Proposed focused evidence: multi-device diagnosis/completion and negative authorization tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Canonical historical application Plan 19; bills Plan 15.

## Acceptance

- Spec: AC22, AC23.
- AC22: WHEN a doctor saves a diagnosis, THE SYSTEM SHALL require that doctor's authorized serving appointment and durably store attributable diagnosis content.
- AC23: WHEN a secretary attempts completion, THE SYSTEM SHALL require the committed diagnosis before completion and bill eligibility can advance.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: expected: update the appropriate cloud or LAN Prisma schema and add a migration for persisted fields/relationships/statuses. Validate both applicable schemas and prove preservation in an isolated local database. Never edit an already-applied migration.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-clinical`
- `npm run test:e2e:lan`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Never weaken the online serving/completion guards to replay historical work; use the later provenance-checked import path.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

