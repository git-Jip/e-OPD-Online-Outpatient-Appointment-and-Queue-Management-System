---
artifact: plan
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: plan-approved
risk: standard
---

# Plan 2: separate Render test-key deployment code

Spec: [spec.md](spec.md), revision 2, D1-D5 and AC1-AC5. The user approved the separate Render defense deployment with staging Supabase, Clerk development keys, and PayMongo test keys on 2026-10-16, following the five-step proposal. This plan covers local code only; hosted setup follows review.

1. Narrow `server/scripts/assert-defense-preview.js` to the exact defense Render Static Site origin, require the defense flag, and reject production release/MFA settings. Extend its offline tests with accepted defense and rejected production destinations. (AC2, AC4)
2. Narrow `client/vite.config.js` so `EOPD_DEFENSE_PREVIEW=1` accepts only the exact defense Render API URL and a Clerk test publishable key. Keep the production build checks intact. Run positive and negative hosted-build checks. (AC1, AC5)
3. Add `render-defense.yaml` as a separate Blueprint file for `e-opd-bbhmc-defense-api` and `e-opd-bbhmc-defense-web`, with staging Supabase URL, test-key prompts, disabled auto deploys, a free test API, and an SPA rewrite. Never alter the production `render.yaml`. (AC3, AC5)
4. Run focused tests, lint, build, database schema validation, and `git diff --check`. Record exact results for independent review. No secrets, hosted writes, push, or patient data access in this plan. (AC1-AC5)

Evidence: `server/scripts/assert-defense-preview.js` currently restricts `CLIENT_URL` to `.vercel.app`; `client/vite.config.js` checks test key shape in preview but does not pin the preview API host; `render.yaml` manages only production services and must remain untouched; `server/src/config/allowedOrigin.js` enforces one exact `CLIENT_URL` origin; `client/src/config/applicationMfa.js` keeps the application MFA path off in preview, so Clerk development-instance MFA remains the defense sign-in path.

Out of scope: deploying, setting credentials, sending SMS, using production Supabase, changing production Clerk or PayMongo, and opening the real-patient site.
