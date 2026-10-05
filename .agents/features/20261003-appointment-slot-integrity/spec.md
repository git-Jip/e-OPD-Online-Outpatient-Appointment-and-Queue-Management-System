---
artifact: spec
schema: 1
feature: 20261003-appointment-slot-integrity
revision: 2
status: spec-approved
risk: high-risk
---

# Make appointment request times match real doctor availability

- Feature id: 20261003-appointment-slot-integrity
- Revision: 2
- Status: spec-approved
- Risk lane: high-risk (patient booking and schedule capacity)
- Approved by: user, 2026-10-03 (revision 2 slot-capacity choice confirmed)
- Related decisions: none

## Problem

Patients can submit an arbitrary minute inside a doctor's appointment window.
That permits overlapping requests and a visit shorter than the configured slot.
A partial doctor absence hides an entire appointment window, while the patient
page can show times already booked or too close to the window end.

Facts found in the code:

- `server/src/common/validators/patientSchemas.js:51-57` accepts any valid
  `HH:mm` value for an appointment request.
- `server/src/services/appointmentService.js:202-229` accepts any start inside
  a window and truncates its end at the window end. Lines 320-334 count bookings
  at only the identical start time, so 09:00 and 09:01 can overlap.
- `server/src/services/doctorService.js:279-290` and `:386-405` remove a
  whole appointment window if any unavailable period overlaps it.
- `client/src/pages/patient/BookAppointmentPage.jsx:261-274` constructs times
  from window starts without considering booked appointments or a final
  full-length slot.
- `server/src/services/doctorModuleService.js:418-441` rejects overlapping
  active weekly schedules; an exception can still close only part of one.
- `docs/proposed-project.md:179-180,252-254` says the weekly window owns
  booking method and visit length and the scheduler offers valid times.

## Reproduction

- Environment: local test server with an active by-appointment window, for
  example 14:00-17:00 with a 30-minute visit length.
- Submit `16:59` through the patient booking API. Today it can become a
  one-minute visit; a minute beside another booking can avoid the exact-start
  capacity check.
- Add an unavailable period covering only 15:00-15:30. Today the monthly
  appointment view removes the whole 14:00-17:00 window.
- Book one displayed time. The client can continue to display that time as a
  selectable option.

## Expected behavior

Patients see and can request only complete, unoccupied appointment times
aligned from each configured window's start by its visit length. A partial
unavailability removes only times whose full visit overlaps it. The server
rejects an invalid, elapsed, unavailable, or full time even when called
directly.

## Root-cause evidence

- `server/src/services/appointmentService.js:202-229,320-334`: the start is
  checked against window bounds but not slot alignment or full duration; the
  capacity query compares only the start.
- `server/src/services/doctorService.js:279-290,386-405`: the exclusion is at
  window level rather than visit-slot level.
- `client/src/pages/patient/BookAppointmentPage.jsx:261-274`: the client
  derives selectable times from broad windows without occupied-time data.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Which start times may a patient request? | Only full-length times aligned to the configured appointment window and visit length. | Arbitrary minutes overlap other visits and the last partial interval is not the doctor's configured visit. |
| D2 | How does a partial `UNAVAILABLE` period affect the day? | Hide and reject only full appointment times that overlap the unavailable period; keep unaffected times in the same window. | A partial absence is not a full-day closure. |
| D3 | How do occupied times appear? | A by-appointment time reserves one patient, even if the same weekly window allows multiple by-schedule clinic-list patients. Count any non-terminal appointment whose visit interval overlaps the proposed full visit, including an older off-grid booking. Omit occupied times and recheck on submission. | One doctor cannot hold simultaneous reserved consultations, and old records must not be re-timed or silently overlapped. |
| D4 | What existing booking behavior remains? | Same-day clinic-list booking and queue assignment, secretary approval of by-appointment requests, and the configured booking method remain as they are. | This fix concerns appointment request time validity. |

## Out of scope

- Changing the doctor's weekly schedule, slot length, booking method, or
  maximum-patient settings: D1 uses the configured window and visit length;
  D3 sets one reserved patient per by-appointment time while existing
  by-schedule capacity settings remain unchanged.
- Altering same-day by-schedule queue ordering or secretary approval: D4.
- Re-timing existing appointments: historical records stay unchanged.
- Requiring a diagnosis on OPD staff completion: the user explicitly kept the
  current staff exception.

## Acceptance criteria

- AC1: WHEN a patient views a by-appointment date, THE SYSTEM SHALL offer only
  complete visit times aligned to each applicable window's start and duration.
- AC2: IF a requested start is off the configured slot grid or would end after
  the window, THEN THE SYSTEM SHALL reject it without creating an appointment.
- AC3: IF a full visit time overlaps a partial `UNAVAILABLE` period, THEN THE
  SYSTEM SHALL omit and reject that time while preserving other valid times in
  the same window.
- AC4: IF a proposed full by-appointment visit overlaps an existing
  non-terminal reservation, THEN THE SYSTEM SHALL omit it from fresh
  availability and reject another request without creating an overlapping
  appointment.
- AC5: IF a time has elapsed or becomes unavailable after the patient viewed
  it, THEN THE SYSTEM SHALL reject a stale submission without creating an
  appointment.
- AC6: WHEN a valid time remains open, THE SYSTEM SHALL create a full-length
  `PENDING` by-appointment request for secretary review.
- AC7: THE SYSTEM SHALL preserve by-schedule clinic-list booking, queue
  assignment, weekly booking-method decisions, and existing appointments.
- AC8: IF a legacy appointment starts off the new slot grid, THEN THE SYSTEM
  SHALL leave that appointment unchanged while withholding every aligned time
  whose full visit overlaps it.

## Regression and preserved behavior

- Regression coverage: integration tests in
  `server/tests/integration/patient-flow.test.js` for off-grid, truncated,
  partial-unavailable, booked, legacy-overlap and stale-slot requests; focused
  availability assertions for the same date and a window whose by-schedule
  capacity is greater than one.
- Preserved behavior: same-day by-schedule booking, secretary approval,
  elapsed-time refusal, and unchanged historical appointment records (D4).
- Client evidence: manual scheduler check that only server-valid, full-length
  choices are selectable, including an occupied time and a partial absence.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Appointment validity is enforced by the server, including direct API calls. | AC2-AC5 integration requests. |
| Privacy | Availability must reveal no patient identity; it exposes only open times. | Availability response review. |
| Accessibility | Valid times and unavailable states remain labelled controls with keyboard access. | Manual scheduler check. |
| Performance | Monthly availability must not add a separate database query for every displayed time. | Query-path review and existing monthly test. |
| Observability | Rejections return a clear appointment conflict without a partial booking. | AC2-AC5 responses. |
| Rollback | No schema change or data rewrite; code revert preserves stored appointments. | Migration check and diff review. |

## Follow-ups

- A live browser check remains necessary for the protected patient scheduler;
  server tests and the client build cannot prove the rendered interaction.

## Change log

- 2026-10-03: Revision 2. The user chose one reserved patient per
  by-appointment time even when the weekly window allows multiple clinic-list
  patients. D3 and AC4 clarify interval overlap, and AC8 covers legacy
  off-grid appointments. No plan existed for revision 1.
- 2026-10-03: Revision 1 approved after the user confirmed aligned,
  full-length appointment times and partial-absence behavior.
