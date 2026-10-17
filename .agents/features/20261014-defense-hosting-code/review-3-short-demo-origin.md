---
artifact: review
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: pass
risk: standard
---

# Review 3: existing defense site URL

- Plan: `plan-3-short-demo-origin.md`, including the Auto Sync and existing-service-ID rollout gate added during review.
- Spec: `spec.md`, revision 2.
- Reviewer: independent `/root/defense_url_review` agent; did not implement this change.
- Baseline: `30c87231289f106d8935a74c107647966dd33914`.
- Diff scope: uncommitted changes to `render-defense.yaml`, `server/scripts/assert-defense-preview.js`, and `server/tests/unit/defense-preview-env.test.js`. The approved Plan 3 file is untracked; no other application files were changed in this worktree.

## Round 1 (2026-10-16)

- Verdict: **pass** for the code diff with the amended rollout gate. No blocker or major code finding remains.
- Operational status: Render Blueprint Auto Sync was reported paused by the implementer before any push; the reviewer did not independently inspect the Render dashboard. No Blueprint sync, deployment, hosted sign-in, or live origin check was performed in this review.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node server/tests/unit/defense-preview-env.test.js` | Passed: `Defense preview environment checks passed.` |
| `npm run lint` | Passed (exit 0). |
| `npm run build` | Passed (exit 0); the existing >500 kB chunk warning appeared. |
| `npm run db:validate` with a fictional, non-connecting localhost `DATABASE_URL` | Passed: Prisma reported the schema valid. No database connection was made. |
| `git diff --check -- render-defense.yaml server/scripts/assert-defense-preview.js server/tests/unit/defense-preview-env.test.js` | Passed (exit 0); Git emitted only its LF-to-CRLF working-copy warning for the Blueprint. |
| `git diff -- render.yaml server/scripts/assert-production.js server/src/config/allowedOrigin.js` | Empty. |

### Acceptance and traceability

| Criterion / task | Result | Evidence |
| --- | --- | --- |
| AC1 | Outside Plan 3; unchanged. | The client build guard has no diff. |
| AC2 / T1 | Met offline. | `server/scripts/assert-defense-preview.js:5,66-69` accepts only the new HTTPS client origin; `server/tests/unit/defense-preview-env.test.js:14,47-48` accepts it and rejects the old origin and a path suffix. Hosted startup remains unverified. |
| AC3 / T2 | Met for the reviewed file. | `render-defense.yaml:35-36,55-56` updates only the defense client URL and existing site name; it contains no credential values or production service definition. |
| AC4 / T1 | Met by unchanged CORS implementation and focused test. | `server/src/config/allowedOrigin.js:3-6` derives the exact allowed origin from `CLIENT_URL`; no SMS code has a diff. |
| AC5 / T2 | Met. | Production `render.yaml` and `server/scripts/assert-production.js` have no diff. |
| T3 checks | Met offline. | Reviewer commands above passed. The site rename, same-service-ID verification, manual deploy, health check, and sign-in are rollout tasks and remain unverified. |

### Finding resolved during review

| # | Severity | Finding | Where | Resolution |
| --- | --- | --- | --- | --- |
| F1 | Major before mitigation | A Blueprint resource is matched by name. With default Auto Sync, pushing the changed name could provision another static site instead of renaming the existing one; `sync: false` credentials would not automatically transfer. This contradicted the existing-site-only plan. | `render-defense.yaml:56`; Plan 3 step 3 | The implementer reported Auto Sync paused before push and amended Plan 3 to permit manual sync only if its preview targets the existing service ID. If Render proposes a new resource, leave sync paused. This makes the code diff reviewable without authorizing a new site. The dashboard state and sync preview remain operational checks. |

Render documents name-based matching, default Blueprint sync on push, preservation of removed resources, and `sync: false` handling in its [Blueprint reference](https://render.com/docs/blueprint-spec) and [Blueprint management guide](https://render.com/docs/infrastructure-as-code).

### Scope and limits

- No unexpected application diff within the reviewed worktree. The latest Plan 3 implementation report was not present when reviewed; this review records its own commands and does not attribute them to the implementer.
- `npm run test` and browser E2E were not run; the approved Plan 3 specifies focused offline checks for this URL-only change. No database schema, role, permission, enum, relationship, or persisted field changed, so no migration is needed.
- Expert skills: repository `sdd-review` workflow. No additional expert skill matched this hosting URL review.

Next: commit and push only under the amended Auto Sync gate, rename and verify the same existing site, then manually sync the Blueprint only if Render previews an update to that same service ID. Hosted health, CORS, and sign-in still need verification.
