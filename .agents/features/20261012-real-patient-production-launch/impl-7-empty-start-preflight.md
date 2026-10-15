---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 7: Empty-start production preflight

- Plan: `plan-7-empty-start-preflight.md`
- Part: all
- Date: 2026-10-14
- Spec revision: 2

## Summary

A standalone read-only command now checks the pinned production project, exact local migration names and checksums, expected public tables, access seed, zero operational rows, and an empty private medical bucket. It fails with a safe check name and never prints connection errors or credentials. No hosted connection was made.

## Files changed

| File | Change |
| --- | --- |
| `server/scripts/production-empty-preflight.js` | Safe command entry point and exit status. |
| `server/scripts/lib/productionEmptyPreflight.js` | Target validation, release expectations, read-only queries, and fail-closed checks. |
| `server/src/services/roleService.js` | Export existing seed definitions without loading Prisma for offline preflight checks. |
| `server/tests/unit/production-empty-preflight.test.js` | Offline positive and negative preflight tests. |

## Deviations from the plan

- `server/package.json` was already dirty from other work, so no npm alias was added. Run the command directly with Node.
- `design.md` was not changed; the approved Plan 7 records this check's design. The existing `design.md` still describes historical source selection.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `node --test tests/unit/production-empty-preflight.test.js` (server) | Pass, 8/8. |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-chunk warning. |
| `npm run db:validate` without `DATABASE_URL` | Failed before schema load because the variable was missing. |
| `npm run db:validate` with a placeholder local URL | Pass; schema valid, no database connection. |
| `node scripts/production-empty-preflight.js` without target URL | Expected exit 1, safe `production-target` error. |
| `git diff --check` | Pass. |

## Manual checks

- Done: inspected all command SQL; it uses `BEGIN ... READ ONLY`, `SELECT`, and `ROLLBACK` only.
- Not done: hosted production run, integration suites needing a disposable PostgreSQL database, and browser E2E. These are separate from this offline implementation and the production run requires a credential and independent review.

## Notes for reviewer

- `_prisma_migrations` and public table names are checked exactly. This does not prove that no one changed a column manually after migration; that remains a separate schema-drift check before cutover.
- `.agents/state/tasks.md` had pre-existing changes, so it was left untouched.
- `docs/proposed-project.md:83` still contains an obsolete local-account migration sentence. The approved spec revision 2 and this command exclude every local row and file.
- No schema or persisted field changed; no Prisma migration is needed.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: 10 focused tests after review round 1 fixes; hosted evidence pending.
- Escaped defects: unknown.

## Fix round 1 (2026-10-14)

- F1: set PostgreSQL `statement_timeout` with `SET LOCAL` inside the read-only transaction; retained the client query timeout. The focused test asserts the server command precedes all reads.
- F2: added missing-bucket and simulated connection-failure tests. Connection failure maps to a safe `connection` check and closes the client.
- F3: added `--help` with a no-secret invocation example and a focused CLI test.
- Checks rerun: focused tests 10/10 pass; lint pass; build pass with existing chunk warning; Prisma schema validation pass with placeholder local URL; `git diff --check` pass; `--help` exit 0. No hosted connection.
