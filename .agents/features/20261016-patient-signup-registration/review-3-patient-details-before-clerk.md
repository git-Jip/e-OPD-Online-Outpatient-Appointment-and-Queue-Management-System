---
artifact: review
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: pass
risk: high-risk
---

# Review 3: Patient details before Clerk

- Plan: `plan-2-patient-details-before-clerk.md`, revision 3
- Spec: `spec.md`, revision 4
- Reviewer: independent `/root/patient_signup_final_review` agent; no implementation code edited
- Baseline: `48b0cc7301e8d5bd1ddc6dd9f4aba934c0c69cee`
- Scope: uncommitted `git diff`, `git status`, and the untracked Patient form, choice and draft helpers; prior Plan 1 reviews and Plan 2 implementation report read.
- Expert skills: none applicable in the repository index or folder scan; `sdd-review` workflow applied.

## Round 1 (2026-10-16)

**Verdict: changes-requested.** The reviewed code preserves the intended screen order and personnel invitation boundary, but the time limit and ambiguous sync retry need fixes.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| `git diff --check` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `npm run db:validate` with a non-connecting placeholder `DATABASE_URL` | Pass, exit 0; schema parsing only. |
| Focused browser checks | Implementation report records 15/15 and later 5/5; not rerun in this review. Their helper tests do not cover the two findings below. |
| `npm run test` and live verified-Clerk walkthrough | Not run: no isolated test database or fresh disposable identity was supplied for this review. The implementation report also marks them unverified. |

### Acceptance and traceability

| Criterion / task | Result and evidence |
| --- | --- |
| AC1, AC2 / T2.1 | Met in code: public choice, Patient form, then Clerk in `SignUpPage.jsx:137-207`; local validation in `PreAccountPatientForm.jsx:48-93`. The focused browser report covers presentation; no account was created. |
| AC3 / T2.2 | Not fully met: `AuthContext.jsx:119-124` and `patientSignupDraft.js:65-73` lose a valid unbound draft after an ambiguous successful server sync. Automatic live save remains unverified. |
| AC4, AC5 / T2.2 | Met in code: absent bound draft leads to manual choice; `patientService.js:166-168` still checks possible matches, with no automatic claim. Database-backed check unverified. |
| AC6 / T2.3 | Met in code: `/signup/continue` bypasses public Patient steps in `SignUpPage.jsx:70-71,137-207`. A real personnel invitation completion remains unverified. |
| AC7 / T2.1-T2.2 | Not met: expiry is checked only on a later read of session storage, so idle tabs retain the raw Patient data past 30 minutes. Other explicit cleanup paths are present. |
| AC8 / T2.1 | Met by code review: `PreAccountPatientForm.jsx:118-120` explains tab storage, and no pre-verification demographic request was added. Network observation is limited to the focused browser report. |
| AC9, AC10 / T2.1 | Met in code and focused browser report: responsive `sm:grid-cols-2` form and in-tab back paths in `PreAccountPatientForm.jsx` and `SignUpPage.jsx`. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | Major | The 30-minute draft is cleared only when code later reads it. Leaving Clerk account setup open and idle retains the raw name, birth date, contact number and address in `sessionStorage` indefinitely, contrary to D6/AC7 and the privacy limit. | `client/src/utils/patientSignupDraft.js:10-29`; `client/src/pages/auth/SignUpPage.jsx:185-207` | Schedule expiry cleanup while the tab is active, and recheck on focus/visibility or resumed execution. Clear the associated choice too. Add a clock-controlled test that observes storage cleanup without calling `getPatientSignupDraft()` after expiry. |
| F2 | Major | If the first `/auth/clerk/sync` creates the account but its response is lost, a retry returns `createdDuringSync=false`. Reconciliation treats the valid unbound draft as belonging to an existing account and deletes it, forcing the just-verified Patient to re-enter all details. The existing-account safety test does not distinguish this retry case. | `client/src/contexts/AuthContext.jsx:119-135`; `client/src/utils/patientSignupDraft.js:65-73`; `server/src/services/authService.js:381-434` | Make the new-account handoff safely retryable, or provide an explicit prefilled recovery path for an ambiguous sync result without silently applying details to an unrelated existing account. Add a test for a lost first response followed by retry. |

### Scope and limits

- The diff stays within the Patient public sign-up/profile path, a narrowly scoped server sync response field, focused tests and the project signup description. No schema, role, MFA, staff-provisioning, or hosted database change was found.
- Verified Clerk signup, authenticated Patient profile save, possible-match recovery, and staff invitation completion were not exercised in this review. Do not describe them as end-to-end passed.
- `.agents/state/tasks.md` already had uncommitted changes by the implementer, so this reviewer did not overwrite it. The implementer can mark this Plan 2 review `changes-requested` and return for an independent fix round.

## Round 2 (2026-10-16)

**Verdict: pass for the reviewed implementation.** F1 and F2 are addressed in the current diff. This remains a code and isolated-browser verdict; it does not prove a real Clerk signup and database-backed save.

### Checks run by this reviewer after fixes

| Check | Result |
| --- | --- |
| `git diff --check` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `npm run db:validate` with a non-connecting placeholder `DATABASE_URL` | Pass, exit 0; schema parsing only. |
| Isolated port 5182 Playwright cases for back navigation, existing-account rejection, lost-response recovery and idle draft expiry | 4/4 passed, exit 0, in this review. |
| `npm run test` | Not run: no isolated database for integration suites. The new server assertion is unverified. |

### Finding disposition

| Finding | Result | Evidence |
| --- | --- | --- |
| F1: idle draft exceeds 30 minutes | Fixed for active tabs and on return to a suspended tab. `patientSignupDraft.js:5-42,49-59` schedules cleanup; `AuthContext.jsx:361-372` rechecks on focus and visibility. The clock-controlled browser test observes raw storage removal without another app read. Browsers cannot execute a timer while fully suspended, so cleanup occurs on resume. |
| F2: lost sync response discards all details | Fixed with a guarded manual recovery. `patientSignupDraft.js:80-107` requires a completed Clerk SignUp whose created user and session match the current verified user and session; `PatientProfilePage.jsx:73-90,191-205,329-335` shows only a prefilled review form and never auto-saves that recovery draft. Mismatch still clears it. The focused browser test passed. |

### Final acceptance and limits

- AC1, AC2, AC8-AC10 / T2.1: code and focused browser evidence establish choice → Patient form → Clerk, local validation, two-column/back behavior, and no added pre-verification request. The full live account creation was not exercised.
- AC3-AC5, AC7 / T2.2: code review supports new-account binding, bounded draft, authenticated save attempt, manual recovery and unchanged record-match guard. A verified disposable account and isolated database are still needed to prove email verification, actual automatic save, possible-match handling and final dashboard routing.
- AC6 / T2.3: `/signup/continue` bypasses the Patient form in code and browser checks; a complete personnel invitation was not exercised.
- No remaining blocker or major code finding. The reviewed diff does not change staff provisioning, MFA, schema or a hosted database. The temporary Playwright configuration is test-only and should be removed after testing. No commit or push was part of this review.
- The task index was already dirty from the implementation, so I left it to the implementer to update from `ready-for-review` to `approved` without overwriting their work.
