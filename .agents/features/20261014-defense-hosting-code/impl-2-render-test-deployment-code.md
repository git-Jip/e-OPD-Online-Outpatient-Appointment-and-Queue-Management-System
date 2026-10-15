---
artifact: implementation
schema: 1
feature: 20261014-defense-hosting-code
plan: 2-render-test-deployment-code
status: ready-for-review
---

# Plan 2 implementation

The defense API guard now accepts only the intended Render Static Site origin and requires the defense flag, staging Supabase, and test Clerk/PayMongo keys. The defense client build pins its separate Render API. `render-defense.yaml` defines only the defense API and site, with credential prompts and no production resource names. The production Blueprint and startup guard have no diff.

Checks run on 2026-10-16:

- `node server/tests/unit/defense-preview-env.test.js`: passed.
- `node --test tests/unit/defense-render-build.test.js`: 1 passed; accepted a test-key build and rejected live Clerk, production API, HTTP API, and preview application-MFA activation.
- `node server/tests/unit/production-hosting-env.test.js`: 7 passed.
- `node --test tests/unit/render-static-build.test.js`: 1 passed.
- `npm run lint`: passed.
- `npm run build`: passed with the existing large-chunk warning.
- `npm run db:validate`: initially failed because this worktree has no `DATABASE_URL`; rerun with a synthetic local URL passed without connecting to a database.
- `git diff --check`: passed.
- `git diff -- render.yaml server/scripts/assert-production.js`: empty.

The separate Render Blueprint has not been validated by Render, pushed, or deployed. No real credentials, database, patient data, or live services were touched. The defense build uses Clerk development-instance MFA, not the production application-managed factor path.
