# Design: Archive a patient from the patient directory

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Spec revision: 2
- Risk lane: high-risk (authorization policy and patient-record visibility)

## Context and constraints

- No schema change and no migration. `Archive.entityType` and
  `Archive.entityId` are plain `VarChar` (`server/prisma/schema.prisma:912-913`)
  and `AuditTrail.action` is `VarChar(100)`
  (`server/prisma/schema.prisma:895`), so `"PATIENT"` fits the existing tables.
  `project.md` lists schema changes under "Ask first"; this feature avoids the
  gate entirely rather than asking for it.
- `Archive` has `@@unique([entityType, entityId])`
  (`server/prisma/schema.prisma:924`), so a patient has at most one archive row.
  Re-archiving a previously restored patient is an upsert, exactly as
  `archiveUser()` already does (`server/src/services/adminService.js:984-1007`).
- `Archive` has **no Prisma relation to `Patient`**. It is a generic side table
  keyed by string. Directory queries therefore cannot `include` or join it.
- The two directories are different endpoints with different scopes:
  `listDoctorPatients()` (`server/src/services/doctorModuleService.js:1819`) is
  scoped to one doctor's completed appointments; `searchPatients()`
  (`server/src/services/staffService.js:238`) returns every `PATIENT`-role user.
  Both must honour the same archived state (D1).
- Permissions are seeded rows, not schema
  (`server/src/services/roleService.js:11,80`), upserted by
  `ensureSystemRoles()`.

## Ownership and data flow

**The server owns archived state exclusively.** The client never decides
visibility; it only asks for the default list or the archived list. This is a
patient-record visibility control, so it goes on the server per the planning
rules.

A new `server/src/services/patientArchiveService.js` owns:

- `archivePatient(actor, patientId, reason, clientRole)` — guards, upsert,
  audit.
- `restorePatient(actor, patientId, { automatic })` — mark restored, audit.
- `listArchivedPatientIds(database)` — the ids the directories must exclude.
- `listArchivedPatients(database)` — archived rows joined to patient data for
  the Archived filter.

`restorePatient` accepts a transaction client so the return-visit hook (D10) can
run inside the booking transaction.

**Exclusion strategy.** Because `Archive` has no relation to `Patient`, each
directory query runs `listArchivedPatientIds()` first and applies
`id: { notIn: ids }` to its existing `where`. The archived filter inverts it to
`id: { in: ids }`. One extra indexed read per directory load, against the
unique `(entityType, entityId)` key.

> Rejected: raw SQL `NOT EXISTS`. It would be one query instead of two, but it
> bypasses Prisma's typing and duplicates the two existing `where` builders in
> string form. At this scale (page sizes 20-200,
> `doctorModuleService.js:1847`, `staffService.js:255`) the second read is not
> the bottleneck.

**Scale limit, stated rather than hidden.** `notIn` grows with the number of
archived patients. It is fine for hundreds. If archived patients ever reach the
low thousands this becomes the thing to change, and the fix is a real column on
`Patient` plus a migration — a deliberate future decision, not something to
pre-build now. Recorded as a risk in Plan 1 and a spec follow-up.

## Contracts

### API

| Method | Path | Guards | Body | Returns |
| --- | --- | --- | --- | --- |
| `POST` | `/doctor/patients/:id/archive` | `authorizeRoles("DOCTOR_SECRETARY")`, `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")`, `requireReverification` | `{ reason }` | `{ message, archive }` |
| `POST` | `/doctor/patients/:id/restore` | same | none | `{ message }` |
| `POST` | `/staff/patients/:id/archive` | `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")`, `requireReverification` | `{ reason }` | `{ message, archive }` |
| `POST` | `/staff/patients/:id/restore` | same | none | `{ message }` |

Both routers already narrow roles at their `.use()` call
(`server/src/routes/doctorModuleRoutes.js:51-55`,
`server/src/routes/staffRoutes.js:30-34`), and the doctor router already has the
`authorizeRoles("DOCTOR")` per-route precedent at line 68. Doctors are excluded
from the archive routes by `authorizeRoles("DOCTOR_SECRETARY")`, and from the
capability by not holding the permission — two independent controls, so a
dashboard permission grant alone cannot hand a doctor the action (D6).

### Query parameter

Both `GET /doctor/patients` and `GET /staff/patients` accept
`view=ACTIVE|ARCHIVED`, default `ACTIVE`. Added to `doctorPatientQuerySchema`
(`server/src/common/validators/doctorModuleSchemas.js:144`) and
`patientSearchSchema` (`server/src/common/validators/staffSchemas.js:10`).

### Serialized shape

Patients returned under `view=ARCHIVED` carry an `archive` object:
`{ reason, archivedAt, archivedByName }`. Absent under `view=ACTIVE`. The actor
name comes from the existing `userInclude` join that `listArchives()` already
uses (`server/src/services/adminService.js:1028`).

### Structured conflicts

Follows the established `code`-carrying `AppError` pattern
(`project.md` Conventions; `walkInService.js:112`):

- `PATIENT_ARCHIVE_ACTIVE_VISIT` — payload names the appointment's status and
  date.
- `PATIENT_ARCHIVE_UNPAID_BILL` — payload names the outstanding amount.

### Reason

Reuses the shape already proven for `archiveUserSchema`
(`server/src/common/validators/adminSchemas.js:119`):
`z.string().trim().min(3).max(500)`. An empty or whitespace reason fails
validation before any side effect (AC9).

