---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: plan-approved
risk: standard
---

# Plan 3: Asymmetric hero

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D5, D9
- Spec revision: 2 (revalidated 2026-10-05; originally built against revision 1)
- Depends on: plan 2 (built; this edits the hero plan 2 centred)
- Status: plan-approved
- Approved by: user, 2026-10-04
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 70 lines of diff. One section plus one test assertion.

## Revision 2 revalidation

This is a landing-only intermediate phase. Its U1 checksum and no-`styles.css`
limit applied before the public-header work in plans 6 and 7. D10 now permits
that later logo work. Plan 1 owns AC1-AC7 and AC9; plan 7 owns final AC8.
The AC references below remain regression checks at this phase.

## Why this plan exists

Plan 2 centred the whole page. The user accepted that for the content sections
and rejected it for the hero: a centred hero is the safest possible composition
and reads as symmetrical rather than composed. This plan makes the hero
asymmetric and leaves everything below it centred -- the standard editorial
split, where the hero carries the tension and the content stays calm.

## Choices the user settled before planning

| # | Decision |
| --- | --- |
| U5 | **Hero: text left at ~55%, photograph bleeding off the right edge.** Chosen over a vertically-offset split and over an oversized-headline/small-photo treatment. |
| U6 | **Imbalance stops at the hero.** Section headings stay centred and the bento stays an even 3-column grid. The six capabilities are not actually unequal, so an uneven bento would imply a hierarchy that does not exist. |

