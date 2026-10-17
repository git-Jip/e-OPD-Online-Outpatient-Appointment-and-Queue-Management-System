---
artifact: review
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: pass
risk: standard
---

# Review 4: short defense origin port to main

- Plan: `plan-3-short-demo-origin.md`, approved for the short standalone Static Site.
- Spec: `spec.md`, revision 2, D1-D5 and AC2-AC5.
- Reviewer: independent `/root/defense_short_origin_review` agent; did not implement this port.
- Baseline: `origin/main` at `1a7733ed06c2ade15ac62d410fb4000c8127939f`. `git ls-remote origin refs/heads/main` returned the same commit during review.
- Diff scope: three modified code/config files plus copied Plan 3, two earlier review records, and `impl-3-main-short-origin.md` as untracked feature records. No other tracked or untracked files appeared in `git status --short` before this review record was written.
- Verdict: **pass** for the local code port. No blocker or major finding.

## Checks run by this reviewer (2026-10-17)

| Command | Result |
| --- | --- |
| `node server/tests/unit/defense-preview-env.test.js` | Passed: `Defense preview environment checks passed.` |
| `npm run lint` | Passed (exit 0). |
| `npm run build` | Passed (exit 0); the existing warning for a chunk over 500 kB appeared. |
| `npm run db:validate` with a fictional localhost `DATABASE_URL` | Passed: Prisma schema valid. Validation made no database connection. |
| `git diff --check` | Passed (exit 0). |
| `git diff -- render.yaml server/scripts/assert-production.js server/src/config/allowedOrigin.js` | Empty. |
| `git hash-object` on the three modified files compared with `git rev-parse origin/defense-render-preview:<path>` | All three pairs of Git blob hashes matched exactly. |

The full integration suite and browser E2E were not run. Plan 3 specifies focused offline checks for this URL-only diff. No hosted request, deployment, Blueprint sync, or database access occurred in this review.

## Acceptance and traceability

| Criterion / task | Result | Evidence |
| --- | --- | --- |
| AC1 | Unchanged by Plan 3. | No client build guard or Static Site setting changed in this port. The new site's hosted build settings remain unverified. |
| AC2 / T1 | Met offline. | `server/scripts/assert-defense-preview.js:5,66-69` requires the exact HTTPS short origin; `server/tests/unit/defense-preview-env.test.js:14,47-49` accepts it and rejects a path suffix and both prior hostnames. Hosted startup remains unverified. |
| AC3 / T2 | Met for repository configuration. | `render-defense.yaml:35-36,56` changes only API `CLIENT_URL` and keeps the original Blueprint web-service name. No credential value or production service definition was added. |
| AC4 / T1 | Met for the unchanged implementation. | `server/src/config/allowedOrigin.js:3` derives the exact allowed origin from `CLIENT_URL`; no CORS or SMS implementation changed. A hosted CORS request remains unverified. |
| AC5 / T2 | Met. | The production Blueprint `render.yaml` and production startup guard have no diff. |
| T3 offline checks | Met. | Reviewer commands above passed; site setup, API setting, deploy, health, and sign-in are rollout checks. |

## Scope, safety, and rollout limits

- The actual code diff is only `render-defense.yaml`, `server/scripts/assert-defense-preview.js`, and `server/tests/unit/defense-preview-env.test.js`: six added and four removed lines. These files are byte-identical to the previously reviewed final state on `origin/defense-render-preview`.
- No production configuration, secret value, database schema, role, permission, status, enum, relationship, or persisted field changed. No migration is needed.
- The Blueprint still describes the original Static Site name while the short-hostname site is configured separately in Render. Keep Blueprint Auto Sync paused. Before any manual sync, inspect the preview and confirm it updates the intended existing service IDs without proposing another service. This is the minor operational concern from Review 3, round 2, not a new code blocker.
- Unverified: the standalone site's exact build variables and SPA rewrite, the existing API's `CLIENT_URL`, hosted health and exact-origin CORS, Clerk sign-in, and any Render service-ID or deployment result. The local pass does not establish a ready public site.
- Expert skills: repository `sdd-review` workflow. The skill index and folder scan showed no additional expert skill matching this hosting URL port.

Next: the implementer may ship this reviewed code under the paused Auto Sync gate. Complete and record the hosted rollout checks before treating the short URL as operational.
