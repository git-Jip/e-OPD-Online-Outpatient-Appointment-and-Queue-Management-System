---
artifact: spec
schema: 1
feature: 20261002-patient-directory-archive
revision: 5
status: spec-approved
risk: high-risk
---

# Archive a patient from the patient directory

- Feature id: 20261002-patient-directory-archive
- Revision: 5
- Status: spec-approved
- Risk lane: high-risk (authorization policy and patient-record visibility)
- Approved by: user, 2026-10-03 (revision 5 scope confirmed)
- Related decisions: none new. Follows
  `.agents/decisions/0001-payment-release-reverification-exceptions.md` by not
  adding itself to that list of exceptions.

## Problem

The patient directory grows without bound and has no way to put a record out of
sight. Every patient who has ever been seen stays in the list forever, so the
people who work the list every day scroll past records they are done with. There
is no archive action anywhere outside the administrator workspace, and the
administrator one archives *user accounts*, which is a different and much
heavier thing than tidying a directory.

Facts found in the code:

- One page serves three roles. `client/src/pages/common/PatientDirectoryPage.jsx`
  is rendered by `DoctorPatientsPage.jsx`, `SecretaryPatientsPage.jsx` and
  `StaffPatientsPage.jsx` with different `mode` and `loadPatients` props.
- The lists have different scopes. Doctor and secretary both call
  `GET /doctor/patients` → `listDoctorPatients()`
  (`server/src/services/doctorModuleService.js:1819`), which filters to patients
  with a `COMPLETED` appointment under that doctor. OPD staff call
  `GET /staff/patients` → `searchPatients()`
  (`server/src/services/staffService.js:238`), which returns every user with the
  `PATIENT` role and no scope at all.
- Each directory row is already a single `<button>` that opens the record modal
  (`PatientNameItem`, `client/src/pages/common/PatientDirectoryPage.jsx:293`). A
  second action cannot be nested inside it; a `<button>` inside a `<button>` is
  invalid HTML.
- An archive store already exists and fits. `model Archive`
  (`server/prisma/schema.prisma:911`) holds `entityType` and `entityId` as plain
  `VarChar` strings with `@@unique([entityType, entityId])`, plus `snapshot`,
  `reason`, `archivedById`, `archivedAt`, `restoredById`, `restoredAt`.
  `AuditTrail.action` (`server/prisma/schema.prisma:892`) is also a free
  `VarChar(100)`. **No schema change and no migration are required.**
- The existing archive flow is account-shaped and admin-only. `archiveUser()`
  (`server/src/services/adminService.js:942`) sets `User.status = "ARCHIVED"`,
  clears sessions and blocks sign-in. Its routes are gated by
  `MANAGE_ARCHIVES` (`server/src/routes/adminRoutes.js:58`), a permission
  described in `server/src/services/roleService.js:50` as "Archive and restore
  user accounts."
- The administrator Archives page is user-only on both sides. `listArchives()`
  (`server/src/services/adminService.js:1037-1039`) filters to
  `entityType: "USER"`, and `restoreArchive()`
  (`server/src/services/adminService.js:1050`) rejects anything that is not a
  `USER` archive. `GET /admin/archives` is the page's only source of archive
  ids, so a patient archive is invisible there and cannot be restored from it.
  **Corrected in revision 2.** Revision 1 of this spec stated that
  `listArchives()` had no `entityType` filter; that was wrong, and D11 was
  built on it.
- Permissions are seeded rows, not schema. `permissionDefinitions` and
  `defaultRolePermissions` (`server/src/services/roleService.js:11` and `:80`)
  are upserted by `ensureSystemRoles()`. `DOCTOR_SECRETARY` holds
  `DOCTOR_MODULE_ACCESS`; `OPD_STAFF` holds `OPD_OPERATIONS_ACCESS` and
  `PATIENT_RECORD_CLAIM_REVIEW`.
