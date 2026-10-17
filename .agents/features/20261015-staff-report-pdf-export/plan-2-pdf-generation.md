---
artifact: plan
schema: 1
feature: 20261015-staff-report-pdf-export
revision: 1
status: plan-approved
risk: standard
---

# Plan 2: Server-side PDF generation

- Feature: `.agents/features/20261015-staff-report-pdf-export/spec.md`
- Implements decisions: D1, D2, D3, D4, D5, D6, D7, D8, D13, D14
- Spec revision: 1
- Depends on: Plan 1 (its column split decides what the PDF renders for
  completed visits; building on the old shared branch would produce a PDF with a
  Status column and no Diagnosis)
- Status: plan-approved
- Estimate: about 330 lines of diff; split point: if it runs past 400, cut
  Phase 5 (the test) into its own part — never Phase 1 to 4, which are one
  working unit.

## Goal

OPD staff can ask for a report as a PDF. The server renders it with `pdfkit`,
writes it beside the CSVs in `server/storage/exports`, registers it with
`format: "PDF"`, and streams it back with the correct content type. Every page
carries the hospital lockup in the upper left, the report title with its date
range and generation date beside it, and a footer naming the staff member who
generated it with the page number.

## Evidence (checked in the repository)

- `server/src/services/staffOperationsService.js:1224`: `createReport()`. It
  already calls `getStaffForUser(userId)` on its first line and discards the
  result; that return value is the footer's name and position, at no extra
  query cost.
- `server/src/services/staffService.js:168`: `getStaffForUser()` returns the
  `OPDStaff` row.
- `server/prisma/schema.prisma:436`: `OPDStaff` holds `firstName`,
  `middleName`, `lastName`, `suffix`, `position`, `employeeNumber`.
- `server/src/services/staffOperationsService.js:19`: a module-local
  `fullName(person)` helper already joins first/middle/last/suffix. Reuse it;
  do not write a second one.
- `server/src/services/staffOperationsService.js:1240-1253`: the CSV write path
  — `buildReport`, `mkdir`, timestamped file name, `writeFile`, then the
  `prisma.report.update` that sets `READY`. The PDF branch goes here, and the
  `.csv` suffix at line 1245 is hardcoded.
- `server/src/services/staffOperationsService.js:1260`: `writeAudit(userId,
  "REPORT_GENERATED", "REPORT", record.id, { type, rows })`. Add `format` to
  this payload (spec Observability row).
- `server/src/services/staffOperationsService.js:1266-1275`: the `catch` marks
  the report `FAILED` with the message. A PDF failure must land here unchanged —
  do not add a second try/catch.
- `server/src/common/validators/operationsSchemas.js:115`:
  `format: z.literal("CSV").default("CSV")`. This is the gate that rejects
  `"PDF"` today.
- **`server/src/controllers/staffOperationsController.js:60`:
  `res.type("text/csv")` is hardcoded in `downloadReport`.** A PDF would be
  served as `text/csv`. This must be driven by the file, or every PDF download
  is mislabelled.
- `server/src/services/staffOperationsService.js:1277`: `getReportDownload()`
  returns only `{ fileName, storagePath }`. The controller needs the format, or
  must derive the type from the extension.
- `server/src/services/staffOperationsService.js:1286`: the path-traversal guard
  (`path.resolve` then a prefix check). It is format-agnostic and must not be
  touched.
- `server/src/services/documentStorageService.js:9`:
  `path.dirname(fileURLToPath(import.meta.url))` — the project's existing way to
  resolve a path relative to a module. Use it for the logo; `process.cwd()` is
  used for the export directory (`staffOperationsService.js:1052`) and is the
  wrong tool for an asset that ships with the source.
- `client/src/assets/brand/logo-full.webp`: 1254x1254 WebP. PDF cannot embed
  WebP. Ink bounds x 24..1233, y 361..939, from
  `client/src/components/common/HospitalLogo.jsx:18`.
- `eslint.config.js:16-21`: `server/storage/**` and `server/src/generated/**`
  are lint-ignored. A new `server/src/assets/` directory is **not** ignored, so
  put only binary files there, never JavaScript that would need linting.
- `server/src/config/env.js:44`: `EXPORT_DIRECTORY` defaults to
  `storage/exports`.
- `server/package.json`: no PDF library is present today.

## Phases

### Phase 1: The logo asset

- Convert `client/src/assets/brand/logo-full.webp` once, offline, to
  `server/src/assets/brand/logo-lockup.png`.
- Crop to the ink bounds (x 24..1233, y 361..939) so the artwork's dead margin
  does not become PDF whitespace. The crop is 1209x578.
- **Downscale before committing.** The mark renders about 150 pt wide; a
  1209x578 PNG is 224 KB (verified in the spec session) and is embedded in every
  document. Target roughly 480 px wide and record the resulting pixel size and
  byte size in the implementation report.
