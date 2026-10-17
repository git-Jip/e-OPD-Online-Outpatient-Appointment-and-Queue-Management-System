---
artifact: review
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: pass
risk: high-risk
---

# Review 4: Patient sign-up integration on main

- Plans: `plan-1-patient-signup-flow.md` and `plan-2-patient-details-before-clerk.md`.
- Spec: `spec.md`, approved revision 4.
- Reviewer: independent `/root/patient_main_review_retry` agent. I did not implement this port or edit application code.
- Baseline: `origin/main` at `46fb93bd567c9a710a060918e4729a6e5c1c7da7`.
- Diff scope: `git diff origin/main` and `git status` in the `codex/patient-signup-main` worktree: 12 changed tracked paths, three new client files, and this feature's untracked artifacts. The mixed staged/unstaged state was included in the diff.
- Expert skills: `sdd-review` workflow. The repository skill index and folder scan found no matching expert skill for this review.

## Round 1 (2026-10-17)

**Verdict: pass for the reviewed code integration.** The port preserves the main branch's application MFA session handling and patient counter connection path while adding the approved Patient draft flow. No schema, migration, role, permission, or MFA policy change is needed: the only new server field is the sync response's `createdDuringSync` indicator.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| `git diff --check origin/main` and `git diff --cached --check` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `npm run db:validate` with a non-connecting placeholder `DATABASE_URL` | Pass, exit 0; schema parsing only. |
| `npm run test` | Not run in this independent review. It requires an isolated local database; the implementation report records a successful focused auth integration run on a disposable local database, which this reviewer did not rerun. |
| `npm run test:e2e` | Not run in this review. Its fixed ports and `reuseExistingServer` can attach to another checkout. The implementation report records 19/19 focused cases against an isolated Vite process; this reviewer did not repeat those browser cases. |

### Acceptance and traceability

| Criteria / tasks | Result and evidence |
| --- | --- |
| AC1, AC2 / T1.1, T2.1 | Met in code: `SignUpPage.jsx:71-77,143-192` gates public root and trailing slash with choice, then `PreAccountPatientForm.jsx:87-117,140-178` validates before the existing Clerk component. |
| AC3 / T1.2, T2.2 | Met in code, operationally unverified: `AuthContext.jsx:127-157` reconciles a new verified Patient sync; `patientSignupDraft.js:60-109` binds only an incomplete Patient or offers a matching completed-Clerk-signup recovery; `PatientProfilePage.jsx:81-96,158-219` prefills and automatically attempts the authenticated save, retaining the form on failure. A real verified signup and profile save were not exercised in this review. |
| AC4, AC5 / T1.2-T1.3, T2.2 | Met in code: `PatientProfilePage.jsx:94-96,318-354` asks for type when no draft survives, and `patientService.js:23-53,145-194` retains the locked duplicate-match and pending-claim guard. The choice alone does not link a record. |
| AC6 / T1.1, T2.3 | Met in code: `SignUpPage.jsx:71-77,143-192` bypasses the public form for `/signup/continue`. `auth.js:30-45` still routes personnel according to MFA and role. A complete live invitation remains unverified. |
| AC7 / T1.2, T2.1-T2.2 | Met in code: `patientSignupDraft.js:5-45` expires tab storage; `AuthContext.jsx:172-185,233-245,349-356,389-400` handles session transitions and resume; `PatientProfilePage.jsx:76-79,175-180` clears after completion. |
| AC8 / T2.1 | Met in code: `PreAccountPatientForm.jsx:136-138` states the tab-only delay, `patientSignupDraft.js:1-59` stores demographics only in session storage, and there is no pre-verification demographics request in the diff. The implementation's isolated browser network observation was not repeated here. |
| AC9, AC10 / T2.1 | Met in code: `PreAccountPatientForm.jsx:131-140` uses responsive columns and a back action; `SignUpPage.jsx:100-133,143-166` carries entered details back through choice and account setup. |

### Main integration checks

- `AuthContext.jsx:289-322,349-356` retains main's session-epoch guard and application MFA revocation before Clerk sign-out; the port clears the Patient draft before revocation, so a revocation error does not leave that draft behind.
- `ClerkSecurityPages.jsx` retains the main application MFA pages. `auth.js:30-45` retains `mfa.accessBlocked` precedence and the pending-record-claim destination; `getSignupCompletionPath` delegates to that same route decision.
- `PatientProfilePage.jsx:295-315` retains the main `PatientCounterConnection` UI and disables profile save while it is open (`:162-165`, `:464-471`). The automatic save uses the same guarded profile path. The server's pending pairing and duplicate checks remain in `patientService.js:145-194`.
- The server `createdDuringSync` flag is true only after an actual new user insert (`authService.js:379-434`); existing users and personnel are not treated as newly created Patient accounts. The new integration assertion covers true and false results.

### Finding

| # | Severity | Finding | Where | Suggested fix |
| --- | --- | --- | --- | --- |
| F1 | Minor | Switching from an existing-patient choice back to new preserves hidden last-visit and previous-doctor values in the draft and sends them with the later profile payload. The server ignores those fields when `isExistingHospitalPatient` is false, so this does not grant access or change the stored record, but it carries unnecessary history in the tab and request. | `SignUpPage.jsx:100-123`; `PreAccountPatientForm.jsx:159-164`; `patientService.js:210-218` | Clear existing-only fields from the validated draft/payload when the final choice is new, while preserving the visible personal fields required by D8. |

### Scope and remaining proof

- The port changes only public Patient signup, the related profile handoff, the sync response indicator, focused tests, and the signup documentation. No unrelated main feature was removed in the reviewed diff.
- The current code verdict does not establish a real Clerk email verification, authenticated Patient profile write, possible-match review, or complete personnel invitation. Before a public pilot, exercise those paths with a disposable verified account and an isolated database; do not use the existing patient-data database.
- The task may proceed to `/sdd-ship` for this reviewed code because no blocker or major finding remains. Keep F1 as a follow-up, and do not describe the operational paths above as end-to-end passed.

## Round 2 (2026-10-17): F1 follow-up

**Verdict: pass.** F1 is resolved in the current uncommitted port. I independently inspected the untracked `PreAccountPatientForm.jsx` and the unstaged browser-test addition against the earlier round, plus the real staged and unstaged diff. I did not edit application code.

`PreAccountPatientForm.jsx:111-122` now sends the validated details unchanged for an existing-patient choice, but blanks `lastHospitalVisitDate` and `previousHospitalDoctor` before calling `onContinue` for a new-patient choice. `SignUpPage.jsx:114-116` receives that sanitized object for both the tab draft and retained form state, so the hidden history is absent from the later request as well as session storage. The visible personal details remain intact when the person navigates back, meeting D8/AC10. The focused browser test in `auth-smoke.spec.js:193-208` covers old → new and checks the resulting draft choice and cleared fields; the implementer reported that it passed 1/1, but I did not rerun that browser case.

| Check run in this review round | Result |
| --- | --- |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `git diff --check origin/main` and `git diff --cached --check` | Pass, exit 0. |

The original operational limits remain: no real Clerk verification, authenticated profile save, possible-match review, or complete personnel invitation was exercised in this review. No further code finding remains. Proceed to `/sdd-ship` for the reviewed port; use a disposable verified account and isolated database before a public pilot.
