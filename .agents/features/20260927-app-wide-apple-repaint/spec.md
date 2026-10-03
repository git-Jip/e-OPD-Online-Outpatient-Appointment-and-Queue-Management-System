---
artifact: spec
schema: 1
feature: 20260927-app-wide-apple-repaint
revision: 12
status: implemented-unreviewed
risk: standard
---

# App-wide repaint to the Apple design language

- Feature id: 20260927-app-wide-apple-repaint
- Revision: 12
- Status: implemented, not reviewed
- Risk lane: standard
- Approved by: user, 2026-09-27
- Related decisions: follows `20260927-landing-minimal-orange` (its "Follow-ups")

## Problem

`20260927-landing-minimal-orange` deliberately scoped itself to one page (its
D2), leaving the rest of the product on the old green-first, gradient-heavy
system. The user asked to roll the new language out to everything, in phases.

Facts found in the code before starting:

- 51 files outside the landing page used `brand-*`; 525 inline occurrences.
- 41 gradients and 261 shadow utilities across the JSX.
- `styles.css` carried ~30 shared component classes, which is the leverage
  point: repainting those repaints most of the 51 files without editing them.
- **21 files and 137 occurrences use the amber `pending-*` status ramp.** This
  is the collision `styles.css:15` was written to prevent.
- Two source comments (`BookAppointmentPage.jsx:119`,
  `StaffDashboard.jsx:20`) stated as a rule that orange is barred from the
  workspace because it means "pending".