- There is precedent for a narrow, separately revocable permission.
  `PATIENT_RECORD_CLAIM_REVIEW` (`server/src/services/roleService.js:64`) was
  split out of `OPD_OPERATIONS_ACCESS` so an administrator can withdraw it
  without shutting down OPD operations.
- There is precedent for narrowing a role inside a shared router.
  `doctorModuleRouter.patch("/appointments/:id/diagnosis", authorizeRoles("DOCTOR"), …)`
  (`server/src/routes/doctorModuleRoutes.js:68`).
- A patient gains new activity through exactly two paths, both of which create
  an `Appointment`: `bookPatientAppointment()`
  (`server/src/services/appointmentService.js:130`) for self-booking, and
  `registerWalkInVisit()` (`server/src/services/walkInService.js:197`) for
  counter and secretary walk-ins.
- Mid-visit and unpaid states are expressible. `AppointmentStatus` includes
  `CHECKED_IN`, `IN_QUEUE` and `IN_CONSULTATION`; `PaymentStatus` includes
  `UNPAID`, and `PaymentRecord` carries `isPosted`
  (`server/prisma/schema.prisma`).
- Structured API conflicts are an established pattern the client switches on,
  for example `PATIENT_RECORD_MATCH_FOUND` and `WALK_IN_DUPLICATE_CANDIDATES`
  (`.agents/rules/project.md`, Conventions).
- `server/src/services/patientArchiveService.js:95-192` checks the active
  visit and posted unpaid bill before writing the archive, then writes its
  audit row after the archive transaction commits. Manual restore at
  `:200-228` also updates before the audit write.
- `server/src/services/staffService.js:418-458` can check in a previously
  confirmed appointment without checking whether its patient was archived.
  A patient can therefore become hidden mid-visit even without concurrent
  requests. The secretary check-in and bulk queue paths have the same
  transition responsibility in `server/src/services/doctorModuleService.js`.
- `server/src/services/adminService.js:1037-1048` returns only the newest
  200 user and patient archives together. The administrator page has no
  control for reaching older rows.
- `server/src/services/adminService.js:988-1029,1096-1120` also commits
  administrator USER archive and restore changes before writing their
  required audits.
- The secretary archive and restore routes require
  `ARCHIVE_PATIENT_DIRECTORY` but do not check that the patient belongs to
  the secretary's assigned doctor. The secretary directory read is scoped
  to that doctor's completed patients.

## Reproduction and root-cause evidence for revision 4

- Archive a patient who has a `CONFIRMED` appointment today, then check them
  in. The archive guard excludes `CONFIRMED`, and the check-in path does not
  restore the archive, so a patient can remain hidden during an active visit.
- Race an archive guard read with a check-in or posted bill. The counterpart
  does not coordinate on the patient before changing visit or bill state.
  Serializable isolation on archive alone cannot enforce the invariant.
- Make the archive or manual restore audit insert fail after its data change.
  Today the data transaction has already committed, so the required audit row
  is absent.
- Create more than 200 archives and open the administrator Archives page.
  Rows beyond the first 200 have no navigation path.
- As a doctor secretary, call the archive endpoint with another doctor's
  patient ID. Today the permission check alone can permit the global change
  even though that patient is outside the secretary's directory.
- Make a USER archive or restore audit insert fail. Today the account and
  archive rows can remain changed without the required audit.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | How far does archiving reach? | Global. An archived patient is hidden from the doctor, secretary and OPD staff directories alike. | One archived state per patient is what `Archive.@@unique([entityType, entityId])` already models; a per-doctor state would need a composite key the table does not support. |
