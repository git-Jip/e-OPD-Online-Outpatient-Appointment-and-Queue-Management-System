---
artifact: plan
schema: 1
feature: 20261015-staff-report-pdf-export
revision: 1
status: plan-approved
risk: standard
---

# Plan 3: Format selector, register column, documentation

- Feature: `.agents/features/20261015-staff-report-pdf-export/spec.md`
- Implements decisions: D1 (the choosing half), D9, D10
- Spec revision: 1
- Depends on: Plan 2 (the server must accept `format: "PDF"` before the UI can
  offer it; shipping this first would give staff a control that 400s)
- Status: plan-approved
- Estimate: about 90 lines of diff; split point: none needed

## Goal

OPD staff pick CSV or PDF in the generation form, the register shows which
format each report is, and the download control is labelled with it. The scope
documents describe PDF output instead of claiming reports are CSV-only.

## Evidence (checked in the repository)

- `client/src/pages/opd-staff/StaffReportsPage.jsx:12`: `emptyForm` **already
  carries `format: "CSV"`**, and `generateReport(form)` already posts the whole
  form object. The client sends the field today; only a control to change it is
  missing.
- `client/src/pages/opd-staff/StaffReportsPage.jsx:81`: the existing report-type
  `<select>`, with the class list to copy for a second one.
- `client/src/pages/opd-staff/StaffReportsPage.jsx:99`: the submit button reads
  `"Generate CSV"`.
- `client/src/pages/opd-staff/StaffReportsPage.jsx:43`: on success the page sets
  `"CSV report generated successfully."`.
- `client/src/pages/opd-staff/StaffReportsPage.jsx:107-110`: the register's four
  headers — Type, Created, Status, File.
- `client/src/pages/opd-staff/StaffReportsPage.jsx:121`: the download control
  reads `"Download CSV"`.
- `client/src/pages/opd-staff/StaffReportsPage.jsx:70`: the hero copy says
  "Generate downloadable CSV reports for OPD operations."
- `server/src/services/staffOperationsService.js:1204`: `serializeReport`
  **already returns `format`**, so `/staff/reports` needs no server change for
  the register column.
- `client/src/services/operationsService.js:30`: `downloadReport` uses
  `report.fileName` for the saved name, so a `.pdf` suffix flows through with no
  change.
- `docs/proposed-project.md:171-173`: the `### Reports` section is an **empty
  placeholder** — a heading followed by a bare `-`. AC16 means writing it, not
  editing a sentence.
- `docs/modules/opd-staff/modules.md:162`: "allows staff to generate and
  download CSV reports for OPD operations."
- `docs/modules/opd-staff/modules.md:178`: "lets staff generate CSV reports
  for ..." — names the five report types.
- `docs/modules/opd-staff/modules.md:186`: "allows staff to download CSV files
  for reports that are ready."
- `.agents/rules/project.md` Conventions: colour is never the only signal, and
  status presentation is defined once in `client/src/utils/statusTone.js` and
  `client/src/components/common/StatusBadge.jsx`. A format column must not
  invent a second badge vocabulary.

## Phases

### Phase 1: The generation form

- Add a Format `<select>` beside the existing Report type select
  (`StaffReportsPage.jsx:81`), with options CSV and PDF, bound to `form.format`.
  Copy the existing select's classes; do not introduce new styling.
- The grid at line 79 is `sm:grid-cols-3` holding three controls. A fourth
  control makes it uneven — move to a layout that keeps the row tidy at both
  widths rather than leaving a stray cell.
- Change the submit button (`:99`) from `"Generate CSV"` to `"Generate report"`.
  It now generates either.
- Change the success message (`:43`) from `"CSV report generated successfully."`
  to wording that does not name a format.
- Change the hero copy (`:70`) so it does not say reports are CSV.

### Phase 2: The register

- Add a Format column header (`:107-110`) and its cell, reading `report.format`,
  which the API already returns.
- Label the download control (`:121`) with that row's format:
  `Download ${report.format}`.
- Plain text, not a badge. `statusTone.js` is the vocabulary for *status*; a
  file format is not a status and must not borrow its colours.

### Phase 3: Documentation

- `docs/proposed-project.md:171`: write the `### Reports` section. Cover the
  five report types, the optional date range, both output formats, and the fact
  that a generated report is registered, downloadable, and carries the hospital
  letterhead with the name of the staff member who generated it.
- `docs/modules/opd-staff/modules.md:162, 178, 186`: replace "CSV" with wording
  that covers both formats in all three submodule descriptions.
- Do not restate the column change from Plan 1 as a scope change: the documents
  do not enumerate report columns, so there is nothing there to correct.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | Plan 2 | `StaffReportsPage.jsx` — format select, default CSV | AC12 | Manual: the form offers both, CSV preselected |
| T3.2 | T3.1 | `StaffReportsPage.jsx` — button and message wording | AC12 | Manual |
| T3.3 | Plan 2 | `StaffReportsPage.jsx` — Format column and download label | AC13 | Manual: a PDF row reads "Download PDF" |
| T3.4 | none | `docs/proposed-project.md`, `docs/modules/opd-staff/modules.md` | AC16 | Reviewer reads the diff |

## Tests

- No automated test. This repository's Playwright suite (`tests/e2e`) needs
  Clerk keys and an installed Chrome channel (`.agents/rules/project.md`), and
  the reports page is behind personnel MFA. Verification is manual, and the
  implementation report must say so rather than implying coverage.
- `npm run lint` and `npm run build` must pass.

## Out of scope

- Everything in the spec's Out of scope list.
- The server. Plans 1 and 2 own it; if this plan needs a server change,
  something was missed — stop and report.
- Any change to `client/src/styles.css`. The format select reuses existing
  classes; it needs no new token.
- A format filter on the register, sorting, or pagination: nobody asked.

## Acceptance

- Spec: AC12, AC13, AC16.
- Technical: no new colour literal (`.agents/rules/project.md` Conventions);
  `StaffReportsPage.jsx` stays under 300 lines (it is 131 today); no server file
  touched.

## Verification

- Commands: `npm run lint`, `npm run build`. Record real output.
- `npm run test` and `npm run db:validate` are **not** required: no server or
  Prisma file changes. Do not claim them.
- Manual: sign in as OPD staff, generate one CSV and one PDF, confirm the
  register shows the format for each row and each download control is labelled
  correctly, and confirm both files open.

## Expert skills to apply

- none. The skills index holds only workflow skills
  (`.agents/skills/INDEX.md`).

## Risks and stop points

- Shipping this before Plan 2 gives staff a PDF option the server rejects.
  Check that `operationsSchemas.js` accepts `"PDF"` before starting.
- `20261005-patient-question-submission/plan-4-staff-inbox-ui.md:33` lists
  `StaffReportsPage.jsx` among the staff pages it reads for styling. It is
  unbuilt and does not edit this file, but if it has landed by the time you
  start, re-check.
- If the fourth control makes the form grid awkward at small widths, fix the
  layout; do not drop the control or hide it behind a toggle.