- The dark hero-card family is used in 28 files, all with white text inside.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Scope | All of `client/src`, in 6 phases | User asked for all of it, phased. |
| D2 | Workspace action colour | Green **and** orange, same role split as the landing page: orange = action and emphasis, green = affirmation and support | User's choice when shown the `pending` collision. |
| D3 | Collision mitigation | Workspace controls use `--color-accent-cta` `#c25400`, not the logo orange | A deep solid fill cannot be read as a pale amber status chip: different value, different weight. Avoids re-hueing 137 status usages. |
| D4 | Status ramps | Untouched | Staff already read them fluently; re-hueing is the riskier change. |
| D5 | Hero-card family | Stay dark, but the field becomes neutral `#1d1d1f` instead of deep green | Converting them to light would need all 28 files edited in the same commit or the white text inside goes invisible. |
| D6 | Global neutrals | Apple values promoted to `@theme`: `#1d1d1f`, `#6e6e73`, `#f5f5f7`, `#d2d2d7` | The landing page proved them; the workspace canvas becomes `#f5f5f7` with white cards. |
| D7 | Selection states | The green two-stop sweep on active nav, tabs and scheduler slots becomes the one orange fill | Selection is emphasis, and emphasis is orange under D2. |
| D8 | Font weights | `.font-black`/`.font-extrabold` remapped 800 -> 700, `.font-bold` 700 -> 600; `font-black` in JSX replaced by `font-semibold` | Apple never ships a 900. Remapping in the utility layer moved all 78 files at once. |
| D9 | Card washes | The faint `from-white to-brand-50/x` gradients become plain white | The hairline and the `#f5f5f7` canvas now separate surfaces. |
| D10 | Tinted shadows | All removed; `shadow-2xl` -> `lg` and `shadow-xl` -> `md` | The tint was the green cast; the heavy levels were the bulk of the weight. |
| D12 | Auth shell | Rebuilt in the landing page's construction: white header, `#f5f5f7` left band, dark type, photograph in a rounded plate, no wash | Asked for in r2 ("redesign the login page like the landing page"). The shell is shared, so signup, security and MFA inherit it. |
| D38 | Administrator module | 3-pass sweep (69 neutrals, 19 typography, 13 depth) plus `.admin-hero-card`. All 7 admin pages light | Asked for in r12. |
| D39 | Shared surfaces swept | pages/common, components, layouts, auth and legal: 277 neutrals, 94 typography, 69 depth across 26 files | These render INSIDE every module, so leaving them unswept meant the modules were not actually consistent. Beyond the literal ask, and said so. |
| D40 | Dark hero classes deleted | `.module-hero-card` and `.dashboard-hero-card` removed; the 5 shared defaults now point at `.shared-hero-card` | Nothing referenced them once every module went light. Dead rules get copied by the next person. `--color-hero` stays for modal scrims. |
| D41 | NotificationPage | Shared /notifications route for every role, so it uses the neutral `.shared-hero-card` | It sits at pages/ root and was missed by every folder-scoped sweep until the app-wide audit. |
| D36 | OPD staff module | 3-pass sweep (47 neutrals, 10 typography, 10 depth) plus `.staff-hero-card` in the light family. All 8 staff pages now resolve to a light tinted banner | Asked for in r11. |
| D37 | BUG FIX: staff wore the secretary's hero | PaymentWorkspacePage hardcoded `secretary-hero-card` on its non-compact branch. OPD staff never pass `headerVariant`, so StaffPaymentsPage rendered a card class named for the secretary. Now a `headerClassName` prop like every other shared page | Pre-existing, surfaced by giving staff its own hero. |
| D33 | Doctor module | 3-pass sweep (64 neutrals, 11 typography, 21 depth) plus a new `.doctor-hero-card` in the light family. All 6 doctor pages now resolve to a light tinted banner | Asked for in r10. |
| D34 | DashboardWelcome parametrised | Takes `headerClassName`, default `dashboard-hero-card`; DoctorDashboard passes `doctor-hero-card` | Shared with AdminDashboard, so the doctor could go light without moving admin. |
| D35 | BUG FIX: invisible headings on lighted heroes | `DoctorMedicalRequestsPage` and `PaymentWorkspacePage` both render a `secretary-hero-card` and kept `text-white` / `text-brand-300` when that class went light in r8 -- white text on a light card | Introduced by me in r8: I swept the `doctor-secretary` folder but these two consumers live outside it. An app-wide check for light-hero-with-light-text now reports 0. |
| D30 | Every secretary banner is light | All 10 secretary pages resolve to a light, tinted banner: 6 via `secretary-hero-card`, 3 via `PageHeader`, 1 via PaymentWorkspacePage which already branched on it | Asked for in r9. Most secretary pages are thin wrappers around shared common pages, so the banner was not theirs to style. |
| D31 | `headerClassName` prop on 3 shared pages | PatientDirectoryPage, PersonnelProfilePage and WalkInRegistrationPage take `headerClassName`, defaulting to `module-hero-card`; the secretary wrappers pass `secretary-hero-card` | The same pattern DoctorAppointmentsPage already used. These pages serve staff and admin too, so the hero could not simply be flipped. |
| D32 | PageHeader joins the banner family | Tinted, flat, Apple eyebrow (no letterspaced caps, orange not green), ink-soft body | It is the compact banner on 9 pages and was already light, so this makes "banner" mean one thing across every module. |
| D27 | Green tint narrowed to heroes | `--color-card` applies to `.patient-hero-card` / `.secretary-hero-card` and the dashboard greeting hero only. The 9 other card classes and all 86 inline cards went back to white | I had over-applied it in r7. `.surface-card` and `.section-card` wrap whole page sections, so the tint became the page colour rather than an accent -- the user's screenshots showed a green form panel and a green payments shell. Green now means exactly one thing: a hero. |
| D28 | Hero tones published as variables | Each hero class sets `--hero-eyebrow` and `--hero-body`; the shared headers read them | `DoctorAppointmentsPage` and `DoctorSchedulePage` render ONE header for the doctor (dark) and the secretary (light), with light-on-dark colours hardcoded. That coupling is why a single module could not be flipped. Flipping a hero is now one line of CSS. |
| D29 | Secretary module | Same 3-pass sweep as patient (47 neutrals, 16 typography, 7 depth), plus `.secretary-hero-card` moved to the light family | Asked for in r8. |
| D23 | Card fill | New `--color-card` token, `#f0faf4` -- the logo green at 6% over white. Applied to 10 shared card classes and 86 inline cards | Asked for in r7. Written as a resolved hex, not an alpha: a translucent fill would sink into whatever is behind it and lose the value gap that replaced the shadows. One line to retune. |
| D24 | Page fill | `--color-canvas` goes white | Asked for in r7 ("then the rest is white"). With a tinted card carrying the separation, the page no longer needs a value of its own. `canvas-muted` stays grey: it is a hover and zone tone, not the page. |
| D25 | Selected states | The 15 remaining flat `bg-brand-600/700 text-white` fills and 7 green hover hints become orange | Asked for in r7. The r1 sweep only matched the GRADIENT selected states, so flat ones stayed green while everything around them moved. A solid brand fill with a white label is always chrome; status keeps its own ramps. |
| D26 | Landing page exempt from the tint | Its scoped `.landing-page` tokens keep it white with `#f5f5f7` bands | It was settled separately as white, and verified unchanged after D23-D24: 0 gradients, fills still white / #f5f5f7 / 3 orange controls / 1 green dot. |
| D19 | Patient module, deep pass | 5 phases beyond the mechanical Phase 4: neutrals (215), typography (88), depth (47), lightening (47), cleanup (5) | Asked for in r6. Phase 4 only flattened gradients and shadows; the module still carried the cool slate ramp, letterspaced caps and bold weights. |
| D20b | No black panels in the patient module | `.patient-hero-card` split out of the dark family and made a white card; the three inline `bg-hero` panels in PatientDashboard and the PaymentPage aside converted; the four green blur orbs deleted | Asked for in r6 ("i dont want black background"). Reverses D5 for this module only. |
| D21b | `text-white` is conditional | Flipped to `text-ink` only where the same className paints no solid colour fill; kept on `bg-accent-cta`, `bg-danger-600`, `bg-brand-700` | A blanket replace would have produced invisible labels on every filled button. 10 survive, all on coloured fills. |
| D22 | Modal scrims stay dark | The 2 remaining `bg-hero` in the module are `fixed inset-0` backdrops | A scrim is not a panel; it is supposed to darken what is behind it. |
| D17 | Field and social-button borders | Clerk's `formFieldInput` and `socialButtonsBlockButton` get an explicit `!border !border-solid` width, not just a colour | Bug from r4. Clerk draws those edges as a box-shadow ring, so `!shadow-none` removed the edge while `!border-hairline` set only the colour, leaving `border-width: 0` and visually borderless fields. |
| D18 | Border colour consistency | All 268 `border-slate-100/200/300` in JSX swapped to `border-hairline` | Leftover cool grey from the old system; it read wrong next to the corrected Clerk fields. |
| D16 | Clerk-rendered forms | `client/src/config/clerk.js` repainted: `colorPrimary` `#c25400`, pill buttons, hairline inputs, Apple neutrals, orange links | Asked for in r4. Clerk renders its own DOM, so it is the one surface the class sweep could not reach; signup was still green while every page around it had moved. Both `colorPrimary` and the `formButtonPrimary` class are set, because the variable also colours hooks Clerk draws without a class (spinners, active borders). |
| D14 | Auth header | "Back to home" removed; the brand mark is the way back | Asked for in r3. The bar holds one control. |
| D15 | Auth page scrolling | At lg the page is locked to the viewport and does not scroll. The photo plate is `flex-1 min-h-0` so it absorbs the slack; the FORM column keeps `overflow-y: auto` | Asked for in r3. The form height is Clerk's, not ours: at 1280x720 it already measures 723px against a 647px column, so locking it outright would have put the submit button out of reach. Below lg the page scrolls normally, because a phone cannot fit both columns. |
| D13 | Auth visual panel height | `min-height` only; the `lg:sticky` pin and the height cap are gone | The panel held a photo background before and could be pinned at viewport height; it now holds flow content, and capping it produced an inner scrollbar. |
| D11 | Stale comments | The two "orange means pending" comments rewritten | They stated a rule D2 reverses; leaving them would mislead the next reader. |

