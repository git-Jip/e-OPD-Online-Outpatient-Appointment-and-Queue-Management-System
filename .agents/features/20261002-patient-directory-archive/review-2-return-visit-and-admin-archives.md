---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: changes-requested
risk: high-risk
---

# Review 2: Return-visit restore and administrator Archives compatibility

- Plan: `plan-2-return-visit-and-admin-archives.md`
- Spec: `spec.md`, revision 1 (D10, D11; AC10, AC13)
- Design: `design.md`
- Reviewer: independent reviewer agent
- Independent from implementation: yes. This agent wrote no application code,
  test, spec, plan or implementation report. The only files it wrote are this
  review and the feature's line in `.agents/state/tasks.md`.
- Baseline: `HEAD` is `f53709b8fd4d5a1c4a5c97b5c11d051a291be585`
  ("fix: remove fragile skill sync hook"). **A clean Plan 2 baseline is
  unavailable.** The whole application is uncommitted: most files are staged as
  new additions (`A`) and then further modified in the working tree (`AM`), and
  the index snapshot predates both this feature and the branch's separate
  `fullSystemPolishing` restyle. The index-to-working-tree diff therefore mixes
  Plan 1, Plan 2, Plan 3 and unrelated branch work in the same hunks. Where
  attribution matters it is stated explicitly below.
- Diff scope: `git status --porcelain` (287 entries); `git diff` for
  `server/src/services/walkInService.js`,
  `server/src/services/appointmentService.js`,
  `server/src/services/adminService.js`,
  `client/src/pages/administrator/AdminArchivePage.jsx`; the untracked new files
  `server/src/services/patientArchiveService.js` and
  `server/tests/integration/patient-directory-archive-flow.test.js` read in
  full; plus `git show :server/src/services/adminService.js` (index version) to
  compare the `restoreArchive` `USER` path line by line. Supporting reads:
  `server/src/controllers/adminController.js`, `server/src/routes/adminRoutes.js`,
  `server/src/controllers/doctorModuleController.js`,
  `server/src/controllers/staffController.js`,
  `server/src/services/auditService.js`,
  `server/src/common/utils/transaction.js`, `client/src/services/adminService.js`,
  `client/src/styles.css`, `server/prisma/schema.prisma`.
- Expert skills: none. `.agents/skills/INDEX.md` and a folder scan of
  `.agents/skills/` contain only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes. This matches the plan's
  own "Expert skills to apply: none".

## Round 1 (2026-10-02)

- Scope reviewed: all of Plan 2 (phases 1-2). Plan 1 and Plan 3 are not
  reviewed here, although `patientArchiveService.js` (Plan 1) was read because
  `restorePatient` is the whole mechanism Plan 2 depends on.
- Verdict: **changes-requested**.

### Checks run by the reviewer

Every row below was executed in this session. Nothing is carried over from the
implementation report.

| Command | Result |
| --- | --- |
| `npm run lint` | **Pass**, exit 0. No output beyond the eslint banner. |
| `npm run db:validate` | **Pass**, exit 0. "The schema at prisma\schema.prisma is valid". |
| `npm run build` | **Pass**, exit 0. Built in 698 ms. `dist/assets/index-BZNypWGi.js` is 974.72 kB (gzip 258.96 kB) with the expected ">500 kB after minification" warning that `project.md` records as pre-existing. PWA generated 12 precache entries. |
| `npm --prefix server run test:directory-archive` | **Pass**, exit 0. Final line: "Patient directory archiving, guards, permissions, directory filtering, return-visit restore, administrator restore, and auditing are correct." Request log shows `PATCH /api/admin/archives/<id>/restore 200` and the walk-in return-visit restore. |
| `npm --prefix server run test:admin-utils` | **Pass**, exit 0. "Administrator privileges, price rules, audit trail, backups, and archive restoration are correct." Log shows `GET /api/admin/archives 200` and `PATCH /api/admin/archives/<id>/restore 200` on a `USER` archive. This is the plan's named regression guard on `restoreArchive()` and it passed unmodified. |
| `npm --prefix server run test:admin` | **Pass**, exit 0. "Administrator user creation, doctor secretary access, role assignment, filtering, RBAC, status control, and auditing are correct." |
| `npm --prefix server run test:patient` | **Pass**, exit 0 (run additionally by the reviewer, because it is the only regression guard on `bookPatientAppointment` and therefore on the riskiest edit in this plan). "Patient profile, automatic clinic queueing, appointment expiry, medical requests, cancellation, and queue viewing are correct." |
| `npm run test` (full 17-suite chain) | **Not run** by the reviewer. The six targeted suites above cover this plan's surface; the chain takes several minutes and the implementer reported it passing. |
| `npm run test:e2e` | **Not run** by the reviewer. Playwright needs Clerk keys and an installed Chrome channel; nothing in Plan 2 is reachable from the public smoke specs. |

