---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 6: Restore archived patients when visits start

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Spec revision: 5
- Implements decisions: D9, D10, D12, D13
- Depends on: plan 5, whose shared lock and transaction-owned restore must be reviewed first
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 350 lines of code and tests. Split queue/bulk callers into a second reviewable part if the diff exceeds 400 lines.

## Goal

Booking, walk-in registration, check-in, and queue assignment coordinate with patient archiving. New active work restores an archived patient in the same transaction, with one automatic restore audit.

## Evidence (checked in the repository)

- `server/src/services/appointmentService.js:252-358`: booking creates an appointment and calls `restorePatient` after the create inside its transaction; it does not yet take the shared patient lock before either write.
- `server/src/services/walkInService.js:220-272`: walk-in registration creates `CHECKED_IN` and then calls `restorePatient`, also without a pre-write lock.
- `server/src/services/appointmentCheckInService.js:65-99`: shared check-in helper updates an existing appointment to `CHECKED_IN`.
- `server/src/services/doctorModuleService.js:1108-1150,1223-1403` and `server/src/services/staffService.js:418-532,633-680`: doctor, secretary, and staff paths can check in or assign existing appointments, including bulk paths.
- `server/src/services/queueService.js:98-101`: queue assignment changes appointment state to `IN_QUEUE`.
- `server/src/common/utils/transaction.js:7-39`: serializable retry helper and User row lock exist.

## Phases

### Phase 1: Booking and walk-in

- In `appointmentService.js` and `walkInService.js`, resolve the patient's User id, take the plan-5 lock before appointment creation, and re-read archive state after locking. Keep the restore and audit in the same transaction as the new appointment and queue work. Retain booking-path status and queue behavior.
- In serializable booking paths, a stale snapshot invalidated by the archive marker must retry from a fresh snapshot. Do not swallow P2034 or return an appointment whose restore failed.

### Phase 2: Existing visits

- Put lock-before-write and automatic restore in the shared check-in/queue transition path where possible. Cover doctor, secretary, OPD staff, and bulk queue operations that can move a CONFIRMED visit to `CHECKED_IN`, `IN_QUEUE`, or `IN_CONSULTATION`.
- For multi-patient operations, lock patient User rows in stable id order before any status write. Do not trigger restore for terminal-only transitions.
- Keep each caller's existing authorization, appointment status rules, queue numbering, and audit behavior.

### Phase 3: Evidence

- Add focused integration cases: archived patient books, is registered as walk-in, checks in, and joins queue; each ends active in the directory with exactly one automatic restore audit. Make an audit insert fail and assert the triggering transition rolls back.
- Cover a booking/check-in transaction with a stale serializable snapshot after the archive marker, expecting retry and restoration. Plan 8 owns the full two-way interleaving matrix and AC16.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T6.1 | plan 5 | appointment and walk-in creation | AC10 | booking/walk-in restore and failed-audit rollback |
| T6.2 | T6.1 | check-in and queue transitions | AC10 | role and bulk transition tests |
| T6.3 | T6.1 | serializable retry | AC10 | stale-snapshot integration test |

## Tests

- Extend archive integration coverage and the existing patient, walk-in, staff, and doctor flow suites only where a transition is observable; avoid tests that simply mirror a helper.

## Out of scope

- The spec's account deletion, clinical-data deletion, per-doctor archive state, bulk/inactivity archival, patient-facing archive messages, and unrelated row or modal changes.
- Posted bill restoration is plan 7; full archive race proof is plan 8; administrator pagination is plan 9. Appointment slot grid changes belong to the separate appointment spec.

## Acceptance

- Spec: AC10. AC16 is tested in plan 8.
- Technical: every relevant active transition locks before writing and uses the caller transaction for automatic restore/audit; no schema change.

## Verification

- Run lint, build, db validation, archive/restore and affected visit integration suites; record results. Review the real diff for other active status transitions.
- Manual protected-role directory checks remain in `manual-verification.md`.

## Expert skills to apply

- None from this repository beyond the SDD workflow; the skill index has no applicable expert skill.

## Risks and stop points

- If a transition cannot use the same lock without changing its authorization or queue invariant, stop and revise the plan before treating AC10 as met.
- No existing appointment is re-timed or deleted; a lock conflict retries only where the caller already has a safe retry boundary.
