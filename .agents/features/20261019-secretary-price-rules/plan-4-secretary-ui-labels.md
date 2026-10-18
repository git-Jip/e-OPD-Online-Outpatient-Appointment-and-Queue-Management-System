---
artifact: plan
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: Secretary page and visible labels

- Feature: `.agents/features/20261019-secretary-price-rules/spec.md`
- Implements decisions: D1, D2, D3
- Spec revision: 1
- Depends on: plans 1-3
- Status: plan-approved
- Estimate: about 250 lines of diff; split label sweep if larger

## Goal

Move the Price Rules page and navigation into the Secretary workspace and show “Secretary” as the visible role name without changing internal role codes.

## Evidence (checked in the repository)

- `client/src/App.jsx:12` imports the Administrator page; Secretary routes start near line 119 and Administrator price route is near line 150.
- `client/src/components/navigation/dashboardNavigation.js:25` lists Secretary links; Administrator Price Rules link is near line 48.
- `client/src/pages/administrator/AdminDashboard.jsx:42` has a pricing card and shortcut.
- `client/src/pages/administrator/AdminPriceRulesPage.jsx:75` contains the price form and its existing verification flow.
- `client/src/pages/administrator/AdminUsersPage.jsx:425` and `client/src/layouts/DashboardLayout.jsx` render the old role label.
- `server/src/services/roleService.js:4` supplies the persisted role display name.

## Phases

### Phase 1: Move the page

- T4.1 Reuse the existing form under `/secretary/price-rules` with the new Secretary API. Label the doctor's scope clearly. Add a Secretary navigation item and remove the Administrator item, route, card, and shortcut.
- T4.2 Preserve keyboard form behavior, validation, and success/error states. Test direct old `/admin/price-rules` navigation is unavailable.

### Phase 2: Rename visible labels

- T4.3 Change user-facing “Doctor Secretary” labels to “Secretary” in account management, dashboard headings, account menu, and server role display/message strings. Keep `DOCTOR_SECRETARY`, existing account associations, and `/secretary` routes.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T4.1 | plans 2-3 | client route, navigation, price page, Admin dashboard | AC1 | Secretary and Admin UI checks |
| T4.2 | T4.1 | page and route | AC1 | Keyboard and direct URL check |
| T4.3 | T4.1 | client/server display strings | AC8 | Role-label search and UI check |

## Tests

- Assigned Secretary sees only their doctor's rates, can edit, and Admin sees no Price Rules entry.
- Direct old Admin URL is unavailable; internal role code and routes remain stable.

## Out of scope

- Doctor or OPD Staff price editing; internal role rename; doctorless request workflow changes; retroactive bill recalculation.

## Acceptance

- Spec: AC1, AC8; UI evidence for AC3 (server enforcement belongs to plan 2).
- Technical: use existing design tokens and keyboard-accessible controls.

## Verification

- Commands: `npm run lint`, `npm run build`, focused safe tests, `git diff --check`.
- Manual: Secretary and Administrator navigation, Price Rules form, narrow-screen layout.

## Expert skills to apply

- None beyond the SDD workflow.

## Risks and stop points

- A visible label doubles as a persisted role code → preserve the code and change only its display mapping.
