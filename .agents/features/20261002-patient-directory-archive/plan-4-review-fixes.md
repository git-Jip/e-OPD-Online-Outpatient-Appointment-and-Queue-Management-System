---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: Review fix round

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Implements decisions: none new. Carries out spec r2 D11 and executes plan 2 r2
  tasks T2.8 and T2.9; everything else closes review findings against D2, D7,
  D9, D12.
- Spec revision: 2
- Depends on: plans 1-3 built; reviews 1, 2 and 3 all `changes-requested`
- Status: plan-approved
- Estimate: about 900 lines of diff across six phases. **Each phase is its own
  reviewable unit** — see "How to run this" below. No single phase exceeds 400.

## Goal

Every finding from reviews 1, 2 and 3 is closed or consciously deferred with a
recorded reason. The archive race is actually closed rather than merely claimed.
A patient archive is visible and restorable by an administrator. A refusal is
visible to the person it is refusing. The test suite proves what it claims, and
no file is over the 500-line limit.

**Acceptance criteria stay owned by plans 1-3.** This plan claims none of its
own. It makes the existing claims true, so after it lands the ACs those plans
assert are actually supported by evidence.

## How to run this

Six phases, in order. Phases 1-3 are server-side and independent of 4. Phase 5
depends on phase 1 (the test file must be split before it grows) and on phases
2-4 (it tests their behaviour). **Review after each phase**, not once at the
end: a single 900-line diff across server, client and tests is not reviewable,
and this feature has already shown what slips through a review that is too
coarse.

## Evidence (checked in the repository)

- `server/src/services/patientArchiveService.js:92`: `prisma.$transaction` with
  no `isolationLevel` — PostgreSQL READ COMMITTED. Review 1 F1.
- `server/src/common/utils/transaction.js:7-25`: `runSerializableTransaction(database, operation, { retryCodes = ["P2034"], maxRetries = 2 })`
  already exists and retries serialization failures. Drop-in replacement.
- `design.md` "Failure path" and `impl-1` "Notes for the reviewer" both assert
  the race is closed. Both are false as written.
- `server/src/services/adminService.js:1037-1039`: `listArchives()` filters to
  `where: { entityType: "USER" }`. Spec r2 D11 requires dropping it.
- `server/src/controllers/adminController.js:188-195`: restore response is
  hardcoded `"User account restored."` for every entity type.
- `client/src/pages/administrator/AdminArchivePage.jsx:45,64,83,140`: four more
  places that say "user account" regardless of type.
- `client/src/styles.css:334-338`: `.status-error` is `fixed right-4 top-24
  z-50`, with `animation: toast-dismiss 5.5s ease forwards`.
- `client/src/components/common/FormDialog.jsx:85`: overlay is
  `fixed inset-0 z-[85] bg-hero/55`. The toast therefore renders under the
  scrim. Review 3 F2.
- `client/src/layouts/DashboardLayout.jsx:437`: that modal is `z-[80]`, so
  dialogs-above-toasts is the established convention. Do not raise the toast.
- `client/src/components/common/FormDialog.jsx:12`: its docstring already
  promises "a failed save should leave the dialog open with the error still
  visible".
- `client/src/pages/common/PatientDirectoryPage.jsx`: 761 lines. Component
  boundaries: formatters `:12-41`; record-modal block `:42-285` (244 lines);
  row block `:286-374` (89 lines); the page itself `:375-761`.
- `server/tests/integration/patient-directory-archive-flow.test.js`: 561 lines.
  Only three logins happen (`:194,195,503`); the `DOCTOR_SECRETARY` fixture at
  `:149-168` is created and never used. `GET /doctor/patients` is called once
  (`:293-299`) and returns `[]`.
- No shared test-helper directory exists; every suite under
  `server/tests/integration/` is self-contained.
- `client/src/utils/` exists and is where shared client helpers live.

## Phases

### Phase 1: Make room (no behaviour change)

Two files are over `project.md`'s 500-line hard limit, and phase 5 will add to
one of them. Split first.

- Extract `client/src/pages/common/PatientDirectoryPage.jsx:42-285` into
  `client/src/components/patient/PatientRecordModal.jsx`.
- Extract `:286-374` into `client/src/components/patient/PatientDirectoryRow.jsx`.
- The four formatters at `:12-41` are used by both extracts and the page: move
  them to `client/src/utils/patientDirectory.js` and import. Do not duplicate.
- Target: the page under 500 (761 - 333 = about 428).
- Extract the fixture setup and request helpers from
  `server/tests/integration/patient-directory-archive-flow.test.js` into
  `server/tests/integration/support/patient-directory-archive-fixtures.js`,
  leaving the suite scenario-only. This introduces a `support/` directory, which
  is a new pattern for this repository — it is justified because the suite is
  already over the limit and phase 5 adds to it. Confirm the runner
  (`server/tests/run-integration-test.js`) does not glob `integration/*` in a
  way that would try to execute the support file; if it does, **stop and ask**.
