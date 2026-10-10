---
artifact: implementation
schema: 1
feature: 20261010-past-appointments-order
revision: 1
status: ready-for-review
risk: standard
---

# Implementation 1: Patient Past visit order

- Plan: `plan-1-visit-order.md`
- Part: all
- Date: 2026-10-10
- Spec revision: 1

## Summary

The provisional Patient Past comparator orders by scheduled visit date and start time, newest first, then closure time. The authoritative project description and patient module prose now state the same rule. Active ordering and status membership were not changed.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/patient/AppointmentListPage.jsx` | Reuses scheduled visit time for Past ordering and retains closure time as the tie-breaker. |
| `docs/proposed-project.md` | Replaces the conflicting Past-order rule. |
| `docs/modules/patient/modules.md` | Aligns the Past Appointment Records description. |

## Deviations from the plan

- None. The local comparator existed provisionally before plan approval; it was checked against the approved plan rather than rewritten.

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

- Done: disposable Patient account showed 32 Past records; visible visit dates and start times descended from newest to oldest on the branch UI.
- Not done: Active was empty for this account, so nearest-first Active ordering could not be checked in the browser. Closure-time tie-breaking was not visible in the rendered rows; the comparator is available for independent code review.

## Notes for the reviewer

- The user approved replacing the old most-recently-closed rule before the two documentation edits.
- No schema, roles, permissions, statuses, enums, relationships, or persisted fields changed; no migration is needed.
- `document-module` was inspected, but its required `.agents/rules/module-documentation.md` and `.agents/rules/documentation-style.md` files are absent. The narrow prose revision followed the approved spec and available project rules.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0 for this plan.
- Automated acceptance coverage: existing browser suite does not target this comparator.
- Escaped defects: unknown.
