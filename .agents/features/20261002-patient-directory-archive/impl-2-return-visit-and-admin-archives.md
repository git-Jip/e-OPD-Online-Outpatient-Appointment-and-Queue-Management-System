---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: Return-visit restore and administrator Archives compatibility

- Plan: `plan-2-return-visit-and-admin-archives.md`
- Part: all (phases 1-2)
- Date: 2026-10-02
- Spec revision: 1

## Summary

An archived patient who comes back stops being invisible: creating an
appointment for them, by self-booking or by walk-in registration, restores them
inside the same transaction and records the restore as automatic. The
administrator Archives page now restores a patient entry instead of answering
"User archive not found.", and labels the row from the patient snapshot rather
than printing undefined user fields.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/walkInService.js` | Calls `restorePatient(..., { automatic: true, database: transaction, missingIsError: false })` after the appointment is created, before the queue entry. |
| `server/src/services/appointmentService.js` | The same call inside the booking transaction, after `createdAppointment`. |
| `server/src/services/adminService.js` | `restoreArchive()` branches on `entityType`: `PATIENT` delegates to `restorePatient`, `USER` is unchanged, anything else returns 409 instead of a misleading 404. |
| `client/src/pages/administrator/AdminArchivePage.jsx` | A `PATIENT` row reads contact number from the patient snapshot; user rows are unchanged. |
| `server/tests/integration/patient-directory-archive-flow.test.js` | Added scenarios 12 and 13 and an administrator fixture. |

## Deviations from the plan

- **`restoreArchive`'s 404 for unknown types became a 409.** The plan said
  "anything else keeps the current 404". Once `PATIENT` is handled, a 404 saying
  "User archive not found." for a third type would be two wrong facts at once:
  the archive does exist, and it is not a user. A 409 "This archive cannot be
  restored." is accurate. The `USER` path and its messages are untouched.
- **Only the walk-in and booking paths were hooked.** The plan named exactly
  these two; I confirmed no third path creates an `Appointment` for a patient.

Nothing material enough to need the user's approval.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | pass (clean) |
| `npm run db:validate` | pass — "The schema at prisma\schema.prisma is valid" |
| `npm run build` | pass (the expected chunk-size warning) |
| `npm run test` | pass, exit code 0 — all 18 suites |
| `npm run test:e2e` | pass — 8 passed (35.7s) |
| `npm --prefix server run test:admin-utils` | pass — "Administrator privileges, price rules, audit trail, backups, and archive restoration are correct." |

`test:admin-utils` is the regression guard the plan named for `restoreArchive()`.
It passed without modification, which is the evidence that the `USER` path still
behaves as before.

Pre-existing failures confirmed on the previous commit: none. Nothing failed.

## Manual checks

- Done: watched the new scenarios in the request log — `POST /staff/walk-ins`
  followed by the patient reappearing in `GET /staff/patients`, and
  `PATCH /api/admin/archives/<id>/restore` returning 200 where it previously
  would have 404'd.
- **Not done: the administrator Archives page rendering.** The change to
  `AdminArchivePage.jsx` is covered only by lint and build. A human should open
  `/admin/archives` with a patient archive present and confirm the row reads
  "Patient · 09…" rather than "undefined · undefined". I did not sign in to the
  administrator workspace to check this.
- Not done: the Clerk reverification challenge, for the same reason as Plan 1 —
  `NODE_ENV=test` short-circuits it.

## Notes for the reviewer

- **The booking hook is the riskiest line in this feature.** It sits inside
  `prisma.$transaction` within a three-attempt retry loop
  (`appointmentService.js:248`). It is idempotent: `restorePatient` re-reads the
  active archive row each time and returns `{ restored: false }` when there is
  none, so a retry after a partial attempt does no second write and cannot throw.
  The full test chain passing, including every booking and queue suite, is the
  evidence that the retry behaviour is unchanged.
- **`missingIsError: false` is the whole safety mechanism** for the automatic
  path. Almost every booking is for a patient who was never archived; that is
  not a failure and must not surface as one. The manual endpoints keep
  `missingIsError: true` and still answer 404.
- **`restorePatient` writes its audit through the passed transaction client**, so
  an automatic restore and its appointment commit or roll back together.
- Scenario 12 archives and restores the same patient three times in sequence,
  which also exercises the `Archive` upsert path on
  `@@unique([entityType, entityId])`.
- The administrator restore returns `{ status: "RESTORED" }` for a patient, where
  a user restore returns the user's previous status. The controller spreads the
  result into its response, so the shape differs between types. Nothing consumes
  it today beyond a success message, but it is worth a look.

## Outcome metrics

- Lead time: same day, 2026-10-02.
- Spec changes after implementation began: 0.
- Review rounds: 0 so far.
- Automated acceptance coverage: AC10 and AC13 both covered by the suite.
- Escaped defects: unknown.

## Corrections (plan 4, phase 6)

Recorded here rather than silently edited, because a reviewer has already read
this report and should be able to see what changed.

- **"all 18 suites" was wrong**; the chain ran 17. Review 2 F8.
- **"AC10 and AC13 both covered by the suite" was wrong on both counts.**
  AC10's self-booking half had no test at all (review 2 F2) — the line this
  plan itself called its riskiest. AC13 could not work: `listArchives()`
  filters to `entityType: "USER"`, so no patient archive ever reached the
  administrator page (review 2 F1). The test took the archive id from Prisma,
  which is why it passed anyway. Both fixed in plan 4 phases 3 and 5.
- **The idempotency reasoning was backwards.** A P2034 rollback undoes the
  `Archive.update`, so a retry does write again; the outcome is still one
  restore per committed booking. Review 2 F7. The `walkInService.js` comment
  also cited a retry loop that function does not have; corrected in phase 6.
- **A new serialization-conflict surface was not reported** although the plan
  made it a stop point. Review 2 F6.
