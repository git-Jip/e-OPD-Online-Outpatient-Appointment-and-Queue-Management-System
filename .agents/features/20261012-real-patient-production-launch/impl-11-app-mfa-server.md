---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 11: server MFA enforcement and recovery

- Plan: `plan-11-app-mfa-server.md`
- Part: A, enrollment and verification endpoints only
- Date: 2026-10-15
- Spec revision: 4

## Summary

Added Clerk-first-factor-only endpoints for MFA status, enrollment, confirmation and TOTP verification. The service binds successful assurance to a Clerk session, advances the last accepted time step conditionally inside a transaction, and creates one-time recovery verifiers in the enrollment transaction. The normal Clerk-native authorization gate remains unchanged; this part does not enable Clerk Hobby production access.

## Files changed

| File | Change |
| --- | --- |
| `server/src/security/applicationMfaCrypto.js`, `applicationMfaRecovery.js` | Reviewed Plan 10 foundation reused without further changes. |
| `server/src/services/applicationMfaService.js` | Enrollment, confirmation, verification, status, conditional step advance and session assurance. |
| `server/src/middleware/auth.js` | Added a narrow first-factor identity middleware for MFA routes; existing `authenticate` remains unchanged. |
| `server/src/controllers/applicationMfaController.js` | Validated MFA endpoint handlers. |
| `server/src/routes/authRoutes.js` | Registered MFA routes with existing IP limiter and a per-account attempt limiter. |
| `server/tests/unit/application-mfa-service.test.js` | Tested enrollment, session binding, code replay rejection and transaction rollback. |

## Deviations from the plan

- This run stops at Plan 11's approved split point. Recovery-code login, administrator recovery, durable account throttling/audit, production-key startup validation, sensitive-action step-up and authorization-gate replacement remain for Part B.
- The existing `server/src/config/env.js` is already dirty from unrelated work, so this slice did not edit it. A separate fail-closed startup check must be added before the new gate can be enabled.
- The already-dirty `.agents/state/tasks.md` and `prompts.md` were not overwritten.

