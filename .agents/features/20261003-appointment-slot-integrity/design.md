# Design: By-appointment time integrity

- Feature: `.agents/features/20261003-appointment-slot-integrity/spec.md`
- Spec revision: 2
- Risk lane: high-risk (doctor availability and concurrent reservations)

## Canonical interval

A by-appointment request is a half-open interval `[start, end)` of the
configured visit length. Its start is `window.start + n * visitLength`, where
`n` is a nonnegative integer, and `end <= window.end`. The candidate is
available only when the whole interval is in an active by-appointment weekly
window, is in the future, does not overlap any `UNAVAILABLE` exception, and
does not overlap any non-terminal appointment for that doctor and date. An
older off-grid appointment remains stored at its original time and blocks
every newly aligned interval it overlaps. Adjacent intervals do not overlap.

The by-appointment path has one reserved patient per full interval regardless
of the same window's `maxPatients`, which continues to govern the by-schedule
clinic list. Existing booking methods, secretary approval, and queue rules
remain unchanged.

## Server and client contract

The server generates candidate starts from the doctor schedule and filters
each interval against exceptions and reservations. A date availability
response contains open times and window/visit metadata but no patient
identity. Fetch reservations for the date in one bounded query rather than
one query per candidate. The patient page renders these server-valid times
and submits one selected start. It does not invent additional minutes or a
partial final slot.

The booking API independently rebuilds and validates the candidate from the
current schedule, exception, date/time, and reservation data. Do not trust an
old availability response. Keep the existing serializable transaction/retry
boundary in `appointmentService.js` and make the overlap query part of that
transaction. Two concurrent requests for the same interval must not both
commit; a serialization conflict retries and the loser sees an occupied
interval. Recheck the weekly window and visit length inside the transaction,
because a schedule can change between the initial page load and submission.

## Implementation boundaries

Keep reusable interval math in a small server helper shared by availability
and booking, with focused unit tests for alignment, end bounds, and overlap.
The server files `doctorService.js` and client
`BookAppointmentPage.jsx` already exceed the project rule's 500-line limit;
extract only the slot logic or display control needed for this change rather
than expanding those files further. Do not rewrite historical appointments
or the by-schedule path.

## Verification

Integration tests cover direct off-grid/truncated requests, partial
unavailability, occupied and legacy off-grid overlaps, stale schedule/elapsed
requests, by-schedule capacity preservation, and simultaneous same-time
booking. A protected patient browser check must verify that only full open
times can be selected. No schema migration is required; rollback is a code
revert that leaves stored appointments untouched.
