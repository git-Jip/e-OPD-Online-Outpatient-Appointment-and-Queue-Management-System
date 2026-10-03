---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Archive state, guards, and directory filtering

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Implements decisions: D1, D2, D3 (server side), D4 (endpoint), D5, D7, D8, D9, D12
- Spec revision: 1
- Depends on: none
- Status: plan-approved
- Estimate: about 360 lines of diff; split point: after Phase 4, deferring the
  integration tests (Phase 5) to a follow-up part if the diff passes 400

## Goal

A patient can be archived and restored through the server. Archived patients
disappear from both directory endpoints and are reachable through an explicit
archived view. The action is gated by a new revocable permission plus
reverification, refuses to run on a patient who is mid-visit or owes a posted
bill, requires a reason, and is audited. No schema change, no migration.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:911-925`: `model Archive` — `entityType` and
  `entityId` are `VarChar`, `@@unique([entityType, entityId])`, with `snapshot`,
  `reason`, `archivedById`, `archivedAt`, `restoredById`, `restoredAt`.
- `server/prisma/schema.prisma:892-908`: `model AuditTrail`, `action` is
  `VarChar(100)` — a new action string needs no migration.
- `server/src/services/adminService.js:942-1021`: `archiveUser()` — the upsert
  shape, snapshot, and audit pattern to copy.
- `server/src/services/adminService.js:1024-1048`: `listArchives()` — how the
  archiving actor's name is joined via `userInclude`.
- `server/src/services/doctorModuleService.js:1819-1871`: `listDoctorPatients()`
  — the `where` clause to extend; page size at line 1847.
- `server/src/services/staffService.js:238-256`: `searchPatients()` — the second
  `where` clause to extend; page size at line 255.
- `server/src/services/roleService.js:11-66`: `permissionDefinitions`;
  `PATIENT_RECORD_CLAIM_REVIEW` at line 64 is the precedent for a narrow,
  separately revocable permission, with its reasoning in the comment above it.
- `server/src/services/roleService.js:80-89`: `defaultRolePermissions`;
  `DOCTOR_SECRETARY` holds `DOCTOR_MODULE_ACCESS`, `OPD_STAFF` holds
  `OPD_OPERATIONS_ACCESS` and `PATIENT_RECORD_CLAIM_REVIEW`.
- `server/src/services/roleService.js:91+`: `ensureSystemRoles()` upserts
  permissions and role grants — the seed path for the new permission.
- `server/src/routes/doctorModuleRoutes.js:51-55`: router-level
  `authorizeRoles("DOCTOR", "DOCTOR_SECRETARY")` plus
  `authorizePermission("DOCTOR_MODULE_ACCESS")`; line 68 shows the per-route
  `authorizeRoles("DOCTOR")` narrowing precedent; line 71 is `GET /patients`.
- `server/src/routes/staffRoutes.js:30-34,38`: router-level
  `authorizeRoles("OPD_STAFF")` plus
  `authorizePermission("OPD_OPERATIONS_ACCESS")`; `GET /patients` at line 38.
- `server/src/middleware/auth.js:147,166,176`: `requireReverification`,
  `authorizeRoles`, `authorizePermission`.
- `server/src/services/auditService.js:4-10,12`: `requestAuditContext(req)`
  returns `{ actorUserId, ipAddress, userAgent }`; `writeAuditTrail` accepts a
  `database` override.
- `server/src/common/validators/adminSchemas.js:119-121`: `archiveUserSchema`
  uses `z.string().trim().min(3).max(500)` — the reason shape to reuse.
- `server/src/common/validators/doctorModuleSchemas.js:144-147`:
  `doctorPatientQuerySchema`.
- `server/src/common/validators/staffSchemas.js:10-13`: `patientSearchSchema`.
- `server/src/controllers/doctorModuleController.js:157`: `getPatients`.
- `server/src/controllers/staffController.js:58-61`: `findPatients`.
- `server/prisma/schema.prisma` `enum AppointmentStatus`: includes
  `CHECKED_IN`, `IN_QUEUE`, `IN_CONSULTATION`.
- `server/prisma/schema.prisma` `model PaymentRecord`: `status` (`PaymentStatus`,
  includes `UNPAID`), `isPosted`, and nullable `appointmentId` /
  `medicalRequestId` relations — a patient's bills are reached through those two
  relations, as `listPatientPayments()`
  (`server/src/services/paymentService.js:908`) already does.
- `server/src/common/utils/date.js:22`: `getBusinessDateText()`.
- `server/src/services/doctorService.js:43`: `toDatabaseDate()`.
- `server/src/services/walkInService.js:107-116`: the structured-conflict
  pattern (`code` plus payload inside `AppError`).

## Phases

### Phase 1: The permission

- Add `ARCHIVE_PATIENT_DIRECTORY` to `permissionDefinitions`
  (`server/src/services/roleService.js:11`), named "Archive patients from the
  directory", described as hiding and restoring a patient record in the patient
  directory without changing the account or its history. Put a short comment
  above it in the style of `PATIENT_RECORD_CLAIM_REVIEW` saying why it is
  separate: an administrator must be able to withdraw it without disabling the
  whole workspace.
- Grant it by default to `DOCTOR_SECRETARY` and `OPD_STAFF` in
  `defaultRolePermissions` (`server/src/services/roleService.js:80`). Do **not**
  add it to `requiredAdminPermissions`; it is not an administrator capability.
- Confirm `ensureSystemRoles()` upserts it on boot. No migration.

### Phase 2: `patientArchiveService.js`

New `server/src/services/patientArchiveService.js`:

- `listArchivedPatientIds(database = prisma)` → string[] of `entityId` where
  `entityType: "PATIENT"` and `restoredAt: null`.
- `listArchivedPatients(database = prisma)` → the same rows with
  `archivedBy` joined, keyed by patient id, exposing
  `{ reason, archivedAt, archivedByName }`.
- `archivePatient(actor, patientId, reason)`:
  1. Open `prisma.$transaction`.
  2. Load the patient (404 if missing).
  3. Reject if an active archive row already exists (409).
  4. **Guard A** — appointment for this patient on `getBusinessDateText()` with
     status in `CHECKED_IN`, `IN_QUEUE`, `IN_CONSULTATION` → `AppError` 409 with
     `code: "PATIENT_ARCHIVE_ACTIVE_VISIT"` and the status and date.
  5. **Guard B** — `paymentRecord` with `isPosted: true`, `status: "UNPAID"`,
     reached through `appointment.patientId` or `medicalRequest.patientId` →
     `AppError` 409 with `code: "PATIENT_ARCHIVE_UNPAID_BILL"` and the amount.
  6. Upsert the `Archive` row on `entityType_entityId`, clearing `restoredById`
     and `restoredAt`, storing a small snapshot (name, contact number, date of
     birth) so the Archived list reads without a patient join.
  7. After commit, `writeAuditTrail` with `action: "PATIENT_ARCHIVED"`,
     `entityType: "PATIENT"`, `newValues: { reason }`.
- `restorePatient(actor, patientId, { automatic = false, database = prisma })`:
  find the active archive row (404 if none), set `restoredById` and
  `restoredAt`, then audit `PATIENT_RESTORED` with
  `newValues: { automatic }`. Accepts a transaction client so Plan 2 can call it
  inside the booking transaction.

Guards run **inside** the transaction. See design.md "Failure path" — checking
outside leaves the race the guards exist to close.

### Phase 3: Directory filtering

- `listDoctorPatients()` (`doctorModuleService.js:1819`) and `searchPatients()`
  (`staffService.js:238`) each take the new `view` value. For `ACTIVE` (the
  default) add `id: { notIn: archivedIds }` to the existing `where`; for
  `ARCHIVED` use `id: { in: archivedIds }` and attach the `archive` object to
  each serialized patient.
- Short-circuit: when `archivedIds` is empty, `ACTIVE` adds no condition and
  `ARCHIVED` returns `[]` without a second query.
- Do not change page sizes, ordering, search behaviour, or any other part of
  either `where`.

### Phase 4: Routes, validators, controllers

- Add `view: z.enum(["ACTIVE", "ARCHIVED"]).optional()` to
  `doctorPatientQuerySchema` and `patientSearchSchema`.
- Add `archivePatientSchema = z.object({ reason: z.string().trim().min(3).max(500) })`
  to `doctorModuleSchemas.js` and `staffSchemas.js`, or to one and import it —
  implementer's call, but do not duplicate the literal bounds in two places.
- Four routes, exactly as tabulated in design.md "Contracts". The doctor-module
  pair carries `authorizeRoles("DOCTOR_SECRETARY")` so a doctor is refused even
  if granted the permission.
- Controllers pass `requestAuditContext(req)` through, matching
  `adminController.js:188-195`.

### Phase 5: Tests

Extend `server/tests/integration/staff-flow.test.js` and
`server/tests/integration/patient-flow.test.js` (or add
`patient-directory-archive-flow.test.js` and register it in `server/package.json`
and the root `test` chain — if added, say so in the report).

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `roleService.js` permission + role grants | AC5 | boot seeds it; test asserts an unprivileged caller gets 403 |
| T1.2 | T1.1 | `patientArchiveService.js` archive + upsert + snapshot | AC1 | integration: archive, then assert patient, user, appointments, queue and payments unchanged |
| T1.3 | T1.2 | active-visit guard | AC7 | integration: check a patient in today, archive → 409 `PATIENT_ARCHIVE_ACTIVE_VISIT` |
| T1.4 | T1.2 | posted-unpaid-bill guard | AC8 | integration: post an unpaid bill, archive → 409 `PATIENT_ARCHIVE_UNPAID_BILL` |
| T1.5 | T1.2 | `restorePatient` | AC4 | integration: archive then restore, patient returns to both endpoints |
| T1.6 | T1.2 | audit entries | AC12 | integration: assert `PATIENT_ARCHIVED` / `PATIENT_RESTORED` rows carry the reason |
| T1.7 | T1.2 | `listDoctorPatients` + `searchPatients` filtering | AC2 | integration: archived patient absent from both default responses |
| T1.8 | T1.7 | `view` query parameter | — (enables AC3, Plan 3) | integration: `view=ARCHIVED` returns the patient with `archive` populated |
| T1.9 | T1.1 | route guards on all four routes | AC5 | integration: doctor role and permissionless caller both refused; nothing changes |
| T1.10 | T1.9 | `requireReverification` on all four routes | AC11 | integration: assert the middleware is mounted; Clerk challenge is manual |
| T1.11 | T1.2 | reason validation | AC9 | integration: empty and whitespace reason → 400, no archive row |

## Tests

- Archive leaves related records untouched → integration
- Active visit blocks archiving → integration
- Posted unpaid bill blocks archiving → integration
- Archived patient hidden from both directories → integration
- `view=ARCHIVED` returns the patient with reason, actor and date → integration
- Role and permission refusals → integration
- Empty or whitespace reason refused → integration
- Audit rows written for both actions → integration

## Out of scope

Everything in the spec's Out of scope list, plus deferred to later plans:

- Automatic restore on a return visit → Plan 2 (D10, AC10)
- Administrator Archives page compatibility → Plan 2 (D11, AC13)
- Every client change: the Archived filter, the archive and restore controls,
  the row restructure and doctor read-only view → Plan 3 (D6, AC3, AC6)

## Acceptance

- Spec: AC1, AC2, AC4, AC5, AC7, AC8, AC9, AC11, AC12
- Technical:
  - No change to `server/prisma/schema.prisma` and no migration directory added.
  - No file exceeds 500 lines; `patientArchiveService.js` stays under 300.
  - Guards execute inside the archive transaction.
  - `ARCHIVE_PATIENT_DIRECTORY` is absent from `requiredAdminPermissions`.
  - No raw SQL.

## Verification

- Commands (from `.agents/rules/project.md`): `npm run lint`,
  `npm run db:validate`, `npm run build`, `npm run test`
- `npm run db:validate` must pass **without** a new migration — it is the proof
  that the schema is untouched.
- Manual: with the server running, archive a patient through the API and confirm
  they vanish from `GET /doctor/patients` and `GET /staff/patients`, appear
  under `view=ARCHIVED`, and return after restore.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **`notIn` growth.** The exclusion list scales with archived patients. Fine for
  hundreds; the fix beyond that is a real column plus a migration, which is a
  separate decision. If the implementer finds an existing seed or dataset with
  more than a few hundred archivable patients, **stop and report** rather than
  pre-building the column.
- **Guard placement.** If running the guards inside the transaction turns out to
  need a serializable isolation level (as
  `runSerializableTransaction` does elsewhere), **stop and ask** — raising the
  isolation level on a path shared with booking is a design change, not an
  implementation detail.
- **Permission seeding on an existing database.** `ensureSystemRoles()` upserts
  on boot, so an already-seeded instance picks the permission up. Confirm this
  on the local database and record the real result; do not assume.
- **Do not touch** `archiveUser()`, `restoreArchive()` or `listArchives()` in
  this plan. They belong to Plan 2, and splitting the edit across both plans
  would make either review incomplete.
