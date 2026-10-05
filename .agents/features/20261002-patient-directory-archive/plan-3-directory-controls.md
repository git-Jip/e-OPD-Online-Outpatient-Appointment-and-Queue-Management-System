---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 3: Archived filter and archive/restore controls in the directory

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Implements decisions: D3 (client), D4 (client), D6
- Spec revision: 1
- Depends on: Plan 1, independently reviewed and passed. Plan 2 is not required
  for this plan to work, but should ship first so the feature is never live with
  a patient who can be archived and cannot come back on a return visit.
- Status: plan-approved
- Estimate: about 300 lines of diff; split point: after Phase 2, deferring the
  archived list rendering (Phase 3) if the diff passes 400

## Goal

Doctor secretaries and OPD staff can archive a patient from the directory with a
reason, see archived patients under an Archived filter with who archived them
and why, and restore them from the same screen. Doctors see the filter and can
open an archived patient's record, but get no archive or restore control.

## Evidence (checked in the repository)

- `client/src/pages/common/PatientDirectoryPage.jsx:354-362`: the component's
  props — `headerClassName`, `eyebrow`, `title`, `subtitle`, `mode`,
  `loadPatients`, `showVisitHistory`. `mode` is already how the three callers
  differentiate themselves.
- `client/src/pages/common/PatientDirectoryPage.jsx:373-392`: `refreshPatients`
  calls `loadPatients({ search })`; the `view` parameter joins it here.
- `client/src/pages/common/PatientDirectoryPage.jsx:398-414`: realtime, focus
  and visibility refresh wiring that the new view must not disturb.
- `client/src/pages/common/PatientDirectoryPage.jsx:293`: `PatientNameItem` —
  **the whole row is a single `<button>`**. An archive control cannot be nested
  inside it; a `<button>` inside a `<button>` is invalid HTML and is not
  independently reachable by keyboard. This row must be restructured.
- `client/src/pages/doctor/DoctorPatientsPage.jsx:12`,
  `client/src/pages/doctor-secretary/SecretaryPatientsPage.jsx:12`,
  `client/src/pages/opd-staff/StaffPatientsPage.jsx:6`: the three callers and
  the `mode` each passes (`doctor`, `secretary`, `staff`).
- `client/src/services/doctorModuleService.js:57-62`: `getDoctorPatients`
  forwards `filters` as query params — `view` needs no client plumbing beyond
  being passed.
- `client/src/services/staffService.js:24-30`: `getStaffPatients`, same shape.
- `client/src/hooks/useReverifiedAction.js:38`: `useReverifiedAction(action)`
  wraps a call in Clerk reverification; `getSensitiveActionError(error)` at line
  58 turns a cancelled challenge into a readable message. This is the pattern for
  both new actions.
- `client/src/components/common/ConfirmDialog.jsx:91` and
  `client/src/components/common/FormDialog.jsx:77`: both already render through
  `createPortal`, so a dialog raised from this page is not trapped in a parent
  stacking context.
- `.agents/rules/project.md` Conventions: modals render at the page root with a
  fixed header and action bar; page-level messages are fixed toasts; every status
  badge carries a glyph as well as a colour; colour is a token, never a literal.

## Phases

### Phase 1: Restructure the row

- Split `PatientNameItem` so the row is a container (`<div>` or `<li>`) holding
  a button that opens the record plus, when permitted, a separate action button.
  The record button keeps the patient's name as its accessible name.
- The archive button's accessible name must include the patient's name
  (for example `aria-label={`Archive ${patient.name}`}`), because an icon-only
  control repeated down a list is otherwise indistinguishable to a screen reader.
- Keep the existing hover, selected and focus treatment. The chevron added
  earlier in place of the old "View record" text stays on the record button.
- No visual redesign beyond what hosting the action requires.

### Phase 2: Capability and the two actions

- Add props to `PatientDirectoryPage`: `canArchive` (boolean, default `false`)
  and `archivePatient` / `restorePatient` callbacks. `SecretaryPatientsPage` and
  `StaffPatientsPage` pass them; `DoctorPatientsPage` does not, so the doctor
  view is read-only by construction (D6) rather than by a conditional the next
  editor might invert.
- Add `archivePatient` and `restorePatient` to
  `client/src/services/doctorModuleService.js` and
  `client/src/services/staffService.js`, hitting the four routes from Plan 1.
- Wrap both in `useReverifiedAction` and surface failures through
  `getSensitiveActionError`, matching `PaymentPage.jsx`.
- Archiving opens a dialog that requires a reason before its confirm button
  enables, matching the server's `min(3)`. Use the existing `FormDialog`.
