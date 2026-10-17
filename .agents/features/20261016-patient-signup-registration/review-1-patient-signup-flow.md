---
artifact: review
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Patient choice during sign-up

- Plan: `plan-1-patient-signup-flow.md`
- Spec: `spec.md`, revision 1
- Reviewer: separate reviewer agent (`/root/patient_signup_review`)
- Independent from implementation: yes; no application code edited in this review
- Baseline: `48b0cc7301e8d5bd1ddc6dd9f4aba934c0c69cee`
- Diff scope: uncommitted changes to `client/src/pages/auth/ClerkSecurityPages.jsx`, `SignUpPage.jsx`, `patient/PatientProfilePage.jsx`, `client/src/utils/auth.js`, `tests/e2e/auth-smoke.spec.js`, `.agents/state/tasks.md`, and untracked `client/src/utils/patientSignupChoice.js` and feature artifacts. `git diff` and `git status` inspected; no earlier review round exists.
- Expert skills: none applicable in `.agents/skills/INDEX.md` or the folder scan; `sdd-review` workflow applied.

## Round 1 (2026-10-16)

- Scope reviewed: all of Plan 1, including the untracked choice helper and current account/profile routes.
- Verdict: **changes-requested**.

### Checks (run by the reviewer)

| Command or check | Result |
| --- | --- |
| `git diff --check` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` with a placeholder `DATABASE_URL` for schema parsing only | Pass, exit 0; no connection or database write. |
| Isolated local Chrome check against this worktree's Vite server on port 5182 | `/signup` showed the choice; `/signup/` skipped it; `/signup/continue` skipped it. Vite server was stopped afterward. |
| Local Node route check with in-memory `sessionStorage` | With `role=PATIENT`, `profileComplete=false`, `pendingRecordClaim=true`, and choice `old`, `getUserHomePath` returned `/patient/link-record` but `getSignupCompletionPath` returned `/patient/profile`. |
| `npm run test` | Not run. Integration tests require a database; the available primary database contains patient data, and this worktree has no isolated test database. |
| `npm run test:e2e` | Not run via the repository runner: its fixed ports 5173/4000 were already occupied by a different checkout and `reuseExistingServer` would test that checkout. The direct isolated browser check above used port 5182. |

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC1 | No | `SignUpPage.jsx:111` checks one exact pathname; direct `/signup/` check bypassed choice. |
| AC2 | Partial | `SignUpPage.jsx:146-159` retains Clerk `SignUp`; consent visibility is conditional in `auth-smoke.spec.js:108-117` and was not verified with configured Clerk. |
| AC3 | Unverified | `ClerkSecurityPages.jsx:449-454` and `auth.js:45-51` route after sync; `ProtectedRoute.jsx:32-39` gates incomplete profiles. A fresh verified account and profile-save walkthrough did not run. |
| AC4 | Partial | `PatientProfilePage.jsx:68-79,261-295` offers choice when no stored value; `:318-421` also displays a false load-error state while that choice is visible. |
| AC5 | Yes by code review | `patientSignupChoice.js` stores only `new`/`old`; server `patientService.js` still calls `guardAgainstExistingRecord` before first record creation. No automatic claim path was added. |
| AC6 | Partial | `SignUpPage.jsx:111,151-159` bypasses the choice on `/signup/continue`; configured Clerk invitation completion was not exercised. A staff role remains guarded in `auth.js:46`. |
| AC7 | Partial | `PatientProfilePage.jsx:153-161` clears the choice after a successful save and `:67-69` clears it for a complete profile. It is not cleared on sign-out or on a different Patient sign-in; see F2. |

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T1.1 | `auth-smoke.spec.js` new/old and invitation cases; isolated route check | Not met: `/signup/` bypasses the choice; real Clerk invitation unverified. |
| T1.2 | Auth completion, profile, and route code; direct route check | Not met: pending-claim route can be overridden; profile handoff and save remain unverified with Clerk. |
| T1.3 | Unchanged `patientService.js` record-match guard | Met by code review; no database-backed regression run. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | Major | Public `/signup/` (trailing slash) renders Clerk directly, bypassing the required new/existing choice. The isolated browser check reproduced this. | `client/src/pages/auth/SignUpPage.jsx:111` | Treat both root forms as public signup, while retaining the `/signup/continue` invitation bypass. Add a regression check for `/signup/`. |
| F2 | Major | The temporary choice is tab-wide and survives sign-out. A later, different incomplete Patient can receive the previous person's new/old answer. The same stale choice also overrides a Patient's pending-record-claim destination, sending them to profile instead of the link screen. The route mismatch was reproduced locally. | `client/src/utils/patientSignupChoice.js:1-16`; `client/src/utils/auth.js:45-51`; `client/src/contexts/AuthContext.jsx:292-296`; `client/src/pages/patient/PatientProfilePage.jsx:70-79` | Ensure a choice from one account attempt cannot prefill another account; clear or bind it at auth transitions. Preserve pending-record-claim routing before considering the choice. Add focused tests for both cases. |
| F3 | Minor | When an incomplete profile has no saved choice, the page displays the valid choice and also says “We could not open your profile,” though the profile loaded successfully. | `client/src/pages/patient/PatientProfilePage.jsx:261-295,318-421` | Render the load-error state only when `profile` is actually unavailable. |
| F4 | Major | New browser tests stop at the unconfigured Clerk message, so none exercises verified signup → selected profile form → save → dashboard, or an actual personnel invitation. These are the safety-critical handoffs in this plan. | `tests/e2e/auth-smoke.spec.js:90-117,137-153`; `impl-1-patient-signup-flow.md` Manual checks | Add a focused test with an isolated auth stub or perform and record a configured disposable-account walkthrough before claiming AC2/AC3/AC6/AC7 complete. Do not use the patient-data database. |

### Scope check

- No server, schema, migration, staff account creation, or MFA code changed.
- The sign-in-mode assertion change in `auth-smoke.spec.js:83-94` is adjacent test maintenance for an unconfigured Clerk client. It is not a product-scope change.
- Configured Clerk consent, staff invitation, verified new Patient completion, and database-backed record-claim behavior remain operationally unverified. The implementation report's 9/9 focused E2E result was not independently rerun because the repository runner would reuse servers from another checkout.

### Next step

Run `/sdd-implement` for the requested fixes in this isolated worktree, then submit a new independent review round. Do not commit or push from this review.
