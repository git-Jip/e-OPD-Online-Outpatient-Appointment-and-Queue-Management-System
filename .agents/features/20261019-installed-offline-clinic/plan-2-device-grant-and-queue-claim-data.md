---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 2: Persist offline devices, grants and queue authority

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D3, D5, D7, D15, D18, D20, D21, D22.
- Spec revision: 1
- Depends on: Plan 1 reviewed `design.md`, source-of-truth alignment and stable reviewed pricing/schema ownership.
- Status: planned
- Approval note: implementation and migration execution are not authorized by this document alone.
- Estimate: about 680 lines of diff, in two independently reviewed parts: 2A additive data/rollback (~330), then 2B serialized claim persistence/tests (~350). Stop and split again before any part exceeds about 400 lines.

## Goal

Persist offline authority separately from online identity. One device may hold a doctor's clinic queue claim, and every prior claim remains attributable. These tables do not themselves enable offline work, authenticate a browser, or change live queue behavior.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:327`: `UserSession` belongs to the legacy token lifecycle; `:364` binds `UserMfaSession` to a Clerk session. Neither represents installation-specific offline authority.
- `server/prisma/schema.prisma:616`, `:634`: `QueueSession` is already unique per doctor and date. `:641` and `:660` constrain appointment and official number identities; retain them.
- `server/src/middleware/auth.js:143-179`: live authorization checks active users, roles, Clerk state and personnel MFA. New provenance does not replace those checks.
- `server/src/services/queueSessionClosureService.js:121-134`: automatic closure changes the live session and serving pointer transactionally. An offline claim must not call or weaken this code.
- `.agents/state/tasks.md:9`: reviewed doctor-price work owns the same Prisma schema. Resolve its ownership through Plan 1 before editing.
- `server/tests/run-integration-test.js:13`: test mode is set, but the runner does not isolate `DATABASE_URL`. Migration/concurrency tests require an explicitly verified disposable local database.

## Phases

### Part 2A: Additive authority records and preservation proof

- Modify existing `server/prisma/schema.prisma`; add a new timestamped migration directory ending `_offline_device_authority`. Proposed names, finalized by reviewed design: `OfflineDevice`, `OfflineAccessGrant`, `OfflineVaultRecoveryEnvelope`, `OfflineQueueClaim`.
- Device stores immutable installation identity, exact owner, public-key identity/version and lifecycle timestamps. Grant stores device/owner/role, allowed action/scope representation, hospital date, server issue/expiry, format/signing key identity and preparation/manifest provenance. Recovery stores only versioned encrypted key envelopes and recovery key identity, never a plaintext vault key or passphrase.
- Claim stores exact queue session/doctor/date, grant/device/actor, server acquisition/expiry, release time/reason and supersession provenance. Use restrictive relationships for audit-bearing rows; do not cascade-delete claims, grants or recovery envelopes when an account is disabled or archived.
- Add a partial unique index on claim `queueSessionId` where `releasedAt IS NULL`. Do not put volatile `now()` logic into the index. Add foreign keys/indexes and checks for valid identity/time relationships as specified in design.
- New `server/prisma/migrations/<timestamp>_offline_device_authority/rollback.sql` and `README.md` document dependency-order rollback. Refuse contraction while active claims, recoverable vaults, dependent receipt/staging rows or unresolved work exist. Later plans extend the guard as their tables arrive. Disabling capture is the normal rollback; preserve recovery/draining readers.
- Upgrade a disposable database with representative existing patient, visit, payment, pricing and MFA rows; assert unchanged row identities, amounts and relationships. Generate Prisma client normally; never edit generated files.

### Part 2B: Serialized queue-claim repository