| D2 | Is anything else changed by archiving? | No. The patient record, user account, sign-in, appointments, queue entries and bills are untouched. Archiving is a directory-visibility state only. | Keeps the blast radius at "a row is hidden" and makes the action trivially reversible. |
| D3 | Can an archived patient still be found? | Yes. Every directory gains an **Archived** filter listing archived patients with the reason, who archived them and when. | Nothing is lost, so a mistake costs one click rather than a support ticket. |
| D4 | Where does restoring happen? | On the Patients page itself, from the Archived filter, for the same roles that may archive. | Closes the loop where the mistake is made; an everyday tidy-up should not need an administrator. |
| D5 | Who may archive and restore? | A new `ARCHIVE_PATIENT_DIRECTORY` permission, granted by default to `DOCTOR_SECRETARY` and `OPD_STAFF`. A secretary may change only patients in the assigned doctor's patient-directory scope (currently patients with a completed appointment under that doctor); OPD staff may act hospital-wide. | The permission remains revocable, while the secretary's mutation scope matches the directory they can work with. |
| D6 | What can a doctor do? | View only. A doctor sees the Archived filter and can open an archived patient's record, but gets no Archive or Restore control. | A clinician must not lose sight of a patient's visit history because the front desk tidied a list. |
| D7 | Is re-verification required? | Yes, on both archive and restore, using the existing `requireReverification` middleware. | Follows the standing convention for personnel actions with side effects, so this feature adds no new exception to ADR 0001. One prompt covers a run of archiving inside the ten-minute window. |
| D8 | Is a reason required? | Yes. A non-empty reason, at most 500 characters, is mandatory and is stored on the `Archive` row, shown in the Archived list, and written to the audit trail. | The next person sees why a patient disappeared instead of guessing. |
| D9 | What blocks archiving? | A patient with an appointment today in `CHECKED_IN`, `IN_QUEUE` or `IN_CONSULTATION`, or with any posted `UNPAID` payment record, cannot be archived. The API returns a structured conflict naming which condition applied. A posted `REJECTED` bill alone does not block archiving. | Active visits and posted unpaid bills need staff attention. The user explicitly chose to allow archiving when a bill is `REJECTED`, despite its payable state. |
| D10 | What happens when an archived patient has new active work? | Creating an appointment, checking in or moving an existing visit into an active queue state, or making a bill posted `UNPAID` automatically restores the patient in the same transaction, with an audit entry marking the restore automatic. | A returning patient or a newly payable bill must become visible to staff without a separate manual step. |
| D11 | What happens to the administrator Archives page? | **Revised in r2 and r4.** List both user and patient archives, restore either, label the entity type accurately, and provide pages so every archive remains reachable beyond 200 rows. | Administrator oversight must reach older records as routine patient archiving grows. |
| D12 | What is audited? | `PATIENT_ARCHIVED` and `PATIENT_RESTORED` entries carry the reason and whether the restore was automatic. Administrator `USER_ARCHIVED` and `USER_RESTORED` entries keep their current details. For either entity type, the archive or restore and its required audit row succeed or roll back together. | An unaudited patient-directory or user-account archive state change is not an acceptable success. |
| D13 | What if archiving and new activity happen together? | Coordinate changes for the same patient. If an active visit or posted unpaid bill wins, archiving returns the D9 conflict; if archiving wins, the later activity performs D10's automatic restore. | Neither order may leave a patient archived while an active visit or posted unpaid bill exists. |

## Out of scope

- **Archiving the patient's user account or blocking sign-in**: rejected in D2.
  That capability already exists for administrators as `archiveUser()` and is a
  different decision.
- **Soft-deleting the patient across queue, appointments and payments**:
  rejected in D2. Too large a blast radius for a list that only needs tidying.
- **Per-doctor archiving**: rejected in D1. The `Archive` table models one state
  per entity.
- **Hospital-wide secretary archive access**: rejected in revision 5. OPD staff
  retain hospital-wide access; a secretary is limited to patients linked to
  the assigned doctor.
- **Bulk archive and auto-archive by inactivity**: postponed. Neither was asked
  for, and both are easier to judge once the single-patient action is in use.
- **A patient-facing signal that they were archived**: out of scope. Archiving
  changes nothing the patient can observe.
