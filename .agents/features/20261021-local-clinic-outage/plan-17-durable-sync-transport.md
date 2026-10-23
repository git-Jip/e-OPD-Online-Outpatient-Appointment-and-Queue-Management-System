---
artifact: plan
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: planned
risk: high-risk
---

# Plan 17: Server synchronization and durable receipts

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Implements decisions: D8, D9, D15, D16, D18, D19
- Spec revision: 1
- Roadmap phase: 8 — Cloud synchronization and application
- Depends on: Plan 16
- Status: planned
- Approval: pending; not implemented.
- Estimate: about 380 lines of implementation/test diff, a planning estimate rather than a measured size or delivery date.
- Mandatory split point: separate authenticated receipt endpoint from resumable server journal sender. If the next part would exceed about 400 lines, split it for review rather than treating the estimate as permission for one large change.

## Goal

Server synchronization and durable receipts exists as one bounded, testable capability. The system remains disabled for real clinic fallback until Phase 10 qualification and separate pilot authorization.

## Evidence (checked in the repository)

- `server/src/app.js:66`: The old /api/offline protocol must remain retired.
- `server/prisma/schema.prisma:1430`: Existing generic sync is not an approved provenance boundary.
- `server/src/middleware/auth.js:214`: Ordinary cloud user routes remain live-authenticated.

Existing paths above are observations at the planning baseline. All paths described below as new are proposals; do not mistake them for existing implementation.

## Phases

### Part A: Implement the bounded capability — T17.1

1. Authenticate the registered server using the reviewed purpose-bound key/credential; permit only bounded receipt/status/reconciliation traffic for its prepared scopes. This is not a general user session and grants no patient directory or arbitrary canonical mutation access.
2. Validate protocol/schema, envelope size/hash, scope/epoch/capture grant, sequence and dependency references. Stage durable evidence before acknowledging Received; never call that Applied.
3. Send batches automatically from the LAN supervisor, resume from durable receipts, retry with backoff and retain operation identity after lost responses. No browser/background-tab dependency.
4. Reject changed content under an existing identity and unsupported versions without dropping pending work. Expired operational access may still submit previously captured evidence; current permissions are checked at application or held for authorized review.

### Part B: Verify and prepare independent review — T17.2

- Lose the cloud acknowledgment after durable receipt, resend the batch and verify exactly one record with its existing outcome.
- Mismatched content/version, forged actor/device/scope and oversized envelopes fail with no canonical side effect.
- Close all browsers and reconnect: the running server continues transport; revoked actors' evidence is held, not discarded or automatically privileged.
- Record actual commands, fixtures, database identity and results in `impl-17-durable-sync-transport.md`. A skipped check is not a pass. No real patient data is necessary for automated testing.
- Keep the application runnable and earlier checked behavior intact. Do not enable the release, commit, push or deploy as part of this plan unless separately requested.

## Tasks and traceability

| Task | Depends on | Files/area | Primary acceptance ownership | Test/evidence |
| --- | --- | --- | --- | --- |
| T17.1 | Plan 16 | new /api/lan-sync/v1 cloud routes/validators; LAN sync sender; receipt/application-work stores | AC28, AC29, AC41 | transport authentication, hash deduplication, version and lost-ack integration tests |
| T17.2 | T17.1 | Focused tests, implementation report and review evidence | Verification only; T17.1 remains the primary owner | Negative cases and failure checks listed above |

## Tests

- Lose the cloud acknowledgment after durable receipt, resend the batch and verify exactly one record with its existing outcome.
- Mismatched content/version, forged actor/device/scope and oversized envelopes fail with no canonical side effect.
- Close all browsers and reconnect: the running server continues transport; revoked actors' evidence is held, not discarded or automatically privileged.
- Proposed focused evidence: transport authentication, hash deduplication, version and lost-ack integration tests. Tests must prove externally visible invariants or meaningful failure/race behavior rather than mirror function internals.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.
- This slice specifically defers: Registration/clinical/financial application Plans 18-20; final authority release Plan 21.

## Acceptance

- Spec: AC28, AC29, AC41.
- AC28: WHEN the cloud durably accepts a local operation, THE SYSTEM SHALL return a durable receipt distinct from successful canonical application.
- AC29: WHEN the same operation is resent, THE SYSTEM SHALL return its prior outcome; IF its content differs, THEN THE SYSTEM SHALL reject the mismatch without a second effect.
- AC41: IF peers have unsupported protocol or schema versions, THEN THE SYSTEM SHALL refuse operation application and preserve pending work for a compatible recovery path.
- Technical: follow the approved `design.md`; preserve unrelated root changes, retained legacy data and old migration history. No generic authorization bypass or unresolved dual-writer risk is acceptable.
- Database impact: inspect all persisted fields, relationships, statuses, enums, permissions and schema needs before finishing. If changed, update the appropriate Prisma schema and additive migration; otherwise explicitly explain why no migration is needed.

## Verification

- `npm run lint`
- `npm run build`
- `npm run db:validate`
- `npm --prefix server run prisma:lan:validate`
- `npm --prefix server run test:lan-sync`
- `git diff --check`
- Existing root commands were checked in package.json. New LAN commands are planned scripts, not commands available today: Plan 3 creates explicit local-schema validation scripts; this plan creates its focused test script before using it; Plan 10 creates test:e2e:lan. Run DB-dependent suites only through the guarded disposable harness from Plan 2.
- Manual: exercise the positive and refusal cases with synthetic prepared staff/patients; retain the relevant request/sequence outcome without sensitive payloads.

## Expert skills to apply

- `lean-build`: reuse fitting repository seams and keep this slice within its observable outcome.
- `migration`: preserve existing records, use additive transitions and prove retries/mixed-version/rollback safety where this slice changes durable contracts.


## Risks and stop points

- Do not reactivate legacy receipt endpoints or mistake transport receipt for clinical/financial success.
- High-risk architecture/contract/migration/concurrency choices require the reviewed Phase 1 `design.md`; if it changes, identify affected D/AC IDs and revalidate dependent plans.
- Never release a write fence or erase unsynchronized evidence as a workaround for a failed check.
- Existing pricing/production-launch work and the separate authentication UI edit are not owned by this task. Shared application edits start only after a stable sequential baseline is established.