- Handle the two structured conflicts by code, not by message text:
  `PATIENT_ARCHIVE_ACTIVE_VISIT` and `PATIENT_ARCHIVE_UNPAID_BILL` each get a
  sentence naming what is blocking and what to do about it. The client switches
  on `code`, as the conventions require.
- The client must not pre-filter on these conditions. The server is the control;
  a client-side guess would drift and would not be a control at all.

### Phase 3: The Archived filter

- Add an Active/Archived filter to all three directories, in the existing filter
  control style. `ACTIVE` is the default, and the view is held in component
  state and passed through `loadPatients({ search, view })`.
- Under `ARCHIVED`, each row shows the reason, who archived them and when, from
  the `archive` object Plan 1 attaches. Restore replaces archive as the row
  action for the two permitted roles.
- The empty state under `ARCHIVED` reads as a normal, good state ("No archived
  patients"), not an error.
- Switching the view clears the selected patient so the record modal cannot show
  a patient that is no longer in the list.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | Plan 1 | `PatientNameItem` restructure | — (enables AC3, AC6) | manual keyboard pass: record and action reachable separately |
| T3.2 | T3.1 | `canArchive` prop; three callers | AC6 | manual: doctor directory shows no archive or restore control |
| T3.3 | T3.1 | client service calls | — | manual: network tab shows the four routes |
| T3.4 | T3.3 | archive dialog with required reason | — (server owns AC9) | manual: confirm disabled until a reason is typed |
| T3.5 | T3.4 | reverification wrapping | — (server owns AC11) | manual: challenge appears; cancelling changes nothing |
| T3.6 | T3.4 | conflict handling by `code` | — (server owns AC7, AC8) | manual: archive a checked-in patient and one with an unpaid bill |
| T3.7 | T3.1 | Active/Archived filter | AC3 | manual: archived patient appears with reason, actor and date |
| T3.8 | T3.7 | restore from the Archived view | — (server owns AC4) | manual: restore returns the patient to Active |
| T3.9 | T3.7 | view switch clears selection | — | manual: open a record, switch view, no stale modal |

## Tests

- This repository has no client unit-test runner; `project.md` lists lint,
  build, the server suites and Playwright. Client behaviour here is covered by
  manual checks and by Plan 1's server tests, which own every security
  criterion.
- Do **not** add a client test framework as part of this plan. If the
  implementer believes one is needed, stop and raise it — a new dependency is an
  "ask first" item in `project.md`.
- `npm run test:e2e` must still pass; `tests/e2e/auth-smoke.spec.js` is the only
  spec and does not cover this page.

## Out of scope

Everything in the spec's Out of scope list, plus:

- All server behaviour → Plans 1 and 2
- Bulk archive, multi-select and auto-archive by inactivity (spec Out of scope)
- Any redesign of the record modal or the directory beyond hosting the new
  control and filter
- The walk-in patient search (`GET /doctor/walk-in-patients`), which is a
  different endpoint — spec Follow-ups

## Acceptance

- Spec: AC3, AC6
- Technical:
  - No `<button>` nested inside another `<button>`.
  - Every new colour is a token; no raw Tailwind colour family
    (`project.md` Conventions).
  - Dialogs render through the existing portal-based components.
  - `PatientDirectoryPage.jsx` stays under 500 lines; if hosting the filter and
    actions pushes it past that, extract the archived row into its own component
    rather than letting the file grow.
  - The doctor directory renders no archive or restore control in the DOM at
    all, not merely a disabled one.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run test:e2e`
- Manual, as a doctor secretary and as OPD staff: archive with a reason; confirm
  the patient leaves the list; switch to Archived and confirm reason, actor and
  date; restore; confirm they return. Attempt to archive a checked-in patient
  and a patient with a posted unpaid bill and read both messages.
- Manual, as a doctor: confirm the Archived filter works and opens records, and
  that no archive or restore control exists.
- Manual keyboard-only pass over a directory row.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **File contention.** `20261002-assisted-patient-account-setup` (spec-approved,
  not yet planned) moves the record-link worklist into this same OPD Patients
  surface. This plan must ship before that feature is planned against the
  reshaped page. If that feature has started when this plan is picked up,
  **stop and report** instead of merging the two.
- **`PatientDirectoryPage` is shared by three roles.** A change made for one is
  a change for all three. Check every edit against all three callers.
- **Do not reimplement any guard on the client.** If a conflict code is missing
  or ambiguous, fix it on the server in a Plan 1 follow-up, not with a client
  workaround.