- **Changing what the record modal shows**: out of scope.
- **Removing the redundant "View record" label**: already done in this session,
  replaced by a chevron, and not part of this feature. The archive action does
  require `PatientNameItem`
  (`client/src/pages/common/PatientDirectoryPage.jsx:293`) to be restructured so
  an action control is not nested inside the row button.

## Acceptance criteria

- AC1: WHEN a user holding `ARCHIVE_PATIENT_DIRECTORY` archives a patient with a
  reason, THE SYSTEM SHALL store an `Archive` row with `entityType` `"PATIENT"`,
  the patient id, the reason and the actor, and SHALL leave the patient record,
  user account, appointments, queue entries and payment records unchanged.
- AC2: WHILE a patient is archived, THE SYSTEM SHALL omit them from the default
  results of `GET /doctor/patients` and `GET /staff/patients`.
- AC3: WHEN any of the three directories is viewed with the Archived filter
  selected, THE SYSTEM SHALL list the archived patients with the reason, the
  name of the person who archived them, and the date.
- AC4: WHEN a user holding `ARCHIVE_PATIENT_DIRECTORY` restores an archived
  patient, THE SYSTEM SHALL mark the `Archive` row restored and return the
  patient to the default results of both directory endpoints.
- AC5: IF a user without `ARCHIVE_PATIENT_DIRECTORY` calls the archive or
  restore endpoint, THEN THE SYSTEM SHALL reject the request and change nothing.
- AC6: WHILE signed in as a doctor, THE SYSTEM SHALL show the Archived filter
  and allow opening an archived patient's record, and SHALL NOT render an
  Archive or Restore control.
- AC7: IF the patient has an appointment dated today with status `CHECKED_IN`,
  `IN_QUEUE` or `IN_CONSULTATION`, THEN THE SYSTEM SHALL refuse to archive them
  and SHALL return a structured conflict identifying the active visit.
- AC8: IF the patient has a posted payment record with status `UNPAID`, THEN THE
  SYSTEM SHALL refuse to archive them and SHALL return a structured conflict
  identifying the unpaid bill.
- AC9: IF an archive request carries an empty or missing reason, THEN THE SYSTEM
  SHALL reject it and archive nothing.
- AC10: WHEN an appointment is created for an archived patient by self-booking
  or by walk-in registration, or an existing appointment becomes active through
  check-in or queue assignment, THE SYSTEM SHALL restore that patient in the
  same transaction and SHALL record the restore as automatic.
- AC11: WHEN an archive or restore request is made without a current
  re-verification, THE SYSTEM SHALL return the Clerk re-verification challenge
  before any side effect.
- AC12: WHEN an archive or restore succeeds, THE SYSTEM SHALL write a
  `PATIENT_ARCHIVED` or `PATIENT_RESTORED` audit entry carrying the reason and,
  for a restore, whether it was automatic.
- AC13: WHEN an administrator opens the Archives page WHILE a patient archive
  exists, THE SYSTEM SHALL list that archive alongside user archives, labelled
  with its entity type, and SHALL restore it successfully when asked.
- AC14: THE SYSTEM SHALL NOT describe a restored patient archive to the
  administrator as a restored user account.
- AC15: WHEN a bill for an archived patient becomes posted `UNPAID`, THE
  SYSTEM SHALL restore the patient in the same transaction and record the
  automatic restore, including when a posted `REJECTED` bill becomes
  `UNPAID`.
- AC16: IF archive or restore races with check-in, queue assignment, or a
  posted unpaid bill, THEN THE SYSTEM SHALL apply D13's order and SHALL NOT
  leave the patient archived with an active visit or posted unpaid bill.
- AC17: IF the required archive or restore audit insert fails for a patient
  directory or user account, THEN THE SYSTEM SHALL roll back the associated
  archive state change.
- AC18: WHEN more than 200 archives exist, THE SYSTEM SHALL provide stable
  page navigation that lets an administrator reach and restore every older
  user or patient archive.
