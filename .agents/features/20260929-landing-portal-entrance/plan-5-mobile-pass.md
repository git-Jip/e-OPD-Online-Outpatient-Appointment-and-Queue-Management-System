---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: plan-approved
risk: standard
---

# Plan 5: Mobile design pass

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D2, D3, D5, D9
- Spec revision: 2 (revalidated 2026-10-05; originally built against revision 1)
- Depends on: plans 2, 3, 4
- Status: plan-approved
- Approved by: user, 2026-10-05
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 40 lines of diff.

## Revision 2 revalidation

The mobile layout choices remain aligned with D2, D3, D5 and D9. Its U1
no-`styles.css` rule is phase-local; U8 in plan 6 and U10 in plan 7 later
change public-header values under D10. Plan 1 owns AC1-AC7 and AC9; plan 7
owns final AC8. This plan adds only regression evidence.

## Why this plan exists

Plans 1-4 designed at desktop and let mobile fall out of the responsive
defaults. The result is the desktop layout shrunk, not a mobile design. The user
rejected it and asked for a professional treatment.

Measured at 390x844 before this plan:

| Symptom | Measurement |
| --- | --- |
| Two identical full-width button slabs | both exactly **350px** wide, 110px of stacked pill including the gap |
| Section padding eats the screen | `padding-top: 100px`, `padding-bottom: 80px` -- **180px, 21% of an 844px viewport** |
| Photograph floats in gutters | 350px wide rounded rect with a 20px gutter either side |
| Hero height | **824px of an 844px viewport** |

The hero technically fits one screen. It does not look designed.

## Evidence (checked in the repository)

- `client/src/pages/LandingPage.jsx:~128`: `const section = "px-5 py-20 sm:px-6
  sm:py-28 lg:px-8"`. `py-20` is the 80px mobile bottom padding, and it is
  shared by all four sections.
- `client/src/pages/LandingPage.jsx:~180`: the door row,
  `mt-8 flex flex-col gap-3 sm:flex-row`. `flex-col` at base is what produces
  the two full-width slabs.
- `client/src/pages/LandingPage.jsx:~205`: the photo wrapper,
  `overflow-hidden rounded-3xl bg-canvas-muted lg:w-[50vw] lg:max-w-none
  lg:rounded-r-none`. No mobile treatment at all.
- `client/src/pages/LandingPage.jsx:~233`: tiles at `p-8`, which is desktop
  padding applied to a 350px card.
- `client/src/styles.css:584-586`: `.public-header-offset` sets
  `padding-top: calc(var(--eopd-header-total) + 2rem)` and is **unlayered on
  purpose**, so a Tailwind utility cannot override it. The 100px top padding is
  therefore fixed unless `styles.css` changes -- which U1 forbids. 68px of it is
  the header itself, leaving 32px of real clearance, which is reasonable. **This
  plan does not fight it.**
- `client/src/styles.css:501`: the comment records 320px as the supported
  minimum width. The door row must survive it.
- `tests/e2e/landing-layout.spec.js:~41`: `both doors are controls of the same
  size` asserts equal **height** and **font-weight** at 1280, not equal width.
  Putting the doors side by side on mobile therefore does not break AC3's test,
  and does not break AC3 itself: equal weight was always about geometry and
  prominence, not identical width.
- `tests/e2e/landing-layout.spec.js:~232`: the 390px overflow test. A full-bleed
  photo uses negative margins, so this is the assertion that catches a mistake.

## Phases

### Phase 1: Mobile rhythm, controls and imagery

Files: `client/src/pages/LandingPage.jsx`.

- **Rhythm.** `section` becomes
  `px-5 py-14 sm:px-6 sm:py-28 lg:px-8`. 80px -> 56px of mobile bottom padding,
  on all four sections. `sm:py-28` is untouched, so D14's Apple rhythm still
  governs every width above 640px.
