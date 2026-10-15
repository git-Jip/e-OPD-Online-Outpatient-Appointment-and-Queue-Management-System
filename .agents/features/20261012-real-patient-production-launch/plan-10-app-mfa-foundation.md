---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 10: application-managed MFA foundation

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D4, D11, D12
- Spec revision: 4
- Status: plan-approved by user, 2026-10-15
- Depends on: reviewed production hosting guard (Plan 9); no hosted write
- Estimate: about 350 lines of code and focused tests; split before HTTP endpoints if larger

## Goal

Add a reversible, server-owned authenticator and recovery-code foundation while the existing Clerk MFA gate remains active. This plan cannot authorize Clerk Hobby production traffic by itself.

## Evidence

- `server/prisma/schema.prisma:256-318`: User owns the local role and account state; no application MFA factor exists.
- `server/prisma/schema.prisma:320-332`: UserSession is the legacy refresh-token table, not a Clerk session assurance store.
- `server/src/security/mfaPolicy.js:1-26`: personnel access currently trusts Clerk's second-factor age.
- `server/src/config/env.js:42`: backup encryption has a key, but MFA needs its own distinct encryption secret and lifecycle.
- `server/src/security/patientAccountPairingCode.js:36`: existing one-way code hashing pattern can inform recovery-code storage.

## Phases

1. Record a threat model in this plan's implementation report before coding: stolen Clerk token, lost authenticator, replayed code, guessed recovery code, revoked session, concurrent verification, leaked database, and key rotation. Keep proof server-side; do not put assurance in editable Clerk metadata or browser storage.
2. Add an additive Prisma migration for encrypted factor enrollment, hashed single-use recovery codes, and per-Clerk-session assurance/revocation state. Include a local rollback and do not touch production data in this plan.
3. Add isolated TOTP and recovery-code primitives using maintained libraries or Node crypto, a distinct required production MFA encryption key, constant-time comparisons where applicable, and no secret-bearing logs. Unit-test enrollment state, TOTP window/replay, recovery-code consumption, encryption failure, and key mismatch.

## Tasks and traceability

| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T10.1 | none | threat model and additive schema | prerequisite for AC18 | schema validation, local migrate/rollback review |
| T10.2 | T10.1 | factor/recovery primitives | AC18 | offline unit tests for encryption, replay, hashing, and atomic use |

## Out of scope

No Supabase Auth migration, disabling existing personnel MFA, patient or staff UI, hosted schema apply, public traffic, historical data import, live payment, or SMS. Other spec exclusions remain.

## Acceptance and verification

- AC18 is owned here. Factor secrets are encrypted at rest; recovery codes are stored only as verifiers; neither enters general logs or a second response after initial display.
- Run focused unit tests, `npm run lint`, `npm run build`, `npm run db:validate`, and `git diff --check`. Review the local migration and rollback without applying it to production.
- Expert skills: `migration` for additive schema and rollback; `surgical-patch` for narrow crypto behavior.
- Stop if existing dirty schema/env files have another owner's edits or if a new dependency or hosted database change is needed without explicit authorization.
