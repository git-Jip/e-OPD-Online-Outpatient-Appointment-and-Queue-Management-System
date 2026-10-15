---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 13: hosted application MFA activation gates

- Plan: `plan-13-hosted-mfa-activation.md`, approved against `spec.md` revision 5.
- Reviewer: independent `/root/mfa_activation_review`; I did not implement this plan.
- Baseline: detached `94662fb` (`feat(auth): add guarded application MFA and production preflight`).
- Diff scope: the uncommitted tracked changes in `design.md`, `prompts.md`, `tasks.md`, `client/src/config/applicationMfa.js`, `client/vite.config.js`, `render.yaml`, `server/scripts/assert-production.js`, `server/src/routes/authRoutes.js`, and the two changed unit tests; the untracked Plan 13 and implementation report were also read. The unchanged `client/vercel.json` is part of the effective build path.
- Expert skills: `sdd-review` (this review). The repository `document-module` expert skill does not apply to a release-gate design note.

## Round 1 (2026-10-16)

- Scope reviewed: all local Plan 13 work, actual working-tree diff, approved D4/D11/D12, accepted decisions 0001/0002, and the prior Plan 10–12 reviews.
- **Verdict: changes-requested.** The API start assertion and route switch are narrow and pass focused checks. The preview build guard can be bypassed by the repository's actual Vercel build target, and the new invalid-token test never proves Clerk denial under production-equivalent configuration. This review does not authorize hosted activation or public traffic.

### Checks run by this reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/application-mfa-release-gate.test.js` | Passed 11/11. |
| `node --test server/tests/unit/application-mfa-*.test.js server/tests/unit/production-hosting-env.test.js` | Passed 52/52. The printed `database unavailable` stack is the intentional fail-closed test case. |
| `npm run lint` | Passed. |
| `npm run build` | Passed with the existing large-chunk warning. This was the default local build. |
| `DATABASE_URL=postgresql://fictional:fictional@127.0.0.1:5432/fictional npm run db:validate` (PowerShell environment assignment) | Passed schema validation without a database connection. |
| `git diff --check` | Passed. |
| Preview-context build with fictional values, command below | **Unexpectedly passed**, proving Finding F13-1. No hosted service or real credential was used. |
| Isolated HTTP reproduction of the new invalid-token test setup | Returned `503 {"message":"Clerk authentication is not configured."}`, proving Finding F13-2. The first attempt to run this reproduction from the repository root failed to resolve `express`; rerunning from `server/` succeeded. |

The preview reproduction set `EOPD_RELEASE_TARGET=production`, `EOPD_DEFENSE_PREVIEW=1`, `VERCEL=1`, `VERCEL_ENV=preview`, `VITE_APPLICATION_MFA_RELEASE=enabled`, `VITE_API_URL=https://e-opd-production-api.onrender.com/api`, and a fictional `pk_live_abcdefghijk` publishable key, then ran `npm run build`. Exit code was 0. `client/vercel.json:1` sets that production target for every Vercel build; `client/vite.config.js:14-20` therefore treats the preview context as production and skips its preview rejection.

Generic `npm run test` and `npm run test:e2e` were not run. The integration chain needs a local database and the E2E suite uses shared service ports and Clerk configuration; neither is a safe or focused proof of this local release-gate slice. Hosted migration state, Clerk Hobby methods, five-role hosted sessions, deployment, and public cutover were not inspected or changed.

### Acceptance and traceability

| Criterion / task | Assessment and evidence |
| --- | --- |
| D4/D11/D12 | No decision contradiction in the server release switch: `server/src/routes/authRoutes.js:65-83` opens factor routes only under the production flag and retains `authenticateMfaIdentity`; `server/src/middleware/auth.js:37-69,164-179` retains application assurance for protected APIs. Existing patient opt-in, recovery, and step-up code is unchanged. |
| AC14 / T13.1 | The new `design.md:9-13` records migration preflight, both flags, closed traffic on failure, and a closed-traffic rollback after enrollment. This is a local contract; operational checks remain unverified. |
| AC8, AC16 prerequisites / T13.2 | `server/scripts/assert-production.js:26-40` requires the server flag, rejects probe settings, and validates the MFA key through `readMfaKey`; `render.yaml:10,21-24` runs the assertion before the API and declares an unsynchronized key. Route code retains identity and attempt middleware. The requested production-equivalent invalid-token proof is missing (F13-2). |
| AC8, AC14 prerequisites / T13.3 | The production build requires the client flag, approved API URL, and live-key shape (`client/vite.config.js:13-40`). The preview exclusion is **not met** when the production target and preview context coexist (F13-1). The key remains server-only in `render.yaml:23-24`; no value or `VITE_` secret appears in this diff. |
| AC21 prerequisite / T13.4 | Focused 52-test regression, lint, build, schema validation, and diff check passed. Hosted five-role proof and production MFA migrations remain separate pre-cutover checks. F13-1 and F13-2 prevent a local Plan 13 pass. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F13-1 | **Major** | The claimed preview rejection is skipped whenever `EOPD_RELEASE_TARGET=production`. The checked-in Vercel build command sets that target without regard to preview or production deployment. A build with `VERCEL_ENV=preview`, both preview markers, and application MFA enabled succeeds and can embed the production API URL and live Clerk publishable key in a preview artifact. This contradicts Plan 13's preview exclusion and AC14's closed-traffic release boundary. | `client/vite.config.js:13-20`; `client/vercel.json:1`; `server/tests/unit/production-hosting-env.test.js:145-173` | Reject application MFA for an explicit preview deployment even when the target says production, or make the Vercel build target conditional on the actual deployment environment. Add a negative test for the combined `EOPD_RELEASE_TARGET=production` plus preview context that currently passes. Preserve the production positive build. |
| F13-2 | **Major** | The new “production release reaches identity middleware” test accepts HTTP 503 and runs after importing auth configuration with `NODE_ENV=test`. `isLegacyPasswordAuthEnabled()` therefore short-circuits `authenticateMfaIdentity` with “Clerk authentication is not configured.” Its passing result does not establish that an invalid bearer token reaches Clerk denial in the enabled production path, as required by Plan 13. | `server/tests/unit/application-mfa-release-gate.test.js:5,102-117`; `server/src/config/env.js:169-179`; `server/src/middleware/auth.js:216-225` | Test the route in a separate production-configured process (or an equivalent realistic configured Clerk fixture) before importing `env.js`; assert the invalid token gets the exact 401 Clerk-session denial, and assert the route-closure message and factor handlers are not reached. Do not accept an unrelated 503 as proof. |

