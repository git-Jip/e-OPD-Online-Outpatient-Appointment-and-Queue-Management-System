---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: changes-requested
risk: high-risk
---

# Review 4: Review fix round

- Plan: `plan-4-review-fixes.md`
- Spec: `spec.md` (revision 2)
- Design: `design.md`
- Reviewer: independent reviewer agent session, 2026-10-02
- Independent from implementation: yes. I wrote none of this code and edited no
  application file, test, spec, plan or implementation report during this
  review. The only file I created is this one. I did create and delete one
  throwaway Node script (`server/tmp-review-check.mjs`) to query the local
  database for the permission grant; it is gone and `git status` is clean of it.
- Baseline: **unavailable as a commit.** `HEAD` is `f53709b`, which contains
  neither `client/` nor `server/`. Everything in both trees is uncommitted; the
  git **index** holds a staged snapshot that predates plans 1-4 *and* predates a
  large unrelated restyle across roughly 60 client files. Where I say "baseline"
  below I mean `git show :<path>` (the index), and I say explicitly where
  authorship cannot be proved.
- Diff scope: the working tree against the index, restricted to the paths this
  plan claims, plus independent checks on `server/prisma/schema.prisma`,
  `server/prisma/migrations/`, the three directory host pages, the route files
  and `server/src/middleware/auth.js`.

## Round 1 (2026-10-02)

- Scope reviewed: all six phases of plan 4, and the disposition of all 28
  findings from reviews 1, 2 and 3.
- Verdict: **changes-requested** (one major, eight minor)

### Checks (run by the reviewer)

Every line below is output from this session.

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0. Banner only: `eslint client/src server/src server/scripts server/tests scripts tests playwright.config.js`. No findings. |
| `npm run db:validate` | **pass**, exit 0. `Loaded Prisma config from prisma.config.ts.` / `Prisma schema loaded from prisma\schema.prisma.` / `The schema at prisma\schema.prisma is valid 🚀` |
| `npm run build` | **pass**, exit 0. `vite v8.1.3`, 279 modules transformed, built in 2.44 s. `dist/assets/index-CsK6nvuq.js` 974.90 kB / gzip 259.02 kB, `dist/assets/index-CjC5eMMt.css` 83.48 kB / gzip 14.51 kB. Emits the chunk-size warning `project.md` records as expected, not a failure. PWA `generateSW`, 12 precache entries. **These are byte-for-byte the figures `impl-4` reports**, which is good evidence the implementer really ran it. |
| `npm --prefix server run test:directory-archive` | **pass**, exit 0. `Patient directory archiving, guards, permissions, directory filtering, and auditing are correct.` Run twice (once in the batch, once alone for full request logs); identical result. |
| `npm --prefix server run test:directory-restore` | **pass**, exit 0. `Patient directory restore paths - return visit, self-booking, secretary and administrator - are correct.` |
| `npm --prefix server run test:admin-utils` | **pass**, exit 0. `Administrator privileges, price rules, audit trail, backups, and archive restoration are correct.` Includes the `GET /api/admin/archives 200` + `PATCH /api/admin/archives/:id/restore 200` regression guard for a **USER** archive — the path phase 3 changed. |
| `npm --prefix server run test:admin` | **pass**, exit 0. `Administrator user creation, doctor secretary access, role assignment, filtering, RBAC, status control, and auditing are correct.` Exercises `GET /api/doctor/patients` with and without `records`/`search` — the other query builder phase 1/plan 1 touched. |
| `npm --prefix server run test:patient` | **pass**, exit 0. `Patient profile, automatic clinic queueing, appointment expiry, medical requests, cancellation, and queue viewing are correct.` Booking regression guard. |
| `npm --prefix server run test:staff` | **pass**, exit 0. `Staff intake and secretary-owned queue and priority workflows are correct.` Walk-in / queue regression guard. |
| `npm run test` (full chain) | **not run by me.** The caller made it optional and the eight targeted suites above cover this plan. I therefore cannot vouch for `impl-4`'s "18 suites chained; 17 print a success banner" — I only confirmed the chain *contains* 18 entries (`package.json`). |
| `npm run test:e2e` | **not run by me**, at the caller's instruction. The caller reports 8 passed. I cannot vouch for it. |

No typecheck step exists in this repository and none was invented.

Phase 2's stop point ("if serializable causes P2034 retries to surface in
unrelated suites, stop and report") did not trigger: no P2034 or retry noise
appeared in any of the eight suites.

### Independent verification the caller asked for

| Claim | Verified how | Result |
| --- | --- | --- |
| `git diff -- server/prisma/schema.prisma` is empty | ran it | **empty** (0 lines). The staged/HEAD diff is 985 lines only because the whole file is newly added relative to `HEAD`; the working tree matches the index exactly. |
| No new migration | `ls server/prisma/migrations` + `git status --porcelain \| grep '^??'` | **confirmed.** Newest is `20260925150000_fix_patient_contact_normalization`; no migration directory is untracked. |
| No feature file over 500 lines | `wc -l` on all 23 files this feature touches or adds | **confirmed.** Largest are `patient-directory-archive-flow.test.js` 493, `patient-directory-restore-flow.test.js` 353, `PatientRecordModal.jsx` 252, `patient-directory-archive-fixtures.js` 195, `PatientDirectoryPage.jsx` **423**. Pre-existing over-limit files plan 1 only added to: `doctorModuleService.js` 2125, `adminService.js` 1123, `staffService.js` 913 — on the record since review 1 F9, not this plan's to fix. |
| `ARCHIVE_PATIENT_DIRECTORY` granted to exactly DOCTOR_SECRETARY and OPD_STAFF after the suites run | direct Prisma query against the local database, after all eight suites | **confirmed.** `ARCHIVE_PATIENT_DIRECTORY granted to: DOCTOR_SECRETARY, OPD_STAFF`. Description is the feature's own wording. The permission-revocation test left nothing behind. |
| Teardown leaves no archive rows | same query | **confirmed.** `PATIENT archives: total 0 unrestored 0`. Three `USER` archive rows remain from other suites — pre-existing, unrelated. |
| No other transaction's isolation level changed | `diff <(git show :<path>) <path>` on `walkInService.js`, `appointmentService.js`, `doctorModuleService.js`, `staffService.js`, `transaction.js`; plus a repository-wide grep for `isolationLevel` and `runSerializableTransaction` | **confirmed.** `transaction.js` is byte-identical to the index. `walkInService.js` and `appointmentService.js` carry only the restore hook and comment text; neither gained or lost an isolation level. The only new `runSerializableTransaction` call site is `patientArchiveService.js:108`. |
| `listArchives()` keeps `take: 200` and the ordering | read `adminService.js:1037-1064` and diffed it | **confirmed.** `orderBy: { archivedAt: "desc" }`, `take: 200`, unchanged. Only the `where` clause was deleted and a comment added. |

