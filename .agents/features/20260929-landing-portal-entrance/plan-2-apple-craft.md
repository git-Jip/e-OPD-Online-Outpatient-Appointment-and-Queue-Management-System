---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: plan-approved
risk: standard
---

# Plan 2: Apple craft pass over the portal-entrance layout

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D2, D3 (the "Apple" half of it), D9
- Spec revision: 2 (revalidated 2026-10-05; originally built against revision 1)
- Depends on: plan 1 (built and `ready-for-review`; this plan edits the file
  plan 1 produced)
- Status: plan-approved
- Approved by: user, 2026-10-04
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 220 lines of diff. No split point needed.

## Revision 2 revalidation

This remains the second, landing-only visual phase. U1 and its `styles.css`
checksum are historical constraints at this phase; plans 6 and 7 later make
the public-header and named app-chrome changes now allowed by D10. Plan 1
owns AC1-AC7 and AC9; plan 7 owns final AC8. This plan adds regression
evidence but no new acceptance ownership.

## Why this plan exists

Plan 1 satisfied every acceptance criterion and the user still rejected the
result. The diagnosis is that the project's written "Apple" rules
(`20260927-landing-minimal-orange` D14, D15, D17 and
`20260927-app-wide-apple-repaint` D6, D8, D9, D10) specify Apple's *palette,
font weight and flatness* but say nothing about composition. A page can obey all
of them and still read as generic B2B SaaS, which is what happened.

This plan closes that gap with three choices the user made on 2026-10-04.

## Choices the user settled before planning

| # | Decision | Reverses anything? |
| --- | --- | --- |
| U1 | **Blast radius: landing page only, `client/src/styles.css` untouched.** Everything through Tailwind utilities and the existing `.landing-page` token scope. | No. This *satisfies* AC8 rather than straining it. |
| U2 | **Centred composition.** Hero headline, subhead, door row and all three section heading blocks centre. | No. No decision in any spec covers alignment; the page is left-aligned by inheritance only. |
| U3 | **Bento tiles for the capability section**, each with a line icon. | No. `20260927-landing-minimal-orange` D18 ("cards removed; the page is image-led") was **already superseded** by this spec -- see `spec.md:16`. |
| U4 | **Line icons from the existing `LineIcon` set.** | No. Reuses a shared component without modifying it. |

Declined, and therefore still in force:

- A chevron text link as the secondary door. **AC3 stands**: both doors stay
  pills of equal geometry.
- A more generous vertical rhythm. **D14's `py-20 sm:py-28` stands.**

## Evidence (checked in the repository)

- `.agents/features/20260929-landing-portal-entrance/spec.md:16`: this spec
  "supersedes the LAYOUT decisions of `20260927-landing-minimal-orange` (its D7,
  D14, D16, D18)". D18 is the "cards removed" rule, so tiles are permitted.
- `.agents/features/20260929-landing-portal-entrance/spec.md:17-19`: the
  decisions that remain in force are `D3, D9, D10, D14's type rules, D15, D17`.
  None of them constrain alignment or forbid a panel.
- `client/src/pages/LandingPage.jsx:127-307` (post-plan-1): the four sections to
  restyle. Currently 307 lines.
- `client/src/pages/LandingPage.jsx:135`: the `h1` is
  `max-w-4xl ... lg:text-7xl`, left-aligned. Centring keeps the same measure, so
  the wrap count and therefore the hero height should not move.
- `client/src/pages/LandingPage.jsx:101-105`: the `eyebrow`, `heading`, `lede`
  class constants, reused by all three heading blocks. Centring is applied at
  the wrapper, not by editing these constants.
- `client/src/pages/LandingPage.jsx:44-74`: the `capabilities` array, six
  `{ title, description }` entries. This plan adds an `icon` key to each.
- `client/src/pages/LandingPage.jsx:~196`: the capability entries currently
  render as a bare `<article>` with `h3` + `p` and no container. This is the
  single biggest visual miss and what U3 fixes.
- `client/src/pages/LandingPage.jsx:~212`: the `how-it-works` section is a
  `lg:grid-cols-[0.8fr_1.2fr]` split with the heading left and an
  `<ol className="divide-y divide-hairline">` right. U2 requires the heading to
  move above and centre, so the steps become a 3-up row.
- `client/src/pages/LandingPage.jsx:~248`: `before-you-visit` is a
  `lg:grid-cols-[0.75fr_1.25fr]` split holding the heading, address and
  `HospitalLogo` left and the four `preparation` items right. Same restructure.
