---
artifact: plan
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Restore patient choice in sign-up

- Feature: `.agents/features/20261016-patient-signup-registration/spec.md`
- Implements decisions: D1-D5
- Spec revision: 1
- Depends on: none
- Status: plan-approved (user, 2026-10-16)
- Estimate: about 180 lines of diff; no split expected

## Goal

Public Patient sign-up begins with the new/old hospital-patient choice, continues through Clerk, then opens the patient information form with that choice already selected. Personnel invitations continue through Clerk unchanged.

## Evidence (checked in the repository)

- `client/src/pages/auth/SignUpPage.jsx:59,101`: public page currently renders Clerk immediately.
- `client/src/App.jsx:71-72`: `/signup/patient` redirects and `/signup/*` hosts Clerk's path-based subroutes.
- `client/src/pages/auth/ClerkSecurityPages.jsx:436-450`: auth completion chooses the home path.
- `client/src/pages/patient/PatientProfilePage.jsx:44,63,112,215,245`: new/old choice and profile form already exist.
- `client/src/utils/auth.js:36` and `client/src/routes/ProtectedRoute.jsx:35`: incomplete Patient gate.
- `tests/e2e/auth-smoke.spec.js:56-124`: public auth smoke checks.
- `docs/proposed-project.md:21,236,241,293`: Clerk consent, verified email, and staff-verified existing-record claims.

## Phases

### Phase 1: Public choice and handoff

- Add a small client helper for the session-scoped `new`/`old` choice.
- Show accessible New patient and Existing hospital patient buttons on public `/signup` before Clerk. Continue with the current `<SignUp>` after selection. Do not gate Clerk's `/signup/continue` invitation subroute.
- Preserve the choice through Clerk verification and send only Patients from this public flow to `/patient/profile` after sync.

### Phase 2: Profile setup and proof

- Prefill the existing patient form with the choice only when profile completion is needed. Permit changing the choice; clear the temporary choice after a successful profile save or if a completed Patient profile is already present.
- Replace Google-specific profile copy with account-neutral registration copy.
- Add focused browser checks for both choices, Clerk consent visibility after selection, invitation bypass, and missing-choice fallback. Run lint and build.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | SignUpPage and choice helper | AC1, AC2, AC6 | Auth browser checks. |
| T1.2 | T1.1 | AuthCompletePage, PatientProfilePage | AC3, AC4, AC7 | Route and profile browser checks; manual verified-account walkthrough if available. |
| T1.3 | T1.2 | Existing record path review | AC5 | Inspect unchanged server claim handling and focused regression check. |

## Tests

- Public sign-up shows choice before Clerk and both buttons progress to Clerk → `tests/e2e/auth-smoke.spec.js`.
- Personnel invitation subroute bypasses choice → `tests/e2e/auth-smoke.spec.js`.
- Incomplete Patient with no temporary choice sees the profile-page choice → existing behavior review and focused test where feasible.
- Verified Patient profile save and dashboard gate → manual disposable-account check; report unverified if no fresh account is available.

## Out of scope

- Local password auth, automatic record linking, role/MFA changes, schema changes, and unrelated sign-in failures.

## Acceptance

- Spec: AC1-AC7.
- Technical: no server or database changes; no demographic data persisted before verified Clerk signup; personnel invitation path unchanged.

## Verification

- Commands: `npm run lint`, `npm run build`, focused `npm run test:e2e -- --grep ...` if supported by the repository runner.
- Manual: public new/old choices, profile setup after verified Patient sign-up, personnel invitation continuation.

## Expert skills to apply

- None found in the repository expert-skill index for this UI-only flow; use the SDD implementation and independent review steps.

## Risks and stop points

- If the dashboard shortcut reproduces with a fresh account despite `profileComplete=false`, stop and diagnose the route; do not weaken server profile checks or touch the dirty primary checkout's auth service.
- If Clerk changes its invitation continuation route, keep the choice root-only and verify the real route before editing it.
