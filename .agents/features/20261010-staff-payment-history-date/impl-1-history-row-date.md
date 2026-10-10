---
artifact: implementation
schema: 1
feature: 20261010-staff-payment-history-date
revision: 1
status: ready-for-review
risk: standard
---

# Implementation 1: Personnel payment History date

- Plan: `plan-1-history-row-date.md`
- Part: all
- Date: 2026-10-10
- Spec revision: 1

## Summary

The shared Doctor Secretary and OPD Staff payment History row now displays `Paid` for a usable payment time, `Verified` for a usable verification-only time, or `Date not recorded`. The date line is absent from Current rows, and the separate Patient page and receipt remain unchanged. Project and role module descriptions now state this behavior.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/common/PaymentWorkspacePage.jsx` | Adds a History-only date label with valid-timestamp fallback. Its separate header contrast correction was independently reviewed as a narrow regression fix. |
| `docs/proposed-project.md` | Adds the personnel History-row date rule. |
| `docs/modules/doctor-secretary/modules.md` | Describes the date in verified History rows. |
| `docs/modules/opd-staff/modules.md` | Describes the same read-only row date. |

## Deviations from the plan

- None. The original provisional generic `Transaction date` label was corrected to the approved Paid/Verified distinction.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; existing warning for a chunk above 500 kB. |
| `npm run db:validate` with an inert local schema URL | Passed, exit 0; no database connection or mutation. |
| `npm run test:e2e -- --config=playwright.branch-check.config.js` | 33 passed against branch port 5174. Temporary test config and copied ignored client `.env` were removed afterward. |
| `git diff --check` | Passed, exit 0; Git printed line-ending warnings only. |
| `npm run test` / `npm run check` | Not run: the full server integration chain would use the standing local development database, and the prior attempt to prepare an isolated database was blocked by automatic policy review. No server code changed here. |

## Manual checks

- Done: with a disposable Doctor Secretary account on branch port 5174, History showed 25 verified records, with visible `Paid: <date/time>` labels on the rows. Current showed zero records, so the absence of a date line there could not be checked on a populated row. No payment or exception action was submitted.
- Not done: verified-only and missing-timestamp fixtures have not been confirmed; OPD Staff's shared History view was not separately revisited for this change.

## Notes for the reviewer

- Check that an invalid paid timestamp falls back to a valid verification timestamp; the helper validates each value before formatting.
- The shared workspace is used by Secretary and OPD Staff only. The patient payment page does not call it.
- No schema, roles, permissions, statuses, enums, relationships, or persisted fields changed; no migration is needed.
- `document-module` was inspected, but its required `.agents/rules/module-documentation.md` and `.agents/rules/documentation-style.md` files are absent. The narrow prose revision followed the approved spec and available project rules.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0 for this plan.
- Automated acceptance coverage: existing browser suite does not target these labels.
- Escaped defects: unknown.
