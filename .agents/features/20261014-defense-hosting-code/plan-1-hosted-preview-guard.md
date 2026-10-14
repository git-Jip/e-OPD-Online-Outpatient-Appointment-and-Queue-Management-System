---
artifact: plan
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: plan-approved
risk: standard
---

# Plan 1: guarded defense-hosting configuration

Spec: [spec.md](spec.md), D1-D4, AC1-AC4. Approved by the user's 2026-10-14 “continue” reply to the Plan 1 approval request. About 150 lines of code and focused tests. No hosted writes.

1. Add a Vercel-only check in `client/vite.config.js` for an HTTPS `VITE_API_URL` ending in `/api` and a `pk_test_` Clerk key. Verify a local build still works and misconfigured hosted builds fail. (AC1)
2. Add a dependency-free server script that checks the fixed Supabase staging database target, matching staging Storage URL, HTTPS Vercel client origin, Clerk test keypair, and PayMongo test credentials before `server/src/server.js` starts. Error output names the field, never its value. Cover accepted and rejected configurations in an offline unit test. (AC2, AC4)
3. Add a root `render.yaml` for one Singapore Node web service rooted at `server/`, with Prisma generation, the startup guard, health path `/api/health`, and environment variable names only. Pin the Free plan to avoid Render's paid default and disable automatic deployment. Keep secrets as dashboard prompts or generated values. (AC3)
4. Run focused unit tests, lint, build, and `git diff --check`. A separate reviewer checks the exact diff and acceptance criteria. Do not deploy in this plan. (AC1-AC4)

Evidence: `client/src/services/api.js:13` defaults to localhost without `VITE_API_URL`; `client/vite.config.js` owns build config; `server/src/server.js:16` performs writes before listening; `server/src/config/env.js:93-170` validates production environment but permits staging and production projects and both Clerk key modes; `server/src/config/allowedOrigin.js:3-18` enforces exact origin; `server/src/app.js:65` exposes the health path. The separate production project already exists and must remain untouched.

Out of scope: deployment, billing-plan selection, live SMS, production Supabase access, real patient data, schema migrations, and changing payment behavior.
