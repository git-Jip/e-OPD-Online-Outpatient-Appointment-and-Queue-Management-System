---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: stale
risk: high-risk
---

# Plan 3: Record-link review inside OPD Patients

> **Superseded on 2026-10-06 by spec revision 4. Do not implement this plan.**
> The current spec retires the separate review worklist after a verified
> counter connection replaces it. This document records the earlier approved
> approach only; the current sequence starts at
> `plan-3-counter-pairing-server.md` and ends with
> `plan-7-retire-record-links.md`.

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Design: `design.md` (invitation half); this plan preserves the existing
  record-claim service and moves its staff interface only.
- Implements decisions: D5 (preserved), D6, D7, D8
- Spec revision: 3
- Depends on: the patient-directory archive's protected UI and strict-MFA
  manual verification being recorded, and Plans 1-2 independently reviewed.
- Status: stale
- Superseded note: spec revision 4 replaces this plan; historical approval does not apply.
- Approval: user approved revision 1 against spec revision 3 on 2026-10-05.
- Estimate: under 400 changed lines if the existing review component is reused.
  Split before retiring the old route and navigation if the diff grows beyond
  that or if reuse requires a larger extraction.

## Goal

OPD staff can open record-link requests and possible duplicate flags from
`/staff/patients`. Pending requests and all review protections stay intact.
The separate Record links navigation item is removed only after the Patients
view works. The old `/staff/record-claims` URL redirects authorized OPD staff
to `/staff/patients?view=links` rather than becoming a dead end.

## Evidence checked in the repository

- `client/src/pages/opd-staff/StaffPatientsPage.jsx:8-21` is a small wrapper
  around `PatientDirectoryPage`; use it to own a Patients-level view switch
  without growing the shared 433-line directory component.
- `client/src/pages/opd-staff/StaffRecordClaimsPage.jsx:70-390` already renders
  status filtering, side-by-side identities, approval/rejection through
  `useReverifiedAction`, and a read-only possible-duplicates view. Reuse it.
- `client/src/App.jsx:131-136` registers the two OPD staff routes; `Navigate`
  is already imported at line 1.
- `client/src/components/navigation/dashboardNavigation.js:39-49` contains
  both Patients and the separate Record links item.
- `server/src/routes/staffRoutes.js:61-86` protects record-claim and
  duplicate-flag endpoints with `PATIENT_RECORD_CLAIM_REVIEW`. Approve/reject
  also require recent strict staff reverification. Keep these routes.
- `server/src/services/patientRecordClaimService.js:205-237` snapshots the
  submitted name, contact and birth date. Its response at `:78-82` reads the
  account's **current** verified email. Label that email accurately; do not
  claim it was frozen at submission.
- `server/tests/integration/patient-record-claim-flow.test.js` covers claim
  submission, review, approval and duplicate flags; the package command is
  `npm --prefix server run test:record-claim`.
- `docs/proposed-project.md:87,283` states the approved target scope; the
  role-specific module document still describes a separate module and wrongly
  says account email was frozen at submission.

## Phases

### Phase 1: Put review inside Patients

- Add an accessible Patients-level view switch in `StaffPatientsPage.jsx` for
  the directory and record links. The directory remains the default.
- Select the links view from `?view=links`; invalid values fall back to the
  directory. Keep the query in sync when the staff member changes views so a
  deep link returns to the same place.
- Reuse `StaffRecordClaimsPage` in the links view, including its own request
  status filter, frozen submitted identity fields, current account email,
  approval/rejection controls and Possible duplicates tab. Avoid copying its
  review logic or changing the server service.
- A staff member without `PATIENT_RECORD_CLAIM_REVIEW` may still use the
  Patients directory. The record-links view may show an access-denied state,
  but it must not leak claim data or make the directory fail. The server's
  permission checks remain authoritative.

### Phase 2: Preserve the safeguards and pending work

- Keep current pending requests, their evidence, statuses and history in the
  same database records and API. No migration or backfill is planned.
- Run the existing record-claim integration suite. Add a focused regression
  test if it lacks the case of an OPD staff member whose separate review
  permission was revoked: list, approve/reject and duplicate flags must be
  refused while ordinary Patients access still works.