Schema and migration verification, done independently as the plan requires:

| Check | Result |
| --- | --- |
| `git diff -- server/prisma/schema.prisma` | **Empty.** No working-tree change to the schema. |
| New migration directory | **None.** The newest directory is `server/prisma/migrations/20260925150000_fix_patient_contact_normalization`, which predates this feature. |
| `git ls-files --others --exclude-standard -- server/prisma` | **Empty.** No untracked file under `server/prisma`. |

The plan's "no schema change and no migration" requirement is met.

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC10 (self-booking) | **Partly.** Code correct, **untested.** | `server/src/services/appointmentService.js:358-362` calls `restorePatient({ actorUserId: userId }, patient.id, { automatic: true, database: transaction, missingIsError: false })` immediately after the single `transaction.appointment.create` at `:337`, inside the serializable transaction at `:400-401`. It is unconditional on every booking path (only one `appointment.create` exists in the function). No test anywhere exercises it; see F2. |
| AC10 (walk-in) | **Yes.** | `server/src/services/walkInService.js:263-267`, inside the `prisma.$transaction` opened at `:219`, after the `appointment.create` at `:231-247` and before `assignQueueEntry` at `:269`. It uses the resolved `patient.id` from `:220-226`, so it covers both the existing-record and newly-created branches. Proved by test scenario 12, `server/tests/integration/patient-directory-archive-flow.test.js:440-473`. |
| AC10 ("record the restore as automatic") | **Yes.** | `server/src/services/patientArchiveService.js:204-212` writes `newValues: { automatic }`. Asserted true for the automatic path at `patient-directory-archive-flow.test.js:474-482` and false for the manual path at `:343-351`. |
| AC10 ("in the same transaction") | **Yes.** | `patientArchiveService.js:206` passes `database` into `writeAuditTrail`, and `server/src/services/auditService.js:12-13` honours the `database` override. Both the `Archive.update` and the `AuditTrail` insert therefore run on the transaction client and commit or roll back with the appointment. |
| AC13 | **No, not end to end.** | The restore *endpoint* handles a `PATIENT` archive: `server/src/services/adminService.js:1078-1081`, proved by test scenario 13 at `patient-directory-archive-flow.test.js:484-512` and by the live `PATCH /api/admin/archives/<id>/restore 200` in the suite log. But the Archives *page* can never show a patient row, so an administrator can never reach it. See F1. |

### Traceability

| Task | Test or evidence | Result |
| --- | --- | --- |
| T2.1 `restorePatient` non-throwing automatic mode | `server/src/services/patientArchiveService.js:184-197`: `missingIsError` defaults to true; when false and no active row exists it returns `{ restored: false }` with no read beyond `findActiveArchive` and no write. | **Met.** The no-op path is exercised constantly by the suite (every non-archived walk-in in scenarios 1, 9, 10 and every booking in `test:patient`). |
| T2.2 `bookPatientAppointment` hook | `appointmentService.js:358-362`. The plan's listed test ("archive a patient, book, assert they return to both directories") was **not written**. | **Partly met**: code correct by inspection and the no-op path regression-covered by `test:patient`; the restoring path has no test. See F2. |
| T2.3 `registerWalkInVisit` hook | `walkInService.js:263-267`; test scenario 12, `patient-directory-archive-flow.test.js:457-473`. | **Met**, except the assertion covers only `GET /staff/patients`, not both directories. See F3. |
| T2.4 automatic restores are marked | `patient-directory-archive-flow.test.js:474-482` asserts the newest `PATIENT_RESTORED` row carries `automatic: true`. | **Met.** |
| T2.5 `restoreArchive()` handles `PATIENT` | `adminService.js:1078-1081`; `patient-directory-archive-flow.test.js:495-512`. | **Met at the endpoint; not met at the page.** See F1. The test takes the archive id straight from Prisma rather than from `GET /admin/archives`, which is precisely why F1 went unnoticed. |
| T2.6 `USER` restore unchanged | `npm --prefix server run test:admin-utils` and `npm --prefix server run test:admin` both pass unmodified in this session. Confirmed line by line against `git show :server/src/services/adminService.js`: the body from `const originalStatus` through `return { status: originalStatus }` (`adminService.js:1087-1119`) is identical to the baseline. Only the guard above it was restructured. | **Met.** |
| T2.7 `AdminArchivePage` labels entity type | `client/src/pages/administrator/AdminArchivePage.jsx:101-112`. The snapshot field names line up: `archiveSnapshot()` (`patientArchiveService.js:27-33`) returns `name`, `contactNumber`, `dateOfBirth`; the page reads `snapshot?.name` at `:95` and `snapshot?.contactNumber` at `:103`. | **Not met in effect.** The branch is unreachable dead code (F1), and the page's own copy, success message and button label still say "user account" (F5). The plan listed this as a manual check; the implementer declared it not done, and the reviewer did not sign in either. |

