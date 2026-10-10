---
artifact: spec
schema: 1
feature: 20261010-past-appointments-order
revision: 1
status: spec-approved
risk: standard
---

# Past appointments ordered by visit date

- Feature id: 20261010-past-appointments-order
- Revision: 1
- Status: spec-approved
- Risk lane: standard
- Approved by: user, 2026-10-10
- Related decisions: none

## Problem

The patient Past Appointments view currently orders terminal records by when they were closed. The user wants the newest scheduled visit first, so an older visit closed today stays with its original visit date. The authoritative project description and patient module documentation still require most-recently-closed ordering and must be revised before this behavior ships.

Facts found in the repository:

- `docs/proposed-project.md` says past records show the most recently closed first.
- `docs/modules/patient/modules.md` repeats that rule in Past Appointment Records.
- `client/src/pages/patient/AppointmentListPage.jsx` separates active and terminal statuses; the committed Past comparator uses the latest available closure timestamp. A local uncommitted edit orders by appointment date and start time, then uses closure time to break ties.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | How are Past Appointments ordered? | Scheduled visit date and time, newest first; closure time breaks ties. | Patients can find visits by the date shown on each row. |
| D2 | Where does the new order apply? | Patient Past Appointments only. Active appointments retain nearest-visit-first ordering and the existing status split remains. | The requested change concerns the Past list. |
| D3 | What happens to the conflicting written rule? | Revise the authoritative project description and patient module documentation to state D1. | The shipped behavior and project contract must agree. |

## Out of scope

- Sorting doctor, secretary, or OPD Staff appointment views: no change requested.
- Adding a sort selector or new history statuses: the existing two-view layout remains.
- Changing appointment dates, closure timestamps, or persisted records: display ordering only.

## Acceptance criteria

- AC1: WHEN a patient opens Past Appointments, THE SYSTEM SHALL show terminal appointment records by scheduled visit date and time from newest to oldest.
- AC2: WHEN two Past records have the same scheduled visit date and time, THE SYSTEM SHALL show the more recently closed record first.
- AC3: WHILE viewing Active Appointments, THE SYSTEM SHALL keep the nearest scheduled visit first.
- AC4: THE SYSTEM SHALL keep the existing Active and Past status membership unchanged.
- AC5: THE authoritative project description and patient module documentation SHALL state the approved Past ordering.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | No authorization or data access change. | Existing Patient route and data source remain. |
| Privacy | No new data is exposed. | Same appointments and fields remain visible. |
| Accessibility | Existing row and tab navigation remains usable. | Focused UI check or existing browser coverage. |
| Performance | Client ordering remains bounded by the fetched appointment list. | Inspect comparator and run the client checks. |
| Observability | Not applicable; no new event or mutation. | Read-only display change. |
| Rollback | Restore the previous comparator and matching documentation if this ordering is withdrawn. | Explicit diff. |
| Database | No schema, roles, permissions, statuses, enums, relationships, or persisted-field change. | No migration required. |

## Follow-ups

- None for this ordering decision.

## Change log

- 2026-10-10: Spec approved; replaces most-recently-closed ordering for the Patient Past view.
