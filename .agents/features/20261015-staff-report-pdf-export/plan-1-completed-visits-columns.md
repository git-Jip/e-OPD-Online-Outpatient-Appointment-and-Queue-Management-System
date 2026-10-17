---
artifact: plan
schema: 1
feature: 20261015-staff-report-pdf-export
revision: 1
status: plan-approved
risk: standard
---

# Plan 1: Completed patient visits columns

- Feature: `.agents/features/20261015-staff-report-pdf-export/spec.md`
- Implements decisions: D11, D12
- Spec revision: 1
- Depends on: none
- Status: plan-approved
- Estimate: about 70 lines of diff; split point: none needed

## Goal

The Completed patient visits report shows a Diagnosis column and no Status
column. The Appointments report is unchanged. This happens in the shared column
builder, so it is true of CSV today and of PDF once Plan 2 lands. No dependency
is added and no file is created, so this plan can ship on its own.

## Evidence (checked in the repository)

- `server/src/services/staffOperationsService.js:1085`: one `if` branch builds
  the columns for both `APPOINTMENTS` and `PATIENT_VISITS`. This is the line
  that must split.
- `server/src/services/staffOperationsService.js:1089`:
  `status: type === "PATIENT_VISITS" ? "COMPLETED" : undefined` is the filter
  that makes the Status column constant for completed visits.
- `server/src/services/staffOperationsService.js:1095-1102`: the current shared
  header list is Date, Time, Patient, Doctor, Source, Status.
- `server/src/services/staffOperationsService.js:1103-1110`: the current shared
  row mapping. `appointment.status` is read here and must stay for
  `APPOINTMENTS`.
- `server/prisma/schema.prisma:522`: `diagnosis String? @db.VarChar(1000)` on
  `Appointment`. It is nullable in the database, so a row can carry `null` even
  though completion requires one.
- `server/src/services/doctorModuleService.js:1369`: completion is refused
  without a diagnosis, which is why the column is populated in practice.
- `server/src/services/staffOperationsService.js:1062`: `toCsv()` reads
  `headers` and `rows` generically, so it needs no change at all.
- `server/src/services/staffService.js:52`, `server/src/services/staffService.js:330`:
  OPD staff already read `diagnosis`. No authorization change is required.
- `server/tests/integration/operations-flow.test.js:427-451`: the existing
  report test posts a `PAYMENTS` report, asserts `READY`, stats the file and
  matches the downloaded text. This is the pattern to extend.

## Phases

### Phase 1: Split the column builder

- In `buildReport()` at `server/src/services/staffOperationsService.js:1085`,
  separate the `PATIENT_VISITS` case from `APPOINTMENTS`.
- Keep one Prisma query. Only the `headers` and `rows` differ; do not duplicate
  the `findMany` call or the `include`. Add `diagnosis` to nothing — the full
  `appointment` record is already returned.
- `APPOINTMENTS` keeps exactly its current six headers and six row keys.
- `PATIENT_VISITS` headers become: Date, Time, Patient, Doctor, Source,
  Diagnosis. `Status` is removed; `Diagnosis` takes its place at the end.
- `PATIENT_VISITS` rows map `diagnosis: appointment.diagnosis ?? ""`. The `?? ""`
  is load-bearing: the column is nullable (`schema.prisma:522`) and `csvEscape`
  at `server/src/services/staffOperationsService.js:1056` returns `""` for
  null, but the PDF renderer in Plan 2 will call string methods on the value.
  Normalising here means neither serializer has to.
- Leave a short comment on the `PATIENT_VISITS` branch saying why Status is
  absent: the query filters `COMPLETED`, so the column was the same value on
  every row. This stops a later agent "restoring" it.

### Phase 2: Test

- Extend `server/tests/integration/operations-flow.test.js`: after the existing
  `PAYMENTS` report assertions, generate a `PATIENT_VISITS` CSV report for the
  same date and assert the header line contains `Diagnosis` and does not
  contain `Status`.
- Add an `APPOINTMENTS` CSV assertion in the same block proving its header line
  still contains `Status`. This is the regression guard for AC10 and AC2.
- Follow the existing cleanup pattern in the `finally` block
  (`operations-flow.test.js:456-459`): every report created must have its file
  removed and its row deleted, or the suite leaks files into
  `server/storage/exports`.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `staffOperationsService.js:1085` — split the shared branch | AC10 | New `APPOINTMENTS` header assertion in `operations-flow.test.js` |
| T1.2 | T1.1 | `staffOperationsService.js` — `PATIENT_VISITS` headers and rows | AC9 | New `PATIENT_VISITS` header assertion |
| T1.3 | T1.2 | `staffOperationsService.js` — `diagnosis ?? ""` | AC14 | A completed visit with `diagnosis: null` generates without throwing |
| T1.4 | T1.1 | `operations-flow.test.js` — regression for the four untouched types | AC2 | Existing `PAYMENTS` assertions still pass unedited |

## Tests

- Completed patient visits CSV has a Diagnosis column and no Status column →
  `server/tests/integration/operations-flow.test.js`
- Appointments CSV still has a Status column → same file
- A completed visit with a null diagnosis still generates → same file, by
  seeding or clearing one appointment's diagnosis before generating
- The four untouched report types are unchanged → the existing `PAYMENTS`
  assertions, which must pass **without being edited**

## Out of scope

- Queue, Payments, Doctor schedules and Appointments columns (spec Out of scope).
- PDF output of any kind: that is Plan 2. This plan must not import a PDF
  library or add one to `package.json`.
- Any change to who may read a diagnosis.
- XLSX output.
- Encrypting report files at rest or changing retention.
- The UI. The register and the generation form are Plan 3.

## Acceptance

- Spec: AC2, AC9, AC10, AC14.
- Technical: no new dependency; no new file; `staffOperationsService.js` stays
  under the 500-line hard limit is **not** applicable — it is already far over
  at about 1300 lines, and this plan must not grow it by more than the split
  requires. Do not refactor the file to fix that; report it instead.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`. Record the real output of each, including failures.
- `npm run test` needs a reachable local Postgres from `server/.env`
  `DATABASE_URL` (`.agents/rules/project.md`). If it is unreachable, say so and
  do not claim the suite passed.
- Manual: generate a Completed patient visits CSV as OPD staff, open it, confirm
  the Diagnosis column holds the doctor's text and there is no Status column.

## Expert skills to apply

- none. The skills index holds only workflow skills
  (`.agents/skills/INDEX.md`).

## Risks and stop points

- `server/src/services/staffOperationsService.js` has an uncommitted change from
  the payment-checkout-integrity feature at line 366. Archive plan 7 also plans
  to edit lines 429-676. Both are far from the report region at 1052-1300.
  **If the report region itself has changed when you start, stop and report.**
- If splitting the branch would duplicate the Prisma query, stop: that is a sign
  of the wrong split. Share the query, fork only the serialization.
- If a reviewer asks for the Status column back on completed visits, that
  contradicts D11 and needs the spec changed first, not the plan.