### Answers to the plan's own stop points

| Risk the plan flagged | Finding |
| --- | --- |
| Is the booking restore genuinely idempotent? Can it fail a booking? | **Effectively yes to idempotent, with the report's reasoning wrong.** A P2034 rollback un-does the `Archive.update`, so on a retry `findActiveArchive` finds the row *still unrestored* and writes again — the opposite of the report's claim that "a retry after a partial attempt does no second write". The *outcome* is nonetheless correct: exactly one restore and one audit row per committed booking. It cannot fail a booking in the ordinary case: `missingIsError: false` covers the overwhelmingly common no-archive path, and `archive.update` targets a row read in the same transaction so it cannot raise P2025. A new conflict surface does exist under concurrency; see F6 and F7. |
| `restorePatient(..., { missingIsError: false })` — is the non-throwing path correct, and can the manual endpoints still 404? | **Yes to both.** `patientArchiveService.js:191-197` throws 404 "This patient is not archived." only when `missingIsError`, and all three manual callers pass no options, so they keep the default: `server/src/controllers/staffController.js:78`, `server/src/controllers/doctorModuleController.js:178`, and `adminService.js:1079`. Verified by exhaustive grep of `restorePatient` call sites — only the two automatic hooks pass `missingIsError: false`. |
| Does the `USER` path of `restoreArchive()` behave exactly as before? Is the unknown-type 404 → 409 acceptable? | **`USER` path: unchanged** (see T2.6). **The 409 is acceptable, not a finding.** Only `"USER"` and `"PATIENT"` are ever written to `Archive` — the sole writers are `adminService.js:997-1007` and `patientArchiveService.js:148-167` — so `adminService.js:1083-1085` is unreachable defensive code. Nothing in the client or any test references the old wording (grep for "User archive not found." hits only the built `client/dist` bundle). The missing-archive case kept its 404 and only its message changed, to something more accurate. The deviation is documented in the report. Accepted. |
| Does the audit trail distinguish automatic from manual, and commit/roll back with the appointment? | **Yes to both**, with evidence under Acceptance above. |
| `AdminArchivePage.jsx` — is the patient branch correct, and does the user branch still render identically? | **User branch: identical in the normal case.** Old JSX `{email} ·{" "}{role}` and new `[email, role].filter(Boolean).join(" · ")` both render "email · role"; when one value is missing the new version drops a stray separator, an improvement rather than a regression. **Patient branch: shape-correct but unreachable** (F1), and the surrounding copy was not updated (F5). |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **major** (needs a user decision) | **AC13 is not satisfied end to end: no `PATIENT` archive can ever appear on the administrator Archives page, so the new restore path is unreachable and the new page branch is dead code.** `listArchives()` filters `where: { entityType: "USER" }`. This is **pre-existing and unchanged** by this plan — confirmed against `git show :server/src/services/adminService.js`. `GET /admin/archives` is the only source of archive ids for the page, and no other endpoint lists archives. The spec's D11 ("Patient archives already reach that page through the unfiltered `listArchives()`") and the plan's Evidence line ("`adminService.js:1024-1048`: `listArchives()` — no `entityType` filter") are both **factually wrong against the repository**. The implementer followed the plan faithfully: Plan 2 puts "Changing `listArchives()` filtering or pagination" explicitly out of scope. A side effect worth stating: the spec's stated motivation for D11 — "leaving it would ship a Restore button that always fails" — was never true, because the row never renders. | `server/src/services/adminService.js:1037-1039`; reachability chain `server/src/routes/adminRoutes.js:124-128` → `server/src/controllers/adminController.js:183-186` → `client/src/services/adminService.js:97-100` → `client/src/pages/administrator/AdminArchivePage.jsx:86-95`; dead branch at `client/src/pages/administrator/AdminArchivePage.jsx:101-112` | Ask the user to choose, because it changes something the plan put out of scope. **Option A** (satisfies AC13 as written): drop or widen the `entityType: "USER"` filter at `adminService.js:1039`, then fix F5 in the same change and add a test that reaches the archive id through `GET /admin/archives` instead of Prisma. **Option B**: amend the spec so AC13 describes an API-only capability, correct D11's false premise, and revert the `AdminArchivePage.jsx` patient branch as dead code. Do not leave it as it is: either AC13 is unmet or the page change is dead. |
| F2 | **major** | **The self-booking half of AC10 has no test, and two tests the plan listed were not written.** AC10 names self-booking *and* walk-in; only walk-in is tested. Grep confirms no test archives a patient and then books: the only suites that `POST /patient/appointments` are `patient-flow.test.js` and `patient-record-claim-flow.test.js`, and neither touches `Archive`. The plan's Tests list includes "Booking restores an archived patient → integration" and "Restore is idempotent under the booking retry loop → integration"; neither exists. The report nonetheless states "Automated acceptance coverage: AC10 and AC13 both covered by the suite". This leaves the plan's own self-declared riskiest line with zero coverage of its restoring path. | `server/tests/integration/patient-directory-archive-flow.test.js:440-482` (walk-in only); hook under test at `server/src/services/appointmentService.js:358-362` | Add a scenario that archives a patient who has a linked `User`, books as that patient through `POST /patient/appointments`, and asserts (a) the patient returns to both `GET /staff/patients` and `GET /doctor/patients`, (b) the newest `PATIENT_RESTORED` audit row carries `automatic: true`, and (c) exactly one `PATIENT_RESTORED` row was written for that booking and `Archive.restoredAt` is set once. If an integration test for the retry loop is impractical, say so plainly in the report instead of listing it as a test that exists. |
| F3 | minor | Scenario 12 asserts the auto-restored patient returns to **one** directory, not both. Plan tasks T2.2 and T2.3 both say "assert they return to both directories". The doctor directory is checked for the *hidden* case at `:293-299` but never for the restored case, so a regression in `listDoctorPatients`' archived-id exclusion after an automatic restore would pass. | `server/tests/integration/patient-directory-archive-flow.test.js:469-473` | Add a `GET /doctor/patients` assertion alongside the existing `staffPatientIds` check. |
| F4 | minor | Scenario 13 asserts only that the patient reappears in the staff directory. It does not assert that the administrator restore wrote `PATIENT_RESTORED` rather than `USER_RESTORED`, nor that it recorded `automatic: false`. Plan Phase 2 made the distinct audit action an explicit requirement; the code honours it (`adminService.js:1078-1081` → `patientArchiveService.js:204-212`), but nothing guards it, so a later refactor of `restoreArchive` could silently emit `USER_RESTORED` for a patient and every test would still pass. | `server/tests/integration/patient-directory-archive-flow.test.js:504-512` | Assert the newest audit row for that patient is `action: "PATIENT_RESTORED"` with `newValues.automatic === false`, and that no `USER_RESTORED` row was written for that entity id. |
| F5 | minor | **An administrator restoring a patient archive is told a user account was restored.** The server answers `message: "User account restored."` for every entity type; the client overwrites it with "User account restored to its previous status."; the button reads "Restore account"; the hero copy still says "Review archived user accounts and restore them when appropriate." and the empty state "No archived user accounts." Plan Phase 2 asked for the entity type to be surfaced, and only the secondary detail line was changed. Currently invisible because of F1, but it is wrong the moment F1 is fixed. | `server/src/controllers/adminController.js:188-195`; `client/src/pages/administrator/AdminArchivePage.jsx:45`, `:64`, `:83`, `:140` | Fix together with F1: make the controller message and the page's message, button label, heading copy and empty state reflect the entity type. |
| F6 | minor | **A new serialization-conflict surface in the booking transaction was not reported, although the plan made that an explicit stop point.** The hook adds an `Archive` read and, when a row exists, an `Archive` update plus an `AuditTrail` insert inside the `isolationLevel: "Serializable"` transaction. `archivePatient` writes the same `Archive` row at READ COMMITTED (`patientArchiveService.js:92` passes no `isolationLevel`). A staff archive of the same patient concurrent with that patient's booking can now raise a write conflict (P2034) that could not occur before. It is absorbed by the pre-existing three-attempt retry and in the worst case surfaces as the existing 409 "The appointment list changed while booking. Please try again." Real risk is low and no booking is silently lost, but the plan said "If adding the restore changes the retry behaviour or introduces a new conflict, **stop and report**", and the report instead asserted the retry behaviour is unchanged on the strength of a green test chain, which contains no concurrency test. | `server/src/services/appointmentService.js:358-362` against the transaction at `:400-401` and the retry at `:250,404-408`; `server/src/services/patientArchiveService.js:92` | No code change needed. Record the conflict surface in the implementation report or as a spec follow-up so the next person reading the 409 knows where it can come from. |
| F7 | minor | Two justifications are wrong, in the code and in the report. (a) `walkInService.js` says the call is "idempotent because the surrounding transaction can be retried" — `registerWalkInVisit` has **no** retry loop and no `isolationLevel`; the sentence is copied from the booking path. (b) The report says "a retry after a partial attempt does no second write and cannot throw"; a rolled-back attempt leaves the archive row unrestored, so a retry does write again. The behaviour is right; the stated reasons are not, and the next person debugging this will be misled. | `server/src/services/walkInService.js:259-262`; `impl-2-return-visit-and-admin-archives.md:81-87` | Correct the walk-in comment to say the transaction is single-attempt, and correct the report's idempotency reasoning to "a rolled-back attempt replays from a fresh snapshot, so exactly one restore and one audit row commit per booking". |
| F8 | minor | The report's check table overstates what was recorded. `npm run test` chains **17** suites, not 18 (`package.json:15`; the index version chains 16, so this feature added one). `npm run test`, `npm run test:e2e` and `npm run build` are recorded as bare "pass" with no real output, which `AGENTS.md` ("Record real output, including failures") asks for. The reviewer re-ran six suites plus lint, build and db:validate independently and all passed, so no claim in the table is contradicted — only unevidenced. | `impl-2-return-visit-and-admin-archives.md:48-63`; `package.json:15` | Record the suite count correctly and paste the real tail of each command's output. |
| F9 | minor (informational) | An automatic restore triggered by **self-booking** records the patient as the restorer: `Archive.restoredById` and `AuditTrail.actorUserId` both become the booking patient's own user id. This is defensible — the patient did cause it, `automatic: true` disambiguates it, and it matches `bookedById: userId` two lines above at `:348` — but once F1 is fixed the Archives page will render "Restored by &lt;patient name&gt;" for those rows, which reads oddly next to "Archived by &lt;staff name&gt;". The walk-in path is unaffected; it attributes the restore to the staff member. | `server/src/services/appointmentService.js:358`; rendered at `client/src/pages/administrator/AdminArchivePage.jsx:121-124` | No change required. Decide consciously when F1 is fixed whether an automatic restore should display the actor at all. |