- New `server/src/services/offlineQueueClaimService.js` exposes transaction-scoped acquire/release helpers, not public endpoints yet. Accept already-authorized exact user/device/grant/session identities; validate ownership again in the database transaction.
- Serialize acquisition on the existing queue-session row with a parameterized row lock or reviewed equivalent. Under that lock, release expired claim rows with an explicit reason, then insert the eligible claim. Concurrent losers receive a structured conflict, never silent takeover; same-owner retries return the existing compatible claim.
- Release/replacement preserves the old row and forbids arbitrary release by a different installation. Do not infer release from a failed network request or delete history on expiry. Active offline work requires explicit return-to-live reconciliation before an eligible handover; follow the reviewed design's dependency checks.
- The claim restricts offline writers only. Do not freeze online booking, appointments, billing, diagnosis, cancellation or queue operations, and do not change lane/priority rules. Conflicting concurrent live state is handled by later staging/reconciliation plans.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | Plan 1 | Existing schema; new additive migration/device/grant/recovery/claim models | AC01 | New `server/tests/integration/offline-authority-migration.test.js`: distinct identities, exact provenance, FK restrictions |
| T2.2 | T2.1 | New `server/src/services/offlineQueueClaimService.js` and partial unique index | AC02 | New `server/tests/integration/offline-queue-claim-flow.test.js`: two concurrent devices, retry, expiry/release history, no live-operation freeze |
| T2.3 | T2.1, T2.2 | New migration rollback/preservation fixtures and documentation | AC03 | Migration suite: before/after invariants; rollback empty tables succeeds, dependent/unresolved/recoverable data refuses |

## Tests

- Real PostgreSQL parallel acquisition, same-device retries and expiry replacement; assert one unreleased claim, retained prior provenance, unchanged official numbers/serving pointer.
- Reject device-owner/grant-owner mismatch, foreign doctor/session and invalid expiry even when caller supplies a valid-looking ID.
- Rehearse expand/rollback/reapply against local disposable fixtures; retain all pre-existing payment/clinical/MFA/price data.

## Out of scope

- O1: native packaging, LAN sharing, cross-device networking and closed-app sync guarantees.
- O2: Patient or Administrator operational offline work.
- O3: secretary first-time patient creation or queueing unsynced staff registrations.
- O4: offline gateways/non-cash/refunds/full discounts, linking/invitations, MFA changes, documents, SMS, reports, backups, schedules or price editing.
- O5: full directories/history, generic API caching or Clerk credentials as offline identity.
- O6: automatic merges, amount corrections/refunds or permission/MFA weakening.
- O7: globally live ordering, instant disconnected revocation or a broad online freeze.
- O8: hardware attestation, tamper-proof clock, compromised-app protection or device/storage-loss recovery guarantees.
- O9: doctor discovery of visits first created on another disconnected device.
- Grant issuance/recovery belongs to Plan 4; staging/receipt persistence to Plan 3; queue UI, history import and reconciliation to their later owning plans. No capture is enabled here.

## Acceptance

- Spec: AC01, AC02, AC03.

- Spec primary ownership: AC01-AC03 exactly as assigned in the task table; other decisions D1-D22 remain feature-wide constraints.
- Technical: additive Prisma migration, explicit guarded rollback, no destructive account cascade, reviewed transaction race proof; each new handwritten file stays below 500 lines.

## Verification

- Existing commands: `npm run db:validate`, `npm run db:generate`, `npm run lint`, `npm run build`, `git diff --check`.
- Add scripts in existing `server/package.json`: `test:offline-authority-migration` and `test:offline-queue-claim`, using its existing `tsx tests/run-integration-test.js tests/integration/<suite>.test.js` pattern. New commands: `npm --prefix server run test:offline-authority-migration`; `npm --prefix server run test:offline-queue-claim`.
- Run `npm run db:migrate` only after implementation authorization and verification of a disposable local target. Record database host/name without credentials and exact preservation assertions. Never use the default runner as proof of isolation.
- Manual: inspect claim history and rollback refusal evidence; confirm no role, official queue status/number or existing online permission changed.

## Expert skills to apply

- `migration`: inventory existing readers/writers and dependency ownership, prove expansion/rollback compatibility, retain mixed-version recovery.
- `lean-build`: keep authority persistence separate from a generic offline identity/session framework.

## Risks and stop points

- Missing reviewed design, unresolved pricing/schema ownership or non-local database target: stop the affected implementation part.
- Expired offline authority cannot prove a disconnected device stopped acting. Keep O8 explicit; server reconnection still validates current authority and conflicts.
- A rollback that removes the only recovery envelope or delayed-replay provenance is prohibited even when no canonical payment has posted. Preserve data and disable new capture instead.
