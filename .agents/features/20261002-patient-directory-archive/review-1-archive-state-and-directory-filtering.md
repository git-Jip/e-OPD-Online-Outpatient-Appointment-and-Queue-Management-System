---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Archive state, guards, and directory filtering

- Plan: `plan-1-archive-state-and-directory-filtering.md`
- Spec: `spec.md`, revision 1 (D1, D2, D3 server side, D4 endpoint, D5, D7, D8,
  D9, D12; AC1, AC2, AC4, AC5, AC7, AC8, AC9, AC11, AC12)
- Design: `design.md`
- Reviewer: independent reviewer agent
- Independent from implementation: yes. This agent wrote no application code,
  test, spec, plan or implementation report. The only file it wrote is this
  review. It did **not** write `.agents/state/tasks.md`: the user instructed in
  this session that a concurrent review is editing that file and that they will
  reconcile it themselves. That instruction outranks `sdd-review` step 6 under
  `AGENTS.md` "Instruction priority" (the user's current request is 1, the
  active skill is 5), and is recorded here rather than silently obeyed.
- Baseline: `HEAD` is `f53709b8fd4d5a1c4a5c97b5c11d051a291be585`
  ("fix: remove fragile skill sync hook"). **A clean Plan 1 baseline is
  unavailable.** All 287 working-tree entries are uncommitted; most tracked
  files are staged as new additions (`A`) and then further modified (`AM`), and
  the index snapshot predates both this feature and the branch's separate
  `fullSystemPolishing` restyle of roughly sixty client files. Attribution is
  stated explicitly wherever it matters, and marked unprovable where it is.
- Diff scope: `git status --porcelain` (287 entries); `git diff` in full for the
  eleven tracked files the plan names plus `package.json` and
  `server/package.json`; the two untracked new files
  `server/src/services/patientArchiveService.js` and
  `server/tests/integration/patient-directory-archive-flow.test.js` read in
  full. Supporting reads: `server/src/middleware/auth.js`,
  `server/src/config/env.js`, `server/src/app.js`, `server/src/server.js`,
  `server/src/services/auditService.js`,
  `server/src/common/utils/transaction.js`,
  `server/src/common/utils/patientSearch.js`,
  `server/src/common/utils/date.js`, `server/src/services/doctorService.js`,
  `server/src/services/paymentService.js`,
  `server/src/services/appointmentExpiryService.js`,
  `server/src/services/adminService.js`, `server/src/config/prisma.js`,
  `server/prisma/schema.prisma`,
  `.agents/decisions/0001-payment-release-reverification-exceptions.md`, and
  `review-2-return-visit-and-admin-archives.md`.
- Expert skills: none. `.agents/skills/` contains only `INDEX.md` and the ten
  `sdd-*` workflow skills; `sdd-review/SKILL.md` carries
  `metadata.sdd-steps: workflow`, which `.agents/rules/skill-discovery.md`
  step 3 excludes. The `project.md` "Skill overrides" table is empty. This
  matches the plan's own "Expert skills to apply: none".

## Round 1 (2026-10-02)

- Scope reviewed: all of Plan 1 (phases 1-5). Plan 2 and Plan 3 are not reviewed
  here; `review-2-return-visit-and-admin-archives.md` was read for context and
  its findings are not re-charged against Plan 1.
- Verdict: **changes-requested**.

### Checks run by the reviewer

Every row was executed in this session. Nothing is carried over from the
implementation report.

| Command | Result |
| --- | --- |
| `npm run lint` | **Pass**, exit 0. No output beyond the eslint banner (`eslint client/src server/src server/scripts server/tests scripts tests playwright.config.js`). |
| `npm run db:validate` | **Pass**, exit 0. "Loaded Prisma config from prisma.config.ts. / Prisma schema loaded from prisma\schema.prisma. / The schema at prisma\schema.prisma is valid". |
| `npm --prefix server run test:directory-archive` | **Pass**, exit 0. Final line: "Patient directory archiving, guards, permissions, directory filtering, return-visit restore, administrator restore, and auditing are correct." Request log recorded below. |
| `npm --prefix server run test:patient` | **Pass**, exit 0. "Patient profile, automatic clinic queueing, appointment expiry, medical requests, cancellation, and queue viewing are correct." Regression guard on `listDoctorPatients`' sibling paths and on booking. |
| `npm --prefix server run test:staff` | **Pass**, exit 0. "Staff intake and secretary-owned queue and priority workflows are correct." Regression guard on `searchPatients`. |
| `npm run build` | **Not run.** `project.md` records its only finding (the >500 kB chunk warning) as pre-existing, Plan 1 touches no client file, and review 2 ran it green in this working tree an hour earlier. |
| `npm run test` (full chain) | **Not run** by the reviewer, at the user's instruction (they report exit 0). The three suites above cover this plan's surface. |
| `npm run test:e2e` | **Not run** by the reviewer, at the user's instruction (they report 8 passed). Nothing in Plan 1 is reachable from the public smoke specs. |

Status codes observed live in the `test:directory-archive` request log, which is
the strongest single piece of evidence in this review:

```
POST /api/staff/walk-ins 201
GET  /api/staff/patients 200 - 18322
POST /api/staff/patients/<id>/archive 400 - 145      <- blank reason
POST /api/staff/patients/<id>/archive 201 - 127
GET  /api/staff/patients 200 - 17182                 <- one patient smaller
GET  /api/doctor/patients 200 - 15                   <- see F4
GET  /api/staff/patients?view=ARCHIVED 200 - 1277
POST /api/staff/patients/<id>/archive 409 - 47       <- already archived
POST /api/staff/patients/<id>/restore 200
GET  /api/staff/patients 200 - 18322                 <- back to full size
POST /api/staff/patients/<id>/archive 409 - 196      <- PATIENT_ARCHIVE_ACTIVE_VISIT
POST /api/staff/patients/<id>/archive 409 - 149      <- PATIENT_ARCHIVE_UNPAID_BILL
POST /api/doctor/patients/<id>/archive 403 - 61      <- doctor refused
PATCH /api/admin/archives/<id>/restore 200
```

