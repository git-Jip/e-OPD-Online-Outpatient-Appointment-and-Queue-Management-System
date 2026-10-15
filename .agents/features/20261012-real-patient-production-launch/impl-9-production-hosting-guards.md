---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
plan: 9
status: ready-for-review
---

# Plan 9 implementation

- Added `server/scripts/assert-production.js`: production project/TLS, owned-domain origin, live Clerk/PayMongo, PhilSMS, storage, and secret checks. Failures print only setting names.
- Changed `render.yaml`: separate paid production API, maintenance enabled, automatic deploy disabled, production guard at startup, no literal secrets.
- Changed `client/vercel.json` and `client/vite.config.js`: hosted production builds require the production API URL and a live Clerk publishable key. Local builds and the historical preview guard remain distinct.
- Added `server/tests/unit/production-hosting-env.test.js` with positive and negative configuration and redaction cases.
- The existing dirty `server/src/config/env.js`, payment/auth code, and unrelated local files were not edited. No remote service, database, or patient record was touched.

## Checks run in this session

- `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/defense-preview-env.test.js server/tests/unit/production-empty-preflight.test.js`: passed, 15/15.
- `npm run lint`: passed after final code edit.
- `npm run build` with synthetic live public key and production API URL: passed. Vite reported the existing large-chunk warning.
- `npm run db:validate`: first failed because this worktree has no `DATABASE_URL`. Re-run with a fictional local-only URL: passed; no database connection occurred.
- `git diff --check` on the tracked files and `node --check` on new JavaScript: passed.
- Render YAML parser check was unavailable because Python `yaml`, `yq`, and Render CLI are not installed. Review must inspect the Blueprint and hosted validation is still pending.
- Full DB-backed tests and browser E2E were not run: this checkout has no local database or Clerk test configuration.

## Remaining gates

Independent code review; owned domain and production Clerk instance; live PayMongo/PhilSMS and controlled checks; DPO contact; paid Render provisioning; production backup/restore proof; private-file access checks; revised Plan 6 cutover approval. Passing these offline guards does not authorize public traffic.

Expert skills: `migration` (separate reversible preview/production paths), `verify-and-stop` (bounded offline checks).

## Fix round 1

The independent review found that arbitrary `PAYMONGO_API_BASE_URL` and `PHILSMS_API_BASE_URL` overrides could receive live authorization headers. The production startup guard now pins both URLs to the application-approved HTTPS provider endpoints; `render.yaml` sets those exact values. Focused tests reject HTTP, wrong-host, wrong-path, and blank overrides while accepting the safe runtime defaults. After the fix, focused tests passed 15/15, lint passed, and the syntax/diff checks passed. The client build and Prisma schema were unaffected by this server-only correction and were not repeated.
