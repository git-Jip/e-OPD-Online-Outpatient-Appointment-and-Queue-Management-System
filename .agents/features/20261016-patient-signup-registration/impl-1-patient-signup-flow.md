---
artifact: implementation
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Patient registration during sign-up

- Plan: `plan-1-patient-signup-flow.md`
- Part: all
- Date: 2026-10-16
- Spec revision: 1

## Summary

Public `/signup` now asks whether the person is a new or existing hospital patient before rendering Clerk account creation. The selection is kept as a session-scoped choice only, then prefills the authenticated Patient profile form; the Patient can change it there. Personnel invitation continuation and the server's patient-record matching and claim checks are unchanged.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/auth/SignUpPage.jsx` | Add the public choice gate while letting `/signup/continue` render Clerk directly. |
| `client/src/utils/patientSignupChoice.js` | Store and clear only `new` or `old` in session storage. |
| `client/src/utils/auth.js` | Route a Patient from public sign-up to profile setup when a choice is pending. |
| `client/src/pages/auth/ClerkSecurityPages.jsx` | Use sign-up-specific completion routing after Clerk sync. |
| `client/src/pages/patient/PatientProfilePage.jsx` | Prefill the choice on an incomplete profile, permit correction, clear the choice after save/completion, and make the copy account-neutral. |
| `tests/e2e/auth-smoke.spec.js` | Cover both choices, mobile rendering, and invitation-path bypass. |

## Deviations from the plan

- No product-scope deviation. A temporary Playwright configuration used port 5182 to avoid another running app on 5173; it was removed after the checks.
- The existing auth-smoke test asserted the sign-in session mode even with Clerk unconfigured. The check now runs only when Clerk is configured, which matches the sign-in page's behavior. The unrelated legal-links test still fails in an unconfigured client environment.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `git diff --check` | Pass. |
| `npm run lint` | Pass, run after code and test edits. |
| `npm run build` | Pass. Existing large-chunk warning. |
| `npm run db:validate` | First attempt failed because this clean worktree has no `DATABASE_URL`; second attempt passed using a placeholder URL for schema validation only. No database connection or write. |
| `npm run test:e2e -- --config=playwright.patient-signup.tmp.config.js tests/e2e/auth-smoke.spec.js` | Initial run: 8/10 passed. One sign-in-mode assertion assumed configured Clerk; one unrelated legal-links test expected links absent from the unconfigured login page. |
| `npm run test:e2e -- --config=playwright.patient-signup.tmp.config.js tests/e2e/auth-smoke.spec.js --grep-invert "authentication pages open public legal documents"` | Pass: 9/9. Tests ran against this worktree's client on port 5182 with Clerk unconfigured. |
| `npm run test` | Not run: the isolated worktree has no test database configuration; the primary local database contains patient data and must not be used for test resets. |

Pre-existing failures confirmed on the previous commit: none. The legal-links failure appears unrelated and is explained by the unconfigured login branch, but it was not rerun on the previous commit.

## Manual checks

- Done: inspected the local code path for both public sign-up and `/signup/continue`, and inspected the unchanged server record-match/claim path.
- Not done: a real Clerk verified-email sign-up and Patient profile save on this isolated worktree; no disposable account was created for this implementation. The browser checks exercise the public UI with Clerk unconfigured, so Clerk consent and post-verification handoff still need a configured-app check.

## Notes for the reviewer

- Check that a pending session choice cannot grant access to an existing hospital record. The server-side match and staff claim path was not edited.
- Check that `getSignupCompletionPath` applies only to Patient roles and that `/signup/continue` bypasses the root public choice.
- The temporary local choice is cleared after a successful profile save or when an already-complete profile loads. If account creation is interrupted on another device, the existing profile-page choice remains available.
- No staff creation, Clerk configuration, server code, database, migration, commit, or push was changed.

## Fix round 1 — review findings

- F1: Public `/signup/` now receives the same new/existing choice as `/signup`; `/signup/continue` still opens Clerk directly.
- F2: The temporary choice is cleared on logout, when opening sign-in, and on sign-in completion. Profile setup consumes it on first load, so it cannot be reused on a later profile. A pending record claim and an already-complete profile take precedence in completion routing.
- F3: The profile load-error state now appears only when no profile was loaded.
- F4: Added browser checks for the trailing slash, sign-in clearing, and pending-claim routing. A real verified Clerk signup, profile save, and personnel invitation remain unverified because this isolated worktree has no safe configured Clerk/test database pair. The acceptance evidence is limited accordingly; no claim of complete end-to-end verification is made.

### Rechecks actually run

| Check | Result |
| --- | --- |
| `git diff --check` | Pass. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-chunk warning. |
| `npm run db:validate` with placeholder `DATABASE_URL` | Pass; schema parsing only, no DB connection or write. |
| Isolated auth smoke on port 5182, excluding unrelated legal-links test | 12/12 pass with Clerk unconfigured; temporary test config removed. |
| `npm run test` | Not run; no isolated test database. |

### Review status

Ready for independent review round 2. The configured Clerk and profile-save checks remain an explicit operational gap.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1 (changes requested); fix round 1 ready for review.
- Automated acceptance coverage: public choices, invitation bypass, and mobile auth presentation; configured Clerk completion remains manual.
- Escaped defects: unknown.