- Flatten onto white. The wordmark is white with a black outline, so an alpha
  PNG over a non-white fill would lose the lettering. A PDF page is white, but
  flattening makes that explicit rather than incidental.
- Pillow 11.1.0 is available on the development machine and does all of this;
  the conversion is a one-off, so do **not** add an image library to
  `package.json`.
- Commit the PNG. Do not delete or alter the client's `.webp`: it still serves
  the web UI.

### Phase 2: Accept the format

- `server/src/common/validators/operationsSchemas.js:115`: change
  `z.literal("CSV").default("CSV")` to `z.enum(["CSV", "PDF"]).default("CSV")`.
  The default keeps every existing caller and the existing test working.
- `server/src/services/staffOperationsService.js:1230-1238`: write
  `format: input.format` to the `Report` row instead of the hardcoded `"CSV"`.
- No Prisma migration. `ReportFormat.PDF` already exists
  (`server/prisma/schema.prisma:189`).

### Phase 3: The renderer

- New file `server/src/services/reportPdfService.js`. Keep it under the
  300-line target in `.agents/rules/project.md`; it must not exceed 500.
- One exported function, shaped to what `createReport` already has:
  `renderReportPdf({ headers, rows, title, dateFrom, dateTo, generatedBy, storagePath })`.
  It resolves when the file is fully written.
- `new PDFDocument({ size: "A4", layout: "landscape", bufferPages: true, margins })`.
  `bufferPages: true` is **required** — `Page N of M` cannot be written on page
  one until the last page exists.
- Pipe to `createWriteStream(storagePath)` and resolve on the stream's `finish`
  event, not on `doc.end()`. Returning early leaves `createReport` marking a
  half-written file `READY`.
- Letterhead, drawn on every page (D14): the PNG at the top-left margin, about
  150 pt wide; to its right the report title, the date range, and the generation
  date. Derive the title from the report type with an explicit map — the client
  does `type.replaceAll("_", " ")`
  (`client/src/pages/opd-staff/StaffReportsPage.jsx:117`), which yields
  "PATIENT VISITS" and is not a document title.
- When `dateFrom` and `dateTo` are both absent, print "All dates" rather than an
  empty range. Both are optional in `createReportSchema`.
- Table: compute column widths once from the page's printable width. Give
  Diagnosis the largest share — it is up to 1000 characters
  (`server/prisma/schema.prisma:522`) and D13 says it wraps rather than
  truncates. Measure each cell with `doc.heightOfString(text, { width })` and
  take the tallest as the row height, so a wrapped diagnosis grows its row.
- Page breaks: before drawing a row, if its height would cross the bottom
  margin, `doc.addPage()` and redraw the column header row (AC8). Do the
  letterhead and the header row in the `pageAdded` handler so every path gets
  them.
- Footer: after all rows, walk `doc.bufferedPageRange()`, `doc.switchToPage(i)`
  for each, and write `Generated by: <name> - <position>` on the left and
  `Page i+1 of N` on the right. Then `doc.flushPages()` and `doc.end()`.
  Writing the footer inside the row loop cannot produce the total and must not
  be attempted.
- Reserve the footer band in the bottom margin so a tall row cannot overlap it.

### Phase 4: Wire it in and fix the content type

- `server/src/services/staffOperationsService.js:1240-1253`: branch on
  `input.format`. CSV keeps `toCsv` and the `.csv` suffix exactly as they are;
  PDF calls `renderReportPdf` and uses a `.pdf` suffix. The surrounding
  `mkdir`, timestamp, `prisma.report.update` and the outer `try/catch` are
  shared — do not duplicate them.
- Pass the staff member through: `const staff = await getStaffForUser(userId)`
  at the top of `createReport` (it is already called; capture the result), then
  `generatedBy: { name: fullName(staff), position: staff.position }`.
- `server/src/services/staffOperationsService.js:1260`: add `format` to the
  audit payload.
- `server/src/services/staffOperationsService.js:1277`: return `format` from
  `getReportDownload` alongside `fileName` and `storagePath`.
- `server/src/controllers/staffOperationsController.js:60`: replace the
  hardcoded `res.type("text/csv")` with the type for the report's format —
  `application/pdf` for PDF, `text/csv` for CSV. Do not delete the line; an
  unset content type is a different bug.

### Phase 5: Test

- Extend `server/tests/integration/operations-flow.test.js`, following the
  existing report block at lines 427-451.
- Generate a `PATIENT_VISITS` report with `format: "PDF"`. Assert the report row
  is `READY` with `format: "PDF"`, the stored file exists, and its name ends
  `.pdf`.
- Download it and assert the response `content-type` is `application/pdf` and
  the body's first bytes are `%PDF-`. Read the body as a buffer, not as text.
- Assert the generating staff member's full name appears in the file's bytes.
  pdfkit writes text with a standard font and no compression by default, so a
  plain substring search over the buffer is enough; if the implementation
  enables compression this assertion must change with it — say so in the report
  rather than deleting the assertion.
