---
artifact: plan
schema: 1
feature: 20261003-appointment-slot-integrity
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: Show only selectable appointment times

- Feature: `.agents/features/20261003-appointment-slot-integrity/spec.md`
- Design: `.agents/features/20261003-appointment-slot-integrity/design.md`
- Spec revision: 2
- Implements decisions: D1, D2, D3, D4
- Depends on: plan 1 implemented and reviewed
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 350 lines of server, client, and test diff; split the client extraction from API wiring if needed

## Goal

The patient scheduler offers the same complete, unoccupied times the server will accept at submission, while a partial doctor absence hides only affected intervals.

## Evidence (checked in the repository)

- `server/src/services/doctorService.js:279-290,386-405`: availability currently excludes a whole window if any `UNAVAILABLE` period overlaps it.
- `client/src/pages/patient/BookAppointmentPage.jsx:261-274`: the page derives times locally from broad windows without occupied-time data.
- `server/src/services/appointmentService.js:202-229`: the old local interpretation permits a short final interval; plan 1 replaces submission validation.

## Phases

### Phase 1: Server availability

- Extend the existing date availability response with full, aligned open times computed through plan 1's interval helper. Fetch exceptions and non-terminal reservations for each requested date in bounded queries, not one query per proposed time. Withhold overlapping times, including intervals occupied by legacy off-grid appointments. Keep patient identities out of the response.
- Keep by-schedule clinic-list windows and capacity presentation as they are.

### Phase 2: Patient selector

- Extract the relevant slot display logic from the already oversized `BookAppointmentPage.jsx` into a focused component or helper. Render server-provided valid starts only; keep accessible labels, keyboard interaction, loading, stale-submit feedback, and existing booking method behavior.

### Phase 3: Evidence

- Add availability assertions for full intervals, partial absence, occupied time, legacy off-grid overlap, and a window whose by-schedule maxPatients exceeds one. Manually inspect a protected patient session for an occupied time and partial absence; note any Clerk access limitation rather than claiming an unseen screen passed.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | plan 1 | server date availability | AC1 | full-grid and occupied-date integration assertions |
| T2.2 | T2.1 | patient selector | AC1 | protected browser/manual check |
| T2.3 | T2.1 | partial absence presentation | AC1 | interval-level availability assertions |

## Tests

- Focused availability integration assertions plus a protected scheduler check. Plan 1 remains the owner of API rejection criteria AC2-AC8.

## Out of scope

- The spec's weekly schedule, slot length, booking method, maximum-patient, queue ordering, secretary approval, historical booking, and OPD diagnosis changes.

## Acceptance

- Spec: AC1; plan 1's AC3-AC4 and AC8 outcomes are visible on the patient page.
- Technical: response exposes no patient identity, availability queries are bounded, and oversized files do not grow further without an extraction.

## Verification

- Run lint, build, db validation, patient integration suite, and a browser check where authentication is available. Record failures and unverified manual steps.

## Expert skills to apply

- None beyond the SDD workflow in this repository.

## Risks and stop points

- If the client cannot consume server-provided times without breaking by-schedule booking, stop and revise the API contract before removing local time generation.