**U5 partly reverses U2** (plan 2's "centred composition") -- for the hero only.
U2 still governs the three sections below.

## Evidence (checked in the repository)

- `client/src/pages/LandingPage.jsx:160-215` (post-plan-2): the hero. Currently
  `${shell} text-center` with `mx-auto` on the `h1` and lede, `justify-center`
  on the door row, and the photo as a full-width `plate` below the doors.
- `client/src/pages/LandingPage.jsx:126`: `main` carries `overflow-x-hidden`.
  **This is what makes a right-edge bleed safe** -- the overflowing photo is
  clipped instead of producing a horizontal scrollbar.
- `client/src/pages/LandingPage.jsx:~133`: the `plate` constant,
  `overflow-hidden rounded-3xl bg-canvas-muted`. The hero photo stops using it
  and inlines its own rounding, because a bleeding edge must not be rounded on
  the right.
- `client/src/pages/LandingPage.jsx:~140`: the `headingBlock` constant
  (`mx-auto max-w-2xl text-center`) stays exactly as it is -- it is used by the
  three sections below, which U6 leaves centred.
- `tests/e2e/landing-layout.spec.js:78`: `the hero and every section heading are
  centred` asserts `text-align: center` on the hero `h1`. **This assertion must
  flip**; the three section `h2` assertions in the same test stay.
- `tests/e2e/landing-layout.spec.js:205`: the 390px overflow test. It covers
  mobile, where the photo is not bleeding. Desktop overflow needs its own check,
  added by this plan.
- Measured after plan 2 at 1280x720: doors occupy y=418..468. Moving to a 55%
  column makes the headline wrap more, so AC2 needs re-measuring, not assuming.

## Phases

### Phase 1: Recompose the hero

Files: `client/src/pages/LandingPage.jsx`.

- Hero wrapper becomes
  `${shell} grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]`. Drop
  `text-center`.
- Left column: `h1` loses `mx-auto`; lede loses `mx-auto` and caps at
  `max-w-xl` to suit the narrower column; door row loses `justify-center`.
  Both doors keep their classes and order (AC3 unaffected).
- `h1` steps down one size at `lg` -- `lg:text-6xl`, not `lg:text-7xl`. 72px in
  a 641px column wraps to three long lines and pushes the doors down; this is
  the AC2 mitigation, applied up front rather than after a failure.
- Right column is the photograph, and is **the only thing on this page that
  leaves the container**:
  - `lg:w-[50vw] lg:max-w-none` on the wrapper. The column starts right of
    centre, so a 50vw image always runs past the viewport edge -- at 1024,
    1280 and 1920 alike. A fixed negative margin would only bleed at one width.
  - `overflow-hidden rounded-3xl lg:rounded-r-none` so the right edge is square
    where it runs off, while below `lg` it is an ordinary rounded plate.
  - Image height `h-56 sm:h-72 lg:h-[26rem]`.
- Below `lg` the grid collapses to one column and the hero reads exactly as it
  does today: text, doors, then a normal full-width plate.
- Update the `composition` rule in the layout-contract comment: the hero is
  asymmetric and bleeds right; the three sections below stay centred.

### Phase 2: Move the test with it

Files: `tests/e2e/landing-layout.spec.js`.

- Flip the hero half of `the hero and every section heading are centred`: the
  hero `h1` now asserts a left/start alignment, the three section `h2`
  assertions are unchanged. Rename the test to match what it checks.
- Add a desktop overflow assertion at 1280x720. The bleed relies on
  `overflow-x-hidden`; if anyone removes it the page gains a horizontal
  scrollbar and only a desktop check catches it.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Hero becomes a 1.2fr/1fr split, text left, doors left | AC2, AC3 regression | existing door tests; re-measure at 1280x720 |
| T1.2 | T1.1 | Photo bleeds right via `lg:w-[50vw]`, square right edge | AC9 regression | new desktop overflow test; visual check |
| T1.3 | T1.1 | Layout-contract `composition` rule rewritten | - | reviewer reads it against the JSX |
| T2.1 | T1.* | Hero alignment assertion flipped; section assertions kept | - | the test itself |
| T2.2 | T1.2 | Desktop overflow assertion added | - | `scrollWidth - clientWidth <= 1` at 1280x720 |
| T3.1 | T1.*, T2.* | `styles.css` byte-identical | AC8 regression | md5 `e4281436f8a8de870613c3f5ee2fc2d2` |
| T3.2 | T1.*, T2.* | Plan 1 and 2 tests still pass | AC1, AC4, AC5, AC6, AC7 regression | full `landing-layout` + `auth-smoke` run |

Claims **no new spec AC**. Plan 1 owns AC1-AC7 and AC9; plan 7 owns final
AC8. This plan treats its AC references as regression or phase-local checks.

## Out of scope

The original revision-1 exclusions apply at this phase; revision-2 D10 permits
the later named logo and public-header work. Also deferred by this plan:

- Any asymmetry below the hero -- U6 keeps the sections centred and the bento
  even.
- Any change to `client/src/styles.css`. U1 from plan 2 still stands.
- The vertical-offset and oversized-headline hero treatments the user rejected.

## Acceptance

- Technical: `styles.css` md5 unchanged; only `LandingPage.jsx` and
  `landing-layout.spec.js` change; the photo visibly exceeds the viewport's
  right edge at `lg` and above; no horizontal scrollbar at 1280 or 390;
  `LandingPage.jsx` under 400 lines.
- Spec regression: AC1-AC9 all still pass.

## Verification

- `npm run lint`, `npm run build`
- `npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `md5sum client/src/styles.css`
- `npm run test` / `npm run db:validate` do not apply; do not claim them.
- Manual: at 1280x720 confirm both doors are above the fold and the photo runs
  off the right edge rather than stopping in a gutter; at 390px confirm the hero
  stacks and the photo is an ordinary rounded plate.

## Risks and stop points

- **AC2 is the risk again, and worse than in plan 2.** A 55% column wraps the
  headline harder. `lg:text-6xl` is the pre-applied mitigation. If the doors
  still fall below the fold, shorten the lede next. Do **not** touch
  `styles.css`. If neither works, stop and ask.
- **The bleed depends on `overflow-x-hidden` on `main`.** Removing it turns the
  bleed into a horizontal scrollbar across the whole page. T2.2 exists to catch
  that.
- **`lg:w-[50vw]` is a viewport unit inside a centred container.** It is correct
  here only because the right column always begins right of centre. If the grid
  ratio is ever changed to put the photo column left of centre, the bleed logic
  must be rechecked.
