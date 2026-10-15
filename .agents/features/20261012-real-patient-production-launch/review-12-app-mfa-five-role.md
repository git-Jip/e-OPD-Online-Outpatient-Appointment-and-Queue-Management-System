---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 12: five-role application MFA proof

- Plan: `plan-12-app-mfa-client-proof.md` revision 2; specification revision 5.
- Reviewer: independent `/root/plan12_security_review`; I did not implement the code under review.
- Baseline: `1950b9712133617b8dc209737b6ec2d7be02147e`; the working tree contains overlapping uncommitted and untracked Plan 10–12 changes plus unrelated hosting/payment work. I inspected the real tracked diff, new MFA files, and status rather than treating the implementation report as the diff.
- Expert skills: `sdd-review`, `surgical-patch` (old/new sign-in boundary), and `verify-and-stop` (bounded role and revocation evidence).

## Round 1 (2026-10-15)

**Verdict: changes requested.** The local five-role browser runner is useful evidence, but application assurance survives a Clerk session revoked outside e-OPD. The production MFA route remains deliberately closed, and this review does not authorize enabling it or opening public traffic.

### Independent checks

| Command | Result |
| --- | --- |
| `npm run lint` | Passed. |
| `npm run build` | Passed; existing >500 kB bundle warning. This was the default-off build. |
| `npm run db:validate` with a fictional loopback URL | Passed; schema validation only, no database connection. |
| `git diff --check` | Passed; unrelated CRLF warnings on `client/vercel.json` and `render.yaml`. |
| `node --test server/tests/unit/application-mfa-*.test.js tests/unit/application-mfa-step-up.test.js tests/unit/mfa-mode.test.js` | Passed 44/44. The expected simulated database-error stack appeared in one denial test. |
| `npm run test:e2e` | Not run: the configured suite reuses shared 4000/5173 servers and could test a different checkout; the Plan 12-specific runner uses isolated 4015/5175. |

The implementer reports that `server/tests/support/application-mfa-browser-runner.js` completed for Patient, Doctor, Doctor Secretary, OPD Staff, and Administrator using temporary development Clerk identities and a disposable loopback database. Its inspected code covers pre-factor route denial, enrollment, wrong/replayed TOTP, UI sign-out, distinct second session, one-time recovery, cross-role denial, and stale/fresh sensitive-action challenge. I did not rerun those live Clerk sessions in this independent review, so those result counts are reported evidence, not a reviewer-run command. No hosted or production database was accessed here.

### Acceptance and traceability

| Criterion/task | Assessment and evidence |
| --- | --- |
| D4/D11, AC16, T12.1 | Locally supported: Clerk first factor remains in `client/src/pages/auth/LoginPage.jsx:213-255`; `server/src/middleware/auth.js:40-69,159-164` rejects unverified personnel at the API. The five-role runner exercises this gate. |
| D12, AC17, T12.1 | Locally supported: `client/src/pages/auth/ApplicationMfaPage.jsx:144-149` offers patients “Not now”; `server/src/middleware/auth.js:63-69` requires verification after a patient enrolls. The runner exercises the optional patient path. |
| AC18 | Focused tests and service code cover encrypted factor storage, hashed/one-time recovery, TOTP replay and the durable attempt budget (`server/src/services/applicationMfaService.js:178-279`; `server/src/security/applicationMfaAttemptBudget.js:5-41`). The local browser runner does not print the setup secret or recovery codes. |
| AC19 | **Not met for external Clerk revocation.** e-OPD UI logout calls `/auth/mfa/revoke` (`client/src/contexts/AuthContext.jsx:318-326`), but other-device revocation calls only Clerk (`client/src/pages/auth/ClerkSecurityPages.jsx:963-999`). `getApplicationMfaStatus` trusts the unrevoked local row (`server/src/services/applicationMfaService.js:80-98`), with no Clerk active-session reconciliation in `server/src/middleware/auth.js:133-164`. |
| AC20 | Locally supported for tested routes: `server/src/middleware/auth.js:253-299` checks first-factor freshness and app step-up before downstream handlers; focused HTTP tests and the runner use stale/fresh calls. The named exceptions remain governed by accepted decisions 0001/0002. This is not a live money/file side-effect test. |
| AC21, T12.2 | **Incomplete.** All five roles were reportedly exercised with real development Clerk sessions, but only e-OPD UI sign-out was included. A direct Clerk sign-out/session revoke is an untested bypass in this runner and was previously observed to leave an accepted old JWT and local assurance row. Production Hobby/hosted activation is separately hard-closed. |
| AC22 | Existing server recovery tests cover distinct active offline verifier and fail-closed reset; no real five-role administrator-assisted recovery was run in this review. Plan 11 owns the main implementation. |

