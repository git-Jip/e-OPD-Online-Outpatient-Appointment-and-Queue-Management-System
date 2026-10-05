---
artifact: implementation
schema: 1
feature: 20261003-appointment-slot-integrity
revision: 1
status: approved
risk: high-risk
---

# Implementation 1: Validate complete appointment intervals

- Plan: `plan-1-server-slot-validation.md`
- Part: all
- Date: 2026-10-05
- Spec revision: 2
- Plan approval: user, 2026-10-03

## Summary

The booking API now accepts only full schedule-aligned by-appointment intervals. It rechecks the schedule, elapsed time, partial absence, and overlapping reservations inside the booking transaction. Concurrent requests for one reserved interval have one winner; clinic-list capacity remains separate.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/appointmentIntervals.js` | Shared grid, interval, and overlap calculations. |
| `server/src/services/appointmentService.js` | Revalidate the requested interval inside the transaction and preserve clinic-list booking and archive restoration. |
| `server/src/services/doctorService.js` | Allow schedule reads through the booking transaction. |
| `server/tests/unit/appointment-intervals.test.js` | Boundary and overlap checks. |
| `server/tests/integration/appointment-slot-integrity-flow.test.js` | Direct API, partial absence, occupied time, legacy overlap, and concurrent request checks. |
| `server/package.json`, `package.json` | Include focused checks in the server and root test commands. |

## Deviations from the plan

- None identified. Availability and patient selector presentation belong to Plan 2.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm --prefix server run test:appointment-intervals` | Passed in the full server chain on 2026-10-05. |
| `npm --prefix server run test:appointment-slots` | Passed in the full server chain on 2026-10-05. |
| `npm --prefix server run test:patient` | Passed in the full server chain on 2026-10-05 after removing a clock-dependent fixture collision. |
| `npm run lint` | Passed, exit 0 on 2026-10-05. |
| `npm run build` | Passed, exit 0 on 2026-10-05; existing large-chunk warning. |
| `npm run db:validate` | Passed, exit 0 on 2026-10-05. |
| Final `npm run check` | Coordinating agent ran it after the selector correction on 2026-10-05; exit 0 for lint, build, db:validate, all server suites, and Playwright 8 passed. |

## Manual checks

- Done: none beyond automated API and browser smoke checks.
- Not done: a signed-in patient scheduler check; the browser smoke suite covers public/auth pages, not this protected flow.

## Notes for the reviewer

- Inspect the transaction recheck and overlap handling for legacy off-grid visits. The appointment integration suite covers one reserved patient per time while retaining clinic-list capacity.
- The final complete root check passed. The signed-in patient scheduler remains a separate manual verification limit.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: none known after revision 2 approval.
- Review rounds: one independent pass in `review-1-server-slot-validation.md`.
- Automated acceptance coverage: AC2-AC8 through unit and direct API tests.
- Escaped defects: none identified in local review; protected UI remains unverified.
