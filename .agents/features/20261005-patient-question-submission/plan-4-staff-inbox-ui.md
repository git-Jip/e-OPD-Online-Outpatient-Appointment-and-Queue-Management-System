---
artifact: plan
schema: 1
feature: 20261005-patient-question-submission
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: The OPD staff inbox and the scope document

- Feature: `.agents/features/20261005-patient-question-submission/spec.md`
- Design: `design.md`
- Implements decisions: D4, D14
- Spec revision: 1
- Depends on: **plan 2** (the staff API)
- Status: plan-approved
- Approved by: user, 2026-10-05
- Estimate: about 300 lines of diff. No split point needed.

## Goal

OPD staff holding `PATIENT_QUESTION_REVIEW` have a page listing submitted
questions and can answer one, which notifies the patient.
`docs/proposed-project.md` records the capability, so the scope of record
matches the product.

## Evidence (checked in the repository)

- `client/src/pages/opd-staff/` holds the eight staff pages:
  `StaffAppointmentsPage.jsx`, `StaffDashboard.jsx`, `StaffPatientsPage.jsx`,
  `StaffPaymentsPage.jsx`, `StaffProfilePage.jsx`,
  `StaffRecordClaimsPage.jsx`, `StaffReportsPage.jsx`, `StaffWalkInPage.jsx`.
  `StaffRecordClaimsPage.jsx` is the closest analogue: a staff worklist of
  patient-submitted requests that staff act on.
- `client/src/components/navigation/dashboardNavigation.js` defines the
  per-role navigation; the staff entries live there and a new page must be
  registered.
- `client/src/services/staffService.js` is the staff Axios client to extend.
- `client/src/components/navigation/LineIcon.jsx` supplies the navigation
  glyphs; `mailbox` and `clipboard` already exist, so **no new icon asset is
  needed**.
- `project.md`: modals render at the page root with a fixed header and action
  bar and an internally scrollable body; page-level messages are toasts; status
  presentation comes from `statusTone.js` and `StaffBadge`/`StatusBadge`.
- `project.md`: the payment worklist pattern is "compact selectable rows instead
  of a separate action column", with detail opening in a page-root modal. The
  inbox should follow it rather than invent a layout.
- `docs/proposed-project.md:45` describes the Patient Module's capabilities and
  `:53` the OPD Staff Module's; `:111` and `:108` are the role summaries. These
  are the four places D14 touches.
- `docs/proposed-project.md` has **no** FAQ or question concept today, so this
  is an addition rather than a correction.

## Phases

### Phase 1: The staff API client

Files: `client/src/services/staffService.js`.

- `listPatientQuestions({ status, page })` and
  `answerPatientQuestion(id, answer)` against plan 2's routes.
- Carry the pagination through; do not fetch every question.

### Phase 2: The inbox page

Files: `client/src/pages/opd-staff/` (new page), `client/src/App.jsx`,
`client/src/components/navigation/dashboardNavigation.js`.

- Follow `StaffRecordClaimsPage.jsx`'s construction: a worklist of compact
  selectable rows, a status filter, and detail in a **page-root modal** with a
  fixed header and action bar.
- Each row: the question's first line, its status badge, and when it was
  submitted. Opening a row shows the full text and, while the status is `NEW`,
  an answer field with its own length counter.
- Status badges use `statusTone.js` and `StatusBadge`, each with a glyph as well
  as a colour. **Do not introduce a colour for this feature.**
- Answering: submit, show a toast, refresh the list. A 409 (someone answered
  first) surfaces as a toast saying so and refreshes -- **do not hide the race**.
- Register the route under the existing OPD staff `ProtectedRoute` block and add
  the navigation entry using an existing `LineIcon` glyph.
- **The page must handle being denied.** A staff account without
  `PATIENT_QUESTION_REVIEW` gets 403 from plan 2; the page shows that state
  rather than an empty list, which would read as "no questions".

### Phase 3: The scope document

Files: `docs/proposed-project.md`.

- Add the capability to the Patient Module description (`:45`) and the OPD Staff
  Module description (`:53`), and to the two role summaries (`:108`, `:111`).
- Keep it to the document's existing register: plain declarative prose, no
  marketing, consistent with the surrounding paragraphs.
- State what the feature does **and its limits**: signed-in patients only, one
  question and one answer with no threading, in-app reply, and no published FAQ
  integration. A scope document that overstates is worse than one that is
  silent.
- Do **not** answer the retention question here. D9 left it open deliberately
  and it is a hospital policy decision; the spec records it as a follow-up.

### Phase 4: Evidence

Files: none, or a staff e2e spec if a staff session can be driven.

- The staff inbox sits behind authentication, an `OPD_STAFF` role and a
  permission, so it is **not reachable from the public e2e suite**. Its evidence
  is manual: sign in as OPD staff, answer a question, confirm the patient
  receives the in-app notification and sees the answer.
- **Report this as manual evidence. Do not stub authentication to manufacture a
  green test.**

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | plan 2 | Staff client methods with pagination | - | used by T2.1 |
| T2.1 | T1.1 | Inbox page following the record-claims worklist pattern | - | manual, signed in as OPD staff |
| T2.2 | T2.1 | Answer flow; 409 surfaced honestly | - | manual |
| T2.3 | T2.1 | Route and navigation registered for OPD staff only | - | manual; a patient session cannot reach it |
| T2.4 | T2.1 | Permission denial renders as denied, not as an empty list | - | manual, with the permission revoked |
| T3.1 | none | `docs/proposed-project.md` records the capability and its limits | AC17 | reviewer reads the four edited passages |
| T4.1 | all | Plans 1-3 checks still pass | - | full suite run |

## Tests

- No new automated test is practical for the inbox: it needs an authenticated
  `OPD_STAFF` session with a specific permission, which the public e2e suite
  cannot produce. Plan 2's integration tests already cover the server rules the
  page depends on, including its permission-refusal criterion, which plan 2
  owns.
- `tests/e2e/faq.spec.js`, `landing-layout.spec.js` and `auth-smoke.spec.js`
  re-run as the regression net.
- `npm run test` re-runs plans 1 and 2's integration suites.

## Out of scope

The spec's list in full, plus: canned replies or answer templates, search or
filtering beyond the status states, routing questions by topic, and any change
to the retention position (D9 leaves it open).

## Acceptance

- Spec: AC17.
- Technical: no server file changed; no new colour token or raw literal; status
  badges come from the shared presentation; the page is registered for
  `OPD_STAFF` only; the scope document's additions are factually limited to what
  this feature does.

## Verification

- `npm run lint`, `npm run build`
- `npm run test` (plans 1 and 2's suites)
- `npx playwright test tests/e2e/faq.spec.js tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `npm run db:validate` -- should report no schema change from this plan
- Manual, signed in as OPD staff: list, open, answer; then as the patient,
  confirm the notification and the answer; then with the permission revoked,
  confirm the page says denied.

## Expert skills to apply

- None available in the repository.

## Risks and stop points

- **The scope document must not overstate.** It is the project's scope of
  record; write the limits as plainly as the capability.
- **Do not answer the retention question in `docs/proposed-project.md`.** D9
  left it to the hospital.
- **A denied staff account must not see an empty list.** That reads as "no
  questions" and would hide a misconfigured permission.
- **Do not stub authentication to produce an automated test** for a page that
  genuinely requires a permissioned staff session. Manual evidence, honestly
  reported, is the correct outcome here.
- This plan edits `client/src/App.jsx` and
  `components/navigation/dashboardNavigation.js`, both shared. Check `git status`
  first -- this tree already carries several features' uncommitted work.
