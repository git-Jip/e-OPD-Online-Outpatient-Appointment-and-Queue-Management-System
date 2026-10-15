---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: approved
risk: high-risk
---

# Implementation 13: hosted application MFA activation gates

- Plan: `plan-13-hosted-mfa-activation.md`
- Part: all local code; no hosted rollout
- Date: 2026-10-16
- Spec revision: 5

## Summary

Production startup now requires the application MFA release flag and a separate valid factor-encryption key. Production MFA routes open only behind that flag and still pass through Clerk identity authentication; local probes remain restricted. Production client builds require the matching client flag, while preview builds reject it. No service, database, or secret was changed.

## Files changed

| File | Change |
| --- | --- |
| `server/src/routes/authRoutes.js` | Separate production route availability from the loopback probe. |
| `server/scripts/assert-production.js` | Require application MFA and validate the server-only key without printing it. |
| `client/vite.config.js`, `client/src/config/applicationMfa.js` | Enforce the hosted build flag and update its release comment. |
| `render.yaml` | Declare the server flag and an unsynchronized key field. |
| `server/tests/unit/application-mfa-release-gate.test.js`, `server/tests/unit/production-hosting-env.test.js` | Cover enabled/disabled release boundaries and key separation. |
| `design.md` | Record the fail-closed activation and rollback contract. |

## Deviations from the plan

- None. The plan's `design.md` entry was written as approved. No database migration was created because the application MFA schema and attempt-budget migrations already exist; their production application remains unverified.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/application-mfa-release-gate.test.js` | Pass, 11/11. |
| All `server/tests/unit/application-mfa-*.test.js` plus `production-hosting-env.test.js` | Pass, 52/52. One test intentionally emitted a handled `database unavailable` stack while asserting fail-closed behavior. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-chunk warning. |
| Production-target `npm run build` with fictional publishable key and approved API URL | Pass; no real key used or deployed. |
| `npm run db:validate` | First attempt failed because this isolated checkout had no `DATABASE_URL`; pass with a fictional loopback placeholder URL. It did not connect to a database. |
| `git diff --check` | Pass. |

## Manual checks

- Done: inspected the release-gate diff and verified no key value appears in code or the Render template.
- Not done: hosted migration inspection, Clerk production sign-in, live five-role flow, deployment, payment, SMS, and public traffic. This plan did not authorize them.
- Not run: generic `npm run test` and `npm run test:e2e`; those include unrelated database mutations or shared service ports. The 52 focused tests cover this code slice.

## Notes for the reviewer

- Verify production `NODE_ENV` and release-flag combinations, including a stray local-probe token. The route gate must never allow an unauthenticated factor action.
- A future deployment of this commit will fail startup until the Render key is set. Before any rollout, verify both MFA migrations on the exact production project and keep maintenance mode on.
- After real enrollment, disabling the flag would be an unsafe downgrade for patients; rollback must close traffic or retain the MFA gate.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1; the first round requested two fixes.
- Automated acceptance coverage: 52 focused passing tests; hosted proof pending.
- Escaped defects: unknown.

## Fix round 1: preview context and Clerk denial proof

- F13-1: `client/vite.config.js` now rejects an enabled application MFA build when Vercel reports preview or development, when Vercel's environment is missing, or when the defense-preview marker is present, even if `client/vercel.json` also sets the production release target. The regression test reproduces the reviewer's combined preview/production-target environment and requires failure. A separate Vercel production-context test requires a successful build with fictional values.
- F13-2: the route test now starts a fresh Node process with `NODE_ENV=production` and fictional configured Clerk key shapes before importing the server modules. A Clerk-shaped unauthenticated request reaches `authenticateMfaIdentity` and must return exactly HTTP 401 with the Clerk-session denial message; 503 is no longer accepted.
- Fix-round checks: the focused release-gate tests passed 12/12; all application-MFA units plus production hosting passed 53/53; lint, default build, Prisma schema validation with a fictional local URL, and `git diff --check` passed. The intentional fail-closed database-error test printed its handled stack. No hosted service or database was touched.
