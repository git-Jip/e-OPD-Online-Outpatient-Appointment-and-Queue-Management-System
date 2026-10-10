---
artifact: spec
schema: 1
feature: 20261010-mobile-tabbar-discovery
revision: 2
status: spec-approved
risk: quick
---

# Discoverable mobile dashboard navigation

- Feature id: 20261010-mobile-tabbar-discovery
- Revision: 2
- Status: spec-approved
- Risk lane: quick
- Approved by: user, 2026-10-10
- Related decisions: none

## Problem and reproduction

The authenticated dashboard bar contains every role destination, but narrow
screens conceal some of them without a clear control for finding them. On an
OPD Staff page at 390px, 137px of navigation content is offscreen; at 320px,
207px is offscreen. The active Payments link can be partly clipped after the
viewport is narrowed.

- Environment: signed-in OPD Staff workspace, 320px or 390px viewport.
- Steps: open a staff page and inspect the fixed bottom navigation, then resize
  or change sections.
- Actual result: the bar scrolls sideways, hides its scrollbar, and offers no
  explicit way to reveal hidden destinations.

Root-cause evidence:

- `client/src/components/navigation/DashboardTabBar.jsx:50` makes the row
  horizontally scrollable and hides its scrollbar.
- `client/src/components/navigation/DashboardTabBar.jsx:18` uses fixed-width
  slots, so six or more destinations exceed a narrow phone viewport.
- `client/src/components/navigation/DashboardTabBar.jsx:40` scrolls the active
  item into view only when the route changes, not when the viewport changes.
- `client/src/components/navigation/dashboardNavigation.js` defines five to
  nine destinations per role, all of which must remain available.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | How should hidden destinations be discovered? | Show small left and right scroll buttons only when content remains hidden in that direction. Keep sideways swiping. | Explicit controls reveal the interaction and help people who cannot swipe. |
| D2 | What happens to the selected section? | Keep its tab fully visible after navigation and viewport changes. | The selected destination should remain identifiable. |
| D3 | Which destinations change? | Preserve every role's current destinations, order, labels, and desktop sidebar. | This polish concerns discoverability, not navigation structure. |
| D4 | How should the existing 320px page overflow be handled? | Keep this item scoped to navigation: the bar must fit the available page width and add no horizontal overflow. Track the existing global body minimum-width issue separately. | The 15px overflow on vertically scrolling 320px pages predates this change and affects the whole page. |

## Out of scope

- A More menu or a second navigation pattern: the user chose directional
  controls for the existing bar.
- Changing role permissions, routes, labels, or desktop navigation: unrelated to
  this issue.
- Other mobile page layout changes: separate polish items.
- The existing page-wide overflow caused by the global body minimum width at a
  320px viewport with a vertical scrollbar.

## Regression and preserved behavior

- Regression proof: signed-in browser checks at 320px and 390px for both scroll
  directions, touch/drag scrolling, active-tab visibility, and no overflow
  introduced by the navigation bar; check a wider viewport where all items fit.
- Preserved behavior: all existing role destinations, route selection, active
  styling, and the desktop sidebar remain unchanged.

## Acceptance criteria

- AC1: WHILE bottom navigation has links hidden to the left or right, THE
  SYSTEM SHALL show a scroll button for each direction with hidden links.
- AC2: WHEN a user activates a scroll button, THE SYSTEM SHALL reveal more
  navigation links in that direction without changing the current page.
- AC3: WHEN a user scrolls the bar sideways, THE SYSTEM SHALL continue to allow
  swiping and update which directional buttons are shown.
- AC4: WHEN navigation or viewport size changes, THE SYSTEM SHALL keep the
  selected link fully visible in the bar.
- AC5: IF every destination fits in the bar, THEN THE SYSTEM SHALL show no
  scroll buttons.
- AC6: THE SYSTEM SHALL give the buttons accessible names and keyboard and touch
  operation without obscuring fully visible destination labels.
- AC7: THE SYSTEM SHALL preserve all current destinations, order, labels,
  active styling, and desktop sidebar behavior.
- AC8: WHILE the navigation appears at 320px or 390px, THE SYSTEM SHALL keep
  the navigation frame within the available page width and introduce no
  additional document-wide horizontal overflow.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | No new permissions or data access. | Review navigation-only diff. |
| Privacy | No patient data or telemetry is introduced. | Review navigation-only diff. |
| Accessibility | Directional controls have names and can be used without swiping. | Keyboard and touch browser checks. |
| Performance | No network calls or dependencies for scrolling. | Review diff and build. |
| Observability | Not applicable; this is local visual navigation. | Manual browser check. |
| Rollback | Revert the navigation component change. | One focused component diff. |

## Follow-ups

- A separate reviewer must assess the implementation before shipping.
- Address the pre-existing 15px page-wide overflow on vertically scrolling
  320px pages as a separate layout issue.

## Change log

- 2026-10-10: Revision 1 approved by the user for directional scroll controls,
  swipe preservation, and selected-link visibility.
- 2026-10-10: Revision 2 approved by the user to scope the width check to
  overflow introduced by navigation and track the existing global issue
  separately.
