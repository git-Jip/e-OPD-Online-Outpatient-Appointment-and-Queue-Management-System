---
artifact: implementation
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: One-entry Patient signup

- Plan: `plan-2-patient-details-before-clerk.md`, revision 3
- Spec: `spec.md`, revision 4
- Date: 2026-10-16
- Part: all

## Summary

Public Patient signup now collects the new/existing choice and Patient details before Clerk credentials. Fields use two columns on wide screens and one on phones. Back navigation preserves entered details. A 30-minute tab draft is bound only when verified Clerk synchronization creates a new incomplete Patient account. The profile screen then attempts one authenticated save. A failed save leaves a prefilled form; possible hospital-record matches still follow the existing OPD Staff claim process. Staff invitation continuation bypasses the Patient steps.

## Files changed

| File | Change |
| --- | --- |
| `client/src/components/patient/PreAccountPatientForm.jsx` | Patient fields, local validation, responsive columns, back navigation. |
| `client/src/utils/patientSignupDraft.js` | Tab-only draft, expiry, account binding, cleanup. |
| `client/src/pages/auth/SignUpPage.jsx` | Form before Clerk, edit/back paths, invitation bypass. |
| `client/src/contexts/AuthContext.jsx` | Bind only after a newly created Patient sync; clear on sign-in, sign-out, and expiry. |
| `server/src/services/authService.js` | Return `createdDuringSync` from verified Clerk sync. |
| `client/src/pages/patient/PatientProfilePage.jsx` | Prefill and save the bound draft once; retain error and match recovery. |
| `client/src/layouts/AuthLayout.jsx` | Let long forms scroll from the top and widen public signup. |
| `client/src/pages/auth/ClerkSecurityPages.jsx`, `LoginPage.jsx` | Clear unfinished drafts on sign-in paths. |
| `tests/e2e/auth-smoke.spec.js`, `server/tests/integration/auth-flow.test.js` | Focused form, draft, invitation, back-path, and new-account indicator checks. |
| `docs/proposed-project.md` and feature artifacts | Record corrected one-entry flow and UI choices. |

## Deviations and limits

- The plan needed a server `createdDuringSync` indicator so an existing incomplete account cannot consume an unbound draft. No database schema or new endpoint was added.
- The longer Patient form exposed an existing auth-layout scroll issue; the small layout change keeps the top controls reachable.
- No real Clerk account was created and no hosted database was written in this implementation. Automatic profile save after live email verification and the full staff-created account path remain operational checks.

## Checks actually run

| Check | Result |
| --- | --- |
| `git diff --check` | Pass. |
| `npm run lint` | Pass after the final code edits. |
| `npm run build` | Pass after the final code edits; existing large-chunk warning. |
| `npm run db:validate` | First run failed because this worktree has no `DATABASE_URL`; rerun with a non-connecting placeholder URL passed schema validation. No database connection or write. |
| Focused `auth-smoke.spec.js` on isolated port 5182 | Main flow run: 15/15 passed with the running configured Clerk frontend. After the first review fixes, 5/5 targeted cases passed; after the second review fixes, 4/4 draft identity, recovery, and expiry cases passed. An earlier run misdetected Clerk because this worktree has no `.env`; a later run exposed the layout scroll issue, which was fixed and rechecked. |
| `npm run test` | Not run: no isolated test database for integration suites. Added assertions to the auth integration test but did not claim them passed. |

## Review focus

- Verify the one-entry draft cannot bind to an existing account or personnel role, including retries and sign-out.
- Verify the automatic profile save and the possible-match / pending-claim recovery behavior.
- Verify two-column layout and back navigation on both desktop and phone widths.
- Verify staff account and assisted Patient invitation paths still bypass public Patient steps.

## Independent review fixes

- Restored the birth-date suggestion for the Senior Citizen priority lane in the pre-account form until the Patient chooses a lane.
- Draft expiry now clears the separately stored patient-type choice.
- An existing account or rejected draft clears its choice. The profile page reads a patient-type choice only from a draft bound to the verified Patient ID. A focused browser test checks rejection for an existing incomplete Patient.
- Updated the design to spec revision 4 and clarified the back-path draft behavior in Plan 2.
- Scheduled deletion of the tab draft at 30 minutes, with focus and visibility rechecks after a suspended tab resumes.
- Added a guarded lost-response recovery: only a completed Clerk SignUp tied to the current Clerk user and session may show the draft to that Patient for review. This path never automatically saves; the Patient selects Save profile once. Mismatched or unavailable Clerk proof discards the draft.

Expert skills: `sdd-specify` and `sdd-plan` for approved scope revisions; `sdd-implement` for this code and evidence report.
