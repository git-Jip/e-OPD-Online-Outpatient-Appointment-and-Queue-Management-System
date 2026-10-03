---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 4: Review fix round

- Plan: `plan-4-review-fixes.md`
- Part: all six phases
- Date: 2026-10-02
- Spec revision: 2

## Summary

Every finding from reviews 1, 2 and 3 is closed or consciously deferred. The
archive race is narrowed, and the claim about it is finally accurate: it is
closed against counterparties that are themselves serializable and open against
walk-in registration and bill posting, which run at READ COMMITTED. A patient archive
is visible and restorable on the administrator Archives page, which it never was
before. A refusal is rendered where the person reading it is looking. The test
suites prove what they claim, including two halves that had no coverage at all.
No file is over the 500-line limit.

## Files changed

| File | Phase | Change |
| --- | --- | --- |
| `client/src/components/patient/PatientRecordModal.jsx` | 1 | New. Extracted from the directory page. |
| `client/src/components/patient/PatientDirectoryRow.jsx` | 1 | New. Extracted; later uses `formatLongDate`. |
| `client/src/utils/patientDirectory.js` | 1 | New. The four shared formatters. |
| `client/src/pages/common/PatientDirectoryPage.jsx` | 1, 4 | 761 → 433 lines. Dialog-local `archiveError`; the no-op reverification fallback now throws. |
| `server/tests/integration/support/patient-directory-archive-fixtures.js` | 1, 5 | New. Seeding, teardown and the HTTP client factory. |
| `server/src/services/patientArchiveService.js` | 2, 6 | `runSerializableTransaction`; snapshot comment corrected. |
| `.agents/features/.../design.md` | 2 | The false race claim corrected, with the original quoted. |
| `server/src/services/adminService.js` | 3 | `listArchives()` no longer filters to `USER`. |
| `server/src/controllers/adminController.js` | 3 | "User account restored." → "Archive restored." |
| `client/src/pages/administrator/AdminArchivePage.jsx` | 3 | Four more "user account" strings fixed. |
| `server/src/services/walkInService.js` | 6 | Comment citing a retry loop that does not exist. |
| `server/tests/integration/patient-directory-archive-flow.test.js` | 1, 3, 5 | 493 lines. Positive control, permission test, refusal/anon/search assertions. |
| `server/tests/integration/patient-directory-restore-flow.test.js` | 5 | New, 353 lines. Return visit, self-booking, secretary, administrator. |
| `package.json`, `server/package.json` | 5 | `test:directory-restore` registered. |
| `impl-1`, `impl-2`, `impl-3` | 6 | Corrections appended rather than silently edited. |

## Deviations from the plan

- **Phase 5 forced the suite split the plan listed as conditional.** The file
  reached 731 lines, so it is now two suites sharing the support module, as the
  plan's fallback required.
- **The self-booking test needed a new patient fixture.** The plan assumed an
  existing one would do. Every walk-in patient already holds a visit today, and
  a SCHEDULE booking must be for the clinic day, so the booking was refused for
  reasons unrelated to archiving. A dedicated patient account was added.
- **The schedule for that test spans the whole day.** A narrow afternoon window
  had already passed its own slots by the time the suite ran.
- **`restoreArchive`'s unknown-entity case** stayed a 409 rather than reverting
  to 404, as judged acceptable by review 2.

Nothing material enough to need the user's approval beyond what was already
approved for F1 (serializable) and spec r2 (dropping the `USER` filter).

## Checks (actually run, with real output)

| Command | Result |
| --- | --- |
| `npm run lint` | Pass, exit 0. No output beyond the eslint banner. |
| `npm run db:validate` | Pass, exit 0. "The schema at prisma\schema.prisma is valid 🚀" |
| `npm run build` | Pass, exit 0. `index-CsK6nvuq.js` 974.90 kB / gzip 259.02 kB, `index-CjC5eMMt.css` 83.48 kB, with the chunk-size warning `project.md` records as expected. |
| `npm run test` | Pass, **exit 0**. 18 suites chained; 17 print a success banner (`test:realtime` prints a different line). |
| `npm run test:e2e` | Pass. "8 passed (40.4s)" |

