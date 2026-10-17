---
artifact: implementation
schema: 1
feature: 20261016-patient-signup-registration
revision: 1
status: ready-for-review
risk: high-risk
---

# Main integration: Patient sign-up

- Spec: `spec.md`, revision 4; approved Plans 1 and 2.
- Baseline: `origin/main` at `46fb93bd567c9a710a060918e4729a6e5c1c7da7`.
- Date: 2026-10-17.

The reviewed, uncommitted implementation from the older patient-signup checkout
was ported onto a clean worktree from current main. Its three new client helpers,
focused tests, and approved feature artifacts were copied. The changed source
files were applied as a patch; three conflicts required manual resolution:

- `AuthContext.jsx` retains main's application-MFA revocation and session epoch
  checks while adding the sign-up draft binding and cleanup. Draft cleanup now
  happens before an attempted MFA revocation at sign-out.
- `ClerkSecurityPages.jsx` retains main's application-MFA UI and adds the
  completion-route and draft cleanup imports.
- `PatientProfilePage.jsx` retains main's per-user component reset and OPD
  counter-connection dialog. The new prefilled recovery and automatic save flow
  uses that existing dialog gate rather than the older branch's link navigation.

The Sign Up paragraph in `docs/proposed-project.md` was updated only for this
feature; main's newer assisted-account and record-connection policy remains in
the rest of that paragraph. No schema, migration, non-local database or
production configuration changed.

## Checks run on the main port

| Check | Result |
| --- | --- |
| `npm ci` at root, client and server | Pass; existing npm audit warnings (one high at root/client, four high at server). |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `npm run db:validate` | Pass with a non-connecting local placeholder URL, exit 0. |
| `npm run db:generate` | Pass with a non-connecting local placeholder URL, exit 0. |
| `git diff --check` and `git diff --cached --check` | Pass, exit 0, before this report was added. |
| Isolated `auth-smoke.spec.js` on port 5182 | 19/19 passed. The test Vite process used a development Clerk publishable key from the existing local configuration and an unreachable API URL. Playwright stopped its temporary server, and the temporary config was removed. No Clerk account was created. |
| Focused server auth integration test | Pass, exit 0, after existing migrations on a new disposable localhost PostgreSQL database; database dropped. An initial attempt failed during environment validation because the clean worktree lacked `JWT_SECRET`; a synthetic test-only value was supplied for the successful rerun. The first disposable database was also dropped. |

The browser log included intermittent development-Clerk fetch errors on some
public pages while all assertions passed. The tests do not prove an actual
verified signup, authenticated Patient profile save, possible-match review, or
complete personnel invitation. Those operational checks remain open as in the
original independent review. The combined main port has not yet been
independently reviewed or committed.

## Review F1 fix — 2026-10-17

The independent main-port review passed but found that changing from Existing
patient to New patient could retain hidden visit date and previous-doctor values
in the temporary draft. The pre-account form now clears those two fields from
the validated New patient draft while preserving visible personal details when
going back. A focused browser test exercises old-to-new switching and checks
the stored draft; it passed 1/1 on the isolated port. `npm run lint`,
`npm run build`, `git diff --check origin/main`, and staged diff check also
passed after this change. The temporary Playwright configuration was removed.
Independent follow-up review is pending.
