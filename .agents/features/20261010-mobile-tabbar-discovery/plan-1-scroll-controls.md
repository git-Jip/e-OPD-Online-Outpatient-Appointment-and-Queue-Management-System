---
artifact: plan
schema: 1
feature: 20261010-mobile-tabbar-discovery
revision: 2
status: plan-approved
risk: quick
---

# Plan 1: Mobile tab bar scroll controls

- Feature: `.agents/features/20261010-mobile-tabbar-discovery/spec.md`
- Implements decisions: D1, D2, D3, D4
- Spec revision: 2
- Depends on: none
- Status: plan-approved
- Estimate: about 80-130 lines of diff in one component; no split needed.

## Goal

The existing mobile dashboard bar visibly indicates hidden destinations with
usable left and right controls. The bar still supports sideways gestures, keeps
the selected destination fully visible, and leaves desktop navigation and role
destinations unchanged.

## Evidence (checked in the repository)

- `client/src/components/navigation/DashboardTabBar.jsx:1` already uses React
  effects and refs; the component owns the mobile bar.
- `client/src/components/navigation/DashboardTabBar.jsx:18` fixes each tab at
  5.25rem, so the OPD Staff row is 512px wide at 320px and 390px viewports.
- `client/src/components/navigation/DashboardTabBar.jsx:41` scrolls the active
  link only on pathname changes; resize is not handled.
- `client/src/components/navigation/DashboardTabBar.jsx:50` owns horizontal
  scrolling and hides the scrollbar.
- `client/src/components/navigation/dashboardNavigation.js:7` defines the
  five-to-nine destinations per role; this plan does not edit that data.
- `client/src/styles.css:206` defines the bottom bar height and
  `client/src/styles.css:546` applies it to the row; controls must fit inside it.
- `client/src/layouts/DashboardLayout.jsx:984` renders the desktop sidebar and
  `client/src/layouts/DashboardLayout.jsx:1020` renders this mobile bar.
- `package.json` defines `npm run lint` and `npm run build`; there is no client
  unit-test command for this component.

## Phases

### Phase 1: Detect hidden destinations

- In `DashboardTabBar.jsx`, measure the full navigation container and the row's
  scrollable content after layout. Track whether links remain hidden on either
  side. Update on row scrolling, viewport/container resize, and navigation data
  changes. Clean up observers and listeners.
- When content overflows, reserve stable side space for controls so they do not
  cover tab labels. Show each directional button only while links remain hidden
  on that side. When every tab fits in the full container, use the full width
  for tabs and show no controls.
- Give each button a clear accessible name and a touch-sized target. Keep the
  existing bar height and styling tokens.

### Phase 2: Scroll and preserve selection

- On button activation, scroll the existing row in the requested direction by
  roughly the visible width; do not navigate or change the selected route.
- Keep the row's existing direct swipe/scroll behavior. Refresh control
  visibility as it moves.
- After route or viewport changes, scroll the selected tab fully into view
  within the actual tab viewport. Account for the control side space; do not
  scroll the page vertically.

### Phase 3: Verify the behavior

- In the signed-in OPD Staff local app, check 320px and 390px: initial right
  button, both buttons after moving inward, left button near the end, reachable
  Reports link, keyboard activation, selected tab visibility, and no overflow
  introduced by the navigation bar.
- Check a wider viewport where all six staff tabs fit: no controls. Check
  desktop width: the sidebar remains in place and the mobile bar is hidden.
- Confirm all role destinations still come from `dashboardNavigation.js`; no
  route, label, or active styling edits.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 Measure overflow and render stable, accessible directional controls | none | `DashboardTabBar.jsx` | AC1, AC5, AC6 | 320px, 390px, and wide signed-in browser checks; keyboard check |
| T1.2 Make controls scroll and keep gestures working | T1.1 | `DashboardTabBar.jsx` | AC2, AC3 | Button and swipe browser checks without route change |
| T1.3 Keep active link visible after navigation and resize | T1.1 | `DashboardTabBar.jsx` | AC4 | Navigate to a hidden link, then resize; inspect bounds |
| T1.4 Preserve navigation and fit the page | T1.1-T1.3 | `DashboardTabBar.jsx` | AC7, AC8 | Diff inspection; 320px/390px navigation bounds and desktop sidebar checks |

## Tests

- AC1, AC2, AC3, AC5, AC6: signed-in browser interaction checks at phone
  widths, including keyboard use and direct sideways scrolling.
- AC4: inspect the selected link's bounds after route changes and resize.
- AC7, AC8: inspect the navigation diff and measure navigation bounds against
  available page width at 320px and 390px; inspect the desktop sidebar at 1280px.
- No new test that merely repeats the component's scroll-state implementation.

## Out of scope

- A More menu or second navigation pattern.
- Role permissions, routes, labels, or desktop sidebar changes.
- Other mobile page layout polish.
- The pre-existing global body minimum-width overflow on vertically scrolling
  320px pages.

## Acceptance

- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, implemented by T1.1-T1.4 as mapped above.
- Technical: no new dependency, no new network request, no horizontal overflow
  introduced by the bar, and the mobile bar remains within its existing height.

## Verification

- Commands: `npm run lint`, `npm run build`, `git diff --check`.
- Manual: signed-in OPD Staff browser checks from Phase 3. Record any role not
  available for signed-in inspection rather than claiming it was tested.

## Expert skills to apply

- None discovered for this UI step in `.agents/skills/INDEX.md` and the folder
  scan. Follow the repository navigation conventions and approved spec.

## Risks and stop points

- Showing and hiding side space can change row width and make arrows flicker.
  Decide whether overflow exists from the full container width, then keep the
  side space stable while overflow exists.
- A selected link that is only partly visible can still look active. Check its
  full bounds after both route changes and resize.
- If the implementation requires a new navigation pattern or changes a role's
  destinations, stop and revise the spec before coding that behavior.
- Spec revision 2 narrows the width check to navigation-generated overflow.
  The phase tasks remain valid, so this plan was revalidated without changing
  the implementation approach.
