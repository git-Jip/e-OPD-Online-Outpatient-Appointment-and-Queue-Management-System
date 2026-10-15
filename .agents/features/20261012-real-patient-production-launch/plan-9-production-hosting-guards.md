---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 9: production hosting guards

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D1, D2, D3, D4, D6, D7, D8, D9
- Spec revision: 3
- Status: plan-approved by user, 2026-10-14
- Depends on: Plan 7 read-only production preflight and Plan 8 access seed, both completed; the existing preview is not a release candidate.
- Estimate: about 250 lines of code and focused tests. Split before provider configuration if larger.

## Goal

Prepare a production-only client build and API service definition that reject staging Supabase, test Clerk/PayMongo keys, an unowned Vercel domain, and incomplete operational secrets before either service can serve real patients. This plan does not deploy or open public traffic.

## Evidence

- `render.yaml:3-10`: the current free API is named `e-opd-defense-api` and starts with the staging-only guard.
- `server/scripts/assert-defense-preview.js:4-83`: the guard pins the staging project and test payment/identity keys.
- `client/vercel.json:1`: the hosted build sets `EOPD_DEFENSE_PREVIEW=1`.
- `client/vite.config.js:9-25`: Vercel builds require a test Clerk publishable key.
- `server/src/config/env.js:94-169`: runtime production validation allows either test or live Clerk keys and only conditionally requires payment settings; this file already has unrelated local edits and must remain untouched by this plan.
- `client/src/pages/legal/LegalPages.jsx:234`: the public Privacy Notice still has an unpublished DPO-contact placeholder, so this plan cannot authorize public cutover.

## Phases

### Phase 1: API configuration gate

- Add `server/scripts/assert-production.js` with a pure validation function and a CLI wrapper. Require the exact production Supabase project `khqovdlsgzjyfzmuckyy` in the verified-TLS database target and storage URL; HTTPS owned-domain client origin; live Clerk and PayMongo key pairs; webhook secret; PhilSMS token and sender; and distinct required application/backup secrets. Errors name only the invalid setting, never its value.
- Change `render.yaml` to a separately named production API, paid compute, automatic deploy off, and a production guard before server start. Keep the service in maintenance mode at creation. Keep secrets as `sync: false` or generated values; no secret literal enters Git.

### Phase 2: client build gate

- Change `client/vercel.json` to build with an explicit production release target. Change `client/vite.config.js` so that target requires an HTTPS API URL and a live Clerk publishable key, while local development remains usable. Build failures must not echo keys.
- Do not automatically promote or reconnect the existing `e-opd-defense-preview` deployment. It remains a separate historical test artifact until public cutover is approved.

### Phase 3: focused proof

- Add offline unit tests for accepted production settings and rejected staging/test/wrong-project/HTTP/missing-secret combinations. Test CLI redaction and Vercel build guard failure with test settings.
- Run focused tests, lint, build, DB schema validation, and diff checks. Report broader test limits caused by the existing dirty checkout or missing local database.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T9.1 | Plans 7-8 | API startup guard and Render definition | AC1, AC13-15 | Offline matrix and redaction tests; configuration inspection |
| T9.2 | T9.1 | Vercel build guard | AC8, AC13, AC15 | Build with synthetic live/test settings |
| T9.3 | T9.1-T9.2 | release verification | AC14 | Focused tests, lint, build, schema validation, independent review |

## Out of scope

- Any import of local or staging records/files/identities; public traffic; live charges or SMS; schema changes; personnel provisioning; medical-file restore testing; and changes to clinical workflows.
- Plan 6 must be rewritten for revision 3 before real-patient cutover. Its revision-1 source reconciliation and guessed domain steps are stale.

## Acceptance

- The new configuration fails closed for a staging database or storage URL, test Clerk or PayMongo keys, a `*.vercel.app` client origin, missing PhilSMS settings, and incomplete secrets.
- The production API remains in maintenance mode and the web app is not deployed under this plan.
- Existing fictional data and the live production database remain untouched.

## Verification

- `node --test server/tests/unit/production-hosting-env.test.js`; `npm run lint`; `npm run build`; `npm run db:validate`; `git diff --check`.
- Independent reviewer checks the exact diff, spec revision, and negative configuration cases before any push or deployment.

## Expert skills to apply

- `migration`: preserve the preview as a separate, reversible artifact; verify old and new config paths independently.
- `verify-and-stop`: stop after the code gate has passing proof; do not extend into live cutover.

## Risks and stop points

- If production code requires editing the already-dirty `server/src/config/env.js`, stop and resolve ownership first.
- The actual owned domain, live credentials, DPO contact, paid Render instance, backup/restore proof, and controlled payment/SMS results are separate launch gates. Never treat a passing offline guard as permission to open registration.