### Phase-by-phase verdict

**Phase 1 — pure move: verified for the client, unprovable for the test
support module.**

I reconstructed what I could and compared it line by line.

- The four formatters in `client/src/utils/patientDirectory.js:5-33` are
  byte-identical to the index copy at `PatientDirectoryPage.jsx:7-34`.
- The record-modal extract is a genuine pure move. I diffed index lines 37-280
  against `PatientRecordModal.jsx:9-252`: **every single difference is a
  class-name substitution from the branch restyle** (`slate-*` → `hairline` /
  `ink-soft` / `canvas-soft`, `font-black` → `font-semibold`, dropped
  `shadow-*`) **plus the added `export` keyword.** No prop, no condition, no
  JSX structure, no handler, no ordering changed. Component order
  (`DetailRow`, `RecordSection`, `LatestVisitRow`, `LatestVisitSummary`,
  `VisitHistory`, `PatientRecordModal`) is preserved.
- The row extract diff is fully explained: the restyle, plan 3's own
  restructure (one `<button>` → a `<div>` with the record button and `{action}`
  as siblings; the archived detail line; the chevron that replaced the "View
  record" label, which the spec records as already done before this feature),
  and phase 4's `formatLongDate`. Nothing unaccounted for.
- The page is 423 lines and imports both extracts; no duplicated formatter
  remains.
- `server/tests/run-integration-test.js` takes an explicit file path argument
  (`tests/run-integration-test.js tests/integration/<file>`) and the npm scripts
  name each suite individually, so the new `integration/support/` directory is
  never executed as a suite. The plan's stop point did not need to fire.
- **What I cannot prove:** the test-fixture extract. The pre-split 561-line
  suite is untracked and no longer exists anywhere, so the support module's own
  claim ("Pure move: the statements are unchanged, only their home and their
  inputs are", `patient-directory-archive-fixtures.js:7-8`) is unverifiable. The
  suite passes, which is the plan's stated check, but that is weaker than the
  comment asserts.

**Phase 2 — the code change is right; the claim about it is still wrong. See
F1.** `patientArchiveService.js:108` really is
`runSerializableTransaction(prisma, …)` with both guards and the upsert inside
it, and no other transaction moved. But serializable on one side does not close
a race against a counterparty that is not serializable, and both of the writers
that create the two blocked conditions are plain `prisma.$transaction`. Detail
in F1.

**Phase 3 — genuinely done, and AC13 genuinely reachable.**
`listArchives()` no longer filters; `restoreArchive()` branches to
`restorePatient` for `entityType: "PATIENT"`. The integration proof is real and
not a shortcut: `patient-directory-restore-flow.test.js:185-210` takes the
archive id from `GET /admin/archives` (logged `200 - 2535` in my run), asserts
the row is a `PATIENT` row with a renderable `snapshot.name` and a `reason`,
then `PATCH /admin/archives/:id/restore` (logged `200`), then asserts the
patient is back in **both** directories (`GET /doctor/patients 200 - 1174`) and
that the newest audit row is `PATIENT_RESTORED` with `automatic: false`. That
last assertion cannot pass vacuously: the previous `PATIENT_RESTORED` row for
the same patient carries `automatic: true`, so a no-op restore would fail it.
Only `USER` and `PATIENT` archive rows exist anywhere in the codebase (grep over
every `archive.create`/`archive.upsert` site), so dropping the filter exposes no
third type. AC14's five wording sites are all fixed, and the page gained a
real improvement the plan did not ask for: the detail line used to print
`undefined · undefined` for a patient row and now branches on `entityType`.
Two side effects: F5 (`take: 200` is now shared) and F6 (a sixth "user
accounts" string the plan's five-site list missed).

**Phase 4 — resolves review 3 F2 properly, and introduces one small new
defect.** `archiveError` is dialog-local (`PatientDirectoryPage.jsx:54`) and
rendered inside the dialog body at `:361-368` with `role="alert"`, above the
Reason field. `FormDialog` portals to `document.body` and the overlay is
`z-[85]`, so the message is inside the scrim, not under it; it is a plain `<p>`
with no `toast-dismiss` animation, so a repeated identical failure stays
visible — which was the worst half of F2. The dialog stays open on failure
(`confirmArchive`'s catch never clears `archiveTarget`, `:147-149`). The
cancelled-reverification message is covered: `describeArchiveFailure` falls
through to `getSensitiveActionError`
(`useReverifiedAction.js:61-65` → "Verification was cancelled. The action was
not completed.") and lands in the same dialog-local state. Page-level `error`
keeps its old job for the two failures that happen with no dialog open:
`restore()` at `:165` and `refreshPatients()` at `:75`. The toast's `z-50` was
correctly left alone. The new defect is F4 (stale error after the in-form
Cancel).

**Phase 5 — the strongest part of this round, with two named gaps.**

- *Positive control (review 1 F4, T4.9) is real.* In my run the first
  `GET /api/doctor/patients` returned **924 bytes** and the post-archive call
  returned **15 bytes** (`{"patients":[]}`), so
  `doctorBefore.some(...)` at `:137-140` passes against a non-empty list and
  `doctorBefore.length > doctorDefault.length` at `:211-214` is 1 > 0. This is
  no longer vacuous. **But** `GET /doctor/patients?view=ARCHIVED` is still
  called by no test in the repository, so the doctor-side archived serializer
  (`doctorModuleService.js:1891-1894`) and its empty-set early return
  (`:1831-1833`) remain unexecuted — the half of F4 the required fix also asked
  for. See F3.
- *Permission test (review 1 F2, T4.10) exercises the right guard.* The caller
  is `OPD_STAFF`, so `authorizeRoles("OPD_STAFF")` and the router's
  `authorizePermission("OPD_OPERATIONS_ACCESS")` both pass
  (`staffRoutes.js:31-34`); only the route-level
  `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")` (`staffRoutes.js:44`) can
  refuse it. Proved by response size, not by reading: the doctor refusal logs
  `403 - 61` ("You do not have permission to access this page.",
  `auth.js:166-173`) and the permission refusal logs `403 - 72` ("Your role does
  not have permission to perform this action.", `auth.js:176-200`). Two
  different middlewares, two different bodies. `authorizePermission` queries
  Prisma per request and caches nothing, so no restart is needed.
- *That test cannot corrupt the local database.* `grant` is read with
  `findUniqueOrThrow` **before** the `try` (`:400-402`), so a failure to read it
  never reaches the delete; the `finally` upserts rather than creates
  (`:421-429`), so cleanup cannot itself become a second error; and I confirmed
  the grant is intact afterwards with a direct query. The only residual risk is
  the process being killed between the delete and the `finally`, which is
  inherent and acceptable.
- *Self-booking auto-restore (review 2 F2, T4.11) really drives
  `bookPatientAppointment`.* It is an HTTP `POST /patient/appointments` as the
  booker (logged `201 - 767`), not a service call, with
  `bookingPath: "SCHEDULE"` and a purpose-built patient, schedule and login.
  The audit assertion is scoped to `bookerPatientId`, a patient that exists
  only in this scenario, so the `automatic: true` row can only have come from
  that booking. Not tautological.
- *The two suites do not interfere.* Distinct prefixes (`dir-archive-<stamp>`
  vs `dir-restore-<stamp>`), distinct fixture doctors, distinct walk-in slots
  (09:00 vs 11:00 under different doctors), and each `finally` calls
  `cleanUpFixtures` with its own prefix and doctor id. They ran back to back in
  both orders I tried, cleanly, and left zero `PATIENT` archive rows. One sharp
  edge: F7.
- *No tautological assertion found.* I checked every new `assert` in both
  suites. The two that look like they might be comparing a value with itself
  (`afterSnapshot.user.status === beforeSnapshot.user.status`,
  `auditTrail.count(...) === auditsBefore`) read the database twice around the
  action under test, so they fail if the action changes what they guard. The
  `assert.equal(doctorGranted, null)` seed assertions are weak but were already
  flagged as such by review 1 and are now accompanied by a real behavioural
  test.
- *Gap:* the AC1 snapshot was **not** widened. See F2.

**Phase 6 — the corrections are substantive and almost all accurate.** The
`walkInService.js` comment now says the transaction is single-attempt
(`:262-266`), which matches the code (`prisma.$transaction` at `:220`, no
retry, no isolation level). The snapshot comment
(`patientArchiveService.js:26-33`) now states the real reason and names the
false one it replaced; phase 3 made it true by giving the snapshot a reader, and
the restore suite asserts that reader's input (`snapshot?.name`). Corrections
were appended to `impl-1`, `impl-2` and `impl-3` rather than silently edited,
which is the right call. `impl-4`'s note that `formatLongDate` reaches
`archivedAt` only through its fallback branch is exactly right: `"…T…"` makes
`day` `NaN`, so `date.js:19-23` falls to `new Date(value)`. Two inaccuracies
remain: F8.

### Acceptance

Plan 4 claims no acceptance criteria of its own; it makes plans 1-3's claims
true. This is the state of every criterion **after** this round, judged against
code and against tests I ran myself.

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC1 | partly proven | `patientArchiveService.js:164-183` writes only `Archive`. Test asserts account status, soft-delete and appointment count unchanged (`patient-directory-archive-flow.test.js:181-195`). **"queue entries and payment records unchanged" is still unasserted** — F2. |
| AC2 | **yes** | Staff: `18322 → 17182` bytes. Doctor: `924 → 15` bytes, with a real positive control. `staffService.js:242-262`, `doctorModuleService.js:1827-1851`. |
| AC3 | staff half proven, doctor/secretary half unproven | `GET /staff/patients?view=ARCHIVED 200 - 1277` with reason, date and `archivedByName: "Front Desk"` asserted (`:217-228`). The doctor/secretary archived view has no test at all — F3. No client test runner, so the rendering half is unproven on both. |
| AC4 | **yes, both endpoints** | Staff `:253-257`; doctor after the administrator restore (`patient-directory-restore-flow.test.js:216-223`). |
| AC5 | **yes, both halves** | Role half: `403 - 61` (`:335-342`). Permission half: `403 - 72` after revoking the grant (`:403-416`). The restore route's permission half is still untested — F3. |
| AC6 | code-proven, runtime unproven | `DoctorPatientsPage.jsx` passes neither `archivePatient` nor `restorePatient`, so `canArchive` is false (`PatientDirectoryPage.jsx:26`) and `action` is `null` (`:327-343`); the Archived filter is unconditional (`:236-257`). No client test runner. |
| AC7 | **yes** | `409` + `PATIENT_ARCHIVE_ACTIVE_VISIT` (`:278-290`). |
| AC8 | **yes, as written** | `409` + `PATIENT_ARCHIVE_UNPAID_BILL` (`:319-331`). The `REJECTED` gap is a spec gap, deliberately deferred. |
| AC9 | **yes** | `400` and `archive.count === 0` (`:149-163`). |
| AC10 | **yes, both halves** | Walk-in (`restore-flow:142-167`) and self-booking (`:299-338`), both asserting `automatic: true`. |
| AC11 | **unprovable here** | `requireReverification` returns early under legacy password auth (`auth.js:147-151`), which is the test harness. Mounted on all four routes. Needs a human against a real Clerk instance with strict MFA. |
| AC12 | **yes** | `PATIENT_ARCHIVED` with the reason (`:231-235`); `PATIENT_RESTORED` with `automatic` false/true (`:258-266`, `restore-flow:159-167`, `:226-235`). |
| AC13 | **yes** | Id taken from `GET /admin/archives`, restore succeeds, patient returns to both directories (`restore-flow:184-223`). The entity type is labelled on the page (`AdminArchivePage.jsx:103-106`, renders "Patient · <contact>"). |
| AC14 | code-proven, runtime unproven | All five sites fixed: `adminController.js:192-193`, `AdminArchivePage.jsx:45`, `:63-65`, `:83-84`, `:139-141`. A sixth site elsewhere still misdescribes the page — F6. |

### Traceability

| Task | Closes | Evidence | Result |
| --- | --- | --- | --- |
| T4.1 | r3 F1 | `PatientDirectoryPage.jsx` 423 lines; modal extract diffed as a pure move | **met** |
| T4.2 | r1 F9 | 493 + 353 + 195, all under 500; both suites pass | **met** (purity of the fixture move unprovable) |
| T4.3 | r1 F1 | serializable in source **yes**; `design.md` corrected but still overstated | **partly met** — F1 |
| T4.4 | r2 F1, AC13 | `GET /admin/archives` returns the patient archive; restore works | **met** |
| T4.5 | r2 F5, AC14 | five sites fixed, read by me | **met** (sixth site: F6) |
| T4.6 | r3 F2 | dialog-local error inside the portal, no auto-dismiss, dialog stays open, cancellation covered | **met** (F4 is a new, separate defect) |
| T4.7 | r3 F3, F4 | `formatLongDate` at `PatientDirectoryRow.jsx:60`; fallback throws at `PatientDirectoryPage.jsx:31-33` | **met** |
| T4.8 | r1 F3 | secretary login `200 - 622`, then `/doctor/patients/:id/archive 201` and `/restore 200` | **met** |
| T4.9 | r1 F4 | 924 bytes before, 15 after; `doctorBefore.length > doctorDefault.length` | **met** for the default view; archived view still uncovered — F3 |
| T4.10 | r1 F2, AC5 | `403 - 72` from `authorizePermission`, grant restored | **met** (restore route uncovered — F3) |
| T4.11 | r2 F2 | real `POST /patient/appointments 201`, `automatic: true` | **met** |
| T4.12 | r2 F3, F4 | id from the API; `PATIENT_RESTORED`, `automatic: false`; both directories | **met** |
| T4.13 | r1 F10 | three of the four assertions added | **partly met** — F2 |
| T4.14 | r1 F7, F11; r2 F7, F8; r3 F7 | comments and three reports corrected | **met** (two inaccuracies: F8) |

### Disposition of the 28 prior findings

**Genuinely closed — 15.**

| From | Finding | How I verified it |
| --- | --- | --- |
| r1 F3 | secretary never signed in; `/doctor/patients/:id/restore` untested | request log: login `200 - 622`, archive `201`, restore `200` |
| r1 F7 | snapshot written with a false justification | comment rewritten (`patientArchiveService.js:26-33`); phase 3 gave it a reader; the restore suite asserts `snapshot?.name` |
| r1 F9 | 561-line test file | 493 + 353 + 195 |
| r1 F11 | report overstated the chain, no real output | corrections appended to `impl-1`; `impl-4` records real build figures that match mine byte for byte (one garbled sentence — F8) |
| r2 F1 | `listArchives()` filtered to USER; AC13 unreachable | filter gone, `take`/ordering intact, integration proof from the API |
| r2 F5 | administrator told a user account was restored | all five sites fixed and read |
| r2 F6 | new conflict surface not reported | recorded in `impl-2`'s corrections |
| r2 F7 | two wrong justifications | `walkInService.js:262-266` corrected; `impl-2` reasoning corrected |
| r2 F8 | suite count / no real output | corrected |
| r3 F1 | 761 lines | 423 |
| r3 F2 | refusal rendered under the scrim | dialog-local state inside the portal; no auto-dismiss; dialog stays open; cancellation covered |
| r3 F3 | `toLocaleDateString` | `formatLongDate(archive.archivedAt)` |
| r3 F4 | no-op fallback resolved | now throws |
| r3 F7 | `impl-3`'s "deliberately unchanged" claim | corrected, with the attribution limits stated |
| r3 F8 | pre-existing items; `review-1` missing from the folder | all three reported; `review-1-*.md` is present |

**Closed as a conscious deferral, recorded — 7.** r1 F5 (two reads can
disagree; I confirmed the client tolerates `archive: null` —
`PatientDirectoryRow.jsx:26,57`, so the deferral is safe), r1 F6 (secretary
write not doctor-scoped), r1 F8 (`REJECTED` payments), r2 F3 (doctor-directory
assertion at the auto-restore: **not** added where the finding asked, but the
same exclusion path is now asserted for the same patient after the
administrator restore, `restore-flow:216-223`, which covers the stated risk),
r2 F9 (patient as their own restorer), r3 F5 (flow content in `<button>`),
r3 F6 (no archived glyph). Two of these (r1 F6, r1 F8) asked for a line in the
spec's Follow-ups which was never added — F9.

**Closed with a named sub-item missing — 4.**

- r1 F2: the required fix said "calls **both** `archive` and `restore`, asserts
  403 on each **and that no `Archive` row changed**". Only `archive` is called,
  and no archive-row assertion follows. F3.
- r1 F4: the second half ("call `GET /doctor/patients?view=ARCHIVED` once and
  assert the `archive` object is populated") was not done. F3.
- r2 F2: sub-item (c) ("exactly one `PATIENT_RESTORED` row was written for that
  booking and `Archive.restoredAt` is set once") was not asserted. F3.
- r2 F4: "and that no `USER_RESTORED` row was written for that entity id" was
  not asserted. F3.

**NOT closed — 2.**

- **r1 F1 is not closed.** Its required fix ended "Either way the false claim
  must go." The claim did not go; it was replaced by a narrower claim that is
  also false. F1.
- **r1 F10 is not closed.** One of its four assertions is missing. F2.

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **major** (needs a user decision) | **Review 1 F1 is not closed: `design.md` still asserts a guarantee the code does not provide, and so does this round's summary.** The code change is correct and approved — `patientArchiveService.js:108` runs the guards and the upsert inside `runSerializableTransaction`, and no other transaction moved. But PostgreSQL's serializable snapshot isolation only tracks read/write dependencies **among concurrent serializable transactions**; a writer running at READ COMMITTED takes no part in that monitoring, so it neither aborts nor causes the serializable reader to abort. Both of the writers that create the two conditions the guards check are plain `prisma.$transaction` with no `isolationLevel`, i.e. READ COMMITTED (`server/src/config/prisma.js` sets no default): **(a)** `registerWalkInVisit` creates an appointment with `status: "CHECKED_IN"` for today — exactly Guard A's predicate — inside `prisma.$transaction` at `walkInService.js:220`; **(b)** every posted-bill writer — `paymentService.js:334,625,745,883` and `staffOperationsService.js:428,610,746` — is likewise plain. So the window review 1 described is still open against the walk-in counter and against bill posting, which are the two most likely counterparties in practice. What phase 2 *did* close is the check-in-to-queue and in-consultation transitions, which are already serializable (`doctorModuleService.js:1108,1223,1461`, `staffService.js:418,724`). `design.md:131-135` nonetheless states flatly that "a check-in or posted bill committing between a guard read and the upsert now makes one of the two transactions fail and replay from a fresh snapshot", and `impl-4:20-21` says "The archive race is closed by isolation rather than by assertion". Both are overstated, and plan 4's own Acceptance item "`design.md` no longer asserts a property the code does not have" is therefore unmet. This is the third round in which this property has been claimed and not held. Mitigating, and why this is major and not a blocker: the window is milliseconds wide, the action is reversible and audited, and the honest version of the claim is a two-sentence edit. | claim at `.agents/features/20261002-patient-directory-archive/design.md:118-143` (especially `:131-135`); claim at `impl-4-review-fixes.md:20-21` and `:99-101`; serializable side at `server/src/services/patientArchiveService.js:96-108`; READ COMMITTED counterparties at `server/src/services/walkInService.js:220` with the write at `:244`, and `server/src/services/paymentService.js:334,625,745,883`, `server/src/services/staffOperationsService.js:428,610,746`; no default at `server/src/config/prisma.js:5-7` | Ask the user to choose; the code option touches paths plan 4 put out of bounds. **Option A (documentation only, no code):** rewrite `design.md` "Failure path" to say what is actually true — serializable closes the window against the queue/consultation transitions, which are themselves serializable, and leaves it open against `registerWalkInVisit` and the bill-posting paths because SSI needs both sides; record the residual window in the spec's Follow-ups. Correct `impl-4`'s two sentences the same way. **Option B (closes it for real):** take the same lock from both sides, which is the second mechanism review 1 named and which this repository already owns — `lockUserForUpdate` (`server/src/common/utils/transaction.js:33-39`) on the patient's `User` row in `archivePatient`, `registerWalkInVisit` and the bill-posting paths. That is a change to shared workflows and needs the user's approval and its own plan. Either way, **do not leave the claim as written.** |
| F2 | minor | **Review 1 F10 is not closed: AC1's "queue entries and payment records unchanged" is still only inspected, not asserted.** The before/after snapshot still reads `include: { user: true, appointments: true }` on both sides, exactly as review 1 found it. `Patient` has a `queues Queue[]` relation (`server/prisma/schema.prisma`, `model Patient`), so `queues: true` was a one-word addition, and payment records need one extra `paymentRecord.count` with the same `OR` the guard uses. Plan 4 listed this explicitly ("AC1's 'queue entries and payment records unchanged' is actually asserted rather than inspected") and T4.13 claims "the four missing assertions"; three were added. `impl-4` neither reports it as done nor lists it under "Deliberately not fixed", so it is the one finding in this round that is silently neither. | `server/tests/integration/patient-directory-archive-flow.test.js:166-169` and `:177-180`; plan item at `plan-4-review-fixes.md:172-173`; `model Patient` relation list in `server/prisma/schema.prisma` | Add `queues: true` to both `include` blocks and assert the count is unchanged, plus a `prisma.paymentRecord.count({ where: { OR: [{ appointment: { patientId } }, { medicalRequest: { patientId } }] } })` before and after. Four lines. |
| F3 | minor | **Four named sub-items of prior findings were dropped without being reported.** (a) Review 1 F2 asked for the permission test to call **both** `/staff/patients/:id/archive` and `/staff/patients/:id/restore` and to assert no `Archive` row changed; only `archive` is called and no row assertion follows — the restore route's permission guard (`staffRoutes.js:50`) is still never exercised. (b) Review 1 F4 asked for one `GET /doctor/patients?view=ARCHIVED` call asserting the `archive` object is populated; no test in the repository calls it, so `doctorModuleService.js:1891-1894` (a serializer distinct from the staff one) and the empty-set early return at `:1831-1833` have never executed, and AC3's doctor/secretary half has no coverage of any kind. (c) Review 2 F2 asked the self-booking test to assert exactly one `PATIENT_RESTORED` row and `restoredAt` set once. (d) Review 2 F4 asked the administrator-restore test to assert no `USER_RESTORED` row was written for that entity id — the exact regression it was guarding against. Each is two or three lines against fixtures that already exist. | (a) `patient-directory-archive-flow.test.js:403-416`, untested guard at `server/src/routes/staffRoutes.js:48-53`; (b) no call site; code at `server/src/services/doctorModuleService.js:1831-1833,1891-1894`; (c) `patient-directory-restore-flow.test.js:329-338`; (d) `patient-directory-restore-flow.test.js:226-235` | Add the four assertions, or state in the report which were dropped and why. Do not leave them silently absent after three rounds of "reported as covered when it was not". |
| F4 | minor | **A stale archive refusal re-appears on the next patient's dialog.** The dialog's own Cancel button clears `archiveTarget` and `archiveReason` but **not** `archiveError`; only the `onClose` path clears all three. So: open the dialog for patient A, hit a `PATIENT_ARCHIVE_UNPAID_BILL`, press **Cancel**, then press Archive on patient B — the dialog opens with "This patient still has an unpaid bill. Settle or cancel it first." already showing, about a patient it does not apply to. `confirmArchive` clears it on submit (`:138`), so it is transient, but a staff member reading it would reasonably abandon a perfectly legal archive. `changeView` has the same omission (`:124-130` clears `message` and `error` but not `archiveError`). This is new code from phase 4 and the same class of defect — a refusal shown in the wrong place — that phase 4 existed to fix. | `client/src/pages/common/PatientDirectoryPage.jsx:392-401` (Cancel handler, missing `setArchiveError("")`), `:124-130` (`changeView`), set at `:149`, cleared correctly only at `:352-356` | Add `setArchiveError("")` to the in-form Cancel handler, and clear it when a dialog is opened (`:337`). One line each. |
| F5 | minor | **Dropping the `entityType` filter makes `take: 200` a shared budget, and nothing analyses that.** `listArchives()` still returns `take: 200` ordered by `archivedAt desc`, but patient archives now compete for those 200 rows with user archives, and the page has no pagination, no entity-type filter and no total count (`AdminArchivePage.jsx:87-147`). Patient archiving is meant to be routine — the spec's Problem statement is a directory that "grows without bound" — while user archiving is rare, so past 200 rows an administrator's only view of user archives silently loses its oldest entries. That is a regression to existing `USER` behaviour, caused by phase 3. It is a *consequence* of spec r2 D11 rather than a contradiction of it, so I am not re-litigating the decision — but it is the one side effect of dropping the filter that no spec, design, plan, implementation report or review has looked at, and the caller asked specifically. | `server/src/services/adminService.js:1042-1049`; page with no filter or pagination at `client/src/pages/administrator/AdminArchivePage.jsx:87-147`; three leftover `USER` rows already present in my local database | No code change in this plan. Record it in the spec's Follow-ups: whether the Archives page needs an entity-type filter or pagination now that it holds two types sharing one 200-row page. |
| F6 | minor | **A sixth "user accounts" string, outside the plan's five-site list, still misdescribes the Archives page.** The administrator dashboard's Archives tile reads "Review and restore archived user accounts." It is the control that *leads to* the page the round just taught to hold patient archives. AC14 is about describing a restored patient archive, so this does not breach it, and plan 4 enumerated exactly five sites, so the implementer followed the plan — but it is the same defect class phase 3 set out to remove, and it is now the only remaining place where the product tells an administrator the Archives page is accounts-only. Separately: `MANAGE_ARCHIVES` is still described as "Archive and restore user accounts." (`roleService.js:52`), which the spec's Follow-ups already flag, so that one needs nothing here. | `client/src/pages/administrator/AdminDashboard.jsx:62`; already-flagged sibling at `server/src/services/roleService.js:52` | One-line wording change, e.g. "Review and restore archived accounts and patient records.", or record it as a follow-up with the `MANAGE_ARCHIVES` rename. |
| F7 | minor | **The shared teardown deletes rows it does not own.** `cleanUpFixtures` selects fixture users by `email startsWith <prefix>` **or** `email startsWith "walkin." AND accountOrigin: "STAFF_REGISTERED"` — the second clause is global, not prefix-scoped. It then deletes those users and every `AuditTrail` row whose `actorUserId` is among them. Run sequentially, as the chain does, this is merely over-eager cleanup of other suites' leftovers. But phase 5 turned one suite into two that share this function, and if the two are ever run concurrently (two terminals, or a future parallel runner) suite A's teardown will delete suite B's walk-in patients mid-run. The support module calls itself a pure move, so I cannot tell whether this clause pre-existed — it was unreviewable before the extract and is reviewable now. | `server/tests/integration/support/patient-directory-archive-fixtures.js:117-140` (the `walkin.` clause at `:122`, audit delete at `:137-139`) | Scope the second clause to this suite's own walk-ins — the walk-in emails are generated from the suite's `stamp`, so `startsWith("walkin.")` can be narrowed, or the patient ids can be collected as they are created. At minimum add a comment saying the function is safe only when the suites run sequentially. |
| F8 | minor | **Two of phase 6's own corrections are inaccurate, in a round whose point was accuracy.** (a) `impl-3`'s correction and `impl-4`'s file table both state the directory page is now **399** lines. `wc -l` says **423**. Under the limit either way, so the acceptance item holds, but the number is wrong in two places and it is the one number phase 1 exists to prove. (b) `impl-1`'s suite-count correction is self-contradictory: "It runs 18 now only because this feature added `test:directory-archive`, and 18 again after phase 5 split it and added `test:directory-restore`." The chain was 16 before this feature, 17 after plan 1, and is 18 now — I counted 18 entries in `package.json`. The current figure is right; the explanation cannot be. | `impl-3-directory-controls.md` final correction bullet; `impl-4-review-fixes.md:33` ("761 → 399 lines"); `impl-1-archive-state-and-directory-filtering.md` first correction bullet; `package.json:15` | Change 399 to 423 in both reports and rewrite the suite-count sentence as "16 before this feature, 17 after plan 1 added `test:directory-archive`, 18 after plan 4 added `test:directory-restore`." |
| F9 | minor | **Three deferrals were recorded in the implementation report but not where the findings asked for them.** Review 1 F8's required fix was "Add to the spec's Follow-ups: whether a posted `REJECTED` payment should also block archiving." Review 1 F6's was "record in the spec's follow-ups that the global reach is intended." Plan 4 echoed both as recommendations. The spec's Follow-ups section still lists only the three original items (bulk archive, the walk-in search filter, the `MANAGE_ARCHIVES` rename). An implementation report is a per-round document; the spec is what the next person reads. As the reviewer I must not edit the spec, and neither may the implementer without `/sdd-specify`, so this needs the user. Minor and related: `design.md:4` still reads "Spec revision: 1" although it was edited this round against spec r2, and `prompts.md` has no plan-4 or review-4 prompt. | `spec.md:182-190` (Follow-ups); recorded instead at `impl-4-review-fixes.md:118-124`; `design.md:4`; `prompts.md` | Add the three deferrals to the spec's Follow-ups through `/sdd-specify` (F5 above belongs in the same edit), and bump `design.md`'s "Spec revision" to 2. |

Severity key: blocker = breaks a decision, security or data; major = acceptance
not met or wrong behaviour; minor = style or small risk (does not block a
`pass`).

### Spec and decision conformance

- **D1** (global archived state): honoured. One `Archive` row per patient on the
  existing unique key; both directories read the same id list; the test proves a
  secretary archive hides the patient from the OPD staff directory
  (`archive-flow:368-372`).
- **D2** (nothing else changes): honoured in code — `archivePatient` and
  `restorePatient` write only `Archive` and `AuditTrail`. Partly proven; see F2.
- **D4 / D5** (restore on the Patients page, new revocable permission): honoured
  and now proven on all four routes, including the permission half.
- **D6** (doctor view-only): honoured by two independent controls
  (`authorizeRoles("DOCTOR_SECRETARY")` plus the permission) and by the host
  page passing no callbacks.
- **D7** (re-verification on both actions): mounted on all four routes;
  unprovable under `NODE_ENV=test`.
- **D8** (reason mandatory, ≤500): honoured (`z.string().trim().min(3).max(500)`,
  `doctorModuleSchemas.js:152-153`), proven by AC9's test.
- **D9** (what blocks archiving): honoured as written. The `REJECTED` gap is a
  spec gap, correctly deferred.
- **D10** (automatic restore on a return visit): honoured and now proven on both
  paths.
- **D11 as revised in r2**: honoured — filter dropped, `restoreArchive` handles
  `PATIENT`, the page labels the type. F5 is a consequence of it, not a breach.
- **D12** (audit actions): honoured and asserted.
- **ADR 0001**: this feature still adds no exception to it; both of its new
  routes keep `requireReverification`.

I am not re-litigating any spec decision. F5 raises a consequence of D11 for the
follow-up list, not the decision itself.

### Scope check

Changes in the working tree that are **not** plan 4's, found while reviewing
its files. Attribution is stated honestly; the index predates everything, so
none of it can be proved from git.

- **`createManagedUser` gained a `clientOrigin` parameter**
  (`server/src/services/adminService.js:340-345`, `:449-457`) and
  `adminController.js:33,49-53` now imports and passes `resolveClientOrigin(req)`.
  Its comment is about the Clerk invitation redirect and the tunnel script —
  unrelated to archiving. It sits in the same two files phase 3 edited.
  Almost certainly another feature's work; **unprovable**.
- **Five `requireReverification` removals in
  `server/src/routes/doctorModuleRoutes.js`.** I confirmed the fact against the
  index: the five routes are `PATCH /medical-requests/:id/release`,
  `POST /appointments/:id/payment`, `POST /medical-requests/:id/payment`,
  `PATCH /payments/:id/verify` and `POST /payments/:id/qr`. That set matches ADR
  0001's approved exceptions exactly — doctor medical-request release plus the
  secretary payment actions — which is strong semantic support for `impl-4`'s
  attribution to `20261002-payment-release-reverification`. Plan 4's own two
  routes keep `requireReverification`, so these are not this round's.
  **Still unprovable from git, and it is the user's call**, as `impl-4` says.
  If unintended it is a security regression no review in this feature covers.
- **A restyle across the client**, visible inside every client file this plan
  touched (`slate-*` → semantic tokens, `font-black` → `font-semibold`, hero
  card class names, `border-hairline`). It is what makes the phase-1 modal diff
  noisy; I verified it introduced no behaviour change in the extracted
  components. Matches the ~60-file branch restyle the caller described.
- Reported and correctly **not** fixed, per plan 4: malformed `p-4-[2px]`
  (`FormDialog.jsx:85`) and `p-3-[2px]` (`DashboardLayout.jsx:437`), and the
  dead `layout="rows"` prop (`StaffPatientsPage.jsx:12`). All three still
  present, all three pre-existing.

Nothing in plan 4's own six phases reached outside what the plan authorised.

### Process note

Plan 4's "How to run this" says in bold: "**Review after each phase**, not once
at the end: a single 900-line diff across server, client and tests is not
reviewable, and this feature has already shown what slips through a review that
is too coarse." The implementer delivered all six phases as one part
(`impl-4:14` — "Part: all six phases") with no intermediate commit and does not
acknowledge the deviation. That is the direct reason phase 1's "pure move"
cannot be fully verified: the 761-line pre-split page and the 561-line pre-split
suite exist nowhere any more. I reconstructed the client half from the index and
it holds; the test-fixture half is unverifiable. Not a finding against the code,
but worth recording, because it is the one instruction in this plan that existed
to protect this review.

### Unverified manual and operational checks

Still not done by any agent on this feature, and not doable from here:

- **The entire UI.** Every client change in phases 1 and 4 is covered only by
  lint and build. No signed-in session has ever exercised: the extracted record
  modal and row, the Archived filter, the archive dialog's new in-dialog error
  block (F4 included), the restore button, the doctor's view-only state (AC6),
  or the administrator Archives page rendering a patient row (AC13's rendering
  half, AC14 entirely). The click-through lists in `review-3` still apply.
- **AC11.** `requireReverification` returns early under the test harness
  (`auth.js:147-151`). A human must test archive and restore against a real
  Clerk instance with strict MFA, including the cancelled-verification path now
  that its message renders inside the dialog.
- **Accessibility.** The archive control is a real sibling `<button>` with an
  accessible name including the patient's name
  (`PatientDirectoryPage.jsx:328-342`), and the new error block carries
  `role="alert"`. A keyboard and screen-reader pass has not been performed.
  Note `FormDialog`'s focus-on-open lands on its header Close button, not the
  Reason field, despite the comment at `FormDialog.jsx:28` — pre-existing.
- **`npm run test` (full chain) and `npm run test:e2e`**, neither run by me.
- **Concurrency.** No test exercises the race F1 discusses, in either
  direction. The implementer says so plainly, which is to his credit; it is
  still the weakest evidence in the round, and F1 is why that matters.

### Expert skills applied

Per `.agents/rules/skill-discovery.md` step 3 for the `review` step: I scanned
`.agents/skills/` and its `INDEX.md`. It holds only the `sdd-*` workflow
skills, which that rule excludes. No expert skill applied, matching plan 4's own
"Expert skills to apply: none".

### Verdict and next step

**changes-requested.**

One major finding (F1) and eight minor. The round is a large genuine
improvement: AC13 is reachable for the first time, AC5's permission half and
AC10's self-booking half went from zero coverage to real coverage, the doctor
directory's vacuous assertions now have a proven positive control, the refusal
is readable where the user is looking, and nothing is over 500 lines. Twenty-six
of the twenty-eight prior findings are closed or consciously deferred.

It cannot pass yet because the one finding this round named as its headline
achievement — review 1 F1 — is still not closed. Its required fix was explicit
that "either way the false claim must go", and the claim is still there in
`design.md`, now in a form that is harder to spot. Fixing it may be a two-
sentence documentation edit (Option A) and needs no code at all; the code option
touches shared workflows and needs the user's approval.

Next step: `/sdd-implement` for a fix round covering F1 (after the user chooses
A or B), F2, F3, F4 and F8 — all small. F5, F6 and F9 need a spec edit through
`/sdd-specify` or an explicit decision to leave them; F7 is a test-hygiene
one-liner.

Two things only the user can settle:

1. **F1's Option A or Option B.**
2. **The five `requireReverification` removals in `doctorModuleRoutes.js`.**
   I confirmed they exist and that the five routes match ADR 0001's approved
   exceptions exactly, which supports attributing them to
   `20261002-payment-release-reverification`. It still cannot be proved from
   git, and if they were not intended it is a security regression outside this
   feature's reviews.

I did not edit `.agents/state/tasks.md`; the caller is reconciling it.

## Round 2 (2026-10-03)

- Scope reviewed: the fix round answering Round 1 F1-F9, plus the archive service's safety and audit paths. I am a fresh reviewer agent and did not implement these changes.
- Spec: revision 3. It adds follow-ups but changes no D1-D12 decision or AC1-AC14 criterion, so plan 4's revision-2 scope and task mapping remain applicable. Its header and the implementation report still cite revision 2; see F3.
- Baseline: no committed application baseline. `HEAD` is `f53709b`; most application files are staged additions and the feature artifacts and archive service are untracked. I read `git status`, the available working-tree diff against the index, and the full untracked files. The index cannot isolate the prior review round from concurrent branch edits, so authorship of unrelated edits is unproven.
- Verdict: **changes-requested**.

### Checks (run by this reviewer)

| Command | Result |
| --- | --- |
| `npm run lint` | Pass, exit 0; ESLint printed no findings. |
| `npm run build` | Pass, exit 0; Vite transformed 279 modules and built in 1.48 s. The 974.96 kB JavaScript chunk warning is the known project warning. |
| `npm run db:validate` | Pass, exit 0; Prisma reported the schema valid. |
| `npm run test` | **Fail, exit 1** in `test:staff` at `staff-flow.test.js:541`: `409: A closed queue session cannot be reopened.` The three archive suites immediately before it all passed. The staff fixture completes its only 08:00-08:30 queued visit before later trying to pause that session; at 19:53 Singapore time, auto-close correctly closes a session with no active entries. The staff test and closure service have no working-tree diff against the index, so this is pre-existing relative to this review's archive changes. The chain stopped there; later suites were not run. The staff suite's `finally` cleanup completed. |
| `npm run test:e2e` | **Failed**. Eight tests reported: 3 passed, 5 failed after the dev server logged `ClerkRuntimeError: Failed to load Clerk JS` from the remote `star-llama-12.clerk.accounts.dev` script. The runner hung during shutdown; I interrupted it after all eight results had printed, and the process exited 1. These browser smoke tests do not cover the protected archive UI. |

### Acceptance and traceability

Round 1's source and test mapping still applies except where noted. `yes` here means the code and available test evidence meet the criterion; it does not claim a live Clerk or signed-in UI check.

| Criterion | Result | Evidence or remaining limit |
| --- | --- | --- |
| AC1 | yes | `patient-directory-archive-flow.test.js:139-189` now compares account, appointment, queue and payment counts before and after. |
| AC2 | yes | Staff and doctor directory filtering, with a positive doctor control, in `patient-directory-archive-flow.test.js:192-208`. |
| AC3 | code/test yes; UI unverified | Staff archived details and the doctor serializer are exercised at `patient-directory-archive-flow.test.js:211-225,379-403`; no protected-page rendering test. |
| AC4 | yes | Staff, secretary and administrator restore paths in the archive and restore suites; both directory endpoints checked. |
| AC5 | yes | Role and permission refusals, including both staff mutation routes, in `patient-directory-access-flow.test.js:125-177`. |
| AC6 | code yes; UI unverified | Doctor host passes no mutation callbacks; `PatientDirectoryPage.jsx:26,332-350` renders no action without them. |
| AC7 | yes, for state present at guard read | Active-visit 409 test and `patientArchiveService.js:120-140`; concurrent state transitions remain F1. |
| AC8 | yes, for `UNPAID` as specified | Posted-bill 409 test and `patientArchiveService.js:142-162`; `REJECTED` remains an accepted follow-up. |
| AC9 | yes | Blank-reason 400 and no archive asserted at `patient-directory-archive-flow.test.js:121-136`. |
| AC10 | yes | Walk-in and self-booking restore tests at `patient-directory-restore-flow.test.js:111-166,229-333`. |
| AC11 | unverified | `requireReverification` is mounted, but test auth bypasses the real Clerk challenge; requires real personnel MFA. |
| AC12 | **no** | Audit assertions cover successful requests, but archive and manual restore can commit without an audit on an audit-write failure (F2). |
| AC13 | yes, within the current 200-row result | Patient archive ID is taken from the administrator API and used to restore in `patient-directory-restore-flow.test.js:175-218`. The shared 200-row limit is recorded as a spec follow-up. |
| AC14 | code yes; UI unverified | Generic restoration wording and entity labels in `adminController.js:188-194`, `AdminArchivePage.jsx:98-106`; dashboard tile corrected at `AdminDashboard.jsx:63`. |

| Plan task | Result | Evidence |
| --- | --- | --- |
| T4.1-T4.2 | met | Extracted page is 433 lines; archive, restore and access suites are 442, 347 and 224 lines, with 254-line support module. |
| T4.3 | **not met** | Serializable call exists, but the source comment and design still overstate the protection (F1). |
| T4.4-T4.5 | met | Administrator list/restore test and wording sites above. |
| T4.6-T4.7 | met | Dialog-local error now clears on opening, cancelling and view change (`PatientDirectoryPage.jsx:124-138,360-406`); date formatter and throwing fallback remain. |
| T4.8-T4.13 | met | Secretary path, doctor positive control and archived serializer, permission routes, automatic restore and AC1 preservation assertions are in the three focused suites. |
| T4.14 | partly met | Earlier corrections were made; source comment at `patientArchiveService.js:102-104` is still false, and spec revision references lag (F1, F3). |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **major** | The remaining race is broader than the accepted follow-up says. The archive transaction reads the active-appointment predicate and writes `Archive`. A serializable check-in transaction reads and updates the appointment but never checks `Archive`. Archive first, check-in second is a valid serial execution that leaves an archived patient in the queue; PostgreSQL need not abort either side. Serializable isolation alone therefore does **not** close the window against check-in or consultation transitions, contrary to the service comment, design table and spec revision 3 follow-up. The current tests do not exercise this ordering. This is an inference from the code paths and PostgreSQL's guarantee of *some* valid serial order ([PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-SERIALIZABLE)). | `patientArchiveService.js:102-104,120-127,164-184`; `staffService.js:418-458`; `doctorModuleService.js:1108-1145`; `design.md:143-150`; `spec.md` Follow-ups | Correct the false source/design claim. Amend the approved spec to choose between accepting the broader race and enforcing the invariant when an existing appointment changes status. If enforcing it, update the plan so the status-changing paths coordinate with archive state and test the interleaving. A lock without a post-archive restore/check on the status-changing side is insufficient: it still permits the valid archive-then-check-in order. |
| F2 | **major** | Audit and state change are not atomic for manual archive or restore. `archivePatient` commits its serializable transaction, then `writeAuditTrail` uses the default Prisma client. `restorePatient` with its default client updates `Archive`, then writes the audit. If the audit insert fails, the HTTP request reports failure after the patient visibility has changed and without the D12/AC12 audit entry. The automatic restore passes a transaction client and does not have this split. | `patientArchiveService.js:164-194,200-230`; `auditService.js:12-33` | Write the archive audit in the same archive transaction. Make the manual restore update and audit one transaction while preserving the existing caller-supplied transaction for automatic restore. Add a focused rollback test or equivalent failure-path proof. |
| F3 | minor | The spec is revision 3, while plan 4, design and the implementation report still identify revision 2. Revision 3 only changes follow-ups, so this does not invalidate the D/AC mapping, but the traceability labels are stale. | `spec.md:1-7`; `plan-4-review-fixes.md:16`; `design.md:4`; `impl-4-review-fixes.md:16` | Record explicit revalidation against spec revision 3 in the planner/implementer owned artifacts when addressing F1. |

F1 has a deterministic form as well as a concurrent one. A patient with a
`CONFIRMED` appointment today passes the archive guard, because D9 names only
`CHECKED_IN`, `IN_QUEUE` and `IN_CONSULTATION`. A later staff or doctor check-in
changes that existing appointment to `IN_QUEUE` through
`checkInAppointmentToQueue`, without checking or restoring the `Archive` row
(`staffService.js:418-458`, `doctorModuleService.js:1108-1145`,
`appointmentCheckInService.js:65-102`). The patient stays hidden in the default
directory while the visit is active even when the two requests run strictly one
after the other. This code path needs to be covered by the decision and fix for
F1; changing isolation alone cannot address it.

No new dependency, schema change or migration appeared in this fix round. The administrator's shared 200-row cap and `REJECTED` bill rule are accepted spec follow-ups, so this review does not re-litigate them. The unrelated test time-of-day fix in `patient-flow.test.js` is disclosed in `impl-4` and is outside plan 4's archive code; no further scope expansion was found.

### Unverified manual and operational checks

- The protected Patients pages and administrator Archives page have not been exercised by this reviewer with signed-in role accounts. `manual-verification.md` remains the click-through list for the Archived filter, row controls, dialog errors, restoration, keyboard access and wording.
- AC11 needs a real Clerk personnel MFA session because the integration harness bypasses reverification.
- No concurrency test currently proves the archive guard against simultaneous check-in or bill posting.
- The expert-skill index and folder scan contain only `sdd-*` workflow skills; no additional review skill applies.

### Approved spec revision 4 after this review began

The user approved spec revision 4 while this round's checks were running. It
selects enforcing the archive invariant, atomic auditing, pagination of all
archives, and continued archiving with a posted `REJECTED` bill. It changes
D9-D12, adds D13 and AC15-AC19, and supersedes the revision-3 decision question
in F1. Current code does not meet AC15-AC18: bill posting and check-in do not
restore the archive, concurrent paths do not coordinate, audit writes are not
atomic, and `listArchives()` still has `take: 200` without pagination. AC19 is
consistent with the existing `UNPAID`-only guard. Plan 4 targets spec revision
2 and must be revalidated or replaced by a new approved plan before those new
behaviors are implemented. This does not change the Round 2 verdict on the
reviewed code: **changes-requested**.

### Next step

Use `/sdd-plan` against approved spec revision 4, then `/sdd-implement` for its
new criteria and F1-F2. An independent reviewer should rerun the checks and
review the new diff before this feature can be approved. The unrelated staff
test clock failure also needs a separate fix before a full green test chain can
be claimed; the Clerk browser check needs a reachable Clerk script or a test
environment that does not depend on it.
