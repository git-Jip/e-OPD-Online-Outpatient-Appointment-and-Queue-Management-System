---
artifact: plan
schema: 1
feature: 20261010-past-appointments-order
revision: 1
status: plan-approved
risk: standard
---

# Plan 1: Order patient history by visit date

- Feature: `.agents/features/20261010-past-appointments-order/spec.md`
- Implements decisions: D1, D2, D3
- Spec revision: 1
- Depends on: none
- Status: plan-approved
- Estimate: about 15-25 lines of source and documentation diff; no split needed.

## Goal

Patient Past Appointments follows the approved visit-date ordering, and both project descriptions state that rule. Active ordering and status membership stay intact.

## Evidence (checked in the repository)

- `docs/proposed-project.md:129` and `docs/modules/patient/modules.md:94` currently require most-recently-closed ordering.
- `client/src/pages/patient/AppointmentListPage.jsx:30` computes the scheduled visit timestamp in the provisional local diff.
- `client/src/pages/patient/AppointmentListPage.jsx:36` computes the best available closure timestamp.
- `client/src/pages/patient/AppointmentListPage.jsx:126` and `:141` build the Active and Past lists separately.
- `docs/proposed-project.md:127-130` records Active/Past membership and Active nearest-visit ordering.

## Phases

### Phase 1: Align the source of truth

- Replace the Past-ordering sentence in `docs/proposed-project.md` with newest scheduled visit first, closure time as the tie-breaker.
- Update only the matching Past Appointment Records prose in `docs/modules/patient/modules.md`; keep the module hierarchy and diagram unchanged.

### Phase 2: Confirm the narrow UI change

- Review the provisional local Past comparator against D1. Keep the Active comparator and status filters unchanged.
- Correct only a verified mismatch; do not add a server sort or new UI control.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `docs/proposed-project.md`, `docs/modules/patient/modules.md` | AC5 | Text comparison against D1. |
| T1.2 | T1.1 | `AppointmentListPage.jsx` Past comparator | AC1, AC2 | Independent diff review plus a signed-in Past-list check when fixture dates distinguish the orders. |
| T1.3 | T1.2 | `AppointmentListPage.jsx` Active comparator and filters | AC3, AC4 | Inspect unchanged Active/status logic and run browser smoke. |

## Tests

- Past order across distinct visit dates and closure dates -> signed-in Patient browser check if suitable existing demo rows are available; otherwise record the manual limit and review the comparator directly.
- Same visit timestamp -> independent review of the closure-time tie-breaker.
- Active order and membership -> code diff review plus existing branch browser checks.

## Out of scope

- Doctor, Secretary, or OPD Staff appointment sorting.
- New sort controls or statuses.
- Appointment mutation, timestamp persistence, or database changes.

## Acceptance

- Spec: AC1-AC5.
- Technical: only the Patient Past comparator and two matching documentation passages change; no database migration.

## Verification

- Commands: `git diff --check`, `npm run lint`, `npm run build`, and branch-targeted `npm run test:e2e` when its local Clerk/Vite setup is available.
- Manual: use a disposable Patient session to inspect Past order and confirm Active remains nearest first. Do not create or alter appointments merely to make fixtures.

## Expert skills to apply

- `document-module`: inspect implemented behavior before revising `docs/modules/patient/modules.md`; its referenced `module-documentation.md` and `documentation-style.md` rule files are missing in this checkout, so use `AGENTS.md`, `project.md`, and `writing-specs.md` for the narrow prose edit and record that limit.

## Risks and stop points

- The existing module description and project requirement conflict with the provisional code -> update both descriptions under approved D3 before shipping.
- Existing demo records may not distinguish scheduled-date order from closure order -> report that browser limit honestly; do not invent fixture evidence.
