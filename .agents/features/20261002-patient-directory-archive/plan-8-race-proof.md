---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 8: Prove the archive race is closed

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Spec revision: 5
- Implements decisions: D9, D10, D12, D13
- Depends on: plans 5-7 implemented and reviewed
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 250 lines of test and any narrowly required lock correction

## Goal

Real database interleaving tests prove that archive versus check-in, queue assignment, walk-in, and posted-unpaid bill has the two outcomes required by D13, including a stale serializable snapshot.

## Evidence (checked in the repository)

- `.agents/features/20261002-patient-directory-archive/review-4-review-fixes.md:524` onward found a confirmed archive/check-in contradiction not covered by sequential tests.
- `server/src/common/utils/transaction.js:7-39` supplies serializable retry and User-row locking.
- `server/tests/integration/staff-flow.test.js:541` has a time-dependent PAUSED assertion after an 08:30 queue end; the full suite failed in the prior review after that session legitimately auto-closed later in Singapore time.

## Phases

### Phase 1: Deterministic two-order tests

- Use explicit barriers in separate local database transactions to force activity-first and archive-first order for check-in, queue assignment, walk-in, and posted-unpaid bill. Assert activity-first archive conflict, archive-first automatic restore, one audit per state change, and no archived patient with active work.
- Force a serializable caller to take a pre-archive snapshot, let the archive marker commit, then prove P2034 retry observes the archive and restores it. Also cover a READ COMMITTED bill writer waiting for the lock and reading fresh state. Do not treat sequential requests as concurrency proof.

### Phase 2: Full-suite fixture repair and verification

- Make the `staff-flow.test.js:541` PAUSED fixture independent of wall-clock closure while preserving the production closure rule. Keep this a test-only repair with an assertion that still checks the intended staff transition.
- Run every command from `project.md`; report genuine browser/Clerk network limitations and do not claim unperformed protected-role checks passed.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T8.1 | plans 5-7 | interleaving fixture | AC16 | both commit orders for each transition |
| T8.2 | T8.1 | stale snapshot and lock proof | AC16 | P2034 retry and waited READ COMMITTED writer |
| T8.3 | T8.1 | deterministic full-suite fixture | AC16 release evidence | full local test chain |

## Tests

- New focused integration suite plus the full local check chain; reviewers rerun the interleavings independently.

## Out of scope

- The spec's account deletion, clinical-data deletion, per-doctor archive state, bulk/inactivity archival, patient-facing messages, and unrelated UI cleanup.

## Acceptance

- Spec: AC16.
- Technical: no known transition can leave an archived patient with a current active visit or posted unpaid bill; test barriers prove each order.

## Verification

- Run lint, build, db validation, all integration suites and browser smoke. Record actual output, including environmental failures.

## Expert skills to apply

- None beyond the SDD workflow in this repository.

## Risks and stop points

- If a User-row marker does not invalidate the stale serializable snapshot, stop and revise the lock protocol; do not weaken the assertion or accept a residual race.
