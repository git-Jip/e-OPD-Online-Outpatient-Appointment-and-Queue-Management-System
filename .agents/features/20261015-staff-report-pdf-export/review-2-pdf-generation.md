---
artifact: review
schema: 1
feature: 20261015-staff-report-pdf-export
revision: 1
status: pass
risk: standard
---

# Review 2: Server-side PDF generation

- Plan: `plan-2-pdf-generation.md`; spec revision 1.
- Reviewer: independent reviewer agent, 2026-10-17. I did not implement this change.
- Baseline: `origin/main` at `00eb30334c06de60be79f2916949990b8467f22f`.
- Diff scope: all uncommitted report service, validator, controller, package, logo, and report test changes against that baseline, including untracked files. I read the real diff and source; no review of the old `uiFInalization` implementation is substituted for this port.
- Expert skills: `sdd-review`. No other indexed expert skill applies to PDF rendering.

## Round 1 (2026-10-17)

- Verdict: **changes-requested** for Plan 2. The long-name footer regression is fixed, but the renderer exceeds an explicit technical acceptance limit in the approved plan.

### Reviewer-run checks

| Command | Result |
| --- | --- |
| `npm --prefix server run test:report-pdf` | Pass, exit 0. It checks 1,000-character diagnosis, long multiline diagnosis, every page's title/header/page number, maximum schema-length staff identity on single and multiple pages, and missing-logo rejection. |
| `npm --prefix server run test:operations` on a fresh migrated localhost database | Pass, exit 0; database dropped afterward. PDF row, file, download MIME type and `%PDF-` header assertions passed. |
| `npm run lint`; `npm run build`; `npm run db:validate` | All pass, exit 0; build emits the existing large-chunk warning. |
| `git diff --check` | Exit 0; only an LF-to-CRLF warning for the integration test. |
| `npm run test` on a separate fresh migrated localhost database | Failed, exit 1, in unchanged payment-QR concurrency test with Prisma P2034 write conflict at `secretary-payment-qr-flow.test.js:1169`; report suites were not reached. Database dropped. Earlier implementation report says a previous full run passed. |

Before the recorded rerun, isolated-test setup attempts failed before feature tests because the migration command ran from the repository root, a Windows command invocation was malformed, and then `JWT_SECRET` was missing. Those attempts were corrected; every database created for them was dropped. They are not counted as passing checks.

### Acceptance and traceability

| Criterion / task | Result and evidence |
| --- | --- |
| AC1 / T2.2, T2.8, T2.9 | Met. `operationsSchemas.js:119`, `staffOperationsService.js:1251-1306`, `staffOperationsController.js:60`; the operations test passed on PDF `READY`, `.pdf`, stored file, `application/pdf`, `%PDF-`. |
| AC3 / T2.3 | Met in source: `reportPdfService.js:137-141` creates A4 landscape pages. The implementation report records manual page-size inspection; I did not independently open a PDF reader. |
| AC4 / T2.1, T2.4 | Met. The committed 480 x 229 RGB lockup is 66,150 bytes; `reportPdfService.js:157,191-194,240-244` validates and draws it on the first and continuation pages. Focused test checks a logo image invocation on each page. |
| AC5 / T2.4 | Met. Title, period, generation date render in `reportPdfService.js:197-208` from the report type and date bounds; focus test checks repeated title. |
| AC6, AC7 / T2.7 | Met. Footer is measured before row layout and reserved in `reportPdfService.js:176-188`; each buffered page receives complete attribution and `Page N of M` at `:320-345`. Maximum-length staff regression passed. |
| AC8 / T2.6 | Met. `nextPage()` redraws letterhead and column header at `reportPdfService.js:240-246`; oversized rows call it explicitly at `:268-303`. Focused multi-page regression passed. |
| AC11 / T2.5 | Met. Column weighting and wrapped long-row path at `reportPdfService.js:42-51,265-313`; focused test preserves all 250 `Dx` entries and 1,000 `W` characters. |
| AC15 / T2.8 | Supported by source: PDF rendering is inside the shared `createReport()` try/catch at `staffOperationsService.js:1267-1316`, which marks `FAILED` with the message. The focused test forces missing-logo rejection before output creation. An end-to-end assertion of the database's `FAILED` row on PDF failure remains unverified. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | The new renderer is **349 lines**. Plan 2's Technical Acceptance explicitly requires `reportPdfService.js` under 300 lines, even though the project hard limit is 500. The extra lines came from the necessary oversized-row and footer fixes, but the approved limit still applies. | `server/src/services/reportPdfService.js:1-349`; `plan-2-pdf-generation.md` Acceptance | Reduce the renderer below 300 lines by extracting a coherent helper or removing redundant source text while preserving pagination, logo validation and long-name behavior; rerun the focused regression and normal gates. |

### Scope, safety, and limits

The PDF branch shares the existing report register, audit and error handling. The audit payload includes format at `staffOperationsService.js:1301-1305`; the download guard at `:1327-1334` is unchanged. OPD staff authorization remains the existing route/service boundary, and no other role gains diagnosis access. No Prisma migration is needed: `ReportFormat.PDF`, `Report.format`, and `Appointment.diagnosis` already exist. The server lockfile resolves `pdfkit` 0.20.2, an approved dependency. A missing logo fails before creating the output file. I did not run `npm run test:e2e` or authenticate through the personnel UI; the implementation report describes the occupied app ports and MFA limit. AC15's database failure state was read in code, not forced through the API test.

## Round 2 (2026-10-17)

- Scope reviewed: F1 fix and the current uncommitted diff against the same `origin/main` baseline, including new `server/src/services/reportPdfLayout.js`. The implementer did not edit this review file.
- Verdict: **pass**. The renderer is 290 lines, below Plan 2's 300-line technical limit. The 58-line helper contains only the column-width, cell-text, and line-wrapping functions extracted from the prior renderer. The renderer still owns document setup, letterhead, rows, page breaks, footer and stream completion. No new AC or task gap was found; the AC1/3-8/11/15 and T2.1-T2.9 evidence and operational limits in Round 1 remain applicable.

### Reviewer-run checks

| Command | Result |
| --- | --- |
| `npm --prefix server run test:report-pdf` | Pass, exit 0, including oversized diagnosis, maximum schema-length staff identity on single and multiple pages, and missing-logo rejection. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing >500 kB chunk warning. |
| `git diff --check` | Pass, exit 0; Git emitted only the existing LF-to-CRLF warning for `operations-flow.test.js`. |

### F1 resolution and scope

| Finding | Result | Evidence |
| --- | --- | --- |
| F1: renderer over 300 lines | Resolved | `reportPdfService.js` is 290 lines and `reportPdfLayout.js` is 58 lines. The extracted exports match the functions previously in the renderer; all call sites now import those functions. The focused PDF regression passed after extraction. |

No blocker or major finding remains. The Round 1 operations integration test passed on a disposable local database before this pure helper extraction; it was not rerun in Round 2. The Round 1 full-suite rerun failed in the unchanged payment-QR concurrency test with Prisma P2034. `npm run test:e2e` and the MFA-protected UI workflow remain unverified. No schema or migration changed in this fix round.