### Scope and remaining gates

- Changes outside Plan 13 implementation: none identified. The changed `prompts.md` and `tasks.md` feature line are planning/status artifacts in the real diff, not code. No schema or migration change is needed in this local plan because Plans 10–11 added the MFA tables and attempt budget; their application on the exact production target is still unverified.
- No secret value, hosted configuration, production database, or deployment was changed. The build checks wrote only ignored local `client/dist` output.
- `.agents/state/tasks.md` already had a Plan 13 edit owned by another session. Per `AGENTS.md` I did not overwrite that line. Its feature status should be `changes-requested` with next step `/sdd-implement` for a fix round, then a fresh independent `/sdd-review`.

## Round 2 (2026-10-16): preview context and production auth denial

- Scope reviewed: Fix round 1 for F13-1 and F13-2. The new implementation changes are confined to `client/vite.config.js`, `server/tests/unit/production-hosting-env.test.js`, and `server/tests/unit/application-mfa-release-gate.test.js`; the implementation report adds a fix-round account. Baseline remains detached `94662fb`, so I compared the current working-tree diff and the Round 1 evidence.
- **Verdict: pass for Plan 13's local release-gate change.** Both Round 1 major findings are closed. This is a code-review verdict, not a hosted rollout or public-launch decision.

### Checks rerun by this independent reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/application-mfa-release-gate.test.js` | Passed 12/12, including combined preview/production-target rejection, production-context positive build, and exact 401 auth denial. |
| `node --test server/tests/unit/application-mfa-*.test.js server/tests/unit/production-hosting-env.test.js` | Passed 53/53. The intentional fail-closed database-error test printed its handled stack. |
| `npm run lint` | Passed. |
| `npm run build` | Passed with the existing large-chunk warning. |
| `npm run db:validate` with a fictional loopback `DATABASE_URL` | Passed schema validation only; no database connection. |
| `git diff --check` | Passed. |
| Independent preview-context `npm run build` reproduction, using the Round 1 fictional values and `VERCEL_ENV=preview` | Rejected as required, exit 1 with `VITE_APPLICATION_MFA_RELEASE cannot be enabled for a preview build.` This negative result closes the original bypass. |

### Fix assessment and traceability

| Finding / task | Assessment and evidence |
| --- | --- |
| F13-1 / T13.3 / AC8, AC14 prerequisite | **Closed.** `client/vite.config.js:16-26` evaluates the explicit preview context before the production flag requirement. Thus `EOPD_RELEASE_TARGET=production` from `client/vercel.json:1` no longer overrides `VERCEL_ENV=preview`, a missing Vercel environment, or `EOPD_DEFENSE_PREVIEW=1`. `server/tests/unit/production-hosting-env.test.js:145-193` tests the combined negative case and a Vercel production positive build. My independent reproduction of the original case now fails at config load. |
| F13-2 / T13.2 / AC8, AC16 prerequisite | **Closed for the route-boundary proof.** `server/tests/unit/application-mfa-release-gate.test.js:104-150` launches a fresh process with `NODE_ENV=production` and fictional configured Clerk key shapes before importing server modules. An unauthenticated Clerk-shaped request carrying the invalid bearer reaches the open route and returns exactly 401, `Your Clerk session is invalid or expired.` The test no longer accepts 503. The fixture supplies Clerk's unauthenticated result rather than asking the real Clerk service to verify a signature; `server/src/app.js:56-72` places Clerk middleware before the auth router in the real app. Live Clerk verification remains a separate hosted check under AC21. |
| T13.1 / T13.4 | The release contract and API startup assertion are unchanged from Round 1. The complete focused MFA/hosting regression passed 53/53. No new code scope or database migration appeared in this fix round. |

### Remaining operational gates

- No remaining blocker was found for **local Plan 13 review**. Before any hosted activation or public traffic, the separately planned rollout must verify both MFA migrations and tables on the exact production target, configure the distinct server key and matching flags, confirm Clerk Hobby settings, and run controlled five-role hosted enrollment, sign-in, recovery, revocation, and protected-action checks. None was performed in this review.
- `.agents/state/tasks.md` retains another session's existing edit. I did not modify it; the owning session should set this plan to `approved` and keep the broader launch gated separately. No application code, secret, hosted service, or production database was changed by this reviewer.
