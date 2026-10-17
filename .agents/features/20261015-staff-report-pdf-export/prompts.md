# Prompts: OPD staff report PDF export

Paste one block per new session, in order. Run the doctor before implementation.
Each step starts only after the previous one is reviewed and shipped.

Plan order is a dependency order, not a preference:

- Plan 1 is independent and can ship alone.
- Plan 2 needs Plan 1's column split, or the PDF renders a Status column and no
  Diagnosis.
- Plan 3 needs Plan 2, or the UI offers a format the server rejects.

## Plan 1: Completed patient visits columns

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261015-staff-report-pdf-export/plan-1-completed-visits-columns.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261015-staff-report-pdf-export/plan-1-completed-visits-columns.md
```

After a pass:

```text
/sdd-ship .agents/features/20261015-staff-report-pdf-export/plan-1-completed-visits-columns.md
```

## Plan 2: Server-side PDF generation

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261015-staff-report-pdf-export/plan-2-pdf-generation.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261015-staff-report-pdf-export/plan-2-pdf-generation.md
```

After a pass:

```text
/sdd-ship .agents/features/20261015-staff-report-pdf-export/plan-2-pdf-generation.md
```

Plan 2 installs a dependency (`pdfkit`, D3) and commits a binary asset
(`server/src/assets/brand/logo-lockup.png`, D4). The reviewer checks that the
resolved version and the asset's pixel and byte size are both recorded in the
implementation report.

## Plan 3: Format selector, register column, documentation

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261015-staff-report-pdf-export/plan-3-format-ui-and-docs.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261015-staff-report-pdf-export/plan-3-format-ui-and-docs.md
```

After a pass:

```text
/sdd-ship .agents/features/20261015-staff-report-pdf-export/plan-3-format-ui-and-docs.md
```

## All in one session (optional)

Do not use this shortcut for High-risk work or for changes to the SDD kit
itself. Independent review is part of the control, not an optional speed mode.

This feature is Standard lane, so one session is allowed. If you take it,
Plan 2's manual checks still have to be done by eye — pagination, the logo on
every page, the repeated column header, a wrapped diagnosis and `Page N of M`
have no automated coverage in this repository, and no session may report them
as passing without having looked.
