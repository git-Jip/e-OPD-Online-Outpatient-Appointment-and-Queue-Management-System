---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 10: application-managed MFA foundation

- Plan: `plan-10-app-mfa-foundation.md`
- Spec: `spec.md`, revision 4
- Reviewer: independent `plan10_reviewer` agent
- Independent from implementation: yes; this agent made no application or test edits
- Baseline: `1950b9712133617b8dc209737b6ec2d7be02147e`
- Diff scope: `server/prisma/schema.prisma` plus the untracked `server/prisma/migrations/20261015120000_add_application_mfa_foundation/{migration,rollback}.sql`, `server/src/security/applicationMfa{Crypto,Recovery}.js`, and `server/tests/unit/application-mfa-foundation.test.js`. Other already-dirty payment, hosting, and environment files are outside this review.

## Round 1 (2026-10-15)

- Scope reviewed: all of Plan 10
- Verdict: pass for the inert foundation only. This does not approve Clerk Hobby traffic or the later API/client MFA gate.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/application-mfa-foundation.test.js` | Pass, 7 tests; RFC 6238 SHA-1 vectors, step replay, encryption/AAD, key mismatch, recovery-code binding, and concurrent single use. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing >500 kB bundle warning. |
| `npm run db:validate` with a placeholder local `DATABASE_URL` | Pass; schema validation only, no database connection. |
| Prisma `migrate diff` from the HEAD schema to the working schema | Pass; only the three intended MFA tables, indexes, and foreign keys appear. Handwritten SQL additionally has positive-version, step, and expiry constraints. |
| `git diff --check` | Pass; only pre-existing line-ending warnings for unrelated `client/vercel.json` and `render.yaml`. |

The full integration suite and browser suite were not run: this plan adds no runtime route or UI, and those suites require a disposable local database and configured Clerk. No database migration or rollback was executed, locally or remotely.

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC18, factor secrets encrypted at rest | Foundation met | `applicationMfaCrypto.js:133-169` uses AES-256-GCM, random nonce, user-bound AAD, and authenticated decryption; encryption tests pass. |
| AC18, recovery codes stored as verifiers and single use | Foundation met | `applicationMfaCrypto.js:172-199` generates 80-bit codes and user-bound HMAC verifiers; `applicationMfaRecovery.js:19-27` conditionally sets `usedAt`; concurrent-use test passes. |
| AC18, no later exposure, logging, and failed-attempt limits | Pending Plans 11-12 | No HTTP path or logging was added in Plan 10. These properties require the route, throttling, and enrollment response review before launch. |

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T10.1 | `schema.prisma:337-375`, `migration.sql`, `rollback.sql`, Prisma validation/diff; threat model in implementation report | Met. Additive migration and empty-table-only rollback reviewed; execution not verified. |
| T10.2 | Seven focused unit tests and source inspection of TOTP, AES-GCM, HMAC, and conditional recovery update | Met for standalone primitives. The later server transaction must atomically advance `lastAcceptedStep` before granting assurance. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | minor | The threat model was recorded after foundation edits, contrary to the plan's requested order. Its content covers the listed threats and no API gate was switched. | `impl-10-app-mfa-foundation.md:20-31,50` | Keep the threat model as the security checklist for Plan 11; record any new attack path before implementing its route. |
| F2 | minor | The MFA key is validated when `readMfaKey` runs, but production startup does not yet require it. This is safe only while the existing Clerk gate remains active. | `applicationMfaCrypto.js:16-28`; `server/src/config/env.js` | Plan 11 must reject production startup without an independent MFA key before enabling the application gate. |

### Scope and safety

- No accepted ADR or spec decision is contradicted. Existing Clerk middleware and client sign-in remain untouched.
- The migration only adds tables and foreign keys. Rollback refuses to drop tables containing factors, codes, or assurance rows; no hosted schema was touched.
- TOTP uses a ±1 30-second window and returns the accepted step. Plan 11 must store that step with a conditional/transactional update to prevent replay across concurrent requests.
- Recovery-code verification uses an atomic conditional update. Plan 11 must make assurance creation atomic with consumption, rate-limit failures, and bind assurance to the validated Clerk user/session.
- Key rotation is not implemented here. Because the same key protects factor envelopes and keyed recovery verifiers, rotation needs an explicit strategy for outstanding recovery codes.
- `docs/proposed-project.md` still describes Clerk-native MFA; the approved revision 4 and later plans require documentation reconciliation before deployment.
- Expert skills used: `migration` (expand/rollback and compatibility review), `surgical-patch` (narrow crypto behavior and focused regression proof).
- `.agents/state/tasks.md` was already modified by another owner before review, so this reviewer did not overwrite its feature line. The implementation owner can update it when its existing edits are reconciled.