- Add every new report's file and row to the `finally` cleanup at
  `operations-flow.test.js:456-459`, or the suite leaks files into
  `server/storage/exports`.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | none | `server/src/assets/brand/logo-lockup.png` (new, binary) | AC4 | Implementation report states pixel and byte size; manual look at the PDF |
| T2.2 | none | `operationsSchemas.js:115` enum; `createReport` writes `input.format` | AC1 | Integration test asserts `format: "PDF"` and `READY` |
| T2.3 | T2.1 | `reportPdfService.js` — document setup, A4 landscape | AC3 | Manual check of page size in a PDF reader |
| T2.4 | T2.3 | `reportPdfService.js` — letterhead on every page | AC4, AC5, AC14 (D14) | Manual check of a report that runs to two or more pages |
| T2.5 | T2.3 | `reportPdfService.js` — table, widths, row heights | AC11 | Manual check of a long diagnosis wrapping, not cut |
| T2.6 | T2.5 | `reportPdfService.js` — page breaks, repeated column header | AC8 | Manual check of page two's header row |
| T2.7 | T2.5 | `reportPdfService.js` — buffered footer pass | AC6, AC7 | Integration test finds the staff name in the bytes; manual check of `Page N of M` |
| T2.8 | T2.2, T2.7 | `staffOperationsService.js:1240-1260` — branch and audit | AC1, AC15 | Integration test; a forced failure still marks `FAILED` |
| T2.9 | T2.8 | `staffOperationsController.js:60` — content type | AC1 | Integration test asserts `application/pdf` |

Note: AC14 belongs to Plan 1 in the spec traceability. T2.4 lists it only
because the renderer must not crash on an empty Diagnosis cell; Plan 1 owns the
criterion and its test.

## Tests

- A PDF report generates, is `READY`, and is named `.pdf` → `operations-flow.test.js`
- The download carries `application/pdf` and a `%PDF-` header → same file
- The generating staff member's name is in the document → same file
- A CSV report is unaffected → the existing `PAYMENTS` assertions, unedited
- Pagination, wrapping, letterhead placement and `Page N of M` → **manual**.
  These are visual and no automated check in this repository can see them. Say
  so plainly in the implementation report rather than implying they are covered.

## Out of scope

- Everything in the spec's Out of scope list: the other four reports' columns,
  XLSX, any change to diagnosis access, client-side generation, encrypting
  report files, retention.
- The report generation form and the register table: Plan 3. This plan makes the
  server accept `format: "PDF"`, but nothing in the UI sends it yet, so after
  this plan the feature is reachable only by API. That is intended.
- The documentation updates: Plan 3 (AC16).
- Any refactor of `staffOperationsService.js` to get it under the file-size
  limit. It is already about 1300 lines. Report it; do not fix it here.

## Acceptance

- Spec: AC1, AC3, AC4, AC5, AC6, AC7, AC8, AC11, AC15.
- Technical: no Prisma migration; `reportPdfService.js` under 300 lines; the
  path-traversal guard at `staffOperationsService.js:1286` unchanged; the
  committed PNG's size recorded; `pdfkit`'s resolved version recorded in the
  implementation report.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`. Record real output.
- `npm --prefix server install pdfkit` is a dependency change the user has
  approved as D3. Record the exact resolved version; do not pin a version this
  plan invented.
- Manual, and required — the automated tests cannot see any of this:
  1. Generate a Completed patient visits PDF covering enough visits to run past
     one page. Confirm the logo is top-left on **every** page, the column header
     repeats, the footer names you and your position on every page, and the page
     numbers count correctly.
  2. Confirm a long diagnosis wraps and its row grows, with nothing cut off and
     nothing overlapping the footer.
  3. Generate a report with no date range and confirm the header reads
     "All dates" rather than showing an empty range.
  4. Generate a CSV in the same session and confirm it is unchanged.

## Expert skills to apply

- none. The skills index holds only workflow skills
  (`.agents/skills/INDEX.md`).

## Risks and stop points

- **`bufferPages` is load-bearing.** Without it `Page N of M` is unknowable on
  earlier pages. If an implementation finds itself writing "Page N" alone, stop:
  that silently drops AC7.
- **Resolving on `doc.end()` instead of the stream's `finish` marks a truncated
  file READY.** This is the most likely defect in this plan.
- The logo is white lettering with a black outline. If it is drawn on anything
  but a white fill the hospital's name disappears. Check the rendered PDF by
  eye, not by reasoning.
- If `pdfkit` pulls a transitive dependency that fails to install on Node 24,
  stop and report; do not substitute a different library, because D3 names this
  one.
- A deploy must run `npm install` for the server or the new import crashes the
  process at boot. Flag this in the implementation report.
- `server/src/services/staffOperationsService.js` carries an uncommitted change
  at line 366 from another feature, and archive plan 7 plans to edit lines
  429-676. If the report region at 1052-1300 has changed when you start, stop
  and report.
