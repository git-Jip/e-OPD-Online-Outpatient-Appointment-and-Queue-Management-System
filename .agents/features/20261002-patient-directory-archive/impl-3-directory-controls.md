---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 3: Archived filter and archive/restore controls in the directory

- Plan: `plan-3-directory-controls.md`
- Part: all (phases 1-3)
- Date: 2026-10-02
- Spec revision: 1

## Summary

The directory row is no longer one big button, so it can host an action without
nesting a button inside a button. Doctor secretaries and OPD staff get an
Archive control, a required-reason dialog, an Active/Archived filter, and a
Restore control on archived rows. Doctors get the filter and can open archived
records, but no archive or restore control is rendered for them at all.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/common/PatientDirectoryPage.jsx` | Row restructured into a container holding a record button and an action slot; `view` state threaded into `loadPatients`; Active/Archived filter; archive dialog; archive and restore handlers; conflict handling by `code`. |
| `client/src/pages/doctor-secretary/SecretaryPatientsPage.jsx` | Passes `archivePatient` / `restorePatient`. |
| `client/src/pages/opd-staff/StaffPatientsPage.jsx` | Passes the same two. |
| `client/src/pages/doctor/DoctorPatientsPage.jsx` | **Deliberately unchanged.** |
| `client/src/services/doctorModuleService.js` | `archiveDoctorPatient`, `restoreDoctorPatient`. |
| `client/src/services/staffService.js` | `archiveStaffPatient`, `restoreStaffPatient`. |

## Deviations from the plan

- **`canArchive` is derived, not a separate prop.** The plan specified a
  `canArchive` boolean alongside the two callbacks. Passing both a flag and the
  callbacks allows them to disagree. `canArchive` is now
  `Boolean(archivePatient && restorePatient)`, so a page that does not supply
  the callbacks cannot render a control that would have nothing to call. The
  observable behaviour is what the plan asked for.
- **The two reverification wrappers use a no-op fallback.** React hooks must run
  unconditionally, so `useReverifiedAction(archivePatient ?? (async () => {}))`
  keeps the hook order stable on the doctor page, where no callback is passed.
  The fallback is unreachable because the controls are not rendered there.
- **The archived row's detail line lives inside the record button**, not in the
  action slot, so the reason and actor read as part of the patient's entry.

Nothing material enough to need the user's approval.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | pass (clean) |
| `npm run build` | pass (the expected chunk-size warning) |
| `npm run test` | pass, exit code 0 — all 18 suites |
| `npm run test:e2e` | pass — 8 passed (35.7s) |
| `npm run db:validate` | pass; `git diff` on `schema.prisma` is empty |

Pre-existing failures confirmed on the previous commit: none. Nothing failed.

## Manual checks

- Done: loaded `/secretary/patients` in a browser. The route guard redirected to
  `/login`, which is correct behaviour for an unauthenticated session. No console
  errors.
- Done: `npm run build` compiles the restructured row and the dialog.

**Not done — and this is the significant gap in this plan.** Every behavioural
check the plan lists needs a signed-in doctor secretary, OPD staff member and
doctor. I did not sign in: I do not have credentials, and signing into the
user's accounts is outside what I should do. So **none of the following have
been observed running**:

- Archiving a patient with a reason and seeing them leave the list
- The Active/Archived filter, and reason/actor/date on an archived row
- Restoring from the Archived view
- The two conflict messages (active visit, unpaid bill)
- The Clerk reverification challenge appearing, and cancelling it changing nothing
- That the doctor directory renders no archive or restore control
- The keyboard-only pass over a row
- The administrator Archives page row from Plan 2

The server behaviour underneath all of these is covered by the integration suite
from Plans 1 and 2, which does pass. What is unverified is the wiring between
that server behaviour and these controls. A reviewer with a signed-in session
should treat this list as the review checklist.

## Notes for the reviewer

- **Nothing in this plan is a security control.** Every guard, permission and
  reverification check is on the server. The client reads `details.code` and
  translates it; it never pre-filters. If a conflict message is wrong, the fix
  is the translation, not a client-side guard.
- **The doctor page is read-only by construction.** `DoctorPatientsPage` does
  not pass the callbacks, so `canArchive` is false and the action slot receives
  `null` — the control is absent from the DOM rather than disabled. Worth
  confirming in the rendered markup.
- **Switching view clears the selected patient** (`changeView`), because the open
  record may not exist in the view being switched to.
- The archive dialog is `FormDialog`, which already portals to `document.body`
  and traps focus, so it is not affected by the stacking-context problem fixed
  earlier in the payment workspace.
- `PatientDirectoryPage.jsx` is now 761 lines, **above the 500-line hard limit in
  `project.md`** and above what the plan's acceptance allowed. The plan said to
  extract the archived row into its own component if that happened. I did not do
  the extraction — it would have been a second structural change on top of the
  row restructure in the same unreviewed diff. **This needs to be resolved
  before ship**, either as a review finding or a follow-up plan. I am flagging it
  rather than leaving it to be discovered.

## Outcome metrics

- Lead time: same day, 2026-10-02.
- Spec changes after implementation began: 0.
- Review rounds: 0 so far.
- Automated acceptance coverage: AC3 and AC6 have **no automated coverage** —
  this repository has no client test runner, and the plan forbade adding one.
  Both rest on manual checks that have not been performed.
- Escaped defects: unknown.

## Corrections (plan 4, phase 6)

Recorded here rather than silently edited, because a reviewer has already read
this report and should be able to see what changed.

- **"`DoctorPatientsPage.jsx` — deliberately unchanged" was wrong.** The
  working tree carries a `headerClassName="doctor-hero-card"` line on it. The
  same pattern appears on the secretary and staff pages in the same diff and
  matches the branch-wide restyle, so it is almost certainly not this plan's —
  but with no committed baseline that cannot be proved either way. Review 3 F7.
  The behavioural claim (no callbacks passed, so no control renders) holds.
- **The refusal messages were invisible.** Review 3 F2: page-level `.status-error`
  is a `z-50` toast and `FormDialog`'s overlay is `z-[85]`, so both structured
  conflicts and the cancelled-reverification message rendered under the scrim,
  in the opposite corner, fading after 5.5s — and a repeated identical failure
  showed nothing at all. Fixed in plan 4 phase 4 by holding the failure in
  dialog-local state. This was a presentation bug that reading the code nearly
  hides, and no automated check in this repository could have caught it.
- **The 761-line file was reported without its baseline.** The staged copy was
  already 543 lines, so this plan worsened an existing breach rather than
  creating it. Split in plan 4 phase 1; the page is now 433.