- `client/src/components/navigation/LineIcon.jsx:1-20`: `iconPaths` supplies
  `userPlus`, `queue`, `users`, `shield`, `payment`, `document` -- an exact glyph
  for each of the six capabilities, with no new asset needed.
- `client/src/components/navigation/LineIcon.jsx:26`: `LineIcon({ name,
  className })` renders a `1.8` stroke-width `currentColor` path, so colour is
  set by the parent's text class.
- `client/src/components/navigation/DashboardTabBar.jsx:3` and
  `client/src/layouts/DashboardLayout.jsx:23`: both already import `LineIcon`
  from that path. A third importer is established practice, not a new coupling.
- `client/src/styles.css:357-364`: the `.landing-page` block defines
  `--color-canvas` `#ffffff` and `--color-canvas-muted` `#f5f5f7`. White tiles on
  the `#f5f5f7` band and `#f5f5f7` icon chips inside them are both AC9-legal.
- `client/src/styles.css:372-383`: `.landing-cta` and `.landing-secondary`.
  Unchanged by this plan; the door row only gains `justify-center`.
- `tests/e2e/landing-layout.spec.js:1-179`: plan 1's eight passing tests. The
  section-count, door-geometry, anchor and overflow assertions all still apply
  and must keep passing.
- Measured in the browser at 1280x720 after plan 1: doors occupy y=418..468 and
  the photo band starts at y=524. The hero has about 250px of headroom before
  AC2 is at risk.
- `md5sum client/src/styles.css` is `e4281436f8a8de870613c3f5ee2fc2d2`. U1 means
  this must be identical when the plan is done.

## Phases

### Phase 1: Centre the composition (U2)

Files: `client/src/pages/LandingPage.jsx`.

- Hero: add `text-center` to the inner `shell` wrapper; change the `h1` to
  `mx-auto max-w-4xl`, the lede to `mx-auto max-w-2xl`, and the door row to
  `justify-center`. Keep both pills and their classes exactly as they are (AC3).
- Each of the three section heading blocks becomes
  `mx-auto max-w-2xl text-center`. Do **not** edit the `eyebrow`, `heading` or
  `lede` constants -- alignment is applied by the wrapper so the constants stay
  shared and unchanged.
- `how-it-works`: drop the `lg:grid-cols-[0.8fr_1.2fr]` split. The centred
  heading block sits above; the three `steps` become a 3-up row
  (`grid gap-10 sm:grid-cols-3`), each item centred with its orange numeral
  above the title. Keep the `<ol>`/`<li>` elements -- it is still an ordered
  list. The `divide-y divide-hairline` rule set goes, since rules between
  columns read as a table.
- `before-you-visit`: drop the `lg:grid-cols-[0.75fr_1.25fr]` split. Centred
  heading block above; the four `preparation` items in
  `mx-auto max-w-3xl grid gap-x-8 gap-y-5 sm:grid-cols-2`; then the address line
  and `<HospitalLogo className="mx-auto mt-12 max-w-xs" />` centred beneath.
- **Tick rows and tile bodies keep `text-left`.** `text-center` is applied only
  to heading blocks and the numbered steps. A tick glyph beside centred text
  reads as broken alignment.

**Exit state:** the page is centred, still four sections, tiles not yet built.
Re-measure the doors at 1280x720 here, before Phase 2, because AC2 is the one
criterion centring can break.

### Phase 2: Bento tiles with line icons (U3, U4)

Files: `client/src/pages/LandingPage.jsx`.

- Import `LineIcon` from `../components/navigation/LineIcon.jsx`.
- Add an `icon` key to each `capabilities` entry:

  | Capability | `icon` |
  | --- | --- |
  | Register and book | `userPlus` |
  | Follow your queue | `queue` |
  | Browse available doctors | `users` |
  | Priority lane | `shield` |
  | Pay existing charges | `payment` |
  | Request medical documents | `document` |

- Each entry renders as a tile: `rounded-3xl bg-white p-8` inside the existing
  `bg-canvas-muted` section. **White on `#f5f5f7` is the value gap** -- do not
  add a shadow or a border. Flatness is the design language
  (`app-wide-apple-repaint` D9, D10), and a tile that needs a shadow on this
  palette is a tile with the wrong fill.
