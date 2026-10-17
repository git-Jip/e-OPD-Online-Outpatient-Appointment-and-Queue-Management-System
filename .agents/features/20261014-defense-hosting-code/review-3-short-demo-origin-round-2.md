---
artifact: review
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: pass
risk: standard
---

# Review 3, round 2: short standalone site origin

- Plan: `plan-3-short-demo-origin.md`, amended for `e-opd-bbhmc.onrender.com` and a standalone Static Site.
- Spec: `spec.md`, revision 2.
- Reviewer: independent `/root/defense_url_review` agent; did not implement this round.
- Baseline: `4dd55bcf5ba2c554de56379767f3ee82f8518f19`.
- Diff scope: current uncommitted changes to `render-defense.yaml`, `server/scripts/assert-defense-preview.js`, and `server/tests/unit/defense-preview-env.test.js`. The earlier `review-3-short-demo-origin.md` assessed the former demo hostname and is superseded for this host choice.
- Verdict: **pass** for the revised code and repository config. No blocker or major finding in the scoped diff.

## Checks run by the reviewer (2026-10-16)

| Command | Result |
| --- | --- |
| `node server/tests/unit/defense-preview-env.test.js` | Passed: `Defense preview environment checks passed.` |
| `npm run lint` | Initial parallel run failed with a Node out-of-memory error. Sequential rerun with `NODE_OPTIONS=--max-old-space-size=4096` passed (exit 0). |
| `npm run build` | Initial parallel run compiled assets but its PWA subprocess failed with a Node out-of-memory error. Sequential rerun with the same larger heap passed (exit 0), with the existing >500 kB chunk warning. |
| `npm run db:validate` | Initial parallel run exited during resource contention. Sequential rerun with the larger heap and a fictional, non-connecting localhost `DATABASE_URL` passed: Prisma schema valid. No database connection was made. |
| `git diff --check -- render-defense.yaml server/scripts/assert-defense-preview.js server/tests/unit/defense-preview-env.test.js` | Passed (exit 0); only Git's LF-to-CRLF working-copy warning appeared. |
| `git diff -- render.yaml server/scripts/assert-production.js server/src/config/allowedOrigin.js` | Empty. |

## Acceptance and traceability

| Criterion / task | Result | Evidence |
| --- | --- | --- |
| AC1 | Unchanged by Plan 3. | Client build guard has no diff. New standalone site's dashboard build settings remain unverified by this code review. |
| AC2 / T1 | Met offline. | `server/scripts/assert-defense-preview.js:5,66-69` accepts only the new HTTPS origin; `server/tests/unit/defense-preview-env.test.js:14,47-49` accepts it and rejects a path suffix, the interim demo host, and the original defense host. Hosted startup remains unverified. |
| AC3 / T2 | Met for the repository's separate defense Blueprint. | `render-defense.yaml:35-36` uses the short API client origin; `render-defense.yaml:56` restores the original Blueprint site name. No credentials or production service definitions were added. |
| AC4 / T1 | Met for unchanged code. | `server/src/config/allowedOrigin.js:3-6` uses the exact configured `CLIENT_URL`; there is no SMS diff. |
| AC5 / T2 | Met. | Production Blueprint and production startup guard have no diff. |
| T3 offline checks | Met after sequential reruns. | Reviewer results above. Hosted settings, health, CORS, and sign-in are separate rollout checks. |

## Finding

| # | Severity | Finding | Where | Required follow-up |
| --- | --- | --- | --- | --- |
| F1 | Minor | The Blueprint still describes the original Static Site, while the short-hostname site is configured separately in Render. The file cannot reproduce the new client service by itself, and a future sync may propose an added old-name service if the original site was renamed in the dashboard. | `render-defense.yaml:56`; Plan 3 step 3 | Keep Auto Sync paused. Before any manual sync, verify the preview does not add a service and targets the intended existing IDs. Record the standalone site's build variables and SPA rewrite in the rollout evidence. |

The plan explicitly calls for this standalone site and keeps Auto Sync paused, so F1 does not block this code review. The implementer reported the short site was created with only the existing Clerk test publishable key and test API URL; this reviewer did not independently inspect Render settings or perform a hosted build. No push, sync, deploy, sign-in, or database access occurred in this review.

No schema, role, permission, status, enum, relationship, or persisted field changed, so no migration is needed. Full integration and browser E2E suites were not run; Plan 3's focused offline checks cover this URL-only diff. Expert skills: repository `sdd-review` workflow; no additional expert skill matched.

Next: commit and push under the paused defense Blueprint, then verify the new site's settings and deployment, update the existing API `CLIENT_URL`, manually deploy the API, and check health, exact-origin CORS, and sign-in. Do not sync the Blueprint if Render proposes an added service.
