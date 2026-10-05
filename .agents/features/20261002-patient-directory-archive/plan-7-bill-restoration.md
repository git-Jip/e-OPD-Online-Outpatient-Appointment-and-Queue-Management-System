---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 7: Restore archived patients when a bill becomes payable

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Spec revision: 5
- Implements decisions: D9, D10, D12, D13
- Depends on: plans 5-6 implemented and reviewed
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 330 lines of service and test diff; split medical-request writers if larger

## Goal

Every transition that makes a patient's bill posted `UNPAID` coordinates with archiving and automatically restores an already archived patient, with its audit in the same transaction.

## Evidence (checked in the repository)

- `server/src/services/staffOperationsService.js:429-494,611-676`: two bill upsert paths can set `isPosted: true`; a payment review also changes status near line 747.
- `server/src/services/paymentService.js:746-750,1023-1027,1139-1144`: QR/checkout/cash paths can set `UNPAID`.
- `server/src/services/medicalRequestService.js:663-780` and `server/src/services/consultationBillingService.js:44-58`: additional bill creates/updates require inspection of their posted state before instrumenting; a draft UNPAID record alone is not D10's trigger.
- `server/src/services/patientArchiveService.js:95-194`: archive blocks only posted `UNPAID` bills and deliberately allows `REJECTED` alone.

## Phases

### Phase 1: Inventory and shared lock

- Enumerate every current create/update/upsert that can produce `isPosted === true && status === "UNPAID"` for an appointment or medical request. Resolve that record's patient and take plan 5's User row lock before the state write. Re-read archive and payment state after locking.
- Use the transaction-owned automatic restore helper before or alongside the posting write in the same transaction; failed restore audit rolls both back. Preserve existing bill eligibility, QR cancellation, gateway handling, notification, and assignment rules.

### Phase 2: Tests

- Cover secretary posting a bill for an archived patient, a posted `REJECTED` bill becoming `UNPAID`, and each other inventoried reachable posted-unpaid path. Assert active directory visibility and exactly one automatic restore audit. Inject audit failure and assert the posting fails without an archived/payable contradiction.
- Assert a draft `UNPAID` bill or still-`REJECTED` posted bill does not trigger restoration by itself.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T7.1 | plan 5 | posted-unpaid writer inventory and lock | AC15 | path inventory and state-transition tests |
| T7.2 | T7.1 | automatic restore/audit in writers | AC15 | posted and REJECTED-to-UNPAID tests |
| T7.3 | T7.2 | failure rollback | AC15 | forced audit failure, no hidden payable bill |

## Tests

- Focused archive/payment integration cases against the local database and existing secretary payment/QR suites. Plan 8 owns interleaving AC16.

## Out of scope

- The spec's account deletion, clinical-data deletion, per-doctor archive state, bulk/inactivity archival, patient-facing messages, and unrelated UI cleanup. Checkout expiry and payment-history changes belong to the separate payment feature, after this plan is reviewed.

## Acceptance

- Spec: AC15; AC16 is proved in plan 8.
- Technical: no posted-unpaid writer skips the shared lock; `REJECTED` remains archive-eligible until it becomes posted `UNPAID`.

## Verification

- Run lint, build, db validation, focused archive/payment suites, and regression tests for touched bill paths. Record results.

## Expert skills to apply

- None beyond the SDD workflow in this repository.

## Risks and stop points

- If an external gateway call must precede a posted-unpaid transition, keep it outside the database transaction and fail closed on uncertain outcomes; do not hold a row lock across gateway I/O.