- **Pure move. No assertion, selector, class name or behaviour may change.** The
  reviewer's check for this phase is that the suite still passes untouched.

### Phase 2: Close the archive race

- Replace `prisma.$transaction` at `patientArchiveService.js:92` with
  `runSerializableTransaction(prisma, ...)`.
- The plan-1 worry that reserved this decision ("raising the isolation level on
  a path shared with booking") does not apply: `archivePatient` owns its own
  transaction and shares it with nothing. The user approved this on 2026-10-02.
- Confirm the guard reads and the upsert are all inside that transaction, so a
  check-in or posted bill committing concurrently now causes a P2034 the helper
  retries, rather than an archive slipping through.
- **Correct `design.md`.** Its "Failure path" section states the race is closed
  by putting the guards in the transaction. That was false at READ COMMITTED.
  Rewrite it to say what actually closes it and why, and note the correction.
- Do not change the isolation level of any other transaction, in particular not
  `registerWalkInVisit` or `bookPatientAppointment`.

### Phase 3: Administrator Archives (spec r2 D11; plan 2 r2 T2.8, T2.9)

- Drop `where: { entityType: "USER" }` from `listArchives()`
  (`adminService.js:1039`). Keep `take: 200` and the ordering.
- Fix the wording that assumes every archive is an account, in all five places
  listed under Evidence: the controller's response message and the page's
  success message, hero copy, empty state and button label. They must read
  correctly for a patient and for a user (spec r2 AC14).
- Do not add a patient archive action to the administrator page; archiving stays
  with the two directory roles (D5).

### Phase 4: Make a refusal visible

- Hold the archive failure in dialog-local state and render it **inside the
  dialog body**, next to the control that caused it.
- Do **not** raise `.status-error` above the dialog. `DashboardLayout.jsx:437`
  sets the convention that dialogs sit above toasts, and lifting the toast would
  invert it everywhere.
- This covers both structured conflicts and the cancelled-reverification
  message, which has the same problem.
- Page-level `error` keeps its current role for failures that happen outside a
  dialog.
- While in this file: use the already-imported `formatLongDate` for the archived
  date instead of `toLocaleDateString` (review 3 F3), and make the no-op
  reverification fallback throw rather than resolve, so an unreachable path
  cannot report false success (review 3 F4).

### Phase 5: Make the tests prove what they claim

Depends on phases 1-4.

- **Sign in as the doctor secretary.** The fixture exists and is never used, so
  both `/doctor/patients/:id/*` routes have no successful-path coverage at all
  (review 1 F3).
- **Give the doctor directory a positive control.** It currently returns `[]`,
  so every `!some(...)` assertion against it passes vacuously (review 1 F4).
  Create a completed appointment under the fixture doctor so the patient is
  genuinely listed, then assert the archive removes them and the restore returns
  them. AC2 and AC4 both say "both endpoints".
- **Test the permission half of AC5** (review 1 F2): a caller with the right
  role but without `ARCHIVE_PATIENT_DIRECTORY`. Revoke the grant for one role
  inside the test, call the route, expect 403, restore the grant.
- **Test the self-booking auto-restore** (review 2 F2): archive a patient, book
  through `POST /patient/appointments`, assert they return and the audit records
  `automatic: true`. This is the line plan 2 called its riskiest and it has no
  coverage.
- **Assert the admin restore path properly** (review 2 F3, F4): take the archive
  id from `GET /admin/archives`, not from Prisma — that shortcut is why the
  original test passed while the feature was broken — and assert the audit row
  is `PATIENT_RESTORED` with `automatic: false`, and that the patient returns to
  both directories.
- **Cheap assertions that are currently missing** (review 1 F10): the search
  path excludes archived patients; a refused archive writes no audit row; an
  unauthenticated caller is refused; AC1's "queue entries and payment records
  unchanged" is actually asserted rather than inspected.
- If the suite passes 500 lines again after all this, split it by scenario group
  into a second suite sharing the phase-1 support module.

### Phase 6: Accuracy and cleanup

- `walkInService.js`: the idempotency comment cites a retry loop
  `registerWalkInVisit` does not have (review 2 F7). Correct it.
- `patientArchiveService.js`: either read the `Archive` snapshot or stop writing
  it with a false justification (review 1 F7). Recommendation: keep writing it —
  phase 3 makes `AdminArchivePage` read it — and correct the comment.
- Correct the implementation reports: `impl-1` and `impl-2` both say the test
  chain runs 18 suites; it runs 17 (`package.json:15`). `impl-3` says
  `DoctorPatientsPage.jsx` is unchanged; it carries a `headerClassName` line,
  most likely from the branch restyle but unprovable. Record real command output
  rather than a bare "pass", as `AGENTS.md` asks.
- Malformed Tailwind classes `p-4-[2px]` (`FormDialog.jsx:85`) and `p-3-[2px]`
  (`DashboardLayout.jsx:437`), and the dead `layout="rows"` prop
  (`StaffPatientsPage.jsx:12`). All three are **pre-existing and outside this
  feature** — list them in the report, do not fix them here.

## Tasks and traceability

| Task | Phase | Closes | Evidence |
| --- | --- | --- | --- |
| T4.1 | 1 | r3 F1 (761 lines) | `wc -l` under 500; suite passes unchanged |
| T4.2 | 1 | r1 F9 (561 lines) | `wc -l` under 500; suite passes unchanged |
| T4.3 | 2 | r1 F1 (race) | serializable in source; design.md corrected |
| T4.4 | 3 | r2 F1, AC13 | integration: patient archive appears in `GET /admin/archives` |
| T4.5 | 3 | r2 F5, AC14 | manual: no "user account" wording for a patient archive |
| T4.6 | 4 | r3 F2 | manual: both refusals readable inside the dialog |
| T4.7 | 4 | r3 F3, F4 | lint; code reading |
| T4.8 | 5 | r1 F3 | secretary login appears in the suite's request log |
| T4.9 | 5 | r1 F4 | doctor directory returns a non-empty list before archiving |
| T4.10 | 5 | r1 F2, AC5 | integration: role-without-permission caller gets 403 |
| T4.11 | 5 | r2 F2 | integration: self-booking restores, audit `automatic: true` |
| T4.12 | 5 | r2 F3, F4 | integration: id from the API; `PATIENT_RESTORED`, `automatic: false` |
| T4.13 | 5 | r1 F10 | integration: the four missing assertions |
| T4.14 | 6 | r1 F7, F11; r2 F7, F8; r3 F7 | comments and reports corrected |

## Tests

Every behavioural change in phases 2-4 is proved by phase 5. Phase 1 is proved
by the existing suite passing untouched.

## Out of scope

Everything in the spec's Out of scope list, plus, deliberately deferred with a
reason:

- **`REJECTED` payments do not block archiving** (review 1 F8). D9 and AC8 say
  `UNPAID` explicitly, but `createPatientPayMongoCheckout`
  (`paymentService.js:945-947`) treats `REJECTED` as still payable. This is a
  **spec gap, not a code defect** — changing it needs `/sdd-specify`, not this
  plan. Recommendation: raise it as a follow-up.
- **The secretary write path is not doctor-scoped** (review 1 F6). A secretary
  may archive any patient id, while the read beside it is scoped to their
  doctor. D1 makes archiving global, so this is not a violation — but the
  asymmetry was never a conscious decision. Recommendation: leave as is and
  record it in the spec's Follow-ups.
- **The two reads behind `view=ARCHIVED`** (review 1 F5) can disagree if a
  restore lands between them, yielding `archive: null` for a row. Recommendation:
  accept; the window is milliseconds and the next refresh corrects it.
- **The self-booking restore records the patient as the restorer** (review 2
  F9). Matches `bookedById`, and `automatic: true` disambiguates.
- **Flow content inside `<button>`** (review 3 F5) and the missing archived-row
  glyph (review 3 F6): pre-existing and cosmetic.
- **The five `requireReverification` removals** in `doctorModuleRoutes.js`.
  They match ADR 0001 and belong to `20261002-payment-release-reverification`.
  Not this feature's to change — but **confirm with the user that they were
  intended**, because they cannot be attributed from git.

## Acceptance

- Spec: none claimed. This plan makes plans 1-3's existing claims true.
- Technical:
  - No file over 500 lines in either split target.
  - No change to `server/prisma/schema.prisma`; no migration.
  - `archivePatient` runs at serializable; no other transaction's isolation
    level changes.
  - `design.md` no longer asserts a property the code does not have.
  - The admin restore test takes its archive id from the API, not from Prisma.
  - Phase 1 changes no behaviour: the suite passes without edits to assertions.

## Verification

- Commands after every phase: `npm run lint`, `npm run build`
- Commands after phases 2, 3, 5: `npm run db:validate`, `npm run test`
- Commands after phase 4: `npm run test:e2e`
- Record real output, not a bare "pass" — `AGENTS.md` asks for it and all three
  implementation reports failed to.
- Manual, still required and still not done by any agent: see the review files
  for the click-through lists. **AC11 cannot be proven by any suite** —
  `requireReverification` no-ops under `NODE_ENV=test`. A human must test it
  against a real Clerk instance with strict MFA.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **Phase 1 is a pure move and must stay one.** If a split tempts a behaviour
  change, stop and leave it for a later phase. A move and a fix in one diff is
  not reviewable.
- **The `support/` test directory is a new pattern.** If
  `run-integration-test.js` or the npm scripts would try to execute it as a
  suite, **stop and ask** rather than working around it.
- **Phase 2 changes isolation level.** If serializable causes P2034 retries to
  surface in unrelated suites, **stop and report** — do not widen the retry
  count to hide it.
- **Phase 5 revokes a permission grant inside a test.** It must restore the
  grant in `finally`, or it will leave the local database in a state that breaks
  later suites. If that proves fragile, **stop and ask** before seeding a
  throwaway role instead.
- Do not fix anything listed under Out of scope. Report it.
