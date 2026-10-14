# Implementation: guarded defense preview

Plan: [plan-1-hosted-preview-guard.md](plan-1-hosted-preview-guard.md). Scope: code and configuration only; no hosted service or database was accessed.

## Changes

- `client/vercel.json` invokes the Vercel build with `EOPD_DEFENSE_PREVIEW=1`; `client/vite.config.js` rejects that build without an HTTPS `/api` URL and Clerk test publishable key. This does not depend on Vercel's optional system environment variables. Ordinary local builds retain their current behavior.
- `server/scripts/assert-defense-preview.js` runs before the Render API starts. It accepts only the fixed staging PostgreSQL and Storage projects, an exact HTTPS Vercel client origin, Clerk and PayMongo test keys, and the required server secrets. Errors name only the rejected setting.
- `server/tests/unit/defense-preview-env.test.js` covers accepted pooler/direct connections, production and unknown targets, insecure or malformed URLs, live keys, missing secrets, and CLI error redaction without contacting a database.
- `render.yaml` defines one Free Singapore Node web service, manual deploys, Prisma client generation, the startup guard, and `/api/health`; no credential values are tracked.
- `client/vercel.json` also rewrites SPA deep links. The earlier narrow `client/src/components/common/PwaExperience.jsx` fix retries the configured API URL.

## Checks run

| Check | Result |
| --- | --- |
| `node server/tests/unit/defense-preview-env.test.js` | Pass. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-chunk warning only. |
| `npm run db:validate` with a fictional, non-connecting `DATABASE_URL` | Pass. Initial attempt without any `DATABASE_URL` failed at Prisma config loading; no database was contacted. |
| Simulated Vercel builds: missing settings, live Clerk key, valid test settings | The first two failed with named errors; the valid build passed. Ordinary local build also passed. |
| `git diff --check` | Pass. |

## Fix round 1 after independent review

The reviewer reproduced an insecure Vercel build when the optional `VERCEL` system variable was absent. The checked-in Vercel `buildCommand` now sets `EOPD_DEFENSE_PREVIEW=1`, and the build guard accepts that explicit flag. With `VERCEL` removed, a build with missing settings failed, a build with a fictional live Clerk key failed, and a build with fictional HTTPS API and test Clerk values passed. The Render Blueprint's `autoDeployTrigger` value is quoted to avoid YAML boolean interpretation.

After the fix, the offline guard test, lint, ordinary build, Prisma schema validation with a fictional non-connecting URL, and `git diff --check` all passed. No hosted service or database was accessed. This round is awaiting the independent reviewer's recheck.

`npm run test` and `npm run test:e2e` were not run: this worktree has no local database or Clerk credentials, and the approved plan calls for the focused offline checks. A YAML parser was not available locally; the small Blueprint was inspected against Render's field definitions and needs independent review. No schema, roles, permissions, status, enum, relationship, or persisted field changed, so no migration is needed. `.agents/state/tasks.md` was already modified by unrelated work before this step and was left untouched.

Expert skills: none beyond the repository's `sdd-implement` workflow. Next: independent review of the exact scoped diff against AC1-AC4, including the two earlier narrow fixes.