### Findings

| # | Severity | Finding | Required fix |
| --- | --- | --- | --- |
| P12-7 | **Blocker** | Revoking a Clerk session outside the e-OPD sign-out flow does not revoke or invalidate its durable app-MFA assurance. An old still-accepted Clerk JWT can continue through the API because the server checks only local assurance; the Active Devices UI also revokes Clerk without clearing that row. See `server/src/middleware/auth.js:133-164`, `server/src/services/applicationMfaService.js:80-98`, and `client/src/pages/auth/ClerkSecurityPages.jsx:963-999`. This breaks AC19/AC21's session-revocation boundary. | Reconcile the exact Clerk session's active status at a server-owned authorization boundary and fail closed on revoked/unknown status; invalidate local assurance. Cover direct Clerk revocation/sign-out and Active Devices revocation with a real development Clerk session, including an old token, before and after a new session. Do not rely solely on a client request. |
| P12-8 | **Major before release** | Security and project setup documents still instruct native Clerk authenticator/backup-code enrollment and `strict_mfa` (`docs/CLERK_SECURITY_SETUP.md:10-15,82-100`; `docs/proposed-project.md:304-307`), contrary to approved D11/D12 and Plan 12 phase 3. This would misconfigure Clerk Hobby or lead reviewers to test the wrong control. | Revise those MFA policy/setup sections against the reviewed application-managed path and retain the named action exceptions. This documentation can follow the code fix, but is required before activating production configuration. |

### Scope and remaining gates

- No implementation file was edited by this reviewer. The test-support runner is untracked; its temporary Clerk-user cleanup and disposable database handling were inspected, not rerun.
- Default-off and hosted release guards currently fail closed (`server/src/routes/authRoutes.js:51-76`, `server/scripts/assert-production.js:25-28`, `client/vite.config.js:13-18`). These are intentional launch gates, not evidence that application MFA works in production. A separate reviewed activation path and production Clerk configuration are still required.
- The broader real-patient launch requirements (backup/restore, storage, payments, SMS, domain, privacy notice and cutover) were outside this Plan 12 review.
- `.agents/state/tasks.md` already had changes made by another owner before this review, so I did not overwrite its feature line. The implementer should address P12-7, then request a fresh independent fix-round review. P12-8 must close before production activation.

## Round 2 (2026-10-15): external Clerk revocation and full local security slice

**Verdict: pass for Plan 12's local, default-off security implementation and five-role proof.** P12-7 and P12-8 are closed in the reviewed diff. This verdict does not authorize changing a hosted Clerk instance, opening the production MFA route, deploying, or admitting real patients. Those remain separate launch and release decisions.

### Checks rerun by this independent reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Passed after the final route-exception test. |
| `npm run build` | Passed; existing large-bundle warning. This was the default-off build. |
| `npm run db:validate` with a fictional loopback URL | Passed; schema-only validation. |
| `node --test server/tests/unit/application-mfa-*.test.js tests/unit/application-mfa-step-up.test.js tests/unit/mfa-mode.test.js` | Passed 48/48. The simulated database-failure stack in the denial test is expected. |
| `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/application-mfa-release-gate.test.js` | Passed 8/8; hosted flags remain closed. |
| `git diff --check` | Passed; unrelated CRLF warnings on `client/vercel.json` and `render.yaml`. |
| Generic `npm run test:e2e` | Not run. Its configuration reuses shared 4000/5173 services and is not bound to the disposable MFA database. |