- Manually check a pre-existing pending request in the new view. Compare the
  submitted name, contact and birth date with the counter record and physical
  ID; the account email is current account information, not a frozen request
  field. Check keyboard access and readable decision messages.
- Manually check approval and rejection with strict MFA. Rejection needs a
  note; existing notifications, audit and competing-claim behavior must hold.
  A possible duplicate remains read-only; no automatic merge is introduced.

### Phase 3: Retire the separate page entry

- Only after Phase 1-2 evidence passes, change `/staff/record-claims` in
  `App.jsx` to a `Navigate replace` redirect to
  `/staff/patients?view=links`. Keep it within the OPD staff protected route.
- Remove only the separate Record links item from
  `dashboardNavigation.js`; keep Patients and all server endpoints.
- Check direct navigation and browser history so an old link opens the
  equivalent Patients view without a loop or dead end.

### Phase 4: Align the role documentation

- Update `docs/proposed-project.md` and
  `docs/modules/opd-staff/modules.md` only after the UI move is verified.
  Describe record-link review as a Patients view, not a separate navigation
  module. Correct the stale claim that account email is frozen at submission.

## Tasks and traceability

| Task | Phase | Acceptance criteria | Evidence |
| --- | --- | --- | --- |
| T3.1 | 1 | AC10 | Signed-in OPD staff: request worklist, status filter, frozen submitted identity and counter columns, read-only possible duplicates inside Patients |
| T3.2 | 2 | AC11 | Existing pending request remains visible with status, evidence and history; no database rewrite |
| T3.3 | 2 | AC7 | Physical-ID comparison, separate permission, current strict MFA and attributable approval remain; signed-in manual check plus existing service tests |
| T3.4 | 2 | AC8, AC9 | Existing no-auto-link and self-signup/claim regression tests remain green; no auth or matching code changed |
| T3.5 | 2 | AC12 | Rejection requires note, sends existing notification and writes audit; integration plus signed-in manual check |
| T3.6 | 2 | AC13 | Approval preserves competing-claim, transfer, notification and audit rules; integration plus signed-in manual check |
| T3.7 | 1, 2 | AC14 | Revoked-permission staff cannot read or decide claims or see flags, while directory stays usable; server regression and manual UI check |
| T3.8 | 3 | AC15 | Old URL replace-redirects to Patients links view; direct-link and history check |
| T3.9 | 2 | AC16 | Possible duplicates stay read-only; no merge service or schema change |

## Tests and verification

- `npm run lint`, `npm run build`, `npm run db:validate`.
- `npm --prefix server run test:record-claim` and relevant access tests on a
  disposable local database. Run the broader `npm run test` before review on
  a database safe for fixture mutation.
- Use existing Playwright browser infrastructure for focused route/view and
  keyboard checks if a test Clerk session can be supplied safely. Otherwise
  record the signed-in manual evidence in the implementation report and review.
- The directory archive's `manual-verification.md` remains a prerequisite:
  as of 2026-10-05 its 39 checkboxes had no recorded result. Do not call that
  gate complete based on lint/build or server tests alone.
- A reviewer who did not implement this plan checks the real diff, old links,
  pending requests, permission denial, MFA and audit behavior before passing.

## Out of scope

- Staff-generated patient passwords, phone/SMS sign-in, email-free activation,
  and automatic linking by email, phone, token or demographic match.
- Removing physical-ID approval, review permission, strict reverification,
  rejection note, audit, notifications or possible-duplicate visibility.
- Changing whether a patient with a pending claim can use other portal areas.
- Automatically merging two records with visit history.
- Doctor-secretary authority to create first-time records or invite patients.
- Invitation sending itself (Plans 1-2), server record-claim logic changes,
  schema changes, migrations and new dependencies.

## Acceptance and rollback

- Historical coverage only: the current spec assigns these criteria to the revised plans.

This plan owns the record-link and existing-safeguard acceptance criteria. It
must leave existing server routes and persisted
claims intact. Reverting the UI/route/navigation commit restores the old
entry; no data rollback is required. If signed-in checks reveal that a pending
claim or permission boundary is missing in Patients, keep the old route and
navigation until fixed and independently reviewed.

## Expert skills

No matching project expert skill was found in the generated index or folder
scan. `sdd-plan` is the workflow skill. Recheck the folder at implementation
and review time.
