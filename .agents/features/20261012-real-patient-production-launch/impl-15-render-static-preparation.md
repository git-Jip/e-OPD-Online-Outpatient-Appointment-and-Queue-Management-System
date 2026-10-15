---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 15: closed Render Static Site preparation

- Plan: `plan-15-render-static-preparation.md`; spec revision 6.
- Scope: local build/config/tests only. No hosted site, deployment, database, or traffic change.

## Changed files

- `client/scripts/render-build.mjs`, `client/package.json`: closed holding output by default; guarded production React build only when explicitly enabled.
- `render.yaml`: static site definition with disabled release, no public app variables, disabled automatic deploys, and SPA rewrite. Existing API definition unchanged.
- `tests/unit/render-static-build.test.js`: stale-asset removal, closed output, unknown release value, negative Vite gates, and synthetic enabled build.
- `design.md`: release boundary and rollback note.

## Checks

| Command | Result |
| --- | --- |
| `node --test tests/unit/render-static-build.test.js` | Pass, 1/1 after the final import fix. |
| `npx eslint client/scripts/render-build.mjs tests/unit/render-static-build.test.js` | Pass. First run found missing Node globals in the helper; fixed with explicit imports and reran. |
| `npm run lint` | Pass. |
| `npm run build` | Pass with the existing large-chunk warning. |
| `npm run db:validate` with fictional loopback URL | Pass; no database connection. |
| `npm --prefix client run build:render` with release disabled | Pass; `dist` contains only `index.html`. |
| `git diff --check` | Pass. |

The generic `npm run test` and Playwright suite were not run: they depend on mutable local data or live Clerk sessions and do not exercise this static build path. The focused test runs the actual build helper and Vite guard. A local YAML parser and Render CLI were unavailable; Blueprint syntax was checked manually against Render's static-site documentation, but hosted validation remains for the later rollout.

## Review focus

Verify that the new static site cannot accidentally ship app assets in its default mode, that `render.yaml` leaves the paid API settings unchanged, and that the enabled mode retains all existing Vite release checks. The worktree also contains earlier Plan 14 artifacts; they are outside this review.
