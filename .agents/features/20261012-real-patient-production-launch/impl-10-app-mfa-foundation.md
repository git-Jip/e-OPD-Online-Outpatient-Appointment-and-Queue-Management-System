---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 10: application-managed MFA foundation

- Plan: `plan-10-app-mfa-foundation.md`
- Part: all
- Date: 2026-10-15
- Spec revision: 4

## Summary

Added additive local schema and offline cryptographic primitives for e-OPD-managed TOTP and one-time recovery codes. The current Clerk MFA middleware and UI were not changed. No migration was applied to a database, and no production setting was changed.

## Security design and threat model

- A stolen Clerk first-factor token must not grant personnel API access. Plan 11 will bind assurance to the server-validated Clerk user and session; the new `UserMfaSession` table is the server-side store, never browser or Clerk editable metadata.
- A database leak must not expose a usable TOTP seed or recovery code. Seeds use AES-256-GCM with per-enrollment random nonce and the user ID as authenticated associated data. Recovery codes are 80 random bits and only a domain-separated HMAC verifier is stored. Production requires a dedicated 32-byte key distinct from JWT and backup keys.
- A replayed authenticator code must not be accepted for the same or older 30-second time step. The primitive returns the accepted step; Plan 11 must conditionally advance `lastAcceptedStep` in an atomic update before granting assurance.
- A guessed or replayed recovery code must not be reusable. The conditional `usedAt IS NULL` update is the single-use boundary; Plan 11 must add account/IP throttling and audit before exposing it over HTTP.
- Factor reset or lost device must revoke every assurance row and invalidate recovery codes. The factor version and per-session rows support this; Plan 11 must implement and test it.
- Key rotation is not automatic. Preserve the old key and re-encrypt factors under a controlled, reversible rotation before replacing it. A key mismatch fails closed.
- Application enrollment and sensitive actions must remain inaccessible on a bare Clerk session except for narrow enrollment/challenge routes. Plan 11 owns that route boundary.

## Files changed

| File | Change |
| --- | --- |
| `server/prisma/schema.prisma` | Added factor, recovery-code, and per-Clerk-session assurance models. |
| `server/prisma/migrations/20261015120000_add_application_mfa_foundation/migration.sql` | Added three tables, indexes, foreign keys and state constraints. |
| `server/prisma/migrations/20261015120000_add_application_mfa_foundation/rollback.sql` | Added a local rollback that refuses to drop nonempty MFA tables. |
| `server/src/security/applicationMfaCrypto.js` | Added key validation, RFC-compatible TOTP, encrypted factor envelope and recovery-code generation/verifiers. |
| `server/src/security/applicationMfaRecovery.js` | Added conditional one-time recovery-code consumption. |
| `server/tests/unit/application-mfa-foundation.test.js` | Added seven focused tests. |

## Deviations from the plan

- The threat model was written in this report after the first foundation edits, not before coding as Plan 10 specified. No server routes or authorization switch were started.
- The already-dirty `server/src/config/env.js` and `server/package.json` were not edited. The new key is validated by a separate function and is not yet required by the production startup guard; that wiring belongs to Plan 11 before launch.
- The already-dirty `.agents/state/tasks.md` and existing `prompts.md` were not overwritten.

## Checks actually run

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js` | Pass: 7 tests, 0 failures. |
| `npm run db:validate` | First attempt failed because this worktree has no `DATABASE_URL`. With a local placeholder URL, passed; no database connection was made. |
| `npm run db:generate` with the same placeholder URL | Pass: Prisma Client 7.10.0 generated. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; pre-existing large-chunk warning. |
| `git diff --check` | Pass; existing LF-to-CRLF warnings for `client/vercel.json` and `render.yaml`. |
| Prisma `migrate diff` from HEAD schema to current schema, run from `server/` | Confirmed only the three intended tables, indexes and foreign keys. The handwritten migration adds check constraints. |

## Manual checks

- Done: Reviewed the generated Prisma SQL against the new migration.
- Not done: Did not apply or roll back the SQL on any database. `psql` is unavailable in this shell. No live authenticator app or five-role flow was exercised in Plan 10.

## Notes for the reviewer

- Independently review the custom TOTP/base32 implementation against the RFC test vectors and the key/ciphertext handling. Check migration and rollback SQL before any database apply.
- The foundation is inert until Plans 11 and 12 are complete and independently reviewed. Do not enable Clerk Hobby production access from this report.
- Expert skills applied: `migration`, `surgical-patch`.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: seven focused cases; API and browser coverage remain in Plans 11 and 12.
- Escaped defects: unknown.