## Checks actually run

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js server/tests/unit/application-mfa-service.test.js` | Pass: 10 tests, 0 failures. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-chunk warning. |
| `npm run db:validate` with a local placeholder `DATABASE_URL` | Pass; no database connection. |
| `git diff --check` | Pass; unrelated existing LF-to-CRLF warnings. |

## Manual checks

- Done: Source inspection confirmed the existing personnel middleware still calls Clerk's factor-age check.
- Not done: No real Clerk session, local database migration, hosted database, or browser sign-in was used. HTTP route behavior awaits integration proof in Part B.

## Notes for the reviewer

- Check that the first-factor-only middleware cannot be attached to a protected business route and that the new routes expose no protected data or side effect beyond the account's own factor enrollment.
- Check the atomic last-step update and rollback of factor confirmation if recovery-code creation fails. `UserMfaSession` proof is inert until Part B consumes it.
- The current per-account limiter is process-local; production requires a durable failure budget before enabling the gate.
- Expert skills applied: `surgical-patch`, `migration`.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: 10 focused foundation/service cases; route/role and browser matrices pending.
- Escaped defects: unknown.

## Follow-up slice: closed release gate and attempt controls

- Added an always-closed `/mfa` release gate before identity lookup or factor mutation. The independent Round 2 review passed this inert slice; route tests cover all four paths.
- Added an atomic PostgreSQL account attempt budget and migration. An existing IP limit remains in place. Added success audits in the same transaction as enrollment, confirmation and verification; controller failures write a non-secret audit row.
- Focused tests pass (14 cases), Prisma schema validation, lint, build and diff check pass. No database was touched. Real Clerk/HTTP binding, concurrent PostgreSQL replay, recovery, revocation and production enablement remain unverified.

## Disposable PostgreSQL proof

- Added `server/tests/integration/application-mfa-postgres-flow.test.js`. It creates a uniquely named database on loopback PostgreSQL, applies repository migrations, checks concurrent TOTP replay and 12 concurrent budget reservations, resets the 15-minute window, then drops the disposable database. No e-OPD data database is modified.
- First schema setup attempted `prisma db push --accept-data-loss`; Prisma rejected that destructive command. The test was changed to `prisma migrate deploy` and then corrected to reuse the Doctor role seeded by migrations. The final integration run passed (1/1). Cleanup check found zero disposable MFA databases remaining.

## Clerk identity and revoked-session checks

- The MFA identity middleware now has an injectable test boundary while production still uses Clerk `getAuth` and Prisma. Simulated Express/Clerk requests cover missing/invalid sessions, wrong token type, unlinked/inactive users and roles, and server-owned user/session binding.
- Assurance now refuses a previously revoked Clerk session instead of clearing `revokedAt`; the factor step and proof roll back. Unit and disposable PostgreSQL tests pass (16 focused unit cases, 1 integration case), as do lint and build. The hard route gate remains closed.

## Recovery-code verification slice

- Added one-time recovery-code verification behind the closed `/mfa` gate. Consumption, session assurance, and success audit share a transaction; failed attempts use the existing account budget and non-secret audit.
- Tests: 17 focused unit/HTTP cases and 1 disposable PostgreSQL integration case passed, including concurrent reuse. Lint, build, schema validation, and diff check passed. No hosted database or deployment was touched.

## Session authorization slice

- Protected HTTP requests and realtime handshakes now share an application-owned MFA check when `EOPD_APPLICATION_MFA_RELEASE=enabled`; the existing Clerk check remains the default. Staff need enrolled, unexpired assurance bound to their Clerk session. Patients who enrolled voluntarily need the same assurance; other patients may continue. The `/mfa` routes remain hard-closed, so this slice does not activate the new sign-in flow.
- A five-role Express test covers allow/deny, mismatched session, stale factor, expiry, revocation, inactive account/role, database failure, and preservation of the old gate. A disposable PostgreSQL test confirms real persisted assurance is accepted only for its Clerk session and denied after revocation.
- Checks: 19 focused tests, 1 disposable PostgreSQL test, lint, build, schema validation and diff check passed. The realtime origin test first failed because required local test variables were absent; it passed after rerunning with placeholder local variables. No hosted database or deployment was touched.
- Review F8 fix: before each `data:changed` event, the app-managed path now checks the current account, Clerk session, and app MFA assurance; failure disconnects the socket without sending the event. The focused suite (20 tests), realtime origin test, lint, build, and diff check pass after this change. The release switch remains off and `/mfa` remains hard-closed.

## Sensitive-action slice

- Added a ten-minute app MFA step-up proof for the exact Clerk session. Fresh enrollment, TOTP verification, or one-time recovery-code verification also count as recent second-factor proof. Personnel sensitive actions require both recent Clerk first-factor proof and recent app proof; patients with optional MFA require recent app proof, while other patients require recent Clerk first-factor proof. The approved route exceptions remain unchanged.
- Added a rate-limited, audited `/mfa/step-up` endpoint behind the existing hard 503 gate and HTTP pre-side-effect tests. Checks: 22 focused tests, 1 disposable PostgreSQL test, lint, build, schema validation, and diff check passed. No hosted database or deployment touched.

## Administrator recovery slice

- In the app-managed path, administrator-assisted recovery revokes all listed active Clerk sessions in bounded batches, confirms none remain, then atomically deletes the target's authenticator and recovery codes, revokes app assurance, and writes the success audit. Self-reset and partial Clerk revocation leave the factor in place. The original Clerk-native recovery path remains the default while the release switch is off.
- Unit tests cover self-reset, pagination beyond 500 sessions, partial revocation, an active session appearing before reset, and audit rollback. Disposable PostgreSQL verifies factor/code deletion, assurance revocation, and the audit row. Checks: 27 focused tests, 1 disposable PostgreSQL test, lint, build, schema validation, and diff check passed. No hosted database or deployment touched.
- Review F10: failed final Clerk checks and failed local resets now attempt stage-specific partial audits; synchronous Clerk revocation throws are captured. Review F9: the administrator must name a different active staff account that performed offline identity verification. The server resolves its email before Clerk revocation, rechecks the account in the reset transaction, and records its ID and role in completion or partial audits. The client collects that email during recovery. The offline check itself remains an attestation and is not independently proven by the system.
- Checks after F9: 31 focused tests, disposable PostgreSQL 1/1, lint, build, schema validation with a placeholder URL, and diff check passed. The first schema-validation attempt failed only because DATABASE_URL was absent in the shell; the rerun passed. The release switch and MFA routes remain closed, and no hosted database or deployment was touched.
- Follow-up review found that the default Clerk-native recovery ignored the verifier email collected by the administrator UI. That path now validates an optional supplied verifier before Clerk side effects and records the verifier account and role in its audit; requests from older clients remain compatible. New tests exercise both the native path and the enabled application-managed service entry. Recovery tests: 10/10; lint passed. Independent review pending.
