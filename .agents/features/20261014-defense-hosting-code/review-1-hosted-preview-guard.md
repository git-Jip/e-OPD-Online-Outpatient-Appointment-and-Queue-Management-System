---
artifact: review
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: pass
risk: standard
---

# Review 1: hosted defense preview guard

- Plan: `plan-1-hosted-preview-guard.md`
- Spec: `spec.md`
- Reviewer: independent `/root/defense_hosting_review` agent; did not implement this plan
- Baseline: `90802bd57636eacdb611f77179f0b3571e139845`; four scoped files are new and two are modified. Other working-tree changes predate or belong to other features and were not attributed to this plan.
- Diff scope: `client/vite.config.js`, `client/vercel.json`, `client/src/components/common/PwaExperience.jsx`, `server/scripts/assert-defense-preview.js`, `server/tests/unit/defense-preview-env.test.js`, `render.yaml`, and `impl-1-hosted-preview-guard.md`.

## Round 1 (2026-10-14)

- Scope reviewed: all of Plan 1 and the two earlier narrow client fixes named in the implementation report.
- Verdict: **changes-requested**. AC1 is not met in a supported Vercel configuration.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| `node server/tests/unit/defense-preview-env.test.js` | Passed. |
| `npm run lint` | Passed. |
| `npm run build` | Passed; existing >500 kB chunk warning. |
| `npm run db:validate` with fictional localhost `DATABASE_URL` | Passed; no DB connection. |
| Simulated Vercel build with `VERCEL=1`, missing `VITE_API_URL` | Rejected with a named, non-secret error as expected. |
| Simulated Vercel build with `VERCEL=1`, valid HTTPS API URL and test Clerk key | Passed. |
| Simulated Vercel build with `VERCEL=1`, live Clerk key | Rejected as expected. |
| Build with `VERCEL` absent, insecure `VITE_API_URL=http://127.0.0.1:4000/api` and live Clerk key | **Passed unexpectedly**, proving the guard can be skipped. |
| `git diff --check`; parse `client/vercel.json` as JSON | Passed. |
| `render.yaml` static check against Render Blueprint fields | Fields `runtime`, `region`, `plan`, `rootDir`, `autoDeployTrigger`, `buildCommand`, `startCommand`, `healthCheckPath`, `sync: false`, and `generateValue` match Render's published Blueprint reference. No Render-side validation or deployment performed. |

### Acceptance and traceability

| Criterion / task | Result | Evidence |
| --- | --- | --- |
| AC1 / T1 Vercel build guard | **No** | `client/vite.config.js:9` guards only when `process.env.VERCEL === "1"`; the reviewer reproduced a successful build with insecure API URL and live Clerk key when it is absent. Vercel documents that `VERCEL=1` depends on its optional “Automatically expose System Environment Variables” setting: https://vercel.com/docs/environment-variables/system-environment-variables. |
| AC2 / T2 startup guard | Yes, offline | `server/scripts/assert-defense-preview.js:25-86`; `server/tests/unit/defense-preview-env.test.js` covers staging/production DB targets, Storage URL, Clerk/PayMongo modes, missing secrets and redacted CLI errors. Live hosted settings remain unverified. |
| AC3 / T3 hosting files | Yes, static | `client/vercel.json:1` matches Vercel's documented SPA rewrite; `render.yaml:1-42` contains field names and no credential values. Blueprint acceptance on Render is unverified. |
| AC4 / T2 and T4 origin/SMS preservation | Yes, static | `server/src/config/allowedOrigin.js` retains exact-origin behavior and is unchanged by this plan. Manual SMS files are unchanged by this plan; their separate review is outside this verdict. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **Major** | A Vercel build can bypass the preview guard when the optional `VERCEL` system variable is not exposed. The reviewer built successfully with an HTTP API URL and a `pk_live_` Clerk key. This violates AC1 and can send a defense preview to an unintended API or identity environment. | `client/vite.config.js:9`; `client/vercel.json:1` | Make the Vercel build invoke guard mode explicitly from checked-in Vercel configuration, independent of the optional system variable (for example, a Vercel `buildCommand` that sets a dedicated guard flag before `npm run build`). Keep ordinary local builds working, then test a Vercel-style build with `VERCEL` absent and missing/live values. |

### Scope and operational limits

- No unexpected scoped edits found. This review did not alter application code, secrets, hosted services, or databases.
- Render Blueprint field names and Node version were compared with https://render.com/docs/blueprint-spec and https://render.com/docs/node-version. No YAML parser was installed locally, so actual Render Blueprint parsing remains unverified. `autoDeployTrigger: off` is unquoted although Render examples quote `'off'`; quoting it would avoid YAML 1.1 boolean coercion.
- Full integration and E2E suites were not run; the approved plan specifies focused offline checks, and this review had no local DB or Clerk credentials. No schema or persisted data changed, so no migration is needed.
- Expert skills: repository `sdd-review` workflow. No additional expert skill matched this hosting review.

Next step: implement F1, rerun the focused checks, and request an independent review of the fix round. Deployment remains out of scope.

## Round 2 (2026-10-14)

- Scope reviewed: F1 fix in `client/vercel.json:1` and `client/vite.config.js:9`, plus the `render.yaml:8` YAML scalar correction. Reviewer remains independent of implementation.
- Verdict: **pass**. F1 is resolved and AC1 now passes for the checked-in Vercel build path. The Round 1 failed result is retained above as history, not the current verdict.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| With `VERCEL` absent and `EOPD_DEFENSE_PREVIEW=1`, build missing API URL | Rejected with named non-secret `VITE_API_URL` error. |
| Same flags, HTTP API URL | Rejected with named non-secret `VITE_API_URL` error. |
| Same flags, HTTPS API URL and fictional live Clerk key | Rejected with named non-secret `VITE_CLERK_PUBLISHABLE_KEY` error. |
| Same flags, HTTPS API URL and fictional test Clerk key | Passed; existing >500 kB chunk warning only. |
| `node server/tests/unit/defense-preview-env.test.js` | Passed. |
| `npm run lint` | Passed. |
| `git diff --check` | Passed. |

F1 resolution: the checked-in `client/vercel.json` now specifies `buildCommand: "EOPD_DEFENSE_PREVIEW=1 npm run build"`, so the guard no longer depends on Vercel's optional `VERCEL` system variable. `client/vite.config.js:9` accepts that explicit flag while retaining the `VERCEL=1` path. The reviewer set the flag directly on Windows to simulate the Vercel command; the exact Linux shell command and dashboard project settings have not been exercised. The Render `autoDeployTrigger` value is now quoted as `'off'`, matching the documented string value.

AC1 is met by the checked-in build path; AC2-AC4 remain as assessed in Round 1. No new code finding. Vercel and Render deployment, hosted credentials, CORS in a live browser, and end-to-end payment/SMS operation remain unverified and are outside this code-only plan. No database schema or persisted-field changes were made, so no migration is needed.

Next step: deploy only through a separately authorized preview release step after setting staging-only credentials and reviewing the hosted configuration. No commit, push, deployment, or hosted database access occurred in this review.