- AC19: IF a patient has a posted `REJECTED` bill but no D9 blocking
  condition, THEN THE SYSTEM SHALL allow archiving.
- AC20: IF a doctor secretary attempts to archive or restore a patient outside
  the assigned doctor's patient-directory scope, THEN THE SYSTEM SHALL reject the request
  without changing the archive or writing a success audit; OPD staff retain
  hospital-wide access.
- AC21: WHEN an administrator archives or restores a USER account, THE SYSTEM
  SHALL commit its account change, archive row, and `USER_ARCHIVED` or
  `USER_RESTORED` audit entry together.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Both endpoints sit behind `authenticate`, the existing role guards, the new `ARCHIVE_PATIENT_DIRECTORY` permission and `requireReverification`. The permission is seeded through `ensureSystemRoles()` and is revocable by an administrator. | AC5, AC11; integration test covering a caller without the permission. |
| Privacy | Archiving reveals nothing new. The Archived list shows only fields the same roles can already see in the directory, plus the reason and actor. No new endpoint reports whether a person is a patient of the hospital. | AC3; `project.md` Boundaries. |
| Accessibility | The archive control is a real `<button>` with an accessible name that includes the patient's name, placed outside the row button so it is independently reachable by keyboard. The Archived filter is a labelled control, and status is never conveyed by colour alone. | Manual keyboard pass; `project.md` Conventions. |
| Performance | The directory queries gain one `NOT EXISTS` style condition against `Archive` on the already-unique `(entityType, entityId)` key. Directory page sizes are unchanged; administrator archives load in bounded pages with a stable order. | `listDoctorPatients()`, `searchPatients()`, AC18. |
| Observability | Every archive and restore writes an audit entry in the same transaction; the automatic restore is distinguishable from a manual one. | AC12, AC17. |
| Rollback | No schema change and no migration, so rollback is a code revert. Any `Archive` rows left behind with `entityType: "PATIENT"` become inert and hide nobody once the query condition is gone. | D1 facts; `Archive` is additive. |

## Follow-ups

- Bulk archive and auto-archive by inactivity, once the single-patient action
  has been used in practice.
- Whether the Archived filter should also be offered on the walk-in patient
  search, which uses a different endpoint
  (`GET /doctor/walk-in-patients`).
- Whether `MANAGE_ARCHIVES` should be renamed or its description updated now
  that the Archives page holds more than user accounts.

## Change log

- 2026-10-03: revision 5. The user extended the atomic audit rule to
  administrator USER account archive and restore and limited doctor secretary
  archive/restore to the assigned doctor's patients. D5 and D12 changed,
  AC17 broadened, and AC20-AC21 added. Any plan targeting revision 4 is stale;
  the planner must cover both account audit paths and secretary scope.
- 2026-10-03: revision 4. The user approved closing the archive race, automatic
  restore for new active visits and posted unpaid bills, atomic archive and
  restore audits, pagination of all administrator archives, and continued
  archiving with a posted `REJECTED` bill. D9-D12 changed, D13 and AC15-AC19
  added, and AC10 broadened. Plans 1-4 and design notes require revalidation
  against this revision; a new plan must cover the added behavior. The prior
  residual-race and audit-after-commit acceptance is superseded.
- 2026-10-02: spec approved. Revision 1.
- 2026-10-02: revision 3. Added four Follow-ups carried over from reviews 1 and
  4 (the residual archive race, REJECTED bills, the unscoped secretary write,
  and the shared 200-row Archives budget). No decision or acceptance criterion
  changed.
- 2026-10-02: revision 2. Changed D11, AC13; added AC14. Affected plans:
  plan-2 (its Out of scope excluded changing `listArchives()`, which D11 now
  requires). Reason: review-2 found that `listArchives()` filters to
  `entityType: "USER"`, so the premise D11 rested on was false and AC13 was
  unreachable as written. User chose to drop the filter rather than narrow
  AC13 to an API-only capability.
