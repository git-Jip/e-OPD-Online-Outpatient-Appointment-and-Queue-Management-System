---
artifact: spec
schema: 1
feature: 20261016-patient-signup-registration
revision: 4
status: spec-approved
risk: high-risk
---

# Patient registration during self sign-up

- Feature id: 20261016-patient-signup-registration
- Revision: 4
- Status: spec-approved
- Risk lane: high-risk (patient identity and account setup)
- Approved by: user, 2026-10-16 (confirmed one entry, then requested a two-column form and back navigation without losing details)
- Related decisions: none

## Problem

The first implementation restored the new/old hospital-patient choice before Clerk but left the personal-information form after email verification. The user clarified that the old sign-up showed first name, middle name, address, contact number, and the other Patient fields before the username step. The current approved order does not match that expectation. A brand-new account was also reported reaching the dashboard without a completed profile; the exact cause remains unverified.

Facts found in the code:

- `client/src/pages/auth/SignUpPage.jsx:101` renders Clerk's `<SignUp>` immediately.
- `client/src/pages/patient/PatientProfilePage.jsx:245` offers New patient and Old patient after sign-in, then shows the patient information form.
- `client/src/utils/auth.js:36` and `client/src/routes/ProtectedRoute.jsx:35` route a Patient with `profileComplete=false` to profile setup.
- `client/src/App.jsx:71` redirects the retired `/signup/patient` route to `/signup`.
- `docs/proposed-project.md:21` requires Clerk identity first and patient/hospital-history completion inside e-OPD. It also separates administrator-provisioned personnel invitations.
- Historical `SignUpPage.jsx` at commit `3d9d7ba` displayed the Patient fields before account credentials. That older local-credential flow cannot be restored wholesale while Clerk remains the identity provider.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Where does the new/old hospital-patient choice appear? | At the start of public Patient sign-up, before the personal-information form and Clerk account creation. | Restores the old sign-up order. |
| D2 | When are Patient details entered? | Show the full Patient information form, including name, date of birth, contact number, and address, after the new/old choice and before Clerk's username/email/password step. Enter it once. | This is the user's corrected sequence. |
| D3 | Does choosing Old patient link an existing hospital record? | No. Keep the current possible-match and OPD staff in-person claim review. | A self-declared choice does not prove ownership. |
| D4 | Does this change staff account creation? | No. Administrator-created personnel invitations and their `/signup/continue` path bypass the public Patient choice. | Staff account provisioning is separate. |
| D5 | How does an interrupted sign-up resume? | A Patient with no completed profile still reaches profile setup after sign-in; if the earlier choice is unavailable, the form asks again. | Avoids locking out a person who changes device or clears the tab. |
| D6 | What happens to the personal-information entry? | Validate it locally and hold an unfinished draft in this browser tab for up to 30 minutes. After Clerk verification and Patient account synchronization, save it through the existing authenticated profile endpoint, then clear the draft. Never create an e-OPD Patient record before verification. | The user reversed the earlier repeat-entry decision and explicitly approved the short-lived draft. |
| D7 | How are Patient fields arranged? | Two columns on wider screens, one on phones. | The user requested a two-column form. |
| D8 | Can the person move back during sign-up? | Yes. Return from Clerk setup to the Patient form and from that form to the patient-type choice without losing entered personal details in the current tab. | The user requested a back path that preserves entered details. |

## Out of scope

- Local password signup or replacing Clerk: prohibited by project rules.
- Automatic hospital-record linking: prohibited by current ownership policy.
- Changes to administrator, Doctor, Secretary or OPD Staff creation, roles or MFA.
- A new database field, schema migration, pre-verification patient-record write, or draft outside this browser tab.
- Diagnosing unrelated intermittent Clerk/server errors; report a reproduction separately.

## Acceptance criteria

- AC1: WHEN a signed-out person opens public `/signup`, THE SYSTEM SHALL ask whether they are a new or existing hospital patient, then show the Patient information form before Clerk account creation.
- AC2: WHEN the person completes the required Patient fields, THE SYSTEM SHALL hold the draft in this browser tab and show Clerk account creation with its existing email-verification and legal-consent controls.
- AC3: WHEN Clerk completes public Patient sign-up, THE SYSTEM SHALL save the verified Patient's draft through the existing profile endpoint before normal dashboard access, without asking for the same details again. A save error or possible existing-record match SHALL keep a prefilled recovery form and the current claim review path.
- AC4: IF sign-up resumes without a saved choice, THEN THE SYSTEM SHALL ask for the choice on profile setup rather than guessing.
- AC5: WHEN an existing hospital patient completes self sign-up, THE SYSTEM SHALL preserve the staff-verified record-claim path and SHALL NOT link a record from the choice alone.
- AC6: WHEN a personnel invitation opens `/signup/continue`, THE SYSTEM SHALL show Clerk's invitation flow without the public Patient choice.
- AC7: WHEN a Patient finishes registration, signs out, or the draft expires, THE SYSTEM SHALL clear the temporary draft and choice as appropriate; an expired or lost draft may require re-entry.
- AC8: WHILE the pre-account Patient form is shown, THE SYSTEM SHALL state that the details are held in this tab and saved only after verification; it SHALL NOT transmit demographics or create a hospital record before verification.
- AC9: WHEN the Patient form is shown on a wide viewport, THE SYSTEM SHALL arrange its fields in two columns; on a phone it SHALL use one column without horizontal overflow.
- AC10: WHEN the person returns from account setup or the patient-type choice, THE SYSTEM SHALL restore their personal details in the current tab while the draft is valid.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Clerk remains the only runtime identity provider; backend profile and record-claim gates remain authoritative. | Code review and auth smoke tests. |
| Privacy | Hold the draft only in this tab's session storage for at most 30 minutes; never put it in a URL, Clerk metadata, logs, or local storage. Bind it to the verified Patient before saving and clear it after success, sign-out, or expiry. | Storage and network review. |
| Accessibility | Choice buttons and progress labels work with keyboard and screen readers. | Browser keyboard check. |
| Performance | No extra network call before Clerk account creation. | Code review. |
| Observability | Existing auth and profile errors remain visible without exposing patient data. | Error-path review. |
| Rollback | Removing the Patient choice returns to the current Clerk-first flow; profile setup still works. | Diff review. |

## Follow-ups

- If a verified, genuinely new Patient still reaches the dashboard with no profile, reproduce with a fresh test identity and inspect the server's `profileComplete` response before changing server auth logic.

## Change log

- 2026-10-16, revision 1: User approved the new/old choice during sign-up and the return of patient registration before dashboard access.
- 2026-10-16, revision 2: User clarified that the full Patient form belongs before the username step and initially chose repeat entry.
- 2026-10-16, revision 3: User reversed repeat entry and approved a 30-minute tab draft that saves only after Clerk verification.
- 2026-10-16, revision 4: User requested a two-column Patient form and back navigation that preserves entered details.