## Failure, security, and rollback

**Failure path. Corrected after review 1.**

> Revision 1 of this design said: "Every guard runs inside the same
> transaction as the archive write. Checking guards outside the transaction
> leaves a window where a patient is checked in, or a bill posted, between the
> check and the write." **That was wrong.** The transaction was opened with no
> `isolationLevel`, so it ran at PostgreSQL READ COMMITTED, where every
> statement takes a fresh snapshot and a plain `SELECT` takes no row or
> predicate lock. Wrapping the guard reads in such a transaction buys nothing
> over running them outside it. The race stayed open, and `impl-1` repeated the
> claim.

The guards run inside the archive transaction, and that transaction runs at
serializable isolation through `runSerializableTransaction`
(`server/src/common/utils/transaction.js:7-25`), which already retries P2034.

**What that does and does not close. Corrected again after review 4.**

> A second, narrower claim replaced the first one and was also wrong: that
> serializable isolation now makes a concurrent check-in or posted bill fail
> and replay. PostgreSQL serializable snapshot isolation only tracks
> read/write dependencies **among transactions that are themselves
> serializable**. A writer running at READ COMMITTED takes no part in that
> monitoring: it neither aborts nor causes the serializable reader to abort.

So the window is closed only against counterparties that are already
serializable, and open against the ones that are not:

| Counterparty | Isolation | Window |
| --- | --- | --- |
| Check-in to queue, in-consultation transitions | serializable (`doctorModuleService.js:1108,1223,1461`, `staffService.js:418,724`) | **closed** |
| `registerWalkInVisit` creating a `CHECKED_IN` appointment | READ COMMITTED (`walkInService.js:220`) | **open** |
| Every posted-bill writer | READ COMMITTED (`paymentService.js:334,625,745,883`, `staffOperationsService.js:428,610,746`) | **open** |

The two open ones are the likelier counterparties in practice, so the residual
risk is real, not theoretical: a patient can be checked in at the counter, or a
bill posted, in the moment between a guard read and the upsert, and be archived
anyway.

It is accepted rather than closed because the window is milliseconds wide, the
action is reversible, every archive is audited, and the directory is a
visibility state — nothing clinical or financial depends on it. Closing it
properly needs the same lock taken from both sides (`lockUserForUpdate`,
`server/src/common/utils/transaction.js:33-39`) in `archivePatient`,
`registerWalkInVisit` and all seven bill-posting call sites. That is a change
to shared booking, walk-in and payment workflows, so it belongs to its own spec
decision and plan, not to this feature. Recorded in the spec Follow-ups.

`archivePatient` owns its own transaction and shares it with no other
workflow, so raising its isolation level does not affect booking or walk-in
registration. The booking and walk-in paths both
already run in `prisma.$transaction`
(`server/src/services/appointmentService.js:250`,
`server/src/services/walkInService.js:219`), so the return-visit restore joins
an existing transaction rather than opening its own.

If the audit write fails after a successful archive, the archive stands and the
error surfaces — matching `archiveUser()`, which also audits after its
transaction commits (`server/src/services/adminService.js:1008`). Do not widen
the transaction to cover the audit write; that would be a behaviour change to a
shared helper and is out of scope.

**Authorization and privacy.** Four independent controls, all server-side:
`authenticate`, the router's role guard, `ARCHIVE_PATIENT_DIRECTORY`, and
`requireReverification` (`server/src/middleware/auth.js:147,166,176`). The
Archived filter returns only fields the same roles already see in the directory,
plus reason and actor — no new disclosure, and no endpoint that reports whether
a person is a patient (`project.md` Boundaries).

The reason is free text written by staff and rendered back to staff. It must be
treated as text, never as markup, and must not be echoed into an error message
that could reach a patient.

**Rollback.** Code revert. Any `entityType: "PATIENT"` rows left behind become
inert once the exclusion condition is gone: they hide nobody and break nothing,
because no other code reads them. There is no migration to reverse.

## Non-functional evidence

- **Performance**: one extra indexed read per directory load against
  `(entityType, entityId)`. Page sizes unchanged. Evidence: the two query
  builders after the change, plus the existing patient and staff integration
  suites.
- **Accessibility**: the archive control is a real `<button>` with an accessible
  name including the patient's name, rendered as a sibling of the row button —
  not nested inside it, which is invalid HTML and unreachable by keyboard. The
  Archived filter reuses the existing filter-button pattern. Status is never
  colour-only (`project.md` Conventions). Evidence: manual keyboard pass.
- **Observability**: `PATIENT_ARCHIVED` and `PATIENT_RESTORED` through the
  existing `writeAuditTrail` (`server/src/services/auditService.js:12`), with
  `newValues.automatic` distinguishing a return-visit restore from a manual one.

## Alternatives rejected

- **A boolean column on `Patient`**: simplest query, but needs a migration and
  the "Ask first" gate, and bakes a directory concern into the clinical record.
- **Reusing `MANAGE_ARCHIVES`**: it is admin-only and documented as "Archive and
  restore user accounts" (`server/src/services/roleService.js:50-52`). Granting
  it to secretaries would also hand them user-account archiving.
- **Filtering in the client**: archived patients would still cross the wire, so
  it would not be a visibility control at all.
- **One shared archive route for both roles**: the two directories live on
  routers with different role guards and different permissions
  (`DOCTOR_MODULE_ACCESS` vs `OPD_OPERATIONS_ACCESS`). A shared route would need
  its own guard stack and would weaken the existing separation.
