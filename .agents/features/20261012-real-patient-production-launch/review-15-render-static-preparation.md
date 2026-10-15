---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 15: closed Render Static Site preparation

- Plan: `plan-15-render-static-preparation.md`; approved spec revision 6, D7 and AC13–AC15.
- Reviewer: independent `plan15_review` agent; did not implement this change.
- Baseline: `e7982de6d9d53655326be94eb3594b9265ad8939`.
- Diff scope: uncommitted `render.yaml`, `client/package.json`, new `client/scripts/render-build.mjs`, new `tests/unit/render-static-build.test.js`, and the Plan 15 addition to `design.md`. The spec revision 6 and Plan 15 artifacts were read as the approved contract. Earlier Plan 14 artifacts in the worktree were not reviewed or changed.

## Round 1 (2026-10-16)

- Scope reviewed: all Plan 15 implementation.
- Verdict: **pass** for local preparation only. This does not approve Blueprint sync, site creation, release activation, or public traffic.

### Checks run by reviewer

| Command | Result |
| --- | --- |
| `node --test tests/unit/render-static-build.test.js` | Pass, 1/1; exercised actual closed, invalid, guarded enabled, and closed-again builds. |
| `npm run lint` | Pass. |
| `npx eslint client/scripts/render-build.mjs tests/unit/render-static-build.test.js` | Pass; root lint does not include the new helper. |
| `npm run build` | Pass; existing large-chunk warning only. |
| `npm run db:validate` with a fictional loopback URL | Pass; schema valid, no database connection. |
| `npm --prefix client run build:render` with `EOPD_STATIC_RELEASE=disabled`, then list `client/dist` | Pass; only `index.html` exists, with no script, API call, or registration form. |
| `git diff --check` | Pass. |

Python YAML parsing could not run because `yaml` is not installed; neither `yaml` nor `js-yaml` is locally available to Node. The Blueprint fields and `/*` rewrite match [Render's current Blueprint reference](https://render.com/docs/blueprint-spec) and [Static Site tutorial](https://render.com/tutorials/web-service-vs-static-site/static-sites). No hosted Render validation was attempted because this plan authorizes local code only. The full integration and Playwright suites were not run; they require mutable local data or live Clerk sessions and do not exercise the static build path.

### Acceptance and traceability

| Criterion/task | Result | Evidence |
| --- | --- | --- |
| D7, T15.2 | Met for local definition | `render.yaml:63-78` adds a static site with `rootDir: client`, `dist`, disabled auto-deploy and closed release; `render.yaml:1-62` leaves the paid API unchanged. |
| AC13, T15.2–T15.3 | Local prerequisite met; hosted check pending | `render.yaml:70-73` provides the SPA rewrite. Domain, TLS, Clerk origins, and live secrets need the later hosted rollout. |
| AC14, T15.1 | Met for artifact | `client/scripts/render-build.mjs:8-34` defaults to disabled, rejects unknown values, clears old `dist`, and writes one inert page. The focused test proves an enabled build can be replaced by the closed page. API Maintenance Mode is unchanged. |
| AC15, T15.1–T15.3 | Met for this diff | `render.yaml:74-78` contains only Node version and a disabled release setting. `client/scripts/render-build.mjs:35-42` delegates to the existing production Vite checks; no server secret or production key value was added. |
| Enabled release guard, T15.3 | Met locally | `tests/unit/render-static-build.test.js:41-54` checks missing MFA flag, test Clerk key and wrong API URL fail, while synthetic production-shaped values build. `client/vite.config.js:9-48` retains the existing validation. |

### Findings

No blocker or major findings. The closed HTML is intentionally plain; visual design and hosted domain/TLS checks are outside this plan. `npm run lint` omits `client/scripts`, but the new helper was linted explicitly and passed; adding it to the global lint script can be considered in a later tooling change.

### Scope and safety

- No application role, permission, database schema, status, or persisted field changed; no migration is needed.
- No hosted resource was created or modified during this review. A Render Blueprint sync may create/deploy the static service even when Git auto-deploy is off, so the first sync must remain a separately authorized rollout and must verify the holding artifact before any release activation.
- Expert skills applied: `sdd-review`; `surgical-patch` (narrow diff and regression proof). The repository's `document-module` skill did not apply to this hosting/build change.
- Next step: `/sdd-ship` for the reviewed local slice when shipping is authorized, followed by a separately approved hosted rollout and cutover verification. Do not open patient traffic based on this review.
