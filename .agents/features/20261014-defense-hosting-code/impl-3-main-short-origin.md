---
artifact: implementation
schema: 1
feature: 20261014-defense-hosting-code
plan: 3
status: ready-for-review
---

# Plan 3: short defense origin on current main

The reviewed final URL change from `defense-render-preview` was ported onto `origin/main` at `1a7733ed06c2ade15ac62d410fb4000c8127939f`. The port changes only the defense Blueprint's API `CLIENT_URL`, the exact-origin startup guard, and its positive and negative unit cases. It retains the existing defense Blueprint service name and leaves the production Blueprint untouched. The approved Plan 3 and both earlier review records were copied into this feature folder.

## Checks run in this integration worktree

| Check | Result |
| --- | --- |
| `node server/tests/unit/defense-preview-env.test.js` | Passed: `Defense preview environment checks passed.` |
| `npm run lint` | Passed (exit 0). |
| `npm run build` | Passed (exit 0), with the existing large-chunk advisory. |
| `npm run db:validate` | Passed using a fictional localhost `DATABASE_URL`; Prisma schema valid and no database connection made. |
| `git diff --check` | Passed (exit 0). |

The final three-file code diff equals the reviewed final state of `origin/defense-render-preview` for those paths. No Render dashboard setting, Blueprint sync, hosted deployment, sign-in, or CORS request was performed in this port. Plan 3's Auto Sync and same-service-ID gate still applies to any later manual Blueprint sync.
