---
artifact: implementation
schema: 1
feature: 20261003-appointment-slot-integrity
revision: 1
status: approved
risk: high-risk
---

# Implementation 2: Show selectable appointment times

- Plan: `plan-2-availability-and-selector.md`
- Part: all, with protected browser check outstanding
- Date: 2026-10-05
- Spec revision: 2
- Plan approval: user, 2026-10-03

## Summary

Date and monthly availability now expose complete, unoccupied appointment times. Partial doctor absence hides only the affected intervals. The patient scheduler uses those server-provided times, clears a selected time and confirmation on availability refresh, and blocks a stale selection at confirmation and submission.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/doctorService.js` | Compute open times from schedules, exceptions, and active reservations in bounded date/month queries. |
| `server/src/services/appointmentIntervals.js` | Share full-length interval calculations with submission validation. |
| `client/src/pages/patient/BookAppointmentPage.jsx` | Use server-provided `appointmentTimes`; clear and reject a stale selected time after monthly or realtime refresh. |
| `server/tests/integration/appointment-slot-integrity-flow.test.js` | Availability response and partial-absence assertions. |

## Deviations from the plan

- No new client component was extracted because the change removed the page's local time-generation loop. It did not add another time-calculation implementation.
- The signed-in patient browser check remains unverified; the available eight browser smoke tests cover public/auth routes.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm --prefix server run test:appointment-slots` | Passed in the full server chain on 2026-10-05. |
| `npm run lint` | Passed, exit 0 after the stale-selection fix on 2026-10-05. |
| `npm run build` | Passed, exit 0 after the stale-selection fix on 2026-10-05; existing large-chunk warning. |
| `npm run db:validate` | Passed, exit 0 on 2026-10-05. |
| `npm run test:e2e` | Eight public/auth browser checks passed on 2026-10-05; none exercises the protected scheduler. |
| Final `npm run check` | Coordinating agent ran it after the selector correction on 2026-10-05; exit 0 for lint, build, db:validate, all server suites, and Playwright 8 passed. |

## Manual checks

- Done: none for a signed-in scheduler.
- Not done: occupied-time and partial-absence rendering in a protected patient session. API assertions verify the data consumed by the selector.

## Notes for the reviewer

- The independent review initially found that refreshed availability left a saved selected time confirmed. The page now clears that state on refresh and independently checks the selected time against current `appointmentTimes` before displaying confirmation or submitting. Review this correction against realtime refresh and month changes.
- The final complete root check passed. The signed-in patient scheduler remains a separate manual verification limit.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: none known after revision 2 approval.
- Review rounds: one independent pass in `review-2-availability-and-selector.md` after the stale-selection correction.
- Automated acceptance coverage: AC1 server payload and selector data path; protected UI rendering remains manual.
- Escaped defects: none identified in local review; protected UI remains unverified.
