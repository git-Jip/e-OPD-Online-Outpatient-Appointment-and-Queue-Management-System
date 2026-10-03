---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 2: Return-visit restore and administrator Archives compatibility

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Implements decisions: D10, D11
- Spec revision: 2
- Depends on: Plan 1, independently reviewed and passed
- Status: plan-approved
- Estimate: about 180 lines of diff; no internal split needed

## Goal

An archived patient who comes back is no longer invisible: creating an
appointment for them, by self-booking or by walk-in registration, restores them
in the same transaction and records that the restore was automatic. The
administrator Archives page handles patient entries instead of offering a
Restore button that always fails.

## Evidence (checked in the repository)

- `server/src/services/appointmentService.js:130`: `bookPatientAppointment()` —
  the patient self-booking entry point.
- `server/src/services/appointmentService.js:250-251`: booking runs inside
  `prisma.$transaction`, wrapped in a three-attempt retry loop, and the
  transaction callback receives `transaction`.
- `server/src/services/walkInService.js:197`: `registerWalkInVisit()` — the
  counter and secretary walk-in entry point.
- `server/src/services/walkInService.js:219-247`: it runs inside
  `prisma.$transaction`; the patient is resolved at 220-226 (existing record or
  newly created) and the appointment is created at 233-247.
- `server/src/services/adminService.js:1050-1094`: `restoreArchive()` — rejects
  anything where `entityType !== "USER"` at line 1054, then restores by setting
  `User.status` and `deletedAt` at 1068-1074. A `PATIENT` row cannot survive
  either step.
- `server/src/services/adminService.js:1037-1039`: `listArchives()` filters to
  `where: { entityType: "USER" }`. **Revision 1 of this plan said it had no
  filter; that was wrong**, inherited from spec r1. `GET /admin/archives`
  (`server/src/routes/adminRoutes.js:124-128` ->
  `server/src/controllers/adminController.js:183-186` ->
  `client/src/services/adminService.js:97-100`) is the page's only source of
  archive ids, so no patient archive can reach it until the filter is dropped.
- `server/src/controllers/adminController.js:188-195`: the restore response is
  hardcoded to "User account restored." for every entity type.
- `client/src/pages/administrator/AdminArchivePage.jsx:45,64,83,140`: four more
  places that say "user account" regardless of the archive's type.
- `client/src/pages/administrator/AdminArchivePage.jsx:95-99`: renders
  `snapshot.name`, `snapshot.email` and `snapshot.role` — user-shaped fields a
  patient snapshot does not carry.
- `server/src/controllers/adminController.js:188-195`: `restoreArchivedUser`.
- `client/src/services/adminService.js:98-104`: `getArchives()` and
  `restoreArchive()` client calls.
- Plan 1 adds `restorePatient(actor, patientId, { automatic, database })` in
  `server/src/services/patientArchiveService.js`, accepting a transaction
  client.

## Phases

### Phase 1: Restore on a return visit

- In `bookPatientAppointment()`, inside the existing transaction and after the
  appointment row is created, call
  `restorePatient(actor, patient.id, { automatic: true, database: transaction })`.
- Do the same in `registerWalkInVisit()` after its appointment create
  (`walkInService.js:233-247`), using the resolved `patient.id` — which covers
  both the existing-record and newly-created branches.
- `restorePatient` must be a no-op when no active archive row exists. That is
  the normal case on nearly every booking, so it must not throw and must not
  cost a write. Plan 1's version returns 404 when called directly with no active
  row; this plan needs a non-throwing path for the automatic caller. Add an
  explicit option rather than swallowing the error at the call site, so the
  manual endpoint keeps its 404.
- The booking transaction is retried up to three times
  (`appointmentService.js:248`). The restore must therefore be idempotent:
  restoring an already-restored row on a retry must not fail the booking.
- Do not change booking or walk-in behaviour in any other way. A failure to
  restore must not be able to cancel a visit — if the restore cannot be made
  safe inside the transaction, **stop and ask** rather than moving it outside,
  where a crash would leave an archived patient with a live appointment.

### Phase 2: Administrator Archives compatibility

- Extend `restoreArchive()` (`adminService.js:1050`) to branch on
  `archive.entityType`: `"USER"` keeps today's behaviour exactly; `"PATIENT"`
  delegates to `restorePatient()`. Anything else keeps the current 404.
