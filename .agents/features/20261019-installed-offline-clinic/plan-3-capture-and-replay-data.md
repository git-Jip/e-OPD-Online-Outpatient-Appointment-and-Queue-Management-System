---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 3: Durable capture and replay data

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D14, D18, D19, D20, D21, D22
- Spec revision: 1
- Depends on: plan 2; plan 1 reviewed `design.md` and pricing/schema ownership gate
- Status: planned
- Estimate: about 550-700 implementation diff lines in two required reviewed parts: 3A receipt/state persistence and tests, about 250-300; 3B domain staging migration and preservation tests, about 300-400. Split either part again before exceeding 400.

## Goal

Represent received offline evidence independently of official patient, consultation and payment records, with stable identity, bounded versioned payloads and no automatic loss of unresolved clinical or cash work.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:570`: appointments store the official diagnosis and clinical status; an accepted local observation is not an appointment transition.
- `server/prisma/schema.prisma:641`: appointment-to-queue identity is unique; `:660` also makes session/number unique.
- `server/prisma/schema.prisma:840`: payment-to-appointment identity is unique; `:861` records bill revision followed by gateway-operation provenance.
- `server/prisma/schema.prisma:954`: rate identities are doctor-owned, so staged bill snapshots must retain doctor scope.
- `server/tests/run-integration-test.js:13`: the harness sets test mode but does not establish database isolation.
- `.agents/state/tasks.md:9`: the reviewed pricing feature shares the schema and is not yet recorded as shipped; establish a stable reviewed baseline and exclusive schema ownership before edits.

## Phases

### Phase 1: Receipt identity and state

- T3.1 Extend `server/prisma/schema.prisma` after plan 2 with NEW `OfflineActionReceipt` and narrowly scoped offline-only status values. The reviewed design fixes names; the semantics must distinguish RECEIVED, WAITING_DEPENDENCY, NEEDS_REVIEW, APPLIED and terminal attributable RESOLVED. Keep transport receipt separate from canonical application and do not alter existing appointment/payment enums.
- Store UUID action identity unique within the registered device, owning user/device/grant, action kind/format, canonical payload hash, device-asserted capture time, server received/applied times, structured wait/review reason and canonical result IDs. Device ownership prevents another actor reusing the namespace. A retry returns that receipt; changed content under the same identity is rejected. Store sensitive captured content only through the staging representation; never put it in logs or audit JSON.
- Add NEW `server/src/services/offlineActionReceiptService.js` with transaction-aware receipt operations, without HTTP routing or a generic job framework. An APPLIED transition accepts the caller's existing transaction so later domain plans can commit effect, acknowledgement and audit together.

### Phase 2: Domain evidence and delayed delivery

- T3.2 Add NEW `OfflineConsultationHistory`, `OfflineDiagnosisDraft` and `OfflineCashCapture` models and additive migration under `server/prisma/migrations/<generated-timestamp>_offline_capture_staging/`. The migration directory is proposed, not existing. A bill.draft snapshot can be associated with its action receipt/history rather than introducing a generic jobs table; the reviewed design fixes its normalized placement.
- History records carry the secretary device/local consultation identity, optional existing appointment/queue IDs, existing prepared patient ID for new visits, doctor/day/claim/fencing provenance, baseline versions, ordered device-asserted event sequence and provisional label. Diagnosis captures carry exact prepared appointment identity, doctor/author, base diagnosis version/hash and original text. A later post-sync note references the server history candidate ID, never a guessed cross-device local UUID.
- Cash evidence carries the exact visit/bill snapshot identity, prepared doctor-rate revision, decimal/centavo-safe amounts, original line items/discount, CASH method, collected time, mandatory paper-receipt reference and later canonical payment link. Preserve receipt/capture time separately from server verification/application time.
- Retain every unresolved row and the replay identity required while delayed replay is accepted, including delivery older than seven days. Do not infer authority from the current age: later plans check capture time against the original grant. Keep durable idempotency tombstones after permitted payload cleanup; never prune identity sooner than the replay compatibility window. No finite automatic deletion policy for pending diagnoses/cash.

### Phase 3: Migration and rollback preservation

- Extend the feature's NEW `ROLLBACK.md` with a local-only upgrade/preservation rehearsal and guards preventing schema contraction while pending or dependent data exists. Disabling new capture must leave status, recovery and safe draining available. No migration runs in this planning task.
- Add indexes for device/action lookup, actor/status queries and exact history/appointment joins. Apply narrow uniqueness to domain identities without preventing preserved competing captures; competing evidence becomes review rather than last-writer replacement.
- Add NEW `server/tests/unit/offline-receipt-state.test.js` and `server/tests/integration/offline-capture-data-flow.test.js`. Prove forward migration preserves online fixtures, retry/mismatch behavior, all staged states, delayed cash beyond seven days and rollback refusal. Use a separately verified disposable local database; the existing runner is not a safety check.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | plan 2 + reviewed design | Existing Prisma schema; NEW receipt service and receipt-state test | AC04, AC05 | State distinction, same identity/same outcome, changed payload rejection and two-request race |
| T3.2 | T3.1 | NEW domain models/migration, data-flow test; feature rollback notes | AC06 | Unresolved retention, >7-day delayed cash, identity tombstones, upgrade and destructive rollback refusal |

## Tests

- Duplicate submissions in two transactions converge on one receipt; canonical payload serialization has stable hashing while different meaningful content fails.
- Durable RECEIVED/WAITING/NEEDS_REVIEW are distinguishable from APPLIED; no test equates receipt creation with consultation/payment completion.
- Existing patients, diagnoses, bills, line items and price links remain unchanged after upgrade; unresolved foreign-key dependencies block destructive rollback.
- Old-format identity stays readable during the supported mixed-version window; unsupported new capture is refused rather than coercing an old payload.

## Out of scope

- O1: Native packaging, LAN/cross-device networking and closed-app sync guarantees.
- O2: Patient/Administrator operational offline workflows.
- O3: Secretary first-time records or queueing unsynced registrations.
- O4: Offline gateways/non-cash/refunds/full-discount settlement, linking/invitations, MFA changes, documents, SMS, reports/backups, schedule/price changes.
- O5: Directory/history dumps, generic API caches, persisted Clerk credentials as identity.
- O6: Automatic merges/refunds, silent amount correction or weakened authority.
- O7: Globally current queue order, instant disconnected revocation or a broad online freeze.
- O8: Hardware attestation, tamper-proof device time, compromised-unlocked-device security or recovery from storage destruction.
- O9: Doctor discovery of another disconnected device's new visits.
- HTTP ingestion belongs to plan 8; registration, diagnosis, clinical finalization and payment application belong to plans 10, 12, 13 and 15. These tables alone enable no operational capture.

## Acceptance

- Spec: AC04, AC05, AC06.
- Technical: additive migrations and offline-only states; normal online readers remain unchanged; unresolved data and delayed replay identity survive disable/rollback.

## Verification

- Existing commands, repository root: `npm run db:validate`, `npm run db:generate`, `npm run lint`, `git diff --check`.
- NEW focused tests to add: from `server/`, `npm exec -- tsx tests/unit/offline-receipt-state.test.js` and `npm exec -- tsx tests/run-integration-test.js tests/integration/offline-capture-data-flow.test.js`; first verify dedicated disposable local host/database without exposing its URL.
- Manual: inspect migration and row counts, rehearse disable/upgrade/guarded rollback with synthetic unresolved cash and diagnosis captures. Do not run production migrations or report planned checks as passed.

## Expert skills to apply

- `migration`: expand-only schema, compatible readers and preservation/rollback proof.
- `lean-build`: use the five approved action kinds and narrow domain staging, without generalized jobs infrastructure.

## Risks and stop points

- Missing reviewed design or overlapping pricing/schema ownership: stop shared-file edits and resolve sequencing first; no commit/push is implied.
- A foreign/non-disposable database target: do not run migrations or integration tests there.
- A retention or uniqueness shortcut would erase competing money/clinical evidence: preserve both and use review; do not silently upsert it away.