Schema verified independently: `git diff -- server/prisma/schema.prisma` empty,
no new migration directory.

Permission grant verified intact after the revocation test:
`ARCHIVE_PATIENT_DIRECTORY` is granted to `DOCTOR_SECRETARY, OPD_STAFF`.

## Manual checks

- Done: both archive suites run in isolation, request logs read for status
  codes — `GET /api/admin/archives 200 - 2533` (a patient archive now listed),
  `POST /api/patient/appointments 201` followed by the patient reappearing.
- Done: file sizes confirmed with `wc -l` after every split.

**Not done — the whole UI.** Every client change in phases 1 and 4 is covered
only by lint and build. The protected routes need a signed-in secretary, OPD
staff member and doctor, and no agent on this feature has had a session. That
includes: the archive dialog's new error block, the extracted modal and row
rendering, the Archived filter, and the administrator Archives page showing a
patient row. See `review-3`'s click-through list.

**Not done — AC11.** `requireReverification` no-ops under `NODE_ENV=test`, so
no suite can prove it. A human must test it against a real Clerk instance with
strict MFA.

## Notes for the reviewer

- **Phase 2 claimed this wrong twice; review 4 F1 corrected it.** PostgreSQL
  serializable snapshot isolation only tracks dependencies among transactions
  that are themselves serializable, so the window stays open against
  `registerWalkInVisit` (`walkInService.js:220`) and every posted-bill writer,
  all of which run at READ COMMITTED. It is closed against the check-in and
  in-consultation transitions, which are already serializable. `design.md` now
  tabulates which is which, and the residual window is a spec follow-up.
  No test exercises concurrency either way.
- **Six of my own mistakes surfaced during phase 5**, all as hard failures:
  `RolePermission` has a composite key and no `id`; `DoctorSchedule.createdById`
  is required; schedules block user deletion in teardown; SCHEDULE bookings are
  same-day only; a narrow schedule window had no free slots; and the suite split
  broke helper signatures. All fixed, none worked around.
- **I wrote a tautological assertion in phase 3** (`assert.equal(x, x)`) and
  caught it before running. Worth noting because it is the same failure mode as
  the bug that phase fixed: a test that looks like proof and is not.
- The permission test deletes and restores a `RolePermission` row. It upserts in
  `finally` so a failure before the delete cannot turn cleanup into a second
  error, and I verified the grant afterwards.
- `formatLongDate` works on `archivedAt` only through its fallback branch: the
  ISO timestamp fails its `YYYY-MM-DD` split, `day` is `NaN`, and it falls to
  `new Date(value)`. Correct output, by fallback rather than design.

## Deliberately not fixed (reported, as the plan requires)

- `REJECTED` payments do not block archiving. D9/AC8 say `UNPAID`; a spec gap
  needing `/sdd-specify`.
- The secretary write path is not doctor-scoped while the read beside it is.
  D1 makes archiving global, so not a violation — but never a conscious choice.
- The two reads behind `view=ARCHIVED` can disagree if a restore lands between.
- Self-booking records the patient as their own restorer.
- Pre-existing and outside this feature: malformed `p-4-[2px]`
  (`FormDialog.jsx`) and `p-3-[2px]` (`DashboardLayout.jsx`); the dead
  `layout="rows"` prop (`StaffPatientsPage.jsx`); flow content inside `<button>`;
  no glyph on an archived row.
- **Needs your confirmation, not mine:** `doctorModuleRoutes.js` has five
  pre-existing routes with `requireReverification` removed. They match ADR 0001
  and belong to `20261002-payment-release-reverification`, but the git index
  predates everything so it cannot be proved. If unintended, that is a security
  regression no review here covers.

## Outcome metrics

- Lead time: same day, 2026-10-02.
- Spec changes after implementation began: 1 (revision 2, forced by review 2 F1).
- Review rounds: 1 completed on each of plans 1-3; this round answers all three.
- Automated acceptance coverage: AC1, AC2, AC4, AC5, AC7, AC8, AC9, AC10, AC12,
  AC13 covered. AC3, AC6, AC14 have no automated coverage (no client test
  runner). AC11 unprovable under `NODE_ENV=test`.
