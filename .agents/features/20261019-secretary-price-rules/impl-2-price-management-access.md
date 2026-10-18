---
artifact: implementation
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: Secretary price management and access

- Plan: `plan-2-price-management-access.md`
- Part: all
- Date: 2026-10-19
- Spec revision: 1

## Summary

Secretary-only endpoints list and change prices for the authenticated Secretary's current doctor. Administrator price endpoints are removed; persisted grants are revoked, and the privileges editor cannot grant price management to other roles. Create and update keep validation, audit, and extra reverification middleware.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/doctorPriceRuleService.js` | Scoped queries, mutations, and audit. |
| `server/src/controllers/doctorModuleController.js`, `server/src/routes/doctorModuleRoutes.js` | Secretary management endpoints. |
| `server/src/controllers/adminController.js`, `server/src/routes/adminRoutes.js`, `server/src/services/adminService.js` | Removed Administrator mutation path and blocked regranting. |
| `server/src/services/roleService.js`, `server/prisma/migrations/20261019000000_doctor_service_price_rules/migration.sql` | Secretary permission and non-Secretary revocation. |
| `server/tests/integration/doctor-price-rules-flow.test.js`, `server/tests/integration/admin-utilities-flow.test.js` | Own-doctor, cross-doctor, Administrator, and permission assertions. |

## Deviations from the plan

- None.

## Checks (actually run)

- Focused doctor-price test, `test:admin-utils`, `test:admin`, lint, build, schema validation, diff check: pass.
- `npm run test`: stops in unchanged `test:auth` archive-route assertion at line 424. Prior-commit reproduction not run.
- `npm run test:e2e`: 45/45 pass.

## Manual checks

- Done: Inspected middleware order and removed Administrator routes.
- Not done: Interactive Clerk reverification with a live Secretary account.

## Notes for the reviewer

- The repository-wide auth test failure is outside changed routes and is not claimed as pre-existing without a baseline reproduction.
- Applied `sdd-implement` and `migration` skills.

## Outcome metrics

- Lead time: not measured. Spec changes: 0. Review rounds: 0. Escaped defects: unknown.