- Keep the audit actions distinct: a patient restored from the administrator
  page still writes `PATIENT_RESTORED`, not `USER_RESTORED`.
- **Drop `where: { entityType: "USER" }` from `listArchives()`** so patient
  archives are listed at all. Without this the rest of this phase is
  unreachable code. Keep the `take: 200` and the ordering as they are.
- `listArchives()` already returns `entityType`. Surface it in
  `AdminArchivePage.jsx` so a patient row is labelled and reads from the patient
  snapshot instead of `snapshot.email` / `snapshot.role`, which are undefined
  for a patient.
- Fix the wording that assumes every archive is an account: the controller's
  "User account restored.", and the page's success message, hero copy, empty
  state and "Restore account" button label. They must read correctly for both
  types (AC14).
- Do not add an archive action for patients to the administrator page. Archiving
  stays with the two directory roles (spec D5); the administrator page only
  needs to display and restore.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | Plan 1 | `restorePatient` non-throwing automatic mode | AC10 | unit-style assertion that a patient with no archive row is a no-op |
| T2.2 | T2.1 | `bookPatientAppointment` hook | AC10 | integration: archive a patient, book, assert they return to both directories |
| T2.3 | T2.1 | `registerWalkInVisit` hook | AC10 | integration: archive a patient, register a walk-in, assert the same |
| T2.4 | T2.2 | automatic restores are marked | AC10 | integration: audit row carries `automatic: true` |
| T2.5 | Plan 1 | `restoreArchive()` handles `PATIENT` | AC13 | integration: archive a patient, restore through `PATCH /admin/archives/:id/restore`, assert success |
| T2.6 | T2.5 | `USER` restore unchanged | — (regression) | existing `test:admin-utils` suite still passes |
| T2.7 | T2.5 | `AdminArchivePage` labels entity type | AC13 | manual: a patient row renders without undefined fields |
| T2.8 | T2.5 | drop the `USER` filter in `listArchives()` | AC13 | integration: a patient archive appears in `GET /admin/archives`, and the restore test takes its id from there, not from Prisma |
| T2.9 | T2.8 | wording fixed in the controller and the page | AC14 | manual: restoring a patient archive never says "user account" |

## Tests

- Booking restores an archived patient → integration
- Walk-in registration restores an archived patient → integration
- Automatic restore is distinguishable in the audit trail → integration
- Restore is idempotent under the booking retry loop → integration
- Administrator restore works for a `PATIENT` archive → integration
- Administrator restore for a `USER` archive is unchanged → existing suite

## Out of scope

Everything in the spec's Out of scope list, plus:

- Archive state, guards, permission and directory filtering → Plan 1
- Every client change to the patient directory → Plan 3
- Adding a patient archive action to the administrator page: the spec gives the
  capability to the two directory roles (D5); the administrator page gets
  display and restore only
- Changing `listArchives()` pagination or ordering (its `entityType` filter is
  now in scope, per spec r2 D11)

## Acceptance

- Spec: AC10, AC13, AC14
- Technical:
  - No change to `server/prisma/schema.prisma` and no migration.
  - `USER` archive and restore behaviour is byte-for-byte unchanged in effect;
    the existing administrator suites pass untouched.
  - The restore inside booking cannot fail a booking.
  - Restore is idempotent across the booking retry loop.

## Verification

- Commands: `npm run lint`, `npm run db:validate`, `npm run build`,
  `npm run test`
- `npm --prefix server run test:admin-utils` and
  `npm --prefix server run test:admin` must pass unchanged — they are the
  regression guard on `restoreArchive()`.
- Manual: archive a patient, book an appointment for them, confirm they reappear
  in both directories; then archive another and restore from
  `/admin/archives`.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **Touching the booking transaction is the highest-risk edit in this feature.**
  Booking is retried and serializable-sensitive. If adding the restore changes
  the retry behaviour or introduces a new conflict, **stop and report** — do not
  tune the retry loop to accommodate it.
- **`restoreArchive()` is live administrator code.** Its `USER` path must not
  change. If the cleanest branch means restructuring the function,
  **stop and ask** before refactoring shared administrator behaviour.
- **Snapshot shape.** The administrator page reads `snapshot.name`. Plan 1 stores
  a patient snapshot; if its field names do not line up, fix the page, not the
  snapshot — Plan 1 is reviewed and shipped by then.
