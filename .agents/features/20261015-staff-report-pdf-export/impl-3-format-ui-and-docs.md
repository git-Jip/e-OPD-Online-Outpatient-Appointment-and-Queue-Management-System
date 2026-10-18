---
artifact: implementation-report
schema: 1
feature: 20261015-staff-report-pdf-export
plan: plan-3-format-ui-and-docs
revision: 1
status: ready-for-review
---

# Implementation report: Plan 3, Format selector, register column, documentation

- Plan: `.agents/features/20261015-staff-report-pdf-export/plan-3-format-ui-and-docs.md`
- Spec revision: 1
- Decisions implemented: D1 (the choosing half), D9, D10
- Acceptance criteria claimed: AC12, AC13, AC16

## What changed

| File | Change |
| --- | --- |
| `client/src/pages/opd-staff/StaffReportsPage.jsx` | Format select, button and message wording, hero copy, Format column, download label |
| `docs/proposed-project.md` | Wrote the empty `### Reports` section |
| `docs/modules/opd-staff/modules.md` | Three submodule descriptions no longer say CSV-only |

No server file was touched, as the plan required.

The form's `emptyForm` already carried `format: "CSV"` and `generateReport(form)`
already posted it, so only the control was missing. CSV stays preselected
(AC12).

The grid went from `sm:grid-cols-3` to `sm:grid-cols-2 lg:grid-cols-4` so four
controls sit two-by-two on a small screen and in one row on a wide one, rather
than leaving a stray cell.

The register's Format cell and the download label both read `report.format`,
which `serializeReport` already returned — no API change was needed. Both are
plain text, not badges: `statusTone.js` is the vocabulary for status, and a file
format is not a status.

## Deviation from the plan

None.

## Checks

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | **pass**, no output |
| Build | `npm run build` | **pass**, with the known pre-existing >500 kB chunk-size warning |

`npm run db:validate` and `npm run test` are not claimed for this plan — it
changes no server or Prisma file.

## Full-suite result for the whole feature

`npm run test` **exits 1**. The failure is `test:patient`
(`server/tests/integration/patient-flow.test.js:445`), asserting `'NO_SLOTS' !==
'OPEN'`.

**This failure is not caused by this feature.** Evidence:

- The test computes its first slot as
  `min(ceil((currentMinutes + 10) / 5) * 5, 23 * 60 + 30)`
  (`patient-flow.test.js:19-22`) and books it for **today**
  (`getBusinessDateText()`, `:30`). The suite was run at 23:45 Asia/Manila, so
  the clamp put the first slot at 23:30 — already in the past — and the
  availability endpoint correctly answered `NO_SLOTS`. The suite fails on any
  run after roughly 23:20 hospital-local time, with or without this feature.
- Nothing this feature changed is reachable from `/doctors/:id/availability`:
  `doctorService.js`, `appointmentService.js`, `doctorController.js` and
  `doctorsRoutes.js` import none of `staffOperationsService`,
  `operationsSchemas`, `reportPdfService` or `staffOperationsController`.

Because `npm run test` is an `&&` chain, it stopped at `test:patient` and the 15
suites after it never ran in that invocation. They were run individually
afterwards. Results:

- Before the failure, 8 suites passed: `test:sms-unit`, `test:queue-order`,
  `test:appointment-check-in`, `test:appointment-intervals`, `test:auth`,
  `test:production-config`, `test:realtime`, `test:record-claim`.
- `test:patient` — **fail**, clock-dependent, described above.
- The 16 suites after it were then run one by one. **15 passed**:
  `test:appointment-slots`, `test:doctor`, `test:secretary`,
  `test:secretary-walk-in`, `test:payment-qr`, `test:payment-foundation`,
  `test:directory-archive`, `test:directory-atomic`, `test:directory-active`,
  `test:directory-access`, `test:staff`, `test:sms`, `test:operations`,
  `test:admin`, `test:admin-utils`.
- `test:directory-restore` — **fail**, and also clock-dependent: it books a
  same-day appointment and the API answered
  `409 Today's clinic list is already full or unavailable`
  (`patient-directory-archive-fixtures.js:185`, from
  `patient-directory-restore-flow.test.js:301`). Same cause as `test:patient`:
  the run was at about 23:50 Asia/Manila and the clinic day was over. It touches
  no report code.

**Total across all 25 suites: 23 pass, 2 fail, both clock-dependent and both
unrelated to this feature.** A reviewer should re-run `npm run test` during
business hours; if `test:patient` and `test:directory-restore` still fail then,
that is a finding this report does not cover.

## Not done or not verified

- **The UI was never exercised in a browser.** The reports page is behind
  personnel MFA and the Playwright suite needs Clerk keys and an installed
  Chrome channel, so the format select, the Format column and the download
  labels were verified by reading the built output and the diff only. Nobody has
  clicked Generate on this page. This is the main thing a reviewer should do by
  hand.
- `npm run test:e2e` was not run.
- The responsive behaviour of the four-control grid was reasoned about, not
  measured at a real viewport.
- No screenshot of the page exists.

## Unrelated problems found, not fixed

- `test:patient` is time-of-day dependent and will fail every night after about
  23:20 Asia/Manila. Worth fixing on its own, and not touched here.
- `npm audit --omit=dev` in `server/`: 3 pre-existing advisories, 1 critical
  (`proxy-addr`), 1 high and 1 moderate (`nodemailer`). None from `pdfkit`.
