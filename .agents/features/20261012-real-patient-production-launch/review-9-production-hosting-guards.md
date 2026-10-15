---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 3
status: pass
risk: high-risk
---

# Review 9: Production hosting guards

- Plan: `plan-9-production-hosting-guards.md`, approved 2026-10-14
- Spec: `spec.md`, revision 3
- Reviewer: independent `production_hosting_review` agent, 2026-10-14
- Independent from implementation: yes
- Baseline: `1950b9712133617b8dc209737b6ec2d7be02147e`
- Diff scope: tracked changes in `render.yaml`, `client/vercel.json`, and `client/vite.config.js`; complete new files `server/scripts/assert-production.js` and `server/tests/unit/production-hosting-env.test.js`. Other dirty files predate this review and are outside Plan 9.
- Expert skills: `migration` (checked separate preview/production paths and rollback boundary); `verify-and-stop` (focused offline proof only).

## Round 1 (2026-10-14)

- Scope reviewed: all Plan 9 code and the actual working-tree diff.
- Verdict: **changes-requested**. The startup gate accepts arbitrary payment and SMS API destinations while holding live credentials.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/defense-preview-env.test.js server/tests/unit/production-empty-preflight.test.js` | Passed, 15/15. |
| `npm run lint` | Passed. |
| `npm run build` with fictional `pk_live_` key and pinned API URL | Passed; existing large-chunk warning. No real credentials used. |
| `npm run db:validate` with fictional local-only `DATABASE_URL` | Passed; schema valid, no database connection. |
| `git diff --check` on the three tracked Plan 9 files; `node --check` on both new JavaScript files | Passed; only Git line-ending warnings. |
| Offline assertion with otherwise accepted fictional config and `PAYMONGO_API_BASE_URL=http://example.invalid/collect` or `PHILSMS_API_BASE_URL=http://example.invalid/collect` | **Both accepted**, reproducing F1. No network request was made. |
| Render Blueprint inspection against Render's published Blueprint and compute-plan references | The syntax, maintenance mode, paid `0.5c-512mb` plan, and `autoDeployTrigger: 'off'` are documented. Render CLI validation and hosted creation were not performed. |

The full database-backed and browser suites were not run; this plan changes deployment guards, and this checkout has no local database or Clerk test configuration. No non-local service, database, payment, or SMS endpoint was contacted.

### Acceptance and traceability

| Criterion/task | Result and evidence |
| --- | --- |
| AC1, AC13 / T9.1 | The server guard pins the production project in `DATABASE_URL` and `SUPABASE_URL`, requires `sslmode=verify-full`, and rejects the known staging target (`server/scripts/assert-production.js:27-58`; focused unit test). Actual hosted TLS and credentials remain unverified. |
| AC13-14 / T9.1 | `render.yaml:3-14` defines a separate paid API with autodeploy off, maintenance mode on, and the guard before server start. The service has not been created, so its actual maintenance state is unverified. |
| AC8, AC13 / T9.2 | `client/vercel.json:1` selects the production build; `client/vite.config.js:9-35` requires the pinned HTTPS API and a `pk_live_` Clerk key. The negative build test passes. Registration, personnel MFA, domain ownership, and Clerk origins remain later operational gates. |
| AC15 / T9.1-T9.2 | No secret literal is in the changed Blueprint/client configuration, and the CLI error paths emit only setting names. **Not met for production startup** because F1 permits live provider credentials to be sent to an arbitrary configured endpoint. |
| AC14 / T9.3 | Wrong project, test keys, invalid client origin, and missing required values fail closed in the focused tests. Provider API destination override remains open (F1). |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | blocker | The production gate ignores `PAYMONGO_API_BASE_URL` and `PHILSMS_API_BASE_URL`. Runtime configuration accepts any URL for both (`server/src/config/env.js:61-64`, `:80-83`), then sends the live PayMongo secret and PhilSMS bearer token, plus transaction/recipient data, to those destinations (`server/src/services/paymentService.js:74-95`, `:1905-1908`; `server/src/services/smsService.js:215-224`). An otherwise valid production config with either endpoint set to an arbitrary **HTTP** URL passes the new gate. | `server/scripts/assert-production.js:78-86` | Reject any override except the approved exact HTTPS provider endpoint for each service; accept absence only when the runtime default is that endpoint. Add negative tests for HTTP, wrong host/path, credentials, query, and fragment. Preserve redacted setting-name errors. |

### Scope and limits

- The five reviewed files match Plan 9. The separate defense preview guard remains intact. No schema, migration, role, permission, or persisted field changed; no Prisma migration is needed for this code slice.
- `server/src/config/env.js` already had unrelated local edits before this plan; the implementer must not overwrite them. F1 can be fixed in the new production guard and its tests without editing that file.
- The approved owned domain, production Clerk instance, actual keys, privacy/DPO contact, paid Render provisioning, backup/restore proof, protected-file checks, and controlled live payment/SMS results remain launch gates. This review does not authorize deployment or public traffic.
- `.agents/state/tasks.md` was already modified by other work, so I did not edit its feature line. The next SDD step is `/sdd-implement` for the focused F1 fix, followed by an independent fix-round review.

## Round 2 (2026-10-14)

- Scope reviewed: the F1 fix in `server/scripts/assert-production.js`, `server/tests/unit/production-hosting-env.test.js`, and `render.yaml`. No unrelated application file changed for this fix.
- Verdict: **pass for Plan 9 code**. F1 is resolved. This is not approval to deploy or open public traffic.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| `node --test server/tests/unit/production-hosting-env.test.js server/tests/unit/defense-preview-env.test.js server/tests/unit/production-empty-preflight.test.js` | Passed, 15/15. |
| `npm run lint` | Passed. |
| `git diff --check` on the three tracked Plan 9 files; `node --check` on both new JavaScript files | Passed; Git gave only line-ending warnings. |
| Offline negative assertion for both provider endpoints with query, fragment, or embedded URL credentials | All six rejected with setting-name-only errors. No network request or real credential was used. |

The Round 1 synthetic client build and Prisma schema validation remain current for the unchanged client and schema files; they were not repeated for this server guard fix. No hosted Blueprint validation, production service, or external provider check occurred.

### Finding resolution and acceptance

| Finding/criterion | Result | Evidence |
| --- | --- | --- |
| F1 / AC15 / T9.1 | Resolved | `server/scripts/assert-production.js:82-94` accepts only the exact HTTPS PayMongo and PhilSMS API bases, or an absent override that resolves to the same runtime default. `render.yaml:45-52` explicitly sets those exact bases. The focused unit matrix rejects HTTP, blank, wrong host, and wrong path; the reviewer additionally checked query, fragment, and embedded credentials. |
| AC14 / T9.3 | Met for the offline code gate | Wrong project, test keys, missing settings, bad client origin, and provider endpoint overrides now fail closed; focused tests and lint pass. Actual service configuration remains a separate operational gate. |

No new blocker or major finding was found. The permanent test matrix does not include query, fragment, and embedded-credential cases, but exact-string equality rejects them and the reviewer verified all six variants offline. This is a minor test-coverage gap for a future test expansion, not a reason to block this code slice.

No database schema, role, permission, status, relationship, or persisted-field change occurred, so no Prisma migration is needed. `.agents/state/tasks.md` remains modified by other work and was not edited. The next SDD step is `/sdd-ship` only if the user requests a commit; hosted launch gates in the spec remain outstanding.
