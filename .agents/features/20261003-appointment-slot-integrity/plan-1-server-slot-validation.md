---
artifact: plan
schema: 1
feature: 20261003-appointment-slot-integrity
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Validate full appointment intervals on submission

- Feature: `.agents/features/20261003-appointment-slot-integrity/spec.md`
- Design: `.agents/features/20261003-appointment-slot-integrity/design.md`
- Spec revision: 2
- Implements decisions: D1, D2, D3, D4
- Depends on: archive plan 6 for changes to `appointmentService.js`; review that plan first
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 330 lines of implementation and tests; split new helper/tests from service integration if the diff exceeds 400

## Goal

The booking API accepts only a future, full-length, schedule-aligned, unoccupied by-appointment interval and rejects stale or overlapping requests under concurrent submission.

## Evidence (checked in the repository)

- `server/src/services/appointmentService.js:202-229,320-358`: the current slot can end at the window edge after less than one visit length, and occupied capacity counts only identical starts.
- `server/src/common/validators/patientSchemas.js:51-57`: time syntax is checked but schedule alignment is not.
- `server/src/services/appointmentService.js:252-358`: booking has a serializable transaction and retry loop, but some slot decisions are made before it.
- `server/src/services/doctorModuleService.js:418-441`: weekly schedule overlaps are rejected; exception periods may still be partial.

## Phases

### Phase 1: Interval helper

- Add a small server helper for minute conversion, exact grid alignment, full end bounds, half-open interval overlap, and terminal-status filtering. Keep by-schedule capacity logic separate. Unit test boundaries including adjacent intervals and an older off-grid interval.

### Phase 2: Submission recheck

- In `appointmentService.js`, recompute the relevant active schedule and interval within the existing serializable transaction. Reject off-grid and truncated starts, elapsed times, overlapping `UNAVAILABLE` periods, and any non-terminal appointment interval that overlaps the proposed by-appointment visit. Use one reservation per by-appointment interval regardless of `maxPatients`.
- Preserve clinic-list capacity, booking method, secretary approval, queue assignment, historical rows, and the archive restoration added by archive plan 6. On P2034 retry, re-run all validation against a fresh snapshot.

### Phase 3: Regression evidence

- Add direct API tests for invalid start, last partial interval, partial absence, occupied start, legacy off-grid overlap, elapsed/stale submission, valid `PENDING` full-length booking, and same-time concurrent submissions with exactly one winner. Verify a by-schedule window with `maxPatients > 1` retains its existing clinic-list behavior.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | interval helper | AC2, AC8 | boundary and legacy-overlap unit tests |
| T1.2 | T1.1 | booking transaction | AC4, AC5, AC6 | direct API and concurrent booking tests |
| T1.3 | T1.2 | exception and by-schedule regression | AC3, AC7 | partial absence and clinic-list integration cases |

## Tests

- Focused helper unit tests and `server/tests/integration/patient-flow.test.js` cases; do not assert only a helper's implementation details.

## Out of scope

- Changing weekly schedules, visit length, booking method, maximum-patient settings, queue ordering, secretary approval, diagnosis rules, or historical appointment times. Availability UI is plan 2.

## Acceptance

- Spec: AC2-AC8 except AC1, which belongs to plan 2; AC3/AC7 server behavior is owned here and rechecked in plan 2.
- Technical: the server rejects direct invalid requests, concurrent requests cannot create two overlapping by-appointment reservations, and no schema migration is added.

## Verification

- Run lint, build, db validation, the focused patient integration suite, and relevant archive regression tests. Record real results.
- Browser rendering belongs to plan 2.

## Expert skills to apply

- None beyond the SDD workflow in this repository.

## Risks and stop points

- If the existing serializable booking transaction cannot prevent two concurrent overlapping commits, stop and revise the concurrency design before review.
- Preserve existing by-schedule behavior and archive plan 6's lock order when touching `appointmentService.js`.