Three `POST /api/auth/login` calls appear in the whole run: the OPD staff
fixture, the doctor fixture and the administrator fixture. The doctor-secretary
fixture never signs in — see F3.

Schema and migration verification, done independently as the plan requires:

| Check | Result |
| --- | --- |
| `git diff -- server/prisma/schema.prisma` | **Empty**, 0 bytes. `git status` shows the file as `A ` (staged, working tree identical to the index), so the working tree introduced no schema change. |
| New migration directory | **None.** Newest is `server/prisma/migrations/20260925150000_fix_patient_contact_normalization`, which predates this feature by a week. |
| `git ls-files --others --exclude-standard -- server/prisma` | **Empty.** No untracked file under `server/prisma`. |
| No raw SQL in the new service | **Confirmed.** 0 matches for `queryRaw` / `executeRaw` in `patientArchiveService.js`. |

The plan's "no schema change and no migration" requirement is met. Caveat: the
index predates the feature, so "no working-tree change" is the strongest proof
git can give here.

Permission seeding on a real existing database — the plan's third stop point
("Confirm this on the local database and record the real result; do not
assume"), which the implementation report does not record. Queried directly
against the local Postgres from `server/.env`:

```
RESULT: present -> Archive patients from the directory
granted to: DOCTOR_SECRETARY, OPD_STAFF
Archive rows by entityType: [{"_count":{"_all":3},"entityType":"USER"}]
total Patient rows: 17
```

`ensureSystemRoles()` does seed it on an existing database: the `Permission` row
exists, and `RolePermission` grants it to **exactly** `DOCTOR_SECRETARY` and
`OPD_STAFF` — not `ADMIN`, not `DOCTOR`, not `PATIENT`. It is called on boot at
`server/src/server.js:15` and from `server/prisma/seed.js:5`. The 17 `Patient`
rows are far below the plan's `notIn` stop point ("more than a few hundred
archivable patients → stop and report"), so that stop point is correctly not
triggered. The zero `PATIENT` archive rows confirm the suite cleans up after
itself.

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC1 (`Archive` row with `entityType` `"PATIENT"`, patient id, reason, actor) | **Yes.** | `server/src/services/patientArchiveService.js:148-167` upserts on `entityType_entityId` with `reason` and `archivedById: actor.actorUserId`. Proved by `patient-directory-archive-flow.test.js:247-252` and `:429-437` (counts keyed on `entityType: "PATIENT"` + `entityId`), `:307` (reason round-trips), `:309-313` (`archivedByName === "Front Desk"`, so the actor was recorded). |
| AC1 ("leave the patient record, user account, appointments, queue entries and payment records unchanged") | **Yes by inspection; partly by test.** | `archivePatient` writes only `Archive` (`:148`) and `AuditTrail` (`:170`); I read the whole function and there is no other write. The test asserts `user.status`, `user.deletedAt` and `appointments.length` unchanged (`:266-284`) but never asserts queue entries or payment records, which AC1 names. See F10. |
| AC2 (omitted from the default results of **both** endpoints) | **Partly.** Staff half proven; doctor half proven only by a vacuous assertion. | `staffService.js:250-257` and `doctorModuleService.js:1831-1838` both add `id: { notIn: archivedIds }`. Staff proven by `:287-291` and by the response shrinking 18322 → 17182 bytes in my run. The doctor assertion at `:293-299` ran against `{"patients":[]}` (15 bytes). See F4. |
| AC4 (restore returns the patient to the default results of **both** endpoints) | **Partly.** Staff half proven; doctor half not asserted anywhere. | `patientArchiveService.js:199-202` clears the active row; `:333-342` asserts the staff directory only. `GET /doctor/patients` is queried exactly once in the whole suite, for the hidden case. See F4. |
| AC5 (a caller without the permission is rejected and nothing changes) | **Partly.** Role half proven; **permission half has no test.** | All four routes carry `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")` (`doctorModuleRoutes.js:81,88`; `staffRoutes.js:43,49`). The only refusal test (`:420-438`) exercises `authorizeRoles("DOCTOR_SECRETARY")` at `doctorModuleRoutes.js:80`, one middleware earlier. See F2. |
| AC7 (active visit today → structured conflict) | **Yes sequentially; not under concurrency.** | Guard at `patientArchiveService.js:104-124`, `code: "PATIENT_ARCHIVE_ACTIVE_VISIT"` with `status` and `appointmentDate`. Proved by `:363-375` and the live `409 - 196`. The guard's "today only" scope is sound because `expirePastAppointments()` sweeps `CHECKED_IN`, `IN_QUEUE` and `IN_CONSULTATION` (`appointmentExpiryService.js:8-14`) on boot and hourly. The concurrency guarantee does not hold — see F1. |
| AC8 (posted `UNPAID` bill → structured conflict) | **Yes sequentially; not under concurrency.** | Guard at `patientArchiveService.js:126-146`, `code: "PATIENT_ARCHIVE_UNPAID_BILL"` with `amountDue`. Proved by `:404-416` and the live `409 - 149`. Relation coverage verified exhaustively — see F8. |
| AC9 (empty or missing reason rejected, nothing archived) | **Yes.** | `archivePatientSchema = z.object({ reason: z.string().trim().min(3).max(500) })` (`doctorModuleSchemas.js:152-154`), parsed in the controller before `archivePatient` is called (`doctorModuleController.js:170-172`, `staffController.js:70-72`). A whitespace reason trims to `""` and fails `min(3)`. Proved by `:238-252` (400, and zero archive rows) and the live `400 - 145`. A missing `reason` key fails the same required schema. |
| AC11 (re-verification challenge before any side effect) | **No — unprovable by the suite.** | `requireReverification` is mounted last before every handler on all four routes (`doctorModuleRoutes.js:82,89`; `staffRoutes.js:44,50`), so it runs before body validation and before any write. But `server/src/middleware/auth.js:147-150` returns `next()` immediately when `isLegacyPasswordAuthEnabled()`, and `server/src/config/env.js:176-178` is `nodeEnv === "test"`. Under `NODE_ENV=test` the middleware is a no-op, so a route carrying it and a route without it are indistinguishable. Manual verification required — see "Unverified manual and operational checks". |
| AC12 (`PATIENT_ARCHIVED` / `PATIENT_RESTORED` carrying the reason, and automatic for a restore) | **Yes.** | `patientArchiveService.js:170-176` and `:204-212`. Proved by `:316-320` (archive audit carries the reason) and `:343-351` (`automatic === false` on a manual restore). A **failed** archive leaves no audit row: `writeAuditTrail` at `:170` is strictly after `await prisma.$transaction(...)` at `:92`, so any guard throw exits before the audit write. Correct by inspection; unasserted — see F10. |

### Traceability

| Task | Test or evidence | Result |
| --- | --- | --- |
| T1.1 permission + role grants | `roleService.js:69-77` (definition with the `PATIENT_RECORD_CLAIM_REVIEW`-style comment), `:93-99` (grants). Absent from `requiredAdminPermissions` (`:82-89`) **and** from `ADMIN`'s own grant list (`:100-107`). Seeding independently confirmed on the local database (see Checks). An administrator can revoke it: `updateRoleAccess` force-adds only `requiredAdminPermissions`, and only for the `ADMIN` role (`adminService.js:781-785`), so D5's revocability holds. | **Met.** The task's stated evidence "test asserts an unprivileged caller gets 403" is **not met** — see F2. |
| T1.2 archive + upsert + snapshot | `patientArchiveService.js:88-179`. Re-archiving a restored patient works because the `update` branch clears `restoredById` / `restoredAt` (`:157-158`); exercised three times on the same patient by scenarios 3, 12 and 13. | **Met** for the write. The task's "assert patient, user, appointments, **queue and payments** unchanged" is partly met (see AC1, F10). |
| T1.3 active-visit guard | `patientArchiveService.js:104-124`; scenario 9 at `:355-375`. The date match is correct: `toDatabaseDate(getBusinessDateText())` is the same convention the walk-in writes with, proved by the guard firing on a walk-in created minutes earlier. | **Met sequentially.** See F1. |
| T1.4 posted-unpaid-bill guard | `patientArchiveService.js:126-146`; scenario 10 at `:378-416`. | **Met.** See F8 for the one status the spec leaves out. |
| T1.5 `restorePatient` | `patientArchiveService.js:184-215`; scenario 8 at `:333-342`. | **Partly met.** The task says "patient returns to **both** endpoints"; only the staff endpoint is asserted. See F4. |
| T1.6 audit entries | `:316-320`, `:343-351`. | **Met.** |
| T1.7 directory filtering | `doctorModuleService.js:1827-1843,1849,1891-1895`; `staffService.js:243-258,262,294-298`. Short-circuits verified exhaustively in all four states (see "Correctness" below). No `where` key collision: `buildPatientSearchWhere` returns `{}` or `{ AND: [...] }` and never an `id` key (`patientSearch.js:31-58`), so the spread order cannot silently drop `archiveScope`. | **Partly met.** Staff proven; the doctor assertion is vacuous. See F4. |
| T1.8 `view` query parameter | `doctorModuleSchemas.js:147` and `staffSchemas.js:13`, both `z.enum(["ACTIVE","ARCHIVED"]).optional()`, so an unknown value is a 400. Scenario 5 (`:302-313`) proves `view=ARCHIVED` on the staff endpoint returns the patient with `archive.reason`, `archive.archivedAt` and `archive.archivedByName`. | **Met for staff only.** `GET /doctor/patients?view=ARCHIVED` is never called by any test. |
| T1.9 route guards on all four routes | Guard stacks verified by inspection and correct on all four (see "Authorization" below). But one route is tested for refusal, two are never successfully called, and one is never called at all. | **Not met.** See F2 and F3. |
| T1.10 `requireReverification` on all four routes | Mounted on all four, verified by reading `doctorModuleRoutes.js:77-92` and `staffRoutes.js:41-52`. | **Not met as stated.** The task says "integration: assert the middleware is mounted"; no test does, and under `NODE_ENV=test` none could. See AC11. |
| T1.11 reason validation | `:238-252`. | **Met.** |

Plan technical acceptance:

| Item | Result |
| --- | --- |
| No change to `server/prisma/schema.prisma`, no migration directory | **Met**, independently verified three ways (see Checks). |
| No file exceeds 500 lines; `patientArchiveService.js` stays under 300 | **Not met.** `patientArchiveService.js` is 215 lines ✔, but the new `server/tests/integration/patient-directory-archive-flow.test.js` is **561 lines** — past `project.md`'s "hard limit 500" and past this plan's own acceptance item. See F9. |
| Guards execute inside the archive transaction | **Met literally** (`patientArchiveService.js:92-168`), but this does not achieve the stated purpose. See F1. |
| `ARCHIVE_PATIENT_DIRECTORY` absent from `requiredAdminPermissions` | **Met** (`roleService.js:82-89`). |
| No raw SQL | **Met.** |

### Authorization, verified route by route

All four routes, read in the source rather than taken from the report:

| Route | `authenticate` | Role guard | `ARCHIVE_PATIENT_DIRECTORY` | `requireReverification` |
| --- | --- | --- | --- | --- |
| `POST /api/doctor/patients/:id/archive` | `doctorModuleRoutes.js:54` (router `.use()`) | `:55` `("DOCTOR","DOCTOR_SECRETARY")` **and** `:80` `("DOCTOR_SECRETARY")` | `:81` | `:82` |
| `POST /api/doctor/patients/:id/restore` | `:54` | `:55` **and** `:87` `("DOCTOR_SECRETARY")` | `:88` | `:89` |
| `POST /api/staff/patients/:id/archive` | `staffRoutes.js:32` (router `.use()`) | `:33` `("OPD_STAFF")` | `:43` | `:44` |
| `POST /api/staff/patients/:id/restore` | `:32` | `:33` `("OPD_STAFF")` | `:49` | `:50` |

- **Every one of the four carries all four controls.** This matches design.md
  "Contracts" exactly.
- **Can a DOCTOR reach any of them?** No. The two doctor-router routes are
  narrowed by `authorizeRoles("DOCTOR_SECRETARY")` (`:80`, `:87`), which throws
  403 before the permission check; the two staff routes are behind
  `authorizeRoles("OPD_STAFF")` (`staffRoutes.js:33`). Independently, a doctor
  holds no `ARCHIVE_PATIENT_DIRECTORY` grant — confirmed on the live database.
  D6's "two independent controls" holds.
- **Can a patient reach any of them?** No. A `PATIENT` fails both routers'
  `.use()` role guards before any route matcher runs. Verified by inspection
  only; no test covers it (F10).
- **Can an administrator reach them?** No, and this is correct per D5: `ADMIN`
  fails both routers' role guards, and does not hold the permission.
- Exactly four mount points exist; `grep` over `server/src/routes/` finds
  `archivePatientRecord` / `restorePatientRecord` registered nowhere else. The
  routers mount at `/api/doctor` and `/api/staff` (`server/src/app.js:76,78`).
- Middleware order is right: permission before reverification, so a caller
  lacking the permission gets a plain 403 rather than a pointless challenge; and
  reverification sits ahead of the controller, so it precedes Zod parsing and
  every write. `AppError`'s third argument lands in `details` (`AppError.js:7`),
  which is how the structured `code` reaches the client.
- Both id params are `z.string().uuid()` (`doctorModuleSchemas.js:242-244`,
  `staffSchemas.js:98-100`).

### Correctness of the directory filtering

Exhaustive check of the short-circuits, identical in both services
(`doctorModuleService.js:1831-1838`, `staffService.js:250-258`):

| `view` | `archivedIds` | Behaviour | Correct? |
| --- | --- | --- | --- |
| `ARCHIVED` | empty | returns `[]` immediately, no patient query | ✔ matches plan Phase 3 |
| `ARCHIVED` | non-empty | `id: { in: archivedIds }` | ✔ |
| default | empty | `{}` — no condition added at all | ✔ matches plan Phase 3 |
| default | non-empty | `id: { notIn: archivedIds }` | ✔ |

- **An archived patient cannot appear in either default list.** `archiveScope`
  is a sibling key of the existing `where` members, so Prisma ANDs it. There is
  no key collision that could drop it (verified against
  `buildPatientSearchWhere`, which never emits `id`). This holds on the searched
  path as well as the unsearched one, although only the unsearched path is
  tested (F10).
- **The `archive` field is absent, not null, under the default view.** Both
  serializers spread `...(archiveDetails ? { archive: … } : {})` and
  `archiveDetails` is `null` unless `view=ARCHIVED`
  (`doctorModuleService.js:1894`, `staffService.js:295-297`). The report's claim
  is accurate.
- `searchPatients(search, view = "ACTIVE")` keeps its old behaviour for its one
  caller when `view` is absent (`staffController.js:65`); `listDoctorPatients`
  reads `query.view === "ARCHIVED"`, so `undefined` means active. No caller
  regressed, and `test:patient` / `test:staff` passed unmodified.
- **`view=ARCHIVED` leaks nothing a role could not already see.** Neither
  service widens its scope under the archived view: the doctor query still
  requires `appointments: { some: { doctorId: doctor.id } }`
  (`doctorModuleService.js:1849`), so a doctor sees only archived patients who
  are already their own; the staff query still requires
  `user: { role: { code: "PATIENT" } }` (`staffService.js:261`). The only new
  fields are `reason`, `archivedAt` and `archivedByName`, which the spec's
  Privacy row approves ("plus the reason and actor"). `archivedByName` resolves
  to a staff member's own name or email, never a patient's
  (`patientArchiveService.js:53-62`). No new endpoint reports whether a person is
  a patient of the hospital.

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **major** (needs a user decision) | **The guards do not close the race the design says they close, and the plan's own stop point for exactly this was never triggered or reported.** `prisma.$transaction` is opened with no `isolationLevel`, so PostgreSQL READ COMMITTED applies (`server/src/config/prisma.js` sets no default). Under READ COMMITTED every statement takes a *fresh* snapshot and a plain `SELECT` takes no row or predicate lock, so a concurrent transaction may commit a check-in or post a bill between Guard A / Guard B and the upsert, and the archive still succeeds. Wrapping the guard reads in the transaction therefore buys **nothing** over running them outside it — the only thing the transaction adds is atomicity for a single `upsert`, which is already atomic. The repository already owns two mechanisms for this class of invariant and uses neither: `runSerializableTransaction` (`server/src/common/utils/transaction.js:7-25`) and `lockUserForUpdate` (`:31-38`, a real `SELECT … FOR UPDATE`). design.md "Failure path" ("Checking guards outside the transaction leaves a window … the exact race the feature is supposed to prevent") and `impl-1:96-99` both assert the window is closed; it is not. Plan 1 "Risks and stop points" says "If running the guards inside the transaction turns out to need a serializable isolation level … **stop and ask**" — the implementer neither asked nor reported it. Not a blocker: the guards are correct for every sequential case, the window is milliseconds wide, and the action is reversible and audited. But the harm it leaves is real and specific — a patient caught by the race is hidden from the front desk that still has to act on them, and Plan 2's automatic restore fires on appointment *creation*, not on a check-in of an existing appointment, so nothing un-hides them until a human notices. | `server/src/services/patientArchiveService.js:92` (transaction), `:104-111` (Guard A read), `:126-136` (Guard B read), `:148-167` (the write); claim at `design.md:118-122`; claim at `impl-1-archive-state-and-directory-filtering.md:96-99`; stop point at `plan-1-archive-state-and-directory-filtering.md:233-236` | Ask the user to choose, because the plan reserved this decision for them. **Option A** (closes the race): wrap the body of `archivePatient` in `runSerializableTransaction(prisma, …)` instead of `prisma.$transaction`. Note that the plan's parenthetical worry — "raising the isolation level on a path shared with booking" — does **not** apply: `archivePatient` opens its own transaction and booking's path is untouched. Retry on `P2034` comes free with the helper. **Option B**: accept the residual window, and correct `design.md` "Failure path" and the implementation report so neither claims the race is closed; record it as a known concurrency limitation in the spec's follow-ups. Either way the false claim must go — the next person reading design.md will otherwise trust a guarantee the code does not provide. |
| F2 | **major** | **AC5's permission half has no test: the only refusal scenario exercises the role guard, not the permission guard.** The test calls `POST /doctor/patients/:id/archive` as a `DOCTOR` and asserts 403. A `DOCTOR` is refused by `authorizeRoles("DOCTOR_SECRETARY")` at `doctorModuleRoutes.js:80`; the request never reaches `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")` at `:81`. The suite's other permission check (`:208-214`) asserts that `DOCTOR` holds no `rolePermission` row — a *seed* assertion, not a behavioural one. So **nothing proves that a caller holding the role but lacking the permission is refused**, which is precisely AC5's wording ("IF a user without `ARCHIVE_PATIENT_DIRECTORY` calls the archive or restore endpoint") and precisely plan task T1.9's ("doctor role **and permissionless caller** both refused") and T1.1's ("test asserts an unprivileged caller gets 403"). `impl-1:121` nonetheless lists AC5 as "covered by the new suite". This is the single security control the plan leans on hardest — a revocable permission (D5) — and its revocation is untested, so a wiring mistake in `authorizePermission` on these routes would not be caught. | `server/tests/integration/patient-directory-archive-flow.test.js:208-214` and `:420-438`; guard that is never reached at `server/src/routes/doctorModuleRoutes.js:81` and `server/src/routes/staffRoutes.js:43,49`; claim at `impl-1-archive-state-and-directory-filtering.md:121` | Add a scenario that deletes the `OPD_STAFF` → `ARCHIVE_PATIENT_DIRECTORY` `rolePermission` row, calls both `POST /staff/patients/:id/archive` and `POST /staff/patients/:id/restore`, asserts 403 on each and that no `Archive` row changed, then restores the grant in a `finally` so the shared local database is left as found. `authorizePermission` caches nothing, so no server restart is needed. |
| F3 | **major** | **Two of the four routes have no successful-path test, and `POST /doctor/patients/:id/restore` has no test of any kind.** The suite creates a `DOCTOR_SECRETARY` fixture with an assigned doctor (`:149-168`) and then never signs in as them — `authHeaders(secretaryEmail)` is never called, and my run logged exactly three `POST /api/auth/login` calls (staff, doctor, admin). The routes actually exercised are `/staff/patients/:id/archive` (400, 201, 409), `/staff/patients/:id/restore` (200) and `/doctor/patients/:id/archive` (403 only). `/doctor/patients/:id/restore` is called by no test in the repository. So the entire `DOCTOR_SECRETARY` half of D5 and D4 is unproven at runtime: if `doctorModuleRoutes.js:85-92` were pointed at the wrong handler, or the import at `doctorModuleController.js:51-54` were wrong, every test would still pass. Plan task T1.9 says "route guards on **all four** routes". | `server/tests/integration/patient-directory-archive-flow.test.js:149-168` (fixture never used), `:420-438` (the only doctor-router call); untested routes at `server/src/routes/doctorModuleRoutes.js:78-92` | Sign in as the secretary fixture and exercise the doctor-router pair end to end: `POST /doctor/patients/:id/archive` → 201, assert the patient leaves `GET /doctor/patients`, then `POST /doctor/patients/:id/restore` → 200 and assert they return. Four extra requests against a fixture that already exists. |
| F4 | **major** | **Every assertion about the doctor directory is vacuous, so AC2's and AC4's doctor halves are unproven.** `GET /doctor/patients` is called exactly once in the entire suite (`:293-299`), and in my run it returned `{"patients":[]}` — 15 bytes, an empty array. The assertion is `!doctorDefault.some(p => p.id === settledPatientId)`, which passes against an empty array for any reason at all: it would still pass if `listDoctorPatients` were broken to always return `[]`, or if the new `view` plumbing threw the result away. There is **no positive control** anywhere: no assertion ever confirms the patient *is* in the doctor directory, before archiving or after restore. By contrast the staff half has a real positive control (`:231-235`) and a real size delta in the log (18322 → 17182 → 18322 bytes). AC4 and task T1.5 both say "**both** directory endpoints"; only the staff one is asserted, after archive (`:287-291`), after restore (`:338-342`), after automatic restore (`:469-473`) and after the administrator restore (`:508-512`). Review 2 raised the same shape of gap as its F3 for AC10; it is also an AC2/AC4 gap for Plan 1, and worse here because this plan *owns* the filtering code. | `server/tests/integration/patient-directory-archive-flow.test.js:293-299` (the only doctor-directory assertion, against an empty list), `:333-342` (restore checks staff only); code under test at `server/src/services/doctorModuleService.js:1831-1838,1849,1891-1895` | In scenario 1 assert the patient **is** present in `GET /doctor/patients` before archiving (the fixture already gives them a `COMPLETED` appointment under the fixture doctor, so they qualify); keep the absence assertion after archiving; and add a presence assertion to scenario 8 after restore. Also call `GET /doctor/patients?view=ARCHIVED` once and assert the `archive` object is populated, since `doctorModuleService.js:1891-1895` is a separate serializer from the staff one and is currently never executed under the archived view. |
| F5 | minor | **`view=ARCHIVED` issues two independent reads of the same predicate, and they can disagree, producing `archive: null`.** `listArchivedPatientIds()` (`:35-42`) and `listArchivedPatients()` (`:64-80`) both select `entityType: "PATIENT", restoredAt: null`, and the directories call them back to back outside any transaction. A restore committed between the two leaves an id in `archivedIds` with no entry in the detail `Map`, so `archive: null` is serialized and AC3's reason, actor and date are missing for that row. It also means the archived view costs three queries, not the "one extra indexed read" design.md promises. | `server/src/services/doctorModuleService.js:1828` and `:1842`; `server/src/services/staffService.js:245` and `:258`; serializers at `doctorModuleService.js:1894` and `staffService.js:295-297` | Under the archived view, call `listArchivedPatients()` only and take the ids from the `Map`'s keys — one read serves both purposes and the two can no longer disagree. Keep `listArchivedPatientIds()` for the default view. If the two calls are kept, Plan 3's client must tolerate `archive: null`. |
| F6 | minor | **A doctor secretary may archive any patient id in the system, including patients outside their own directory.** `archivePatientRecord` passes the raw URL id straight to `archivePatient` with no scoping, while the read it sits next to **is** scoped to the secretary's doctor (`doctorModuleService.js:1849`). So a secretary can globally hide — from OPD staff and from every other doctor — a patient they cannot see or open themselves. D1 makes the archived state global and the spec nowhere requires the write to be scoped, so this is not a spec violation; the read/write asymmetry simply was not considered. A smaller side effect: a 404 "Patient record not found." distinguishes a real patient id from a non-existent one, which is a weak existence oracle, though unexploitable without guessing a v4 UUID, and `project.md`'s boundary concerns a *standing reporting* endpoint rather than this. | `server/src/controllers/doctorModuleController.js:169-174` and `:176-179`; the scoped read at `server/src/services/doctorModuleService.js:1849`; 404 at `server/src/services/patientArchiveService.js:96-98` | No code change required for this plan. Decide consciously: either scope the doctor-router archive and restore to patients with an appointment under the secretary's assigned doctor, or record in the spec's follow-ups that the global reach is intended. State the choice; do not leave it undiscussed. |
| F7 | minor | **The snapshot writes a second copy of the patient's name, contact number and date of birth into `Archive`, and nothing in Plan 1 reads it.** Plan Phase 2 justified it as "so the Archived list reads without a patient join", but `listArchivedPatients()` returns only `{ reason, archivedAt, archivedByName }` and both directories join `Patient` themselves. A repository-wide grep finds exactly one reader, `AdminArchivePage.jsx:95,103` — Plan 2's branch, which review 2's F1 shows is unreachable. Restoring does not clear it (`:199-202`), so a restored patient leaves durable duplicated identifiers behind. Mitigating: `Archive.snapshot` is a required `Json` column so *some* value must be stored, and `archiveUser()` snapshots the same way, so this is consistent precedent rather than a defect. | `server/src/services/patientArchiveService.js:27-33`, written at `:153` and `:163`; the non-reader at `:64-80`; the only reader at `client/src/pages/administrator/AdminArchivePage.jsx:95,103` | No code change required. Either correct the stated justification in the plan and report, or reduce the snapshot to the minimum once review 2's F1 is settled and it is known whether the Archives page will ever render it. |
| F8 | minor | **The unpaid-bill guard's relation coverage is exactly right; its status filter is narrower than the system's own notion of owing.** The two relations are provably the only paths: `PaymentRecord` has no `patientId` column and only the nullable `appointmentId` / `medicalRequestId` relations, and the guard's `OR: [{ appointment: { patientId } }, { medicalRequest: { patientId } }]` matches `listPatientPayments()` clause for clause. But `createPatientPayMongoCheckout` treats `["UNPAID","REJECTED"]` as payable, so a posted **`REJECTED`** bill is money the patient still owes and does **not** block archiving. D9 and AC8 both say `UNPAID` explicitly, so the implementation matches the spec — this is a spec gap, not an implementation one, raised so it can be decided rather than discovered. | `server/src/services/patientArchiveService.js:126-136` against `server/src/services/paymentService.js:909-916` (identical `OR`) and `:945-947` (`["UNPAID","REJECTED"]`); `server/prisma/schema.prisma` `model PaymentRecord` | No code change in this plan — changing it would contradict AC8 as approved. Add to the spec's Follow-ups: whether a posted `REJECTED` payment should also block archiving. |
| F9 | minor | **The new test file is 561 lines, past `project.md`'s hard limit of 500 and past this plan's own acceptance item "No file exceeds 500 lines".** The plan offered a split exactly to avoid this ("split point: after Phase 4, deferring the integration tests (Phase 5) to a follow-up part if the diff passes 400"); the implementer delivered phases 1-5 as one part at roughly 929 new lines, and the report does not mention the split point or the file size. Separately, Plan 1 added 29 and 25 lines to `doctorModuleService.js` (2125 lines) and `staffService.js` (913 lines), both already far over the limit — unavoidable for directory filtering, and noted only so it is on the record. | `server/tests/integration/patient-directory-archive-flow.test.js` (561 lines); `plan-1-archive-state-and-directory-filtering.md:18-20` and `:206`; `.agents/rules/project.md` Conventions | Split the suite along the seam the plan already drew — guards and validation in one file, directory filtering and views in another — or state plainly in the report that the limit was crossed knowingly and why. Note that the fixes for F2, F3, F4 and F10 will all add lines to this file, so the split is worth doing first. |
| F10 | minor | **Three cheap assertions are missing, each covering something the code gets right only by inspection.** (a) The archived exclusion is asserted only on the *unsearched* list; nothing asserts `GET /staff/patients?search=<archived name>` excludes them, even though search changes the page size from 200 to 20 and adds an `AND` sibling to `archiveScope`. (b) Scenarios 2, 9 and 10 assert 400/409 but none asserts that **no** `PATIENT_ARCHIVED` audit row was written — the property is unambiguous in the code (`writeAuditTrail` at `:170` sits strictly after `await prisma.$transaction` at `:92`) but nothing guards it against a later refactor that moves the audit inside. (c) No test calls any of the four routes as a `PATIENT` or unauthenticated; both are refused by the routers' `.use()` chains, verified by reading them only. AC1's "queue entries and payment records unchanged" is likewise unasserted — the before/after snapshot includes `{ user: true, appointments: true }` and nothing else. | `server/tests/integration/patient-directory-archive-flow.test.js:231-252` (search not covered), `:255-258` (snapshot too narrow), `:363-375` and `:404-416` (no audit-absence assertion); routers at `server/src/routes/doctorModuleRoutes.js:53-57` and `server/src/routes/staffRoutes.js:32-36` | Add: a search request that must not return the archived patient; an `auditTrail.count` of 0 for `PATIENT_ARCHIVED` after each refused archive; one unauthenticated call expecting 401; and `queue` plus `paymentRecord` to the before/after snapshot in scenario 3. |
| F11 | minor | **The report overstates the test chain and records three commands without real output.** `impl-1:70` says `npm run test` covers "all 18 suites"; the chain at `package.json:15` has **17** (16 before this plan added `test:directory-archive`). Review 2 raised the identical overstatement against `impl-2` as its F8, so this is the second occurrence. `npm run build`, `npm run test` and `npm run test:e2e` are recorded as bare "pass" with no output, which `AGENTS.md` ("Record real output, including failures") asks for. And the plan's third stop point — "Permission seeding on an existing database … Confirm this on the local database and record the real result; do not assume" — produced no recorded result; I confirmed it independently (see Checks), and it does work. | `impl-1-archive-state-and-directory-filtering.md:66-71` and `:78-84`; `package.json:15`; stop point at `plan-1-archive-state-and-directory-filtering.md:237-239` | Correct the suite count to 17, paste the real tail of each command, and record the seeding query and its result. |

Severity key: blocker = breaks a decision, security or data; major = acceptance
not met or wrong behaviour; minor = style or small risk (does not block a pass).

### Spec and decision conformance

- **D1** (global archived state): honoured. One `Archive` row per patient on the
  existing `@@unique([entityType, entityId])`, and both directories read the
  same ids.
- **D2** (nothing else changes): honoured. `archivePatient` and `restorePatient`
  write only `Archive` and `AuditTrail`; I read both functions end to end and
  there is no other write. No `Patient`, `User`, `Appointment`, `Queue` or
  `PaymentRecord` field is touched.
- **D3 / D4** (server side of the archived view and the restore endpoint):
  honoured for the staff endpoint, unproven for the doctor endpoint (F3, F4).
- **D5** (new `ARCHIVE_PATIENT_DIRECTORY`, default to `DOCTOR_SECRETARY` and
  `OPD_STAFF`, revocable): honoured, confirmed on the live database. Its
  enforcement is untested (F2).
- **D6** (a doctor gets no archive control): honoured server side by two
  independent controls, and the role control is tested. The client half is
  Plan 3's.
- **D7** (re-verification on both actions): honoured — mounted on all four
  routes, and Plan 1 correctly did **not** add itself to ADR 0001's exception
  list, exactly as the spec promised. Unprovable under `NODE_ENV=test` (AC11).
- **D8** (mandatory reason, ≤500 characters, stored, audited): honoured.
  `min(3).max(500)` matches `archiveUserSchema`, is trimmed before storage, and
  fits `Archive.reason` `VarChar(500)`.
- **D9** (active visit or posted unpaid bill blocks): honoured sequentially; the
  concurrency guarantee the design claims does not hold (F1). The "today only"
  scope is safe because `expirePastAppointments()` sweeps stale active statuses.
- **D12** (`PATIENT_ARCHIVED` / `PATIENT_RESTORED` through `writeAuditTrail`):
  honoured, including `newValues.automatic` on restore.
- The reason is stored and returned as plain JSON text and is never interpolated
  into an error message, matching design.md's instruction to treat it as text
  and never echo it toward a patient.
- No new dependency. No change to `server/prisma/schema.prisma`, no migration,
  no change to `queueOrderService.js`. The role/permission policy change is the
  one the approved spec asks for (D5), so no `project.md` "Ask first" gate was
  crossed un-asked.
- No new import cycle: `patientArchiveService.js` imports only `AppError`,
  `date`, `prisma`, `auditService` and `doctorService`, and nothing it imports
  reaches back into `doctorModuleService` or `staffService`.

### Scope check

Within the eleven tracked files the plan names, the diff is 153 insertions and
15 deletions — tight, and every insertion belongs to this plan. One exception,
and it is the whole of the deletion count:

- **`server/src/routes/doctorModuleRoutes.js` removes `requireReverification`
  from five pre-existing routes** that Plan 1 does not name:
  `PATCH /medical-requests/:id/release`, `POST /appointments/:id/payment`,
  `POST /medical-requests/:id/payment`, `PATCH /payments/:id/verify` and
  `POST /payments/:id/qr`. These are exactly the workflows that
  `.agents/decisions/0001-payment-release-reverification-exceptions.md`
  (**status: accepted**, 2026-10-02) approves, and its source feature folder
  `.agents/features/20261002-payment-release-reverification/` exists in the
  repository. I therefore attribute them to that feature, not to Plan 1. **This
  attribution cannot be proved from git**, because the index predates both
  features; it rests on the exact match between the five routes and the ADR's
  named actions. Flagged rather than passed over silently, because a removal of
  a reverification guard is the single most security-relevant line in this diff
  and it sits in the same unstaged hunks as Plan 1's additions. If the user did
  not intend those five removals, they are a security regression that this
  review's verdict does not cover.
- `package.json:15` (new suite in the `test` chain) and `server/package.json:33`
  (`test:directory-archive` script) are declared in the report and allowed by
  plan Phase 5.
- Plan 1 touches **no** client file, so none of the branch's ~60-file restyle is
  charged against it.
- The plan's "Do not touch `archiveUser()`, `restoreArchive()` or
  `listArchives()`" is honoured as far as attribution allows:
  `server/src/services/adminService.js` is modified in the working tree, but
  review 2 traced that change to Plan 2's `restoreArchive` extension and
  confirmed `listArchives()` unchanged, and I found no Plan-1-shaped edit in it.
- The two new files are untracked (`??`), never staged, so they are
  unambiguously new to this feature.

### Unverified manual and operational checks

- **AC11, the Clerk re-verification challenge, is unverified and cannot be
  verified by this or any suite.** `requireReverification` returns `next()`
  immediately when `isLegacyPasswordAuthEnabled()`
  (`server/src/middleware/auth.js:147-150`), and that is `nodeEnv === "test"`
  (`server/src/config/env.js:176-178`). Under `NODE_ENV=test` a route carrying
  the middleware is indistinguishable from one without it, so the plan's T1.10
  ("assert the middleware is mounted") is not something a test can do. **What a
  human must do**, against a real Clerk instance with `NODE_ENV` not `test`:
  sign in as an OPD staff member and as a doctor secretary, each with strict MFA
  satisfied at sign-in; wait out or clear the ten-minute reverification window;
  then call each of the four routes once and confirm that the response is the
  403 reverification challenge from `reverificationError("strict_mfa")` and that
  **no** `Archive` row and **no** `AuditTrail` row were written; then satisfy the
  challenge and confirm the same call succeeds, and that a second archive inside
  the ten-minute window needs no further prompt (D7's "one prompt covers a run").
  Until that is done, AC11 is unproven for all four routes.
- **Concurrency is unverified.** No test archives a patient while that patient is
  being checked in or billed, so F1 is reasoned from the isolation level in the
  code rather than observed. A manual two-session check would confirm it in
  minutes.
- **The doctor-router routes have never been exercised successfully**, by test or
  by hand (F3). The implementer's "Manual checks" section lists the status codes
  it watched, and every one of them is on the staff router.
- **No browser verification.** Correct for this plan: it has no client surface.
- The reviewer did not run `npm run test` in full, `npm run test:e2e` or
  `npm run build`; did not commit, push, merge or deploy; touched no non-local
  database beyond read queries and the local test database the suites use; and
  changed no application code, test, spec, plan, implementation report or
  `.agents/state/tasks.md`.

### Next step

`/sdd-implement` for a fix round, but **ask the user to decide F1 first** — the
plan reserved the isolation-level question for them, and the choice between
raising `archivePatient` to serializable and correcting the design's claim is
theirs, not the implementer's. F2, F3, F4 and F10 are all test work on one file
and should be done together, after the F9 split so the file does not grow
further past the hard limit. F5 is a small code change. F6, F7, F8 and F11 need
a decision or a sentence each, not code.

The authorization stack itself needs no change: all four routes carry
`authenticate`, the correct role guard, `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")`
and `requireReverification`, a doctor and a patient are each refused twice over,
and the permission is seeded and granted to exactly the two intended roles on the
live database. What is missing is proof, not controls — except for F1, where the
missing thing is the guarantee the design advertises.
