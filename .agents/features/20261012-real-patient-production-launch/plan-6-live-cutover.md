---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: planned
risk: high-risk
---
# Plan 6: live integrations and cutover

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D1, D5, D6, D7, D8, D9, D10
- Spec revision: 1
- Depends on: Plans 1-5; selected host/domain; approved cutover inventory
- Estimate: about 350 lines of preflight tooling/tests plus an operator-reviewed cutover record; split before live-service checks if larger.

## Goal
Prove the production host, private data, registration, payments, and SMS work together. Open traffic only after a reconciled, recoverable cutover decision.

## Evidence
- `server/src/config/env.js:94`: production requires a separate backup key.
- `server/src/config/env.js:103`: production Clerk keys are validated.
- `server/src/config/env.js:151`: live PayMongo requires webhook configuration.
- `server/src/services/paymentService.js:130`: webhook signature and settlement rules exist.
- `server/src/services/smsService.js:177` and `:200`: only queue-near and doctor-cancellation SMS are configured.
- `docs/SUPABASE_READINESS.md:66`: hosted TLS/Prisma preflight is not yet complete.

## Phases
1. Select host/domain/TLS/secret store and record production project IDs, hospital approver, authorized source/scope, privacy notice and DPO contact. Keep traffic closed.
2. Add a fail-closed release preflight that checks actual target identity, schema, private files, production Clerk, callback/webhook URLs, secret placement, backup/restore evidence, and current source-to-target reconciliation. Redact output.
3. Test PayMongo sandbox, then a hospital-approved controlled live transaction; verify webhook signature, amount, settlement, duplicate event, and return path. Test PhilSMS with an authorized recipient, approved sender, credit, and outbox deduplication.
4. Freeze or account for source writes, rerun inventory and reconciliation, record go/no-go and rollback owners. Open public registration and traffic only on a signed-off go decision. Observe first transactions and retain the local source.

## Tasks and traceability
| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T6.1 | T5.3 | PayMongo production flow | AC9 | Controlled transaction/webhook evidence |
| T6.2 | T5.3 | PhilSMS production flow | AC10 | Controlled delivery/dedup evidence |
| T6.3 | T3.3, T4.2 | reconciliation | AC11 | Source/target counts and financial/file checks |
| T6.4 | T6.1-T6.3 | host, security, privacy and monitoring | AC13, AC15 | Redacted preflight report |
| T6.5 | T6.4 | fail-closed launch decision | AC14 | Negative preflight tests and go/no-go record |

## Out of scope
No fictional pilot promotion, demo data, guessed hosting provider, unverified identity linking, expanded clinical scope, or extra SMS/payment events. All spec exclusions apply.

## Acceptance and verification
- Spec: AC9, AC10, AC11, AC13, AC14, AC15.
- Technical: public traffic stays closed on any failed check; source and recoverable backups remain intact; no secrets in client or logs.
- Run `npm run check` on a disposable local database, focused production preflight tests, `git diff --check`, five-role browser smoke, controlled live integration checks, and restore rehearsal. Record any skipped check explicitly.
- Expert skills: migration (cutover/rollback), verify-and-stop (bounded final evidence).
- Stop on host/domain uncertainty, payment or SMS mismatch, incomplete record review, failed backup, unexplained delta, or unresolved auth failure.