## Out of scope

- Re-hueing the `pending` ramp: D4.
- Converting the 28 dark hero cards to light panels: D5, deferred.
- Any server, schema or behaviour change. This is presentation only.

## Acceptance criteria

- AC1: THE SYSTEM SHALL contain zero CSS gradients in `client/src`.
- AC2: THE SYSTEM SHALL contain zero colour-tinted shadow utilities.
- AC3: THE SYSTEM SHALL contain no `font-black` or `font-extrabold` in JSX.
- AC4: THE SYSTEM SHALL leave every status ramp unchanged.
- AC5: THE SYSTEM SHALL render filled controls as white on `#c25400` at 4.5:1
  or better, product-wide.
- AC6: IF a surface paints a background, THEN it SHALL be white, `#f5f5f7` or
  the neutral `#1d1d1f` hero field; green SHALL NOT be a background anywhere.

## Phases as executed

| Phase | Scope | Result |
| --- | --- | --- |
| 1 | `styles.css` tokens + ~30 shared classes | 24 replacements, all matched |
| 2 | layouts, components | 13 files; 9 gradients, 26 shadows, weights |
| 3 | auth, legal | 7 files; 1 gradient, 9 shadows, 40 weights |
| 4 | patient | 8 files; 18 gradients, 30 shadows, 163 weights |
| 5 | doctor, opd-staff, secretary, administrator | 15 files; 6 gradients, 31 shadows, 111 weights |
| 6 | pages/common, root pages | 5 files; 5 gradients, 15 shadows, 67 weights |
| sweep | variable-map gradients, prefixed shadows, stale comments | 2 maps, 7 shadows, 2 comments |

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Not applicable: presentation only. | No server file touched. |
| Privacy | Not applicable. | - |
| Accessibility | Controls at 4.6:1; status ramps unchanged. | Computed; `#c25400` on white text. |
| Performance | Removing 41 gradients and 261 shadows reduces paint cost. | `npm run build` passes. |
| Observability | Not applicable. | - |
| Rollback | `git revert` of the repaint commit. | Presentation-only diff. |

