---
artifact: plan
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: Secretary price management and access

- Feature: `.agents/features/20261019-secretary-price-rules/spec.md`
- Implements decisions: D1, D2
- Spec revision: 1
- Depends on: plan 1
- Status: plan-approved
- Estimate: about 350 lines of diff; split before privilege cleanup if larger

## Goal

Give assigned Secretaries a doctor-scoped price management API; remove Administrator price management access while keeping audit, validation, and reverification.

## Evidence (checked in the repository)

- `server/src/routes/adminRoutes.js:29`: the whole admin router is Administrator-only; price routes start at line 79.
- `server/src/routes/doctorModuleRoutes.js:57`: shared doctor router uses role and permission checks; Secretary-only route pattern appears near line 80.
- `server/src/services/adminService.js:963`: existing list/create/update functions operate on all rules.
- `server/src/services/roleService.js:80`: price permission is required for Administrator and not granted to Secretary by default.
- `server/src/services/adminService.js:918`: role privilege edits enforce required Administrator permissions.
- `server/src/middleware/auth.js`: permission checks are backed by persisted role-permission rows.

## Phases

### Phase 1: Scoped API

- T2.1 Add Secretary-only list/create/update routes under `/doctor`, protected by `MANAGE_PRICE_RULES`; keep the existing extra reverification on writes.
- T2.2 Resolve `assignedDoctorId` from the authenticated Secretary for every request. Never accept doctor ownership from the client; reject cross-doctor rule IDs. Preserve positive-amount validation and price change audit entries.

### Phase 2: Retire Administrator access

- T2.3 Remove Administrator price routes. Remove the locked Administrator permission, grant the Secretary default permission, and remove the existing Administrator grant in the controlled migration. Do not let the privileges editor grant this Secretary-only capability to another role.
- T2.4 Update focused integration coverage to prove Secretary own-doctor success, cross-doctor denial, Administrator denial, and preserved audit/reverification.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | plan 1 | doctor routes/controller | AC2, AC9 | Route authorization test |
| T2.2 | T2.1 | price service | AC2, AC9 | Cross-doctor ID and audit tests |
| T2.3 | T2.1 | admin routes, role grants | AC3 | Administrator 403/404 and privilege matrix test |
| T2.4 | T2.1-T2.3 | server tests | AC2, AC3, AC9 | Focused local integration test |

## Tests

- Secretary A cannot list or edit Secretary B's doctor's price; Admin cannot use the retired routes.
- Changing assignments changes the scope on the next request.
- Writes require the same reverification and produce the same audit actions.

## Out of scope

- Doctor or OPD Staff price editing; internal role rename; doctorless request workflow changes; retroactive bill recalculation.

## Acceptance

- Spec: AC2, AC3, AC9.
- Technical: no client-supplied doctor scope trusted; old Administrator route denied.

## Verification

- Commands: `npm run lint`, `npm run db:validate`, focused safe tests, `git diff --check`.
- Manual: inspect the permission matrix and old URL behavior.

## Expert skills to apply

- `migration`: preserve existing grants until the replacement route is available and document the grant transition.

## Risks and stop points

- Existing deployments may have a persisted Administrator grant → remove it deliberately and prove that role checks deny old access.
