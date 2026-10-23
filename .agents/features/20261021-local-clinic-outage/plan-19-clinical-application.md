---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 19: Cloud application of local visits and diagnoses

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D5, D10, D11, D15, D16, D17
- Spec revision: 1
- Roadmap phase: 8 — Cloud synchronization and application
- Depends on: Plan 18
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate visit/queue mapping from diagnosis/completion application. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Cloud application of local visits and diagnoses exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/services/doctorModuleService.js:1026`: Live diagnosis guards cannot be bypassed by pretending a past visit is serving now.
- `server/src/services/doctorModuleService.js:1356`: Completion requires diagnosis.
- `server/prisma/schema.prisma:631`: Canonical appointment identity has active-visit uniqueness.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T19.1

1. Use a dedicated provenance-checked application adapter under the protected ownership transaction, preserving original capture times, actor, scope and local order. Recheck current assignments/permissions and expected canonical versions; revoked authority holds evidence for review.
2. Map existing prepared IDs exactly and create eligible existing-patient local arrivals once, preserving exclusive-scope queue numbering and unique canonical identities. Never silently reallocate a number that conflicts with canonical data.
3. Apply dependency-ordered queue transitions, diagnosis and completion without weakening ordinary live routes or manufacturing current serving state. Store the import audit and required snapshot/provenance link.
4. Keep waiting dependencies separate from review conflicts so a completion arriving before its diagnosis does not block the diagnosis or unrelated valid work.

### Part B: Verify and prepare independent review — T19.2

- Out-of-order/repeated visit, queue, diagnosis and completion messages reach one canonical result with correct original attribution.
- Changed appointment, existing duplicate visit, revoked doctor, expired-day housekeeping race and diagnosis text conflict produce review without overwrite.
- No bill is financially applied before the clinical prerequisite is valid.
- Record actual commands, fixtures, database identity and results in `impl-19-clinical-application.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T19.1 | Plan 18 | cloud LAN clinical application services; canonical appointment/queue mappings; preserved clinical audit/review | AC31 | clinical mapping, dependency, authorization and day-rollover integration tests |
| T19.2 | T19.1 | Focused tests, implementation report and review evidence | Verification only; T19.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Out-of-order/repeated visit, queue, diagnosis and completion messages reach one canonical result with correct original attribution.
- Changed appointment, existing duplicate visit, revoked doctor, expired-day housekeeping race and diagnosis text conflict produce review without overwrite.
- No bill is financially applied before the clinical prerequisite is valid.
- Proposed focused evidence: clinical mapping, dependency, authorization and day-rollover integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Financial application Plan 20 and review/handover Plan 21.

## Acceptance

- Spec: AC31.
- AC31: WHEN clinical operations synchronize, THE SYSTEM SHALL apply each authorized visit, queue transition, diagnosis and completion once with original attribution, dependency order and conflict checks.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-clinical-apply`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- If a conflict affects queue continuity or patient identity, do not silently continue dependent clinical application.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