- Inside each tile, above the title: the icon in a chip --
  `grid h-12 w-12 place-items-center rounded-2xl bg-canvas-muted` wrapping
  `<LineIcon name={capability.icon} className="h-6 w-6" />`. The chip gives the
  glyph a home and adds a second depth level without a shadow.
- **Icon colour is `text-ink`, not orange.** Six orange glyphs would spend the
  accent that D17 reserves for action and emphasis, and would compete with the
  one thing on the page that must pull the eye -- the `Book appointment` pill.
  The eyebrow above is already orange. This is a judgement call, not a spec
  rule: it is one class to flip to `text-accent-600` if the user disagrees.
- Grid: `grid gap-6 sm:grid-cols-2 lg:grid-cols-3`. Six tiles fill 3x2 cleanly
  at `lg` and 2x3 at `sm`. Tile gap drops from `gap-x-8 gap-y-10` to `gap-6`
  because the tiles now carry their own `p-8` of internal padding.
- Rewrite the `structure` line of the layout-contract comment at the top of the
  file: it currently says action-led with four sections and one photograph, and
  must now also record that the page is centred and that the capability section
  is a white-tile bento on the grey band.

### Phase 3: Lock it with tests

Files: `tests/e2e/landing-layout.spec.js`.

- Add: the hero heading block computes `text-align: center`.
- Add: six capability tiles exist, each with a `bg-white` computed background
  and one `svg` descendant.
- Add: the capability section's own computed background is
  `rgb(245, 245, 247)`, so the tiles are proven to contrast rather than vanish.
- Re-run the eight existing tests unchanged. They are the regression net for
  AC1, AC2, AC3, AC4, AC6 and AC7.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Hero centred: heading, lede, door row | AC2, AC3 regression | existing "both doors are above the fold" and "same size" tests; re-measure at 1280x720 |
| T1.2 | none | Three section heading blocks centred | - | new `text-align` assertion |
| T1.3 | T1.2 | `how-it-works` becomes a centred heading over a 3-up step row | AC1 regression | existing section-count test |
| T1.4 | T1.2 | `before-you-visit` becomes a centred heading over prep items, address and logo | AC6 regression | existing address/preparation test |
| T2.1 | T1.* | `icon` key added to all six `capabilities`; `LineIcon` imported | - | tile test asserts one `svg` per tile |
| T2.2 | T2.1 | Six white bento tiles with `#f5f5f7` icon chips on the grey band | AC5, AC9 regression | new tile-count, tile-background and section-background assertions |
| T2.3 | T2.2 | Layout-contract comment rewritten to match the built page | - | reviewer reads the comment against the JSX |
| T3.1 | T1.*, T2.* | `styles.css` byte-identical | AC8 regression | `md5sum` equals `e4281436f8a8de870613c3f5ee2fc2d2` |
| T3.2 | T1.*, T2.* | Plan 1's eight tests re-run unchanged, no edits to their assertions | AC4, AC7 regression | `npx playwright test tests/e2e/landing-layout.spec.js` -- the no-Unsplash and anchor-resolution tests still pass |

This plan claims **no new spec acceptance criterion**. Plan 1 owns AC1-AC7
and AC9; plan 7 owns final AC8. Every AC above is listed as *regression* or
phase-local scope evidence.

## Tests

- Hero heading block is centred -> `landing-layout.spec.js`, computed
  `text-align`.
- Six tiles, each white with one icon -> same spec, `toHaveCount(6)` plus a
  computed `background-color` check and an `svg` descendant count.
- The grey band behind the tiles is `rgb(245, 245, 247)` -> same spec. This is
  the assertion that catches the one real failure mode: tiles the same colour as
  the band they sit on.
- All eight plan-1 tests re-run unchanged as the regression net.
- No unit or server test applies: nothing outside `client/src/pages` and
  `tests/e2e` changes.

## Out of scope

Original revision-1 exclusions for this phase. Revision-2 D10 permits the
named logo and public-header work in plans 6 and 7:

- Adding marketing content (stats, testimonials, FAQ).
- A third "Check my queue" action.
- Changing the palette, typography or component classes.
- Commissioning or sourcing new photography.
- The legal pages' own content.
- Server, schema or behaviour changes.

Deferred or declined by this plan:

- A chevron text link as the secondary door, and a more generous vertical
  rhythm. The user declined both; AC3 and D14 keep their current form.
- Any change to `client/src/styles.css`, including removing the now-dead
  `.landing-hero` (`styles.css:385-392`). U1 forbids it.
