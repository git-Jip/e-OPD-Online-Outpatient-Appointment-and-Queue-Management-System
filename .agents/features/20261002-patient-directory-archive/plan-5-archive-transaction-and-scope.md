---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 5: Archive transaction, audit, and secretary scope

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`, updated for the revision-5 concurrency and audit protocol.
- Spec revision: 5
- Implements decisions: D2, D5, D9, D12, D13
- Depends on: plans 1-4 implemented; review 4 round 2 returned `changes-requested`. This is the first revision-5 plan.
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 330 lines of application and test diff. If audit-failure tests push the part past 400, split those tests into a separate reviewed phase before continuing.

## Goal

Patient archive and manual restore take the same patient coordination lock as later activity, and their audit writes commit with the state change. Administrator USER archive and restore gain the same audit guarantee. A secretary can archive or restore only a patient shown in the assigned doctor's completed-consultation patient directory. OPD staff remain hospital-wide.

## Evidence (checked in the repository)

- `server/src/services/patientArchiveService.js:95-194`: archive reads the active-visit and posted-UNPAID guards, upserts Archive inside a serializable transaction, then audits after commit. Lines 96-104 falsely claim isolation alone closes the race.
- `server/src/services/patientArchiveService.js:200-230`: manual restore updates Archive before an independent audit write; automatic restore already accepts a transaction client.
- `server/src/common/utils/transaction.js:33-39`: `lockUserForUpdate` locks the existing User row; no migration is needed.
- `server/src/services/auditService.js:12-34`: `writeAuditTrail` accepts a transaction client through `database`.
- `server/src/services/adminService.js:955-1035,1066-1123`: USER archive and restore write their audits after the respective account/Archive transaction.
- `client/src/pages/doctor-secretary/SecretaryPatientsPage.jsx:8-13` and `server/src/services/doctorModuleService.js:1823-1869`: the actual secretary Patients page requests `records=COMPLETED`, restricted to appointments under the assigned doctor.
- `server/src/controllers/doctorModuleController.js:169-179`: the secretary routes call the shared archive service without an assigned-doctor scope; `server/src/controllers/staffController.js:69-79` uses the same service for hospital-wide OPD staff.
- `server/prisma/schema.prisma:255-271,342-365,892-926`: Patient has a User id; Archive has a unique entity key; audit IP is limited to 45 characters. No new table or field is needed.
- `.agents/features/20261002-patient-directory-archive/review-4-review-fixes.md:524` onward: round 2 findings F1-F3 and revision-4 addendum establish the failed race and audit paths. Revision 5 adds secretary scope and USER audit atomicity.

## Replacement design contract

The earlier `design.md` Failure path was superseded. Its table saying serializable check-in is “closed” and its accepted audit-after-commit paragraph were false under spec r5. The revised design records this protocol:

1. For a patient, resolve `Patient.userId`, then acquire that User row `FOR UPDATE` before archive/restore guards or any activity/posting write. All callers use the same row and lock order. Re-read mutable state after the lock.
2. Archive runs at READ COMMITTED so guard reads after a waited lock see the winning transaction. It performs a value-preserving SQL UPDATE on that User row while holding the lock. This creates a PostgreSQL row version without changing account field values. A concurrent SERIALIZABLE booking/check-in transaction with an older snapshot then receives P2034 on its User lock and retries from a fresh snapshot. The read-then-write archive itself does not rely on serializable isolation.
3. Automatic restore, manual restore, archive, and required audit inserts use the caller's transaction. A failure rolls back all of them. A transaction that does no restore writes no `PATIENT_RESTORED` audit.
4. Plan 6 and 7 must take this lock before their relevant writes. For READ COMMITTED activity/bill transactions, the post-lock Archive read sees an archive that won first. If activity/bill wins first, archive waits, then the guard sees it and returns D9's conflict. Real database tests of both orders are required in plan 8.

The marker is a physical row-version change with identical User column values. AC1/D2 require a before/after assertion of all user-account fields, including `updatedAt`, to prove no observable account mutation.

## Phases

### Phase 1: Patient archive and restore transaction

- Extend the patient archive service with one reusable lock-and-restore operation for a caller-supplied transaction. It resolves the patient/User id, takes the User lock, then checks Archive and, if active, marks it restored and writes `PATIENT_RESTORED` in that transaction. Automatic callers use `missingIsError: false`. Do not take a second independent transaction inside a caller's transaction.
- Change `archivePatient` to lock and mark the User row first, then re-read the patient, active visit, posted `UNPAID` bill and Archive state at READ COMMITTED. Keep `REJECTED` outside the bill guard. Upsert Archive and write `PATIENT_ARCHIVED` before commit. Remove the false serializable-isolation comment.
- Make manual `restorePatient` own a transaction when no transaction client is supplied. Lock, re-read, update and audit inside it. Preserve the already transactional automatic path and its `automatic` audit flag.

### Phase 2: Scope the secretary routes

- Pass a server-chosen `assignedDoctorScope` option from the doctor secretary archive/restore controller only. Inside the locked service transaction, resolve the actor's assigned doctor and require a `COMPLETED` appointment linking that doctor and patient. Reject an out-of-scope id as not found before any state or success audit write.
- Leave OPD staff and administrator patient restore hospital-wide. Do not infer scope from request body or a client flag.

### Phase 3: Administrator USER audit atomicity

- Move `USER_ARCHIVED` into `archiveUser`'s existing account/Archive transaction, passing its client to `writeAuditTrail`. Move `USER_RESTORED` into `restoreArchive`'s USER transaction. Keep prior audit payloads and self/last-admin checks.
- The PATIENT branch of `restoreArchive` continues to delegate to the patient service, which now owns its atomic audit.

### Phase 4: Focused tests

- Add a compact new suite using the existing archive fixture support module rather than growing the 442-line archive-flow suite. For each of patient archive, patient manual restore, USER archive and USER restore, make only the audit insert fail (for example a >45-character `ipAddress` on a direct service call with a valid actor), and assert Archive/account state and audit count roll back.
- Assert secretary archive and restore succeed for a completed appointment under the assigned doctor, reject a patient only linked to another doctor or lacking a completed visit, and leave no success audit. Assert OPD staff can act on that same patient.
- Assert a posted `REJECTED` bill without another blocker still permits archive. Assert a successful patient archive preserves account, patient, appointment, queue and payment values.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T5.1 | none | patient archive lock/guard and atomic audit | AC12, AC17, AC19 | successful audit payload, failed-audit rollback, REJECTED allowance |
| T5.2 | T5.1 | manual and transaction-owned restore | AC12, AC17 | failed-audit rollback; one automatic audit only when restored |
| T5.3 | T5.1 | secretary controller and service scope | AC20 | in-scope success; cross-doctor and not-completed refusal; OPD staff success |
| T5.4 | none | admin USER archive/restore audit | AC17, AC21 | failed-audit rollback for each path; success payload unchanged |
| T5.5 | T5.1 | account preservation | AC1 revalidation for r5 | compare all account/patient values before and after archive |

Prior plans remain historical evidence for unchanged AC2-AC9, AC11, AC13-AC14. Their r2/r3 claims about AC12 and race handling are superseded by this plan and plans 6-8. The broadened AC10 belongs to plan 6. AC15 belongs to plan 7, AC16 to plan 8, and AC18 to plan 9; no new criterion is claimed twice.

## Tests

- Add a new integration suite for transaction rollback, secretary scope and `REJECTED` behavior; register it in `server/package.json` and the root test chain only if the runner requires an explicit script.
- Re-run `test:directory-archive`, `test:directory-restore`, `test:directory-access`, `test:admin-utils` and `test:admin` after the focused suite.

## Out of scope

- User-account deletion or sign-in blocking from PATIENT archiving; clinical/queue/payment deletion; per-doctor archive state; bulk or inactivity-based archival; patient-facing archive messages; record-modal content changes; unrelated row-label cleanup. These remain exactly as in spec r5.
- Activity and bill transition hooks are plans 6-7. Administrator pagination is plan 9. No schema or dependency change.

## Acceptance

- Spec: AC12, AC17, AC19-AC21; AC1 preservation revalidated.
- Technical: no account field value changes from the serialization marker; all four archive/restore audit failures roll back; no file newly exceeds 500 lines; no schema/migration change.
- `design.md` reflects spec r5 before implementation begins.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`, focused archive/admin suites, then `npm run test` and `npm run test:e2e`. Record actual output; do not call the full chain passed if it stops at the known time-sensitive staff fixture or remote Clerk failure.
- Manual: later signed-in role and real Clerk MFA checks remain in `manual-verification.md`; this plan cannot prove AC11 under `NODE_ENV=test`.

## Expert skills to apply

- None from this repository: `.agents/skills/INDEX.md` and the folder scan contain only `sdd-*` workflow skills, which `skill-discovery.md` excludes as expert skills.

## Risks and stop points

- Before editing a dirty target file, preserve its existing changes and confirm they are in scope; report unexpected ownership conflicts.
- If the User marker changes any column value or does not cause an older SERIALIZABLE snapshot to retry in the plan-8 interleaving test, stop and revise the protocol before claiming AC16.
- If the secretary scope query cannot match the exact `records=COMPLETED` directory scope, stop and report the mismatch rather than broadening access.