Severity key: blocker = breaks a decision, security or data; major = acceptance
not met or wrong behaviour; minor = style or small risk (does not block a pass).

### Spec and decision conformance

- **D10** (a return visit restores in the same transaction, audited as
  automatic): honoured by both hooks. The restore and its audit row are both on
  the transaction client, so they commit or roll back with the appointment.
- **D11** (`restoreArchive()` extended for `PATIENT`; the Archives list labels
  the entity type): the service half is honoured; the list half cannot work
  because of F1, and D11's stated factual premise is wrong. Raised as F1 for the
  user rather than re-litigated here.
- **D2** (archiving changes nothing but directory visibility): honoured. The
  restore writes only `Archive` and `AuditTrail`; no `Patient`, `User`,
  `Appointment`, `Queue` or `PaymentRecord` field is touched by Plan 2.
- **D12** (`PATIENT_ARCHIVED` / `PATIENT_RESTORED` through `writeAuditTrail`,
  carrying whether the restore was automatic): honoured, including from the
  administrator path.
- **D5/D6** (archiving stays with the two directory roles): honoured. Plan 2
  added no archive action to the administrator page, as the plan required.
- No new dependency, no change to `server/prisma/schema.prisma`, no migration,
  no change to `queueOrderService.js`, no change to role or MFA policy. None of
  `project.md`'s "Ask first" gates was crossed.
