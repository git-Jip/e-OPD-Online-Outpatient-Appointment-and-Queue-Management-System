---
artifact: review
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: pass
risk: high-risk
---

# Review 2: Patient choice during sign-up

- Plan: `plan-1-patient-signup-flow.md`
- Spec: `spec.md`, revision 1
- Reviewer: separate reviewer agent (`/root/patient_signup_review`)
- Independent from implementation: yes; no application code edited
- Baseline: `48b0cc7301e8d5bd1ddc6dd9f4aba934c0c69cee`
- Diff scope: current uncommitted diff in `client/src/contexts/AuthContext.jsx`, `client/src/pages/auth/ClerkSecurityPages.jsx`, `LoginPage.jsx`, `SignUpPage.jsx`, `patient/PatientProfilePage.jsx`, `client/src/utils/auth.js`, `tests/e2e/auth-smoke.spec.js`, plus untracked `client/src/utils/patientSignupChoice.js` and this feature's artifacts. `git status` and `git diff` inspected.
- Expert skills: none applicable in repository skill index/folder scan; `sdd-review` workflow applied.

## Round 2 (2026-10-16)

- Scope reviewed: Plan 1 and fixes for review 1 F1-F4.
- Verdict: **pass for code review**, with a documented configured-Clerk operational check still open. This verdict does not establish end-to-end signup or launch readiness.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| `git diff --check` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; pre-existing >500 kB chunk warning. |
| `npm run db:validate` with placeholder `DATABASE_URL` | Pass, exit 0; schema parsing only, no database connection/write. |
| Isolated local Chrome check on this worktree's Vite server at port 5182 | `/signup` and `/signup/` showed the choice; `/signup/continue` bypassed it; choosing `old` wrote only that choice; navigating to `/login` cleared it. Server stopped afterward. |
| Isolated browser route check | Pending-claim Patient → `/patient/link-record`; incomplete Patient → `/patient/profile`; complete Patient → `/patient/dashboard`; Doctor → `/doctor/dashboard`. |
| `npm run test` | Not run: no isolated test database; the other local database contains patient data. |
| `npm run test:e2e` via repository runner | Not run by reviewer: configured fixed ports 5173/4000 belong to another checkout and `reuseExistingServer` would test the wrong app. Implementation report records 12/12 focused auth-smoke checks on isolated port 5182 with Clerk unconfigured; this reviewer independently reran the key route interactions above. |

### Prior findings

| Finding | Disposition | Evidence |
| --- | --- | --- |
| F1: trailing-slash bypass | Fixed | `SignUpPage.jsx:66,111`; isolated browser confirmed `/signup/` displays choice. |
| F2: stale choice and pending claim | Fixed for the reviewed flow | `AuthContext.jsx:293-297` clears on logout; `LoginPage.jsx:810-812` clears on sign-in entry; `ClerkSecurityPages.jsx:450-454` clears on sign-in completion; `PatientProfilePage.jsx:70-79` consumes on first incomplete-profile load; `auth.js:45-51` preserves pending-claim routing. Isolated route and browser checks passed. |
| F3: false profile load error | Fixed | `PatientProfilePage.jsx:318-422` now renders the error state only for `!profile`. |
| F4: no configured Clerk journey | Documented operational exception | The approved plan explicitly permits reporting this as unverified when no fresh safe account is available. The worktree has no safe configured Clerk/test-database pair. The local browser checks cannot prove verified email, legal consent, profile save, or real invitation completion. These remain required before a public pilot. |

### Acceptance and traceability

| Criterion/task | Code-review result | Evidence and limit |
| --- | --- | --- |
| AC1 / T1.1 | Met | Root and trailing-slash choice observed; `SignUpPage.jsx:66,111-137`. |
| AC2 / T1.1 | Met in code; configured Clerk unverified | Choice precedes unchanged Clerk `<SignUp>` at `SignUpPage.jsx:151-160`; live consent rendering was not exercised. |
| AC3 / T1.2 | Met in code; live transition unverified | `ClerkSecurityPages.jsx:449-456` routes completion; `auth.js:45-51` and `ProtectedRoute.jsx:32-39` direct an incomplete Patient to setup. A fresh verified account was not used. |
| AC4 / T1.2 | Met | `PatientProfilePage.jsx:70-83,261-295` asks again when no choice exists; false error corrected. |
| AC5 / T1.3 | Met by code review | Choice helper stores only `new`/`old`; unchanged `patientService.js` guards existing-record matches before creation. No automatic claim was added. Database-backed regression unverified. |
| AC6 / T1.1 | Met in code; real invite unverified | `/signup/continue` bypass observed; `auth.js:46` limits choice routing to incomplete Patients, so personnel role destination stays unchanged. |
| AC7 / T1.2 | Met in code; live save unverified | `PatientProfilePage.jsx:153-161` clears on successful save; `:65-69` clears if already complete; sign-out/sign-in paths now clear abandoned choices. |

### Findings

No remaining blocker or major code finding. The configured-Clerk walkthrough and database-backed profile/record-claim checks remain operationally unverified and must not be described as passed. The implementation report states the same limit.

### Scope and next step

- No server, schema, migration, role, MFA, or staff-account-creation code changed. The new `AuthContext.jsx` and `LoginPage.jsx` edits only clear the temporary Patient choice at auth transitions.
- Reviewer edited only this review artifact and the feature's task-index line.
- Code review may move to `/sdd-ship` only if the user asks to commit. Before a public pilot, use an isolated disposable Clerk account and test database to verify email/legal consent, Patient profile completion, and personnel invitation continuation. Do not use the primary patient-data database for this check.
