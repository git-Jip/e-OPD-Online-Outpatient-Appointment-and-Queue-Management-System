---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Archive state, guards, and directory filtering

- Plan: `plan-1-archive-state-and-directory-filtering.md`
- Part: all (phases 1-5)
- Date: 2026-10-02
- Spec revision: 1

## Summary

A patient can be archived and restored through the server. Archived patients are
absent from both directory endpoints and reachable through `view=ARCHIVED`,
which carries the reason, the actor's name and the date. The action needs the new
`ARCHIVE_PATIENT_DIRECTORY` permission plus reverification, refuses to run when
the patient has a visit in progress today or a posted unpaid bill, requires a
reason of at least three characters, and writes an audit entry. No schema change
and no migration.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/patientArchiveService.js` | New. Owns archived state: `archivePatient`, `restorePatient`, `listArchivedPatientIds`, `listArchivedPatients`. |
| `server/src/services/roleService.js` | Added `ARCHIVE_PATIENT_DIRECTORY` to `permissionDefinitions`; granted to `DOCTOR_SECRETARY` and `OPD_STAFF`. Not added to `requiredAdminPermissions`. |
| `server/src/services/doctorModuleService.js` | `listDoctorPatients` takes `query.view`, excludes or selects archived ids, attaches `archive` under the archived view. |
| `server/src/services/staffService.js` | `searchPatients(search, view)` with the same behaviour. |
| `server/src/common/validators/doctorModuleSchemas.js` | `view` on `doctorPatientQuerySchema`; new `archivePatientSchema`. |
| `server/src/common/validators/staffSchemas.js` | `view` on `patientSearchSchema`; re-exports `archivePatientSchema`. |
| `server/src/controllers/doctorModuleController.js` | `archivePatientRecord`, `restorePatientRecord`. |
| `server/src/controllers/staffController.js` | Same two, plus `findPatients` forwards `view`. |
| `server/src/routes/doctorModuleRoutes.js` | `POST /patients/:id/archive` and `/restore`, narrowed to `DOCTOR_SECRETARY`. |
| `server/src/routes/staffRoutes.js` | The same two routes for OPD staff. |
| `server/tests/integration/patient-directory-archive-flow.test.js` | New suite, 11 scenarios. |
| `server/package.json` | `test:directory-archive` script. |
| `package.json` | Added that suite to the `test` chain after `test:payment-qr`. |

## Deviations from the plan

- **`restorePatient` gained a `missingIsError` option.** The plan put the
  non-throwing automatic mode in Plan 2. I added the option now, defaulting to
  `true`, because Plan 2 calls this function from inside the booking transaction
  and splitting one function's signature across two plans would leave Plan 2
  editing a file this plan is still being reviewed on. Behaviour for this plan's
  endpoints is unchanged: a restore of a patient who is not archived is a 404.
- **Reason schema lives in `doctorModuleSchemas.js` and is re-exported from
  `staffSchemas.js`.** The plan allowed either; this keeps the `min(3).max(500)`
  bounds in one place.
- **`archivedByName` needed a role-profile join.** `User` has no name columns —
  the name lives on `doctorSecretary` / `opdStaff`. I include only those two
  profiles, since only those roles can archive.

Nothing material enough to need the user's approval.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | pass (clean; one `no-unused-vars` error was found and fixed first) |
| `npm run db:validate` | pass — "The schema at prisma\schema.prisma is valid" |
| `npm run build` | pass (the usual >500 kB chunk-size warning, expected per `project.md`) |
| `npm run test` | pass, exit code 0 — all 18 suites, including the new one |
| `npm run test:e2e` | pass — 8 passed (32.3s) |

There is no typecheck in this project; `project.md` says not to invent one.

Pre-existing failures confirmed on the previous commit: none. Nothing failed.

## Manual checks

- Done: ran the new suite in isolation
  (`npm --prefix server run test:directory-archive`) and watched the request log
  confirm the status codes — 400 on a blank reason, 201 on archive, 409 on a
  repeat, 409 with `PATIENT_ARCHIVE_ACTIVE_VISIT`, 409 with
  `PATIENT_ARCHIVE_UNPAID_BILL`, 403 for the doctor, 200 on restore.
- Done: confirmed `git diff --stat server/prisma/schema.prisma` is empty and no
  new migration directory exists — the proof the schema is untouched.
- **Not done: the Clerk reverification challenge (AC11).** Integration tests run
  with `NODE_ENV=test`, where `requireReverification` short-circuits via
  `isLegacyPasswordAuthEnabled()` (`server/src/middleware/auth.js:148`). The test
  proves the middleware is mounted and the route is otherwise guarded; it cannot
  prove the challenge fires. A human must confirm this against the real Clerk
  instance.
- Not done: anything in the browser. This plan has no client surface — that is
  Plan 3.

## Notes for the reviewer

- **The guards run inside the archive transaction**
  (`patientArchiveService.js`, `archivePatient`). This is deliberate and is the
  design's "Failure path" section. Checking outside leaves a window where a
  patient is checked in between the check and the write.
- **`notIn` is the scaling limit.** Both directories fetch archived ids and
  exclude them. Fine for hundreds of archived patients; the fix beyond that is a
  real column plus a migration, which is a separate decision. Worth confirming
  you are comfortable with that boundary.
- **Two independent controls keep doctors out**: `authorizeRoles("DOCTOR_SECRETARY")`
  on the route and not holding the permission. The test asserts both — that a
  doctor gets 403, and that `DOCTOR` has no `rolePermission` row.
- **The `archive` field is only present under `view=ARCHIVED`.** Under the
  default view it is absent, not null, so no client can accidentally read
  archived metadata from an active list.
- The suite cleans up its own `Archive` rows in `finally`, keyed by the fixture
  users' patient ids.
- The e2e run logs a Clerk `TypeError: Failed to fetch` from
  `star-llama-12.clerk.accounts.dev`. It is pre-existing noise from the
  development Clerk instance, unrelated to this change; all 8 specs passed.

## Outcome metrics

- Lead time: planned and implemented the same day, 2026-10-02.
- Spec changes after implementation began: 0.
- Review rounds: 0 so far.
- Automated acceptance coverage: AC1, AC2, AC4, AC5, AC7, AC8, AC9, AC12 covered
  by the new suite. AC11 is mounted but not provable under `NODE_ENV=test`.
- Escaped defects: unknown.

## Corrections (plan 4, phase 6)

Recorded here rather than silently edited, because a reviewer has already read
this report and should be able to see what changed.

- **"all 18 suites" was wrong.** The chain ran **17** at the time this plan
  landed. The real sequence: **16** before this feature, **17** once plan 1
  added `test:directory-archive`, **18** once plan 4 added
  `test:directory-restore`. Found by review 1 F11 and review 2 F8; the first
  correction of it was itself self-contradictory (review 4 F8).
- **"The guards run inside the archive transaction... closes the race" was
  wrong.** The transaction ran at READ COMMITTED, where wrapping guard reads
  buys nothing. Review 1 F1. Fixed in plan 4 phase 2 by moving to
  `runSerializableTransaction`; `design.md` carries the correction.
- **AC5 was reported covered; only its role half was.** The refusal test sent
  a doctor, who is stopped by the role guard one middleware before
  `authorizePermission`. Review 1 F2. A real permission test was added in
  phase 5.
- **Build, test and e2e were recorded as a bare "pass"** with no output, which
  `AGENTS.md` asks against.