- `project.md` Conventions: no colour literal was introduced. Every token used
  in `AdminArchivePage.jsx` exists in `client/src/styles.css` —
  `--color-accent-cta:81`, `--color-ink-soft:160`, `--color-hairline:178`,
  `--hero-eyebrow` / `--hero-body` at `:442-443`, `.admin-hero-card` at `:439`.
- No new import cycle: `patientArchiveService.js` imports only `AppError`,
  `date`, `prisma`, `auditService` and `doctorService`, and neither
  `auditService` nor `doctorService` imports back into
  `adminService` / `appointmentService` / `walkInService`.
- File sizes are within limits for every file this plan touched:
  `adminService.js` is large but pre-existing and Plan 2 added 15 lines to it;
  `AdminArchivePage.jsx` is 150 lines. (`PatientDirectoryPage.jsx` at 761 lines
  is Plan 3's problem, already recorded in `tasks.md`.)

### Scope check

Changes outside the plan, in files the plan did touch:

- `server/src/services/adminService.js:338-341` and `:446-456` —
  `createManagedUser` gained a third `clientOrigin` parameter and now builds the
  Clerk invitation `redirectUrl` from the request instead of `env.CLIENT_URL`.
  Nothing to do with this feature; it belongs with the new
  `server/src/config/allowedOrigin.js` and the `scripts/tunnel.mjs` changes in
  the same unstaged diff.
- `client/src/pages/administrator/AdminArchivePage.jsx` — roughly two thirds of
  the changed lines are the branch-wide restyle
  (`module-hero-card`→`admin-hero-card`, `text-brand-300`→`text-(--hero-eyebrow)`,
  `border-slate-200`→`border-hairline`, `text-slate-500`→`text-ink-soft`,
  `bg-brand-700`→`bg-accent-cta`, `font-black`→`font-semibold`,
  `rounded-xl`→`rounded-full`, `shadow-sm` removed).

I attribute both to the branch's separate `fullSystemPolishing` work rather than
to Plan 2, because the identical restyle appears in roughly sixty other client
files in the same unstaged diff (for instance
`client/src/pages/patient/PaymentPage.jsx`, 679 changed lines) and the
`clientOrigin` work pairs with files no archive plan names. **This attribution
cannot be proved from git**, because the index predates both the polish and this
feature. Recorded as a baseline limitation, not charged against Plan 2.

Within the two server service files the plan named, the diff is clean: both
`walkInService.js` and `appointmentService.js` changed by exactly one import
line plus one commented eleven-line call, and nothing else.

### Unverified manual and operational checks

- **The administrator Archives page has not been rendered by anyone.** The
  implementer declared this not done; the reviewer did not sign in either. It is
  now moot in a worse way than the report supposed: per F1 a patient row cannot
  appear at all, so the branch cannot be exercised by opening the page. This
  stays unverified until F1 is decided.
- **Clerk re-verification (AC11) is unverified**, as in Plan 1:
  `NODE_ENV=test` short-circuits the challenge. Not a Plan 2 criterion.
- **Concurrency behaviour is unverified.** No test archives a patient
  concurrently with a booking for the same patient, so F6's conflict surface is
  reasoned from the isolation levels in the code, not observed.
- **Automatic restore from self-booking is unverified at runtime**, in tests and
  by hand (F2).
- The reviewer did not run `npm run test` in full or `npm run test:e2e`, did not
  commit, push, deploy, or touch any non-local database, and changed no
  application code, test, spec, plan or implementation report.

### Next step

`/sdd-implement` for a fix round, but **ask the user to decide F1 first** — it
is the one finding whose fix changes something Plan 2 deliberately placed out of
scope, and the choice between widening `listArchives()` and amending AC13/D11 is
the user's, not the implementer's. F2 through F5 and F7 through F8 can be
actioned in the same round once F1 is settled. F6 and F9 need a sentence each,
not code.