## Follow-ups

- The Clerk theme now states the button rules a third time, after
  `.primary-action` and `.landing-cta`. Three descriptions of one button will
  drift; worth collapsing behind shared tokens.
- **Dashboards were never rendered.** Every workspace page was verified by
  static sweep and build only; nobody logged in. This is the main review gap.
- No dark heroes remain. All six hero classes share one light rule.
- OLD NOTE: Convert the remaining dark heroes: `.dashboard-hero-card` (1 site) and
  `.module-hero-card` (16 sites across doctor, staff, admin, common and
  NotificationPage). D28 removed the hard part -- the shared headers now read
  published tones -- but each call site with its own bespoke light-on-dark
  content still needs checking.
- The doctor, staff and admin modules have not had the 3-pass sweep that
  patient and secretary got; they only had the mechanical Phase 5.
- 151 untinted shadow utilities remain; decide per surface whether a floating
  panel still needs one.
- Re-check `pending` against `#c25400` on a real queue board with staff.

## Change log

- 2026-09-27: implemented in 6 phases; not reviewed.
- 2026-09-28: revision 12; added D38-D41. Administrator swept and lighted, then
  the shared surfaces every module renders. The repaint is now complete:
  app-wide counts are 0 for slate text/bg/border, letterspaced caps, gradients,
  black/bold weights, lift effects, backdrop blurs, dark heroes and
  light-hero/light-text collisions.
- 2026-09-28: revision 11; added D36-D37. Staff module swept and its banners
  lighted; fixed StaffPaymentsPage rendering the secretary's hero class.
  Staff reports 0 for slate text, letterspaced caps, shadows, bold weights and
  dark heroes. App-wide light-hero/light-text check: 0.
- 2026-09-28: revision 10; added D33-D35. Doctor module swept and its banners
  lighted, and fixed two invisible headings introduced in r8. Doctor reports 0
  for slate text, letterspaced caps, shadows, bold weights and dark heroes.
- 2026-09-28: revision 9; added D30-D32. Every banner in the secretary module
  is now light and tinted, which meant parametrising 3 shared common pages and
  bringing PageHeader onto the same footing. Secretary reports 0 for slate
  text, letterspaced caps, shadows, bold weights, gradients and dark heroes.
- 2026-09-28: revision 8; added D27-D29. Narrowed the green tint to heroes
  after over-applying it, decoupled the shared hero headers via CSS custom
  properties, and swept the secretary module. Secretary now reports 0 for
  slate text, letterspaced caps, shadows, bold weights, gradients and
  translucent whites. Both hero variants verified in the compiled CSS.
- 2026-09-27: revision 7; added D23-D26. Cards take a light green tint, the
  page goes white, and the last flat green selected states become orange.
  Also cleared 3 `bg-white/8` insets left over from the dark-panel era, which
  were invisible once their card went light. Verified: 0 gradients app-wide,
  0 flat green fills, landing page unchanged.
- 2026-09-27: revision 6; added D19, D20b, D21b, D22. Deep pass over the 8
  patient pages in 5 phases, and converted the module's dark hero surfaces to
  light. Static sweep now reports 0 for slate text, slate backgrounds,
  letterspaced caps, shadows, lift effects, backdrop blurs, bold/black
  weights, gradients and blur orbs. NOT rendered: these pages need a login.
- 2026-09-27: revision 5; added D17-D18. Fixed borderless Clerk inputs and the
  Google button (regression introduced in r4), and unified 268 slate borders to
  the hairline. Verified on /signup and /login: every input, select, textarea
  and social button is 1px solid #d2d2d7; zero borderless fields.
- 2026-09-27: revision 4; added D16. Repainted the Clerk appearance config so
  the signup form matches the rest. Verified on /signup: Continue button
  #c25400 white at 4.60:1, pill radius, hairline inputs with no shadow,
  orange links, page does not scroll. /login re-checked, unchanged.
- 2026-09-27: revision 3; added D14-D15. Removed "Back to home"; locked the
  desktop auth screen to the viewport, with the photo plate absorbing slack and
  the form column scrolling internally. Verified in the browser: page
  scrollHeight == clientHeight (720 == 720), form column 723px in 647px.
- 2026-09-27: revision 2; added D12-D13. Rebuilt the auth shell and polished the
  6 auth pages onto the landing page's type and colour rules. Verified on
  /login and /signup: primary control 4.60:1, no gradients, no inner scrollbar.