- **Doors side by side.** The row becomes `mt-8 flex flex-wrap gap-3`.
  `flex-wrap`, not `flex-row`: at 390px the pair measures about 292px against a
  350px column and sits on one line, but at the supported 320px minimum the
  column is 280px and they wrap gracefully instead of overflowing. Removes
  roughly 60px and, more importantly, stops the hero reading as two stacked
  slabs.
- **Photograph full-bleed on mobile.** Add `-mx-5 sm:mx-0` so it runs edge to
  edge against the section's `px-5`, and `rounded-none sm:rounded-3xl` so it
  does not float. Everything else on the page keeps its 20px gutter, which is
  what makes the photograph read as deliberate rather than mis-sized. The
  existing `lg:` bleed classes are unchanged.
- **Tile padding.** `p-8` becomes `p-6 sm:p-8`. 32px of padding inside a 350px
  card leaves a narrow measure for the body copy.

### Phase 2: Lock the mobile layout

Files: `tests/e2e/landing-layout.spec.js`.

- Add a 390px test asserting the doors sit on **one row** (equal `top`, and the
  combined width less than the column), and that the photograph spans the full
  390px viewport width.
- The existing 390px overflow test is the guard on the negative margins and
  stays as it is.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `section` mobile padding 80px -> 56px | - | measured section padding at 390 |
| T1.2 | none | Door row `flex-wrap`, side by side at 390 | AC3 regression | existing door-geometry test; new one-row assertion |
| T1.3 | none | Photo full-bleed and square-cornered below `sm` | AC9 regression | new full-width assertion; existing overflow test |
| T1.4 | none | Tile padding `p-6 sm:p-8` | - | visual |
| T2.1 | T1.2, T1.3 | New 390px layout test | - | the test itself |
| T3.1 | T1.*, T2.* | `styles.css` byte-identical; plans 1-4 tests pass | AC1, AC2, AC4, AC5, AC6, AC7, AC8 regression | full run; md5 `e4281436f8a8de870613c3f5ee2fc2d2` |

Claims **no new spec AC**. Plan 1 owns AC1-AC7 and AC9; plan 7 owns final
AC8. This plan treats its AC references as regression or phase-local checks.

## Out of scope

The original revision-1 exclusions apply at this phase; revision-2 D10 permits
the later named logo and public-header work. Plus:

- Changing `.public-header-offset`. It is unlayered and lives in `styles.css`,
  which U1 forbids touching. The 100px mobile top padding stays.
- Any change to the desktop layout. Every edit here is either a base-level
  utility with an `sm:` reset, or shared padding whose `sm:` value is unchanged.
- Reordering the hero so the photograph precedes the doors. D5 puts the doors
  first and AC2 depends on it.

## Acceptance

- Technical: at 390px the two doors share one row; the photograph spans the full
  390px with square corners; no horizontal overflow; `styles.css` md5 unchanged;
  only `LandingPage.jsx` and `landing-layout.spec.js` change.
- Spec regression: AC1-AC9 all still pass. AC2 is a 1280x720 criterion and is
  untouched by mobile work, but is re-run anyway.

## Verification

- `npm run lint`, `npm run build`
- `npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `md5sum client/src/styles.css`
- `npm run test` / `npm run db:validate` do not apply; do not claim them.
- Manual: at 390 confirm the doors are on one row, the photograph runs edge to
  edge, and the hero no longer reads as a shrunken desktop page. Re-measure the
  hero height. At 320 confirm the doors wrap rather than overflow.

## Risks and stop points

- **The negative margin is the risk.** `-mx-5` with no matching `sm:mx-0`, or a
  mismatch with the section's `px-5`, produces horizontal overflow on every
  phone. The existing 390px overflow test is the guard and must stay green.
- **320px is the stated minimum** (`styles.css:501`). `flex-wrap` is chosen over
  `flex-row` for exactly that width. Check it.
- The door row's `sm:flex-row` disappears because `flex-wrap` covers every
  width. If a later change reintroduces `flex-col` at base, the slabs come back.
