---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 11: server MFA enforcement and recovery

- Plan: `plan-11-app-mfa-server.md`
- Spec: `spec.md`, revision 4
- Reviewer: independent `plan10_reviewer` agent; this agent did not implement Part A
- Baseline: `1950b9712133617b8dc209737b6ec2d7be02147e`
- Diff scope: Part A's `server/src/services/applicationMfaService.js`, `server/src/controllers/applicationMfaController.js`, `server/src/middleware/auth.js`, `server/src/routes/authRoutes.js`, and `server/tests/unit/application-mfa-service.test.js`, with Plan 10's factor schema/primitives as dependencies. Other already-dirty payment, hosting, and environment work is outside this review.

## Round 1 (2026-10-15)

- Scope reviewed: Part A, enrollment and verification endpoints
- Verdict: changes-requested. The normal Clerk-native personnel gate remains active, but Part A exposes mutating security endpoints without the planned audit and durable attempt budget.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js server/tests/unit/application-mfa-service.test.js` | Pass, 10 tests. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `npm run db:validate` with a placeholder local `DATABASE_URL` | Pass; no database connection. |
| `git diff --check` | Pass; line-ending warnings for unrelated `client/vercel.json` and `render.yaml`. |

The full integration/browser suites and an actual Clerk-backed HTTP flow were not run. No migration was applied to a database in this review.

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC19, assurance belongs to the current user/session | Partly | `auth.js:135-157` derives user/session from Clerk and the local account; `applicationMfaService.js:27-40,113-130,145-160` writes proof using those IDs. No HTTP binding or revocation integration test yet. |
| AC19, TOTP replay prevention | Source logic met; proof incomplete | `applicationMfaService.js:114-124,145-156` conditionally advances `lastAcceptedStep` in the same transaction as proof creation. Unit tests cover sequential replay, not concurrent requests against PostgreSQL. |
| AC16, no bare first-factor business access | Existing gate preserved | `auth.js:71-124` still calls Clerk-native `enforcePersonnelMfa`. The new weaker identity middleware is only registered on `/mfa/*` routes at `authRoutes.js:46-49`. Five-role/bypass tests and replacement gate are Part B. |
| AC18, secret and recovery-code handling | Foundation preserved | Enrollment returns the secret only while unconfirmed; confirmation stores hashed recovery verifiers and returns codes once (`applicationMfaService.js:64-130`). No general logging code was added. |

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T11.1 | Unit tests for enrollment, session distinction, sequential replay, and rollback; source inspection of routes/middleware | Partial. Route-level Clerk binding, disabled/expired session rejection, durable throttling, audit, and concurrent PostgreSQL proof remain unverified. |
| T11.2 | Existing `authenticate` still enforces Clerk second-factor age | Deferred to Part B, correctly not switched in Part A. |
| T11.3 | Existing Clerk reverification remains unchanged | Deferred to Part B. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | The factor enrollment, confirmation, and verification routes are live immediately, yet security-state mutations have no audit and their per-account limit is process-local. Plan 11 phase 1 requires account/IP throttling and audit. An old Clerk gate protects business APIs but does not prevent unaudited factor setup through these new routes. | `server/src/routes/authRoutes.js:27-33,46-49`; `server/src/services/applicationMfaService.js:64-161` | Add a default-off server release gate that rejects all new MFA routes before any factor read/write until the durable failure budget and non-secret audit are implemented; test the default-off behavior. Before enabling the gate, add durable account throttling and audit of enroll/confirm/verify failures and successes without codes or secrets. |
| F2 | major | No HTTP/integration test proves the narrow bypass cannot be used with a missing, expired, revoked, or mismatched Clerk session, or that route limits and assurance binding hold through Express. The unit store receives caller-supplied IDs and cannot establish that `getAuth` supplied them. | `server/tests/unit/application-mfa-service.test.js:1-179`; `server/src/middleware/auth.js:128-159` | Add focused route tests for unauthorized and mismatched session denial, inactive/role-disabled account denial, and valid own-session binding; include a concurrent verification/replay test against a disposable PostgreSQL database before this route is enabled. |

### Scope and safety

- Plan 10's additive schema/primitives are unchanged in this part. No migration is required beyond Plan 10's still-unapplied local migration.
- The service conditionally advances a TOTP step and grants session assurance in one Prisma transaction. Re-enrollment changes the factor version and prevents a stale confirmation from succeeding. Recovery codes appear only in the first successful confirmation response.
- `grantAssurance` currently clears `revokedAt` on upsert (`applicationMfaService.js:27-40`). Part B must ensure sign-out, reset, and recovery revoke the Clerk session or otherwise forbid reactivating a revoked assurance row for that same session.
- The old Clerk gate and reverification checks remain intact; Part A does not authorize Clerk Hobby production use.
- Production key startup validation, recovery-code use, administrator recovery, patient opt-in enforcement, and sensitive-action step-up are deferred. The release switch must stay off until those paths and Plan 12's client are reviewed.
- Expert skills used: `surgical-patch` (middleware contract and focused behavior), `migration` (old/new gate overlap and fail-closed rollout).
- `.agents/state/tasks.md` was already modified by another owner before this review, so this reviewer did not overwrite its feature line.

## Round 2 (2026-10-15)

- Scope reviewed: fix round for Part A's release gate; the approved Plan 11 remains incomplete.
- Verdict: pass for **inert Part A only**. The hard gate returns 503 on every `/mfa` path before Clerk identity lookup or factor mutation. No environment setting enables it. The normal Clerk-native personnel and sensitive-action gates still apply elsewhere.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js server/tests/unit/application-mfa-service.test.js server/tests/unit/application-mfa-release-gate.test.js` | Pass, 11 tests, including an HTTP request to each of status, enroll, confirm and verify with an attempted enable flag. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `npm run db:validate` with placeholder local `DATABASE_URL` | Pass; no database connection. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

### Acceptance and traceability

| Item | Result | Evidence |
| --- | --- | --- |
| Part A may coexist with the old Clerk gate without exposing security-state changes | Met | `authRoutes.js:49-51` rejects all `/mfa` requests before route-specific middleware; `application-mfa-release-gate.test.js:13-42` checks all four endpoints return 503 even with `EOPD_APPLICATION_MFA_RELEASE=enabled`. |
| T11.1 / AC19 end-to-end user/session binding, expiry and revocation | Pending before activation | Service-level tests pass, but no real Clerk/Express and disposable-Postgres concurrency tests establish the full contract. The hard gate prevents the incomplete path from running now. |
| T11.2 / AC16 and T11.3 / AC20 | Pending Part B | Existing Clerk-native authorization and reverification stay active; no substitution was made. |

### Round 1 finding disposition

| Finding | Disposition |
| --- | --- |
| F1 | Resolved for Part A by the unconditional, default-off gate. Before removing the gate, add durable per-account/IP failure limits and non-secret security audit, then test them. |
| F2 | Deferred safely because the route handlers cannot execute. The Clerk identity/session, inactive account, rate-limit, and concurrent replay integration tests remain mandatory **before** removing the gate. |

### Remaining limits

- The gate's own HTTP test runs on a small Express app, not the full application. Source inspection confirms the full app mounts this router at `/api/auth` after the normal Clerk middleware (`server/src/app.js:57-72`). A full-app test is still needed before enablement.
- No hosted or local migration, live Clerk sign-in, recovery-code use, administrator recovery, or five-role browser flow was checked in this round. This pass must not be read as production MFA readiness.
- No Plan 11 Part B code, application code, spec, or plan was edited by this reviewer. `.agents/state/tasks.md` remains untouched because it contained pre-existing edits from another owner.

## Round 3 (2026-10-15)

- Scope reviewed: the next **still-gated** Plan 11 slice: persistent attempt budget, account-based SQL limiter, success/failure audit, and additive migration.
- Verdict: pass for this inert slice only. The `/mfa` hard gate at `authRoutes.js:50-52` remains before identity lookup, limiting and factor mutation. This verdict does not permit its removal.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js server/tests/unit/application-mfa-service.test.js server/tests/unit/application-mfa-release-gate.test.js server/tests/unit/application-mfa-attempt-budget.test.js` | Pass, 14 tests. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `npm run db:validate` with placeholder local `DATABASE_URL` | Pass; no database connection. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

### Acceptance and traceability

| Item | Result | Evidence |
| --- | --- | --- |
| Additive persistent attempt state | Met in schema/SQL, unexecuted | `server/prisma/schema.prisma:377-383` and `20261015123000_add_application_mfa_attempt_budget/migration.sql:1-14` add one user-owned table with a positive count check and cascading foreign key. |
| Atomic account attempt reservation | Source logic met, database proof pending | `applicationMfaAttemptBudget.js:8-34` uses one PostgreSQL `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`, caps at eight in a 15-minute window, and fails closed on missing/unexpected results. Two offline tests exercise the limit and database-error path. |
| Success audit and no secret-bearing fields | Met in source/unit tests | `applicationMfaService.js:27-39,78-110,113-150,153-183` includes actor/action/IP/agent audit in the same transaction as enrollment, confirmation, and verification. The unit store proves enrollment rolls back when its audit write fails. Codes and factor secrets are absent from audit data. |
| Failure audit | Partly | `applicationMfaController.js:12-26` audits controller failures without the code. A 429 from the attempt middleware occurs before the controller and is not yet an AuditTrail event. |
| Safe rollback | Source logic met, unexecuted | `rollback.sql:1-14` now opens a transaction, locks the table exclusively, refuses to drop nonempty security state, then drops and commits. This closes the check/drop race observed during this review. |
| T11.1 / AC19 end-to-end behavior | Pending before release | The hard gate prevents runtime execution. Real Clerk/Express binding, PostgreSQL concurrency, session revocation and denial integration tests remain required before removing it. |

### Findings and limits

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F3 | minor for the inert slice; release blocker | Locked-out 429 attempts are counted in `UserMfaAttempt` but bypass the controller's failure audit. The table records a count/window, not a per-event audit trail. | `applicationMfaAttemptBudget.js:29-33,36-39`; `authRoutes.js:53-55`; `applicationMfaController.js:12-26` | Before opening `/mfa`, record a non-secret lockout audit event in the limiter or central error path; test it without logging codes. |
| F4 | minor for the inert slice; release blocker | The SQL budget test only inspects SQL text and mocks return values. It does not prove PostgreSQL's concurrent upsert behavior or 15-minute reset against a real disposable database. | `server/tests/unit/application-mfa-attempt-budget.test.js:8-37` | Before opening `/mfa`, run an integration test on a disposable PostgreSQL database for concurrent attempts, ninth-attempt denial and window reset. |

- Existing in-memory IP limits remain process-local, but the new account budget is database-backed. Both apply only after the release gate is removed.
- The migration and rollback were reviewed, not applied or executed. No hosted database was touched. The earlier Plan 10 rollback also lacks an exclusive lock and should be hardened before any concurrent rollback; it was outside this slice's code edits.
- The success audit requires a matching actor ID and fails closed if audit persistence fails. Controller failure audit also fails closed on audit-store error. This slice adds no secret-bearing log statement.
- Expert skills used: `migration` (additive schema, guarded rollback, mixed old/new gate), `surgical-patch` (narrow limiter and transactional audit behavior).
- `.agents/state/tasks.md` remains untouched because it had pre-existing edits from another owner.

## Round 5 (2026-10-15)

- Scope reviewed: disposable PostgreSQL proof for T11.1, including its migration setup and cleanup. The hard `/mfa` release gate remains closed.
- Verdict: pass for this test slice. Round 3 F4 is resolved by a real local PostgreSQL run; Plan 11 as a whole and production MFA remain unapproved.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/integration/application-mfa-postgres-flow.test.js` with an explicitly checked loopback `/e_opd` source URL | Pass, 1 test. The test created a random disposable database, applied `prisma migrate deploy`, exercised the assertions, and dropped it. |
| Read-only `pg_database` count after the run | Zero `eopd_mfa_verify_%` databases remained. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `npm run db:validate` with placeholder local `DATABASE_URL` | Pass; no database connection. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

### Acceptance and evidence

- `application-mfa-postgres-flow.test.js:13-22` requires an explicit source URL on a loopback host and generates a random database name. The reviewer used the local `/e_opd` source only; neither the existing local database nor a hosted database was migrated.
- `:29-49` creates the disposable database and applies the repository migration history with `prisma migrate deploy`. The earlier `db push --accept-data-loss` attempt reported by the implementer is no longer in this test. Schema-setup errors report only an exit status, not Prisma output or a connection string.
- `:69-94` verifies that two concurrent submissions of the same TOTP code yield exactly one success and one rejected replay on PostgreSQL.
- `:96-113` runs 12 parallel account reservations, accepts eight, rejects four with 429, audits the first lockout count, and resets the budget after advancing its window by 16 minutes. This is meaningful PostgreSQL proof of the SQL update and closes F4's principal gap.
- `:114-120` disconnects and drops the disposable database on the passing path. Independent post-run inspection found zero leftovers.
- Expert skills used: `migration` (isolated migration apply and cleanup), `surgical-patch` (focused replay and budget proof).

### Finding and remaining gates

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F5 | minor | Cleanup is not fully resilient to errors: if Prisma disconnect throws, the DROP and `admin.end()` are skipped; if DROP throws, `admin.end()` is skipped. A rare loss of the CREATE response after successful creation could also leave `created=false`. | `server/tests/integration/application-mfa-postgres-flow.test.js:30-37,114-120` | Use nested `try/finally` so DROP is attempted even when disconnect fails and the admin client always closes; consider checking the generated database name before cleanup if CREATE returns an ambiguous error. |

- The new integration test exercises service calls, not the Clerk/Express route. F2's real user/session binding, inactive-account denial, revocation and five-role checks remain mandatory before opening `/mfa`.
- The test proves one concurrent replay case and one 12-request budget burst. It does not replace production-equivalent Clerk Hobby sign-in or client-bypass checks.
- No application code or `tasks.md` was edited by this reviewer.

## Round 6 (2026-10-15)

- Scope reviewed: F5 cleanup-chain fix only; verdict: pass for the disposable-test slice, with the `/mfa` release gate still closed.
- `application-mfa-postgres-flow.test.js:114-126` now uses nested `finally` blocks: DROP is attempted even if Prisma disconnect fails, and `admin.end()` runs even if DROP fails. This resolves F5's normal cleanup-chain weakness. An ambiguous `CREATE DATABASE` result could still leave `created=false`; that rare case remains a minor test-hygiene limit, not a reason to open or block the MFA gate.
- Reviewer reran the disposable local PostgreSQL integration test: 1/1 pass. A separate read-only count found zero `eopd_mfa_verify_%` databases afterward. `git diff --check` passed with only unrelated line-ending warnings.
- Clerk/Express identity binding, session revocation, role restrictions and full protected-action tests remain required before the hard gate can be removed. No production database was touched.

## Round 7 (2026-10-15)

- Scope reviewed: injectable first-factor identity middleware and simulated Clerk HTTP boundary test. The hard `/mfa` release gate remains closed.
- Verdict: pass for this gated slice only. The production export still uses the real Clerk `getAuth` and Prisma lookup; test injection does not reach the router's default middleware.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js server/tests/unit/application-mfa-service.test.js server/tests/unit/application-mfa-release-gate.test.js server/tests/unit/application-mfa-attempt-budget.test.js server/tests/unit/application-mfa-identity-http.test.js` | Pass, 15 tests. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

### Delta review

- `server/src/middleware/auth.js:126-174` extracts a factory for dependency injection. Its default `getClerkAuth` is `@clerk/express` `getAuth`, default lookup queries the local user by the Clerk user ID, and the route imports only `authenticateMfaIdentity = createAuthenticateMfaIdentity()` with those defaults. The factory rejects absent bearer, unauthenticated/wrong token type, absent session ID, unlinked or inactive user, and inactive role before setting `req.auth` from server-derived values.
- `server/tests/unit/application-mfa-identity-http.test.js:12-91` makes HTTP requests to the middleware with a branded simulated Clerk accessor. It covers the listed rejection states and proves that a body-supplied session ID is ignored. The test does not use a real Clerk token, live tenant or the full app's `clerkMiddleware`.
- The route's unconditional 503 gate still precedes this middleware (`server/src/routes/authRoutes.js:42-48`), so a mistake in the new identity path cannot currently expose factor operations.
- No blocker or major issue was found in this slice. A missing `req.auth` with an otherwise valid injected accessor would produce an error rather than access; production Clerk middleware supplies it. This should be covered by the real full-app check before release.
- T11.1 / AC19 is stronger but not complete: real Clerk session validation, revocation, cross-account denial and five-role protected API checks remain pre-enablement requirements. This review does not approve removing the hard gate or switching personnel authorization.
- No application code or the already-dirty `tasks.md` was edited by this reviewer.

## Round 4 (2026-10-15)

- Scope reviewed: narrow follow-up to Round 3 lockout audit, limiter ordering and rollback locking; the `/mfa` release gate remains closed.
- Verdict: pass for this inert slice. No newly introduced blocker or major finding was found; full Plan 11 remains incomplete.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js server/tests/unit/application-mfa-service.test.js server/tests/unit/application-mfa-release-gate.test.js server/tests/unit/application-mfa-attempt-budget.test.js` | Pass, 14 tests. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `npm run db:validate` with placeholder local `DATABASE_URL` | Pass; no database connection. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

### Delta review

- `authRoutes.js:42-48` still rejects all `/mfa` requests before identity lookup. The process-local per-account limiter was removed; the existing IP limiter remains in `authRoutes.js:22-31`, and the database-backed account limiter sits after authenticated identity resolution for the three mutating routes.
- `applicationMfaAttemptBudget.js:9-40` keeps an atomic PostgreSQL upsert, now preserving the actual count up to one billion rather than pinning it at nine. It invokes a callback for the ninth and every 100th blocked attempt, then returns 429; `:43-54` writes a non-secret audit event with account, IP, user agent and count. If the audit write fails, the request fails closed. The test proves the ninth callback; periodic callback and real SQL concurrency remain unverified.
- `20261015120000_add_application_mfa_foundation/rollback.sql:1-15` now takes `ACCESS EXCLUSIVE` locks on all three factor/proof tables before checking emptiness and dropping them within one transaction. `20261015123000_add_application_mfa_attempt_budget/rollback.sql:1-14` applies the same safe check/drop pattern to the attempt table. This resolves the rollback races noted in Round 3. Neither rollback was executed.
- Round 3 F3 is resolved for the inert slice: blocked attempts have durable count evidence plus a bounded, non-secret audit event at first lockout and periodic thresholds. F4 remains a required pre-enablement integration check, along with the Clerk session-binding, revocation, role and step-up checks from earlier rounds.
- No application-owned MFA gate was enabled and no database was touched. This review does not authorize removing the release gate or replacing Clerk-native enforcement.

## Round 8 (2026-10-15)

- Scope reviewed: revoked-session assurance fix in `grantAssurance` and its unit and disposable PostgreSQL regression tests. The hard `/mfa` route gate remains closed.
- Verdict: pass for this gated slice only. A revoked session cannot regain application MFA assurance by submitting another valid TOTP code. This does not approve the full Plan 11 or opening production MFA routes.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| Focused MFA unit and HTTP tests (`node --test` on five MFA test files) | Pass, 16/16. |
| Disposable loopback PostgreSQL integration test with migration deploy | Pass, 1/1. A separate read-only query found zero leftover `eopd_mfa_verify_%` databases. |
| `npm run lint` from repository root | Pass. |
| `npm run build` from repository root | Pass; pre-existing large-bundle warning. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

The reviewer first tried `npm run lint` and `npm run build` from `server/`; both returned “Missing script.” Rerunning the repository-root scripts passed. A first cleanup-count command failed from PowerShell quoting; the corrected read-only query passed and reported zero disposable databases.

### Delta review

- `server/src/services/applicationMfaService.js:41-76` now reads the bound `(userId, clerkSessionId)` assurance row and rejects a non-null `revokedAt`. It updates existing assurance only with `revokedAt: null`; this conditional write closes the read/revocation race. A missing row is created rather than upserting over a revoked row. Unique-key create races become a fail-closed 409 instead of restoring a row.
- `grantAssurance` runs inside the verification transaction after the accepted TOTP step update. The rejected revoked-session path rolls that update back. `server/tests/unit/application-mfa-service.test.js:235-265` asserts the revoked status and preserved step; `server/tests/integration/application-mfa-postgres-flow.test.js:96-113` proves the same behavior on PostgreSQL.
- The integration test exercises service/database behavior, not live Clerk token validation or concurrent Clerk session revocation. Real session binding and revocation, all five role checks, protected-action assurance, and client bypass remain release gates before the hard `/mfa` gate is removed.
- No application code or the pre-existing dirty `.agents/state/tasks.md` was edited by this reviewer. No hosted database was touched.

## Round 9 (2026-10-15)

- Scope reviewed: recovery-code verification service, controller and route, plus unit and disposable PostgreSQL tests. The unconditional `/mfa` 503 gate remains in place before authentication or factor mutation.
- Verdict: pass for this gated recovery-code slice only. This does not approve Plan 11 overall or authorize opening the routes.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| Five focused MFA unit/HTTP test files | Pass, 17/17. The release-gate HTTP test includes `/mfa/recover`. |
| Disposable loopback PostgreSQL integration test with migration deploy | Pass, 1/1. A separate read-only query found zero leftover `eopd_mfa_verify_%` databases. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-bundle warning. |
| `npm run db:validate` with a placeholder local URL | Pass; schema validation only, no database connection. |
| `git diff --check` | Pass; only unrelated line-ending warnings. |

### Delta review

- `server/src/services/applicationMfaService.js:207-229` requires a server-supplied user and Clerk session, a confirmed factor and the independent MFA key. It consumes the code, grants assurance to that exact `(userId, clerkSessionId)` pair and creates the non-secret success audit in one Prisma transaction. A missing, reused or malformed code fails without assurance; a later grant/audit failure rolls code consumption back. A revoked assurance row still fails closed through `grantAssurance`.
- `server/src/security/applicationMfaRecovery.js:8-32` uses an account-bound HMAC hash and `updateMany` constrained to `usedAt: null`; this conditional update is the single-use boundary. `server/tests/integration/application-mfa-postgres-flow.test.js:97-113` proved exactly one of two concurrent uses succeeded on disposable PostgreSQL. The unit test (`application-mfa-service.test.js:277-313`) verified assurance, reuse denial and rollback after revocation.
- `server/src/controllers/applicationMfaController.js:74-87` validates only a recovery-code string and returns a boolean result. The shared failure audit records status and request metadata, not the code. `server/src/routes/authRoutes.js:43-50` places the hard 503 gate before identity and durable account-attempt limiting; `/mfa/recover` has both middleware registrations for later enablement.
- The current tests do not force a recovery success-audit write failure or exercise `/mfa/recover` with a real Clerk token; transaction code and the hard gate make those pre-enablement checks rather than blockers for this inert slice. Full Clerk session revocation/binding, role and protected-action checks still gate release.
- No application code or the pre-existing dirty `.agents/state/tasks.md` was edited by this reviewer. No hosted database was touched.

### Round 9 addendum: recovery success-audit rollback (2026-10-15)

- Verdict: pass for this narrow test follow-up and the still-gated recovery slice; Plan 11 overall remains incomplete.
- `server/tests/unit/application-mfa-service.test.js:315-346` forces `auditTrail.create` to reject only the `MFA_RECOVERY_CODE_USED` success record after the code and new session would have been written. The transactional store rolls both changes back; assertions show zero used codes and no assurance for the attempted session. Restoring the audit writer lets the same code succeed on retry. This is a meaningful failure-path test of the service's transaction ordering.
- Reviewer reran the service unit file (7/7), all focused MFA unit/HTTP files (18/18), repository lint and `git diff --check`; all passed. `git diff --check` emitted only unrelated line-ending warnings. No database test was rerun for this test-only follow-up; Round 9 records the prior disposable PostgreSQL single-use result.
- The new test uses the unit store's transaction snapshot, not an injected PostgreSQL audit failure. It closes the specifically noted unit-coverage gap while a production-equivalent route and Clerk/session test remains mandatory before removing the hard `/mfa` gate.
- No application code or unrelated files were edited by this reviewer.

## Round 10: T11.2 gated authorization slice (2026-10-15)

- Verdict: changes requested for T11.2. The default-off HTTP path is fail-closed and no Clerk first-factor bypass was found, but an authenticated socket keeps receiving broadcasts after app assurance expires or is revoked. Do not enable `EOPD_APPLICATION_MFA_RELEASE` or regard full Plan 11 as release-approved.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| Six focused MFA unit/HTTP files | Pass, 19/19. The simulated database-error case prints its expected error stack while denying the handler. |
| Disposable loopback PostgreSQL MFA integration | Pass, 1/1; read-only cleanup query found zero leftover test databases. |
| Existing realtime origin/authentication check | First run could not start because `DATABASE_URL` and `JWT_SECRET` were absent; rerun with non-secret local placeholders passed. It does not exercise an authenticated app-MFA socket. |
| `npm run lint`, `npm run build`, `npm run db:validate` | Pass. Build retains the existing large-bundle warning; schema validation used a placeholder URL and made no database connection. |
| `git diff --check` | Pass; unrelated line-ending warnings only. |

### Delta review and remaining release findings

- `server/src/middleware/auth.js:33-67,108-174` keeps the existing Clerk-native personnel check by default. When the exact `EOPD_APPLICATION_MFA_RELEASE=enabled` value is present, it uses a verified Clerk `session_token`, looks up the linked active local user and active role, then checks factor enrollment, factor version, session ID, expiration and revocation before `next()`. Unenrolled patients remain optional; an enrolled patient needs assurance. Missing session ID and database failure deny protected work. `req.auth` is populated from Clerk and the database, not request-body identity.
- `server/tests/unit/application-mfa-authorization-http.test.js:17-151` exercises all five roles, a different session, missing enrollment, stale version, expiry, revocation, absent bearer/session, inactive account/role, database failure and the old gate. Its handler is a generic simulated protected route, not one of the real business routers. Existing role and permission middleware remains in the route tree, but this test alone does not prove every real permission or patient-record check.
- `server/tests/integration/application-mfa-postgres-flow.test.js:82-130` confirms real PostgreSQL assurance for the exact doctor session, denial for a different or later-revoked session, and prior TOTP/recovery concurrency. It does not use a real Clerk tenant/token.
- `server/src/realtime.js:14-54` now applies the same status check at authenticated socket connection. No new socket event handler grants privileged mutations. The existing `data:changed` broadcast contains no patient payload, but an already-connected socket is not rechecked or disconnected when assurance later expires or is revoked; decide whether to disconnect or revalidate before treating realtime access as revocation-complete.

| # | Severity | Finding | Required follow-up |
| --- | --- | --- | --- |
| F6 | coordinated activation constraint, not a bypass | Setting `EOPD_APPLICATION_MFA_RELEASE=enabled` activates app-owned authorization while `authRoutes.js:42-50` still returns unconditional 503 for all enrollment and challenge routes. Personnel without previously issued app assurance will be locked out; on a fresh release there is no route to obtain it. | Keep the flag unset now. Coordinate enabling protected authorization with reviewed MFA routes, Plan 12 client flow and Plan 13 production-equivalent checks; add a startup/release guard or equivalent proof so an early flag cannot create a production outage. |
| F7 | pre-enablement coverage gap | The new HTTP test uses simulated Clerk auth and a generic handler; the realtime test covers unauthenticated sockets only. Actual Clerk Hobby session validation, five-role business-route/permission checks and authenticated socket allow/deny/revocation are not proven. | Run production-equivalent Clerk, real-router and socket checks before removing the hard gate or enabling the flag. |
| F8 | major for T11.2 | `authenticateSocket` checks assurance only at the initial handshake. `publishDataChanged` continues to broadcast to the connected socket after the assurance row expires or is revoked. Although the current event has no patient payload, it reveals live system activity and violates the requested revocation/expiry behavior for realtime access. | Revalidate or disconnect before each outbound event (or use a reliable revocation/expiry disconnect mechanism), and add an authenticated socket test for allowed, expired and revoked sessions. |

- The existing sensitive-action middleware still requires Clerk `strict_mfa`; that is a separate T11.3 fail-closed dependency and makes the present slice unsuitable for Clerk Hobby production activation. No hosted database was touched. No application code or the pre-existing dirty `.agents/state/tasks.md` was edited by this reviewer.

## Round 11: T11.2 outbound socket recheck (2026-10-15)

- Verdict: pass for the default-off, gated F8 fix; F8 is resolved for the `data:changed` event. T11.2/full Plan 11 remain unapproved for activation because Round 10's coordinated flag/route gate and production-equivalent Clerk, real-router and authenticated-socket checks remain.
- `server/src/realtime.js:13-60` now revalidates every connected socket before each app-managed outbound notice. It checks local account status, active role, the Clerk-user link, the live Clerk session ID/user/status/expiry, then the factor/session assurance. Any absent identity, mismatch, revocation, expiry or lookup failure disconnects rather than emits. The socket stores server-derived Clerk IDs after the authenticated handshake (`:63-112`). The default Clerk-native path still uses its existing broadcast behavior while the new switch is off.
- `server/tests/unit/application-mfa-realtime.test.js:16-111` covers allowed delivery; revoked, expired and stale app assurance; revoked and expired Clerk session; suspended/inactive local account; and database failure. Code also checks Clerk user/session IDs and role/link mismatch, though the new test does not independently inject each mismatch. The existing realtime origin/authentication check passed with placeholder local environment values.
- Reviewer reran the seven focused MFA unit/HTTP files (20/20), realtime origin/authentication check, repository lint and build, and `git diff --check`; all passed. The expected simulated database-error stack appears in the HTTP test output; build retains the existing large-bundle warning and diff check only unrelated line-ending warnings.
- A narrow check/emit race remains possible if revocation commits immediately after the final status read; no event payload or privileged mutation is sent, and this does not reopen F8. The new path does one live Clerk session API request plus database reads per connected socket for every broadcast, all in unbounded parallelism. Since successful mutations call `publishDataChanged`, this needs load measurement/coalescing or an equivalent capacity guard before a real-patient release; Clerk failure currently disconnects sockets fail closed.
- No application code or unrelated files were edited by this reviewer; no hosted database was touched.

## Round 12: T11.3 sensitive-action gate slice (2026-10-15)

- Verdict: pass for this default-off, gated slice only. No pre-side-effect bypass was found in the reviewed middleware path. T11.3 and Plan 11 remain incomplete: administrator-assisted factor reset/dual control is not in this slice, and `/mfa/*` routes still return unconditional 503.
- `server/src/services/applicationMfaService.js:43-49,102-124,201-263` treats successful enrollment confirmation, normal TOTP, recovery code and explicit TOTP step-up as recent app proof on the exact `(userId, clerkSessionId)` row. `getApplicationMfaStepUpStatus` rejects a different/stale factor version, revoked/expired assurance, future proof time and proof older than ten minutes. Explicit step-up reuses the conditional accepted-step update and transaction; replay fails. Recovery consumption/audit rollback from prior rounds remains intact.
- `server/src/middleware/auth.js:251-303` checks that the live Clerk user and session equal the identities installed by the preceding `authenticate` middleware. With the release flag off it retains the old role-specific Clerk `strict`/`strict_mfa` check. With the flag on, staff require Clerk first-factor freshness plus recent app proof; unenrolled patients require Clerk first-factor freshness; enrolled patients require recent app proof. It calls `next()` only after those checks. Existing route exception placements were not changed.
- The installed `@clerk/shared/authorization` implementation maps `strict_mfa` to ten-minute multi-factor and `strict` to ten-minute second-factor semantics. An independent local SDK check of `{ afterMinutes: 10, level: 'first_factor' }` returned true for `[0,-1]` and false for `[11,-1]`, `[-1,0]` and `[-1,-1]`. This supports the first-factor preset's SDK behavior but does not replace a live Clerk Hobby sign-in check.
- `server/src/routes/authRoutes.js:43-52` places `/mfa/step-up` behind the hard 503 gate and durable attempt limiter; the controller validates a six-digit code, records success in the service transaction and records failure without the code. The release-gate HTTP test includes the new route. `server/tests/unit/application-mfa-step-up-http.test.js` proves a simulated sensitive handler has no side effect for stale/missing required proof and covers staff and both patient cases. The disposable PostgreSQL test proves session-bound recent status; neither uses a live Clerk tenant or a real business action.
- Reviewer reran eight focused MFA unit/HTTP files (22/22), the disposable loopback PostgreSQL integration (1/1; zero leftover test databases), repository lint/build, Prisma validation with a placeholder local URL, and `git diff --check`; all passed. Build retained the existing large-bundle warning; diff check had unrelated line-ending warnings. The expected simulated database-error stack appeared in one HTTP test.
- Coordinated activation remains mandatory: if `EOPD_APPLICATION_MFA_RELEASE=enabled` now, the hard-closed `/mfa` routes prevent enrollment and fresh step-up, so protected work will eventually be denied. The first-factor check also needs a production-equivalent Clerk Hobby flow and real sensitive business-route tests before activation. No hosted database or application code was changed by this reviewer.

## Round 13: T11.3 administrator recovery slice (2026-10-15)

- Verdict: changes requested for T11.3. The default-off native Clerk route is unchanged, and the new local reset transaction is well ordered, but the app-managed recovery does not meet Plan 11's dual-control requirement and misses a partial-failure audit path after external session revocation. Do not enable the application MFA release flag.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| Nine focused MFA unit/HTTP files | Pass, 27/27. The expected simulated database-error stack appears in the test output. |
| Disposable loopback PostgreSQL MFA integration | Pass, 1/1; an independent read-only cleanup query found zero leftover test databases. |
| `npm run lint`, `npm run build`, `npm run db:validate` | Pass. Build retains the existing large-bundle warning; Prisma validation used a placeholder URL without connecting. |
| `git diff --check` | Pass; unrelated line-ending warnings only. |

### Reviewed behavior and findings

- The unchanged route ordering (`server/src/routes/adminRoutes.js:30-56`) requires an authenticated ADMIN, `MANAGE_USERS`, then recent reverification before `recoverUserMfa`. `recoverManagedUserMfa` checks that the target is active and linked to Clerk and rejects self-reset. The new branch is selected only by `EOPD_APPLICATION_MFA_RELEASE=enabled`, preserving the old Clerk-native path by default.
- `server/src/services/adminService.js:270-330` lists active Clerk sessions before revocation, deduplicates IDs, caps the scan at 10,000, revokes at most ten concurrently and checks for a remaining active session. A reported revoke failure or a still-active session writes `USER_MFA_RECOVERY_PARTIAL` and does not call the local reset. The 501-session unit test exercises pagination/batch order; it does not exercise a live Clerk API or session creation during recovery.
- `server/src/services/applicationMfaService.js:265-294` rejects self-reset and performs local assurance revocation, recovery-hash deletion, factor deletion and the success audit in one Prisma transaction. The unit test forces audit failure and verifies rollback; disposable PostgreSQL proves successful reset and audit. Once the factor is removed, personnel cannot pass the application MFA gate until re-enrollment.

| # | Severity | Finding | Required fix |
| --- | --- | --- | --- |
| F9 | major plan/authorization gap | Plan 11 phase 3 requires administrator-assisted recovery with dual control. The route, validator, client request and new helper accept one administrator plus a free-text reason; there is no second distinct approver, approval record or independent authorization check. Self-reset denial and an in-person reason do not establish dual control. | Define and enforce the second approver/approval evidence before factor reset, with distinct-actor and authorization tests; if the approved intent differs, revise the plan/spec through the required approval path. |
| F10 | major audit gap | After some Clerk revocations succeed, the final `getSessionList` can throw (network/rate-limit error). The function then exits before the `USER_MFA_RECOVERY_PARTIAL` audit branch, leaving a partial external side effect without the intended audit. A failed local reset after successful Clerk revocation similarly lacks a partial-failure audit. | Catch and durably audit post-revocation verification/reset failures without claiming factor reset; test both failures. Keep the factor unchanged when revocation completeness is unknown. |

- The final active-session check and the local database reset are not atomic with Clerk. A new Clerk session can be created between them; although deletion of the factor denies that session protected personnel access until enrollment, this race must be addressed or explicitly accepted in the recovery threat model before production activation. The 10,000-session cap fails closed before revocation. No application code, unrelated files or hosted database was changed by this reviewer.

### Round 13 addendum: F10 partial-recovery audit re-review (2026-10-15)

- Verdict: F10 resolved for the reviewed error paths. T11.3 remains **changes requested** because F9 dual control is still open; this addendum does not approve the full recovery slice or release switch.
- `server/src/services/adminService.js:291-354` now centralizes `USER_MFA_RECOVERY_PARTIAL` with the stage and counts. Synchronous and asynchronous `revokeSession` failures are captured by `Promise.resolve().then(...)` inside `Promise.allSettled`, so later IDs are still attempted and the factor is not reset. A thrown final `getSessionList` is caught, audited as `FINAL_SESSION_CHECK`, then denied. A thrown local reset is audited as `LOCAL_RESET`, then denied. Reported revocation failures retain the `SESSION_REVOCATION` audit. No success result is returned on any of these paths.
- `server/tests/unit/application-mfa-admin-recovery.test.js` now injects a synchronous Clerk revoke throw, a final Clerk lookup failure after a successful revoke, and a local reset failure after revocation. All assert no false successful reset and the expected partial audit/stage. Reviewer reran that unit file (6/6), repository lint and `git diff --check`; all passed, with only unrelated line-ending warnings from the diff check.
- This establishes audit attempts when the audit store works. If the audit database itself is unavailable, no in-database audit can be guaranteed; the code fails closed and does not claim success. No live Clerk session or hosted database was touched. F9 and the Clerk/session-creation race noted in Round 13 remain separate pre-activation issues.
- No application code or unrelated files were edited by this reviewer.

### Round 13 addendum: F9 fail-closed route mitigation (2026-10-15)

- Verdict: pass for the narrow **disablement** only. F9's two-person recovery design and implementation remain open, so T11.3 still has a changes-requested verdict.
- The actual HTTP route keeps `authenticate`, ADMIN role, `MANAGE_USERS` and recent reverification before `recoverUserMfa`. That controller calls only `recoverManagedUserMfa`. With `EOPD_APPLICATION_MFA_RELEASE=enabled`, `recoverManagedUserMfa` now throws 503 immediately after self-reset rejection, before target lookup, Clerk session listing/revocation, local factor reset or audit. A single administrator therefore cannot reach the app-managed reset through the existing HTTP route. The native Clerk branch remains the default when the switch is off.
- The lower-level `recoverApplicationManagedUserMfa` helper still contains the unfinished one-admin implementation but has no production caller in `server/src` after the new guard; do not expose it through another entry point before F9 is designed. The new unit test exercises the real entry-point function with the switch enabled. Reviewer reran that file (7/7), lint and `git diff --check`; all passed, with unrelated line-ending warnings only.
- This deliberately makes administrator recovery unavailable under the new switch and does not satisfy the two-person requirement. It also does not make the wider application MFA rollout ready, because the `/mfa` setup and challenge routes remain hard closed. No application code or unrelated files was edited by this reviewer.

## Round 14: revised offline-verifier recovery, spec revision 5 (2026-10-15)

- Independent reviewer; I did not implement this slice. Scope: revised T11.3 assisted recovery across the real admin route, validator/controller, both service paths, client prompt, unit tests, and disposable PostgreSQL test. The feature tree is uncommitted, so the baseline is the repository HEAD plus direct inspection of new files; unrelated pre-existing dirty files and `tasks.md` were left untouched.
- Verdict: **changes requested for the end-to-end recovery slice**. The application-managed branch meets the core of AC22 while its release switch remains off, but the current client presents the verifier requirement even when the default Clerk-native branch silently discards the supplied verifier. This is an audit and operator-expectation mismatch. Full Plan 11 and production activation remain unapproved.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| Focused admin recovery, service, step-up HTTP, and closed-route tests | Pass, 19/19. |
| Disposable loopback PostgreSQL MFA integration using `prisma migrate deploy` | Pass, 1/1. It includes a real transactional reset and success audit with verifier ID/role. No hosted database was touched. |
| Repository `npm run lint` | Pass. |
| Repository `npm run build` | Pass, with the existing large-bundle warning. |
| `npm run db:validate` with a placeholder local URL | Pass; no database connection. |
| `git diff --check` | Pass, with unrelated line-ending warnings in `client/vercel.json` and `render.yaml`. |

### Evidence and findings

- AC22 / T11.3 application-managed path: `server/src/routes/adminRoutes.js:31-55` requires authentication, ADMIN role, `MANAGE_USERS`, and recent reverification before `recoverUserMfa`. `server/src/controllers/adminController.js:83-95` passes the validated verifier email. `server/src/services/adminService.js:270-299` resolves an active, non-deleted, active-role, non-patient verifier distinct from administrator and target **before** Clerk revocation. `server/src/services/applicationMfaService.js:265-305` rechecks it inside the transaction that revokes local assurance, deletes codes/factor, and writes the success audit. The partial audit at `adminService.js:315-326` includes verifier ID/role and the free-text identity-verification reason. The test file covers invalid/distinct verifier, self-reset, paging, partial revocation/final-check/local-reset errors; the disposable PostgreSQL test proves successful reset/audit. The server records a named offline attestation; per approved D12 it cannot prove the offline verification happened. This is a stated limitation, not a new requirement for in-app second approval.
- **F11 (major): default-path verifier omission.** `client/src/pages/administrator/AdminUsersPage.jsx:341-359` unconditionally requires a second staff member's work email and submits it. `server/src/services/adminService.js:374-410` only validates/passes that email when `EOPD_APPLICATION_MFA_RELEASE=enabled`; the current default Clerk-native path at `:412-445` neither resolves the verifier nor writes the verifier ID/role to its completion/partial audit. An administrator can receive a success message after naming a nonexistent, inactive, self, or target account, and the audit makes no record of who was named. Fix the native branch to validate and audit the supplied verifier (while preserving compatibility for older callers if intended), or make the client request the verifier only when the app-managed branch is actually active and explain the mode. Add a regression test that exercises the real entry point with the release switch **off** and asserts the resulting audit/validation behavior.
- **F12 (minor / pre-enablement test gap):** the new missing-verifier test invokes `recoverManagedUserMfa`, not the Express route, and the positive tests invoke the injected helper rather than the real controller/route with actual Clerk authorization. Add a production-equivalent real-route test for permission, recent proof, verifier validation, success/partial audit, and target session revocation before enabling the release switch. The existing hard `/mfa` 503 gate and old authorization remain in effect; this round does not authorize activation.
- No new migration is needed for this recovery revision: it writes verifier ID/role into the existing audit JSON and uses the existing `User`, factor, recovery-code and session tables. Reviewed with `sdd-review`, `surgical-patch` regression scope, and `migration` mixed-path compatibility checks.

### Round 14 addendum: native-path verifier fix (2026-10-15)

- Verdict: **pass for this default-off recovery slice**; F11 is resolved. This supersedes the Round 14 changes-requested verdict for F11, but does not approve all of Plan 11 or activating the application MFA release flag. The earlier Round 13 F9 dual-admin demand was superseded by approved spec revision 5's named offline verifier decision.
- `server/src/services/adminService.js:374-422` now takes injectable dependencies at the actual `recoverManagedUserMfa` entry point. With the application switch off and a verifier email supplied by the current UI, it resolves the same active, distinct staff account before the first Clerk call. The existing native Clerk path writes its ID and role into either completion or partial audit at `:444-457`. Callers that omit the optional email keep prior native behavior, so the current UI no longer claims to collect a verifier that the server ignores.
- `server/tests/unit/application-mfa-admin-recovery.test.js:41-128` exercises native success/audit and invalid-verifier denial before Clerk, plus enabled-path entry ordering through the same exported service. Reviewer reran the four focused MFA files (21/21), repository lint, and `git diff --check`; all passed. The earlier Round 14 disposable PostgreSQL result (1/1), build and Prisma validation apply to the unchanged reset/schema code.
- F12 remains a **pre-enablement coverage requirement**, not a blocker for this gated slice: no test drives the real Express route with a production-equivalent Clerk Hobby session through ADMIN permission, recent verification and factor reset. A service-level test is useful but cannot substitute for that test before the release gate is removed. No live Clerk or hosted database was touched; no application code or unrelated file was edited by this reviewer.
