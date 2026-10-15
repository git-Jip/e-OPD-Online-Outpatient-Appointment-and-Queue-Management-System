---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
plan: plan-8-production-access-seed.md
status: ready-for-review
---

# Plan 8 implementation

Added `server/scripts/production-access-seed.js` and `server/scripts/lib/productionAccessSeed.js`. The command previews by default, pins the production target through the reviewed connection parser, and applies only the two known missing permissions and four grants in one transaction when given `--apply`. It verifies migration history, schema, an exact 5/9/13 baseline, and zero operational rows first. A complete 5/11/17 seed is a no-op; drift, nonempty data, query failure, and partial insertion roll back. No database schema changed, so no Prisma migration is needed.

Added six focused offline tests in `server/tests/unit/production-access-seed.test.js`. They cover target rejection, preview, exact apply, retry no-op, baseline/operational failures, rollback, and error redaction.

Checks run on 2026-10-14:

- `node --test server/tests/unit/production-access-seed.test.js server/tests/unit/production-empty-preflight.test.js`: 16 passed.
- `npm run lint`: passed.
- `npm run build`: passed with the existing bundle-size warning.
- `npm run db:validate`: first failed because `DATABASE_URL` was absent; passed when given a local-only dummy URL for schema validation.
- `npm run test`: unit suites passed, then the auth integration suite stopped with P1001 because no local PostgreSQL server was reachable at `127.0.0.1:5432` using the dummy URL.
- `git diff --check`: passed for tracked changes; new untracked files were checked by ESLint and the focused test.
- `npm run test:e2e`: not run because the local database and Clerk test configuration are unavailable in this worktree.

At the initial code-review handoff, hosted preview and apply had not run. The feature line in `.agents/state/tasks.md` was already modified by other work, so it was left untouched.

Expert skill: `migration` (pinned target, exact baseline, atomic application, retry no-op, rollback).

## Review follow-up

Addressed both minor review findings before hosted use: a failed rollback now reports `rollback-uncertain`, and the fake-client tests cover inactive-role drift, extra-grant drift, lock failure, and rollback failure. Focused tests passed 17/17 and lint passed after this change. The independent reviewer approved this follow-up before hosted execution.

## Hosted execution after independent review

The user approved Plan 8 and the production repair. A one-time loopback form passed the database password directly to the reviewed server commands without saving or displaying it. The guarded preview matched the exact 5-role/9-permission/13-grant production seed and zero operational rows. The apply command inserted two permissions and four grants. Plan 7's read-only preflight then returned `status: passed` for project `khqovdlsgzjyfzmuckyy`: 42 migrations, 35 public tables, 5 roles, 11 permissions, 17 grants, 31 operational tables, zero operational rows, and zero medical objects. The loopback form was stopped after the result. No local or staging data was imported, and public traffic remains closed.