The implementer added expanded live-session evidence to `impl-12-app-mfa-client-proof.md`: a disposable fixture and fresh development Clerk identities completed the entire runner with exit code 0 for all five roles. A direct `clerk.sessions.revokeSession` of each second session caused the old bearer token to receive HTTP 401 at a protected role route and set that exact local `UserMfaSession.revokedAt`. Enrollment, bad/replayed TOTP, UI sign-out, distinct second session, one-time recovery, cross-role denial, and stale/fresh sensitive-action checks also passed. The implementer reported zero remaining temporary Clerk identities and successful fixture removal. I inspected the runner's direct-revocation assertion at `server/tests/support/application-mfa-browser-runner.js:512-522`; I did not reexecute its Clerk-mutating runs independently. No hosted database or service was touched in this review.

### Fix assessment and traceability

| Criterion/task | Result and evidence |
| --- | --- |
| P12-7 / AC19 / T12.2 | **Closed.** `server/src/security/clerkSessionStatus.js:7-47` fetches the exact live Clerk session and checks ID, user, active status and expiration. A revoked/missing/mismatched session denies with 401 and revokes its local assurance; a Clerk lookup outage denies with 503 without falsely revoking. The check precedes protected HTTP access (`server/src/middleware/auth.js:164-179`), MFA challenge actions (`:209-244`), Clerk sync (`server/src/controllers/authController.js:79-85`), and realtime admission/outbound notices (`server/src/realtime.js:23-64,102-108`). The helper unit tests and all-five-role direct Clerk revocation evidence cover the original bypass. The Active Devices UI still delegates revocation to Clerk; the server boundary now catches that same resulting session state. The UI click itself was not separately automated. |
| P12-8 / D2, D4, D11-D12 | **Closed.** `clerk.config.patch.json:30-39` disables Clerk-native TOTP/backup codes for the planned Hobby path; `docs/CLERK_SECURITY_SETUP.md:8-18,44-48,80-99` and `docs/proposed-project.md:29,83,243,306-307` describe Clerk first factor plus e-OPD authenticator/recovery/step-up. The old local-password migration is marked development-only; the project scope now says production identities are new and local development accounts do not transfer. The named exceptions remain documented. No configuration patch was applied to Clerk. |
| AC16-18 / T12.1 | **Met in local proof.** The protected router requires the server-side MFA gate for all personnel, patient enrollment is optional until chosen, TOTP/recovery codes are one-time, and failed attempts are bounded. The five-role runner and 48 focused tests supply the behavior evidence; the cryptography and attempt-budget implementation is unchanged from Round 1. |
| AC20 | **Met for tested gate and route structure.** The runner checks stale/fresh step-up before intentionally invalid action inputs, proving the gate precedes handlers without mutating records. `server/tests/unit/application-mfa-route-exceptions.test.js:22-53` verifies named current no-extra-prompt routes retain shared authentication/MFA but omit action step-up, while representative profile, document and archive routes retain it. This is router introspection rather than live payment/document or counter workflow execution. |
| AC21 / T12.2 | **Met for the local production-equivalent behavior slice.** The runner uses real development Clerk sessions without Clerk-native paid MFA methods and covers all five roles, bypass attempts and external session revocation. The production instance itself, native-method policy application, and hosted MFA activation remain unverified and closed. |

### Remaining operational limits, not approval to launch

- The production API still rejects every `/auth/mfa/*` call (`server/src/routes/authRoutes.js:51-76`), the production environment assertion rejects `EOPD_APPLICATION_MFA_RELEASE=enabled`, and hosted Vite builds reject `VITE_APPLICATION_MFA_RELEASE=enabled`. A separate reviewed activation change is required; this pass must not be read as production readiness.
- The live runner used development Clerk and a disposable local database. It did not execute a real payment, document release, account connection or Google provider-link callback. The route regression test proves middleware placement, not side-effect outcomes. These live integration checks remain before public cutover.
- Every application-mode protected request now consults Clerk's session API. Lookup failures deny access, which is safe but may affect availability; rate/latency behavior under expected production load is unmeasured.
- The broader real-patient launch requirements in the spec remain outside Plan 12 and need their own evidence. `tasks.md` had pre-existing edits by another owner, so this reviewer did not overwrite the feature line. No implementation code, hosted service, or database was changed by this reviewer.
