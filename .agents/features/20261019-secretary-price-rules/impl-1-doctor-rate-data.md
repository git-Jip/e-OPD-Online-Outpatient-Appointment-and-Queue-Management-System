---
artifact: implementation
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Doctor rate data

- Plan: `plan-1-doctor-rate-data.md`
- Part: all
- Date: 2026-10-19
- Spec revision: 1

## Summary

Added a separate doctor price table and optional payment link. The migration copies current shared rates to current doctors; both Administrator doctor creation paths copy the current shared set transactionally. Shared rates and historical bills remain intact.

## Files changed

| File | Change |
| --- | --- |
| `server/prisma/schema.prisma` | Doctor rule model, relations, and optional bill link. |
| `server/prisma/migrations/20261019000000_doctor_service_price_rules/migration.sql` | Additive table, indexes, foreign keys, backfill, and permission transition. |
| `server/src/services/doctorPriceRuleService.js` | Idempotent copy helper. |
| `server/src/services/adminService.js` | Transactional copies for both doctor creation paths. |
| `server/tests/integration/doctor-price-rules-flow.test.js` | Copy and future doctor assertions. |

## Deviations from the plan

- None.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run db:validate` | Pass. |
| `npm run db:generate` | Pass. |
| `npx prisma migrate deploy` in `server` | Pass on confirmed local `localhost:5433/e_opd`; three pending migrations applied. No non-local database touched. |
| `npx tsx tests/run-integration-test.js tests/integration/doctor-price-rules-flow.test.js` | Pass. |
| `npm run lint`, `npm run build`, `git diff --check` | Pass; build reported its chunk-size warning. |
| `npm run test` | Fail in `test:auth` at unchanged `auth-flow.test.js:424`, before pricing suites. Prior-commit reproduction not run. |
| `npm run test:e2e` | Pass, 45/45. |

## Manual checks

- Done: Confirmed the target database host was local before migration.
- Not done: Production migration and live price verification; this branch is local only.

## Notes for the reviewer

- Rollback: deploy the previous application version, which continues to read the untouched shared rate table and existing bill snapshots. Leave the additive doctor table and optional bill column in place until a separate data-retention review authorizes removal; reverting the app does not require deleting copied rates. Any new doctor-scoped bills created after this change retain their saved amount and line items, though the old app may not display a linked rule label for them.
- The migration backfill uses `ON CONFLICT DO NOTHING`; the runtime copy helper uses `skipDuplicates`.
- Unrelated `docs/modules/patient/flowcharts.md` and two flowchart assets changed outside this task and were not edited here.
- Applied `sdd-implement` and `migration` skills.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: focused integration plus schema validation.
- Escaped defects: unknown.