- Escaped defects: unknown.

---

## Fix round 2 (answering review 4)

All nine findings closed. Plus one failure found outside the feature.

### A failing suite that was not this feature's doing

`npm run test` was failing at `test:patient`. Cause: `patient-flow.test.js`
derives its booking slot from the wall clock (`:19`) and separately hardcodes a
second appointment at `startTime: "22:45"` for the same patient, doctor and
date. Between about **22:31 and 22:35** local time those collide on the unique
key. It had passed all day and failed at 22:35.

Fixed by dating the draft-billing appointment **yesterday** — nothing asserts on
its date or time, it exists only to carry an unposted bill. A pre-existing
latent flake, unrelated to archiving, fixed because the user asked for all
errors fixed.

### Review 4 findings

| # | Fix |
| --- | --- |
| F1 | `design.md` now tabulates which counterparties the window is closed against (the already-serializable queue and consultation transitions) and which it is open against (`registerWalkInVisit`, every posted-bill writer — both READ COMMITTED). The residual window is accepted, with reasons, and recorded in the spec Follow-ups. `impl-4`'s two overstated sentences rewritten. **No code change** — closing it properly needs `lockUserForUpdate` on both sides of shared booking, walk-in and payment workflows, which belongs to its own decision. |
| F2 | AC1 now asserts queue entries and payment records are unchanged, not just inspects them. |
| F3 | All four dropped sub-assertions added: the restore route's permission guard; `GET /doctor/patients?view=ARCHIVED` (so the doctor-side serializer finally executes); exactly one `PATIENT_RESTORED` row with `restoredAt` and `restoredById` set; and no `USER_RESTORED` row for a patient archive. |
| F4 | `archiveError` now clears on Cancel, on opening the dialog for another patient, and on switching view. A single `openArchiveDialog` helper is the only door in, so a refusal cannot follow the dialog to the next patient. |
| F5 | Recorded in the spec Follow-ups: the Archives page now shares one 200-row budget between two entity types with no pagination or filter. |
| F6 | The sixth site fixed — the administrator dashboard's Archives tile. |
| F7 | The teardown's walk-in clause is scoped through the suite's own doctor instead of matching every counter record in the database. |
| F8 | Both line counts corrected (**433**, verified after the last edit) and the self-contradictory suite-count sentence rewritten: 16 before this feature, 17 after plan 1, 19 now. |
| F9 | The three deferrals plus F5 added to the spec Follow-ups (spec **revision 3**); `design.md` bumped to spec revision 2; `prompts.md` now states where the feature stands and what needs a human. |

### Suites split again

Adding F2 and F3 pushed the archive suite to 572, over the limit. It is now
three suites by concern, sharing the support module: **archive** (442, core
behaviour and guards), **restore** (347, the ways a patient comes back) and
**access** (224, permission, refusal and anonymous callers). The chain runs 19.

### Database cleanup

Eight `dir-archive-*` fixture users left in the local database by the aborted
phase 5 runs were removed, with their doctors, appointments, schedules, queues,
payments and audit rows. Verified: no stray `PATIENT` archive rows remain.
Three older fixture users from August (`operations-*`, `mobile-patient-*`)
predate this session and were left alone.

### Checks (real output)

| Command | Result |
| --- | --- |
| `npm run lint` | Pass, exit 0, banner only. |
| `npm run db:validate` | Pass. "The schema at prisma\schema.prisma is valid 🚀" |
| `npm run build` | Pass. "✓ built in 1.46s" |
| `npm run test` | Pass, **exit 0**, 19 suites. |
| `npm run test:e2e` | Pass. "8 passed (1.5m)" |

No file in the feature exceeds 500 lines; the largest is the archive suite at
442. Schema still untouched.

### Still not done

- **The entire UI.** See `manual-verification.md`. Nothing client-side has been
  seen running by anyone.
- **AC11.** Unprovable under `NODE_ENV=test`.
- **The five `requireReverification` removals** in `doctorModuleRoutes.js` — the
  user's call, not a reviewer's.