- `client/src/pages/common/PaymentWorkspacePage.jsx:79` declares its **own**
  local `LineIcon` with a different icon set (`qr`, `check`, `refresh`, `x`,
  `trash`) rather than importing the shared one. Pre-existing duplication found
  while checking reuse. Report it; do not fix it here.
- Recording U2-U4 as numbered spec decisions was deferred at this phase.
  Revision 2 adds D10 for logo scope, not those composition choices; U5 in
  plan 3 later supersedes U2 for the hero only.

## Acceptance

- Technical:
  - `client/src/styles.css` md5 is `e4281436f8a8de870613c3f5ee2fc2d2`,
    unchanged.
  - Only `client/src/pages/LandingPage.jsx` and
    `tests/e2e/landing-layout.spec.js` change.
  - `LandingPage.jsx` stays under 400 lines; no file over 500.
  - No new dependency; `LineIcon.jsx` itself is not edited.
  - Exactly six tiles; each tile's computed background is white; the section
    behind them is `#f5f5f7`.
  - Both doors still fully inside a 1280x720 viewport, still identical height
    and font weight.
- Spec regression at this phase: AC1-AC9. Final acceptance ownership under
  revision 2 remains AC1-AC7/AC9 in plan 1 and AC8 in plan 7.

## Verification

- Commands, from the repository root:
  - `npm run lint`
  - `npm run build` (the >500 kB chunk-size warning is pre-existing)
  - `npx playwright test tests/e2e/landing-layout.spec.js`
  - `npx playwright test tests/e2e/auth-smoke.spec.js`
  - `md5sum client/src/styles.css`
  - `git diff --stat` -- two paths only
  - `npm run test` and `npm run db:validate` are not required: no server or
    Prisma change. Say so; do not claim a pass.
- Manual, at 1280x720 and 390x844:
  - Both doors fully visible without scrolling at 1280x720, centred.
  - The six tiles read as raised white panels against the grey band, with no
    shadow, and the icons are legible at 24px.
  - At 390px: tiles stack to one column, no horizontal overflow, doors stack
    full-width and equal.
  - The three header anchors still land clear of the fixed header.
  - `/terms` and `/privacy` unchanged.
  - **Do not verify anchor scrolling in the in-app browser pane.** Its viewport
    emulation does not clip, so `scrollY` stays 0 and working anchors look
    broken. Plan 1's `impl-1` report records this. Use Playwright.

## Expert skills to apply

- None applies. The original inventory had the ten `sdd-*` workflow skills;
  the current folder scan also finds `document-module`, which concerns
  role/module documentation rather than this layout.
- The host session also exposes `design:design-critique` and
  `design:accessibility-review`. They are not project skills and
  `skill-discovery.md` scans `.agents/skills/` only, so this plan does not
  require them. Mentioning them once, per that file's "when unsure, mention it
  in one line" rule: a critique pass after Phase 2 would be a reasonable use of
  the user's time, and is their call, not mine.

## Risks and stop points

- **AC2 is the one thing centring can break.** The hero currently has about
  250px of headroom at 1280x720 (doors end at y=468 of 720). Centring keeps the
  same `max-w-4xl` measure, so the wrap count should not change -- but re-measure
  at the end of Phase 1 before building tiles. If the doors fall below the fold,
  shorten the lede or step the `h1` down one size. **Do not** touch
  `styles.css` to fix it (U1, AC8). If neither works, stop and ask.
- **Tiles that vanish into the band.** White tiles are specified precisely
  because the section is already `#f5f5f7`. If anyone makes the tiles
  `bg-canvas-muted` they become invisible, and the new section-background
  assertion is there to catch it.
- **Icon colour is contestable.** `text-ink` is a deliberate call to protect the
  orange accent budget, not a rule. If the user wants orange glyphs it is one
  class; do not treat the choice as settled design.
- **AC8 is the easiest thing to break.** Every visual change here must be a
  Tailwind utility. If something seems to need a new class, stop and ask rather
  than adding one -- that is a change to U1, which is the user's decision.
- **This edits plan 1's output, which is `ready-for-review` and uncommitted.**
  Nothing in this feature is committed, so `git revert` is still not a rollback
  path. Copy `LandingPage.jsx` and `landing-layout.spec.js` to the scratchpad
  before editing. If plan 1 is reviewed *after* this plan lands, the reviewer
  sees both changes at once -- say so in the implementation report.
