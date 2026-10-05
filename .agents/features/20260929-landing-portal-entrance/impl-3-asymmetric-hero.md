---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 3: Asymmetric hero

- Plan: `plan-3-asymmetric-hero.md`
- Part: all (two phases)
- Date: 2026-10-04
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

The hero is now asymmetric: text in a left column at roughly 55%, the hospital
photograph in the right column running past the right edge of the viewport with
a square right corner. The three sections below stay centred, so the hero
carries the tension and the content below stays calm. Measured at 1280: the
photograph spans x=705 to x=1345 against a 1280px viewport, and the page gains
no horizontal scrollbar. `client/src/styles.css` is still byte-identical.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/LandingPage.jsx` | Hero rebuilt as `grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]`, text left, photo right and bleeding. `text-center`, `mx-auto` and `justify-center` removed from the hero only. `h1` steps to `sm:text-6xl` (no `lg:text-7xl`). Lede capped at `max-w-xl`. Photo moved out of the `plate` constant into an inline `lg:w-[50vw] lg:max-w-none lg:rounded-r-none` wrapper at `lg:h-[26rem]`. The now-unused `plate` constant deleted. Layout-contract `composition` and `structure` rules rewritten. 345 -> 365 lines. |
| `tests/e2e/landing-layout.spec.js` | `the hero and every section heading are centred` became `the hero is left-aligned and the section headings are centred` -- the hero assertion inverted, the three section assertions untouched. New test: the photo's right edge exceeds the viewport while document overflow stays <= 1px. 217 -> 244 lines. |

Not changed, and verified so: `client/src/styles.css`, md5
`e4281436f8a8de870613c3f5ee2fc2d2` before and after.

Diff measured against the copy taken before plan 2:
**202 changed lines** in the page (130 insertions, 72 deletions). Plan 2's own
share of that was 118, so plan 3 accounts for roughly 84 -- against an estimate
of about 70. I did not snapshot between plan 2 and plan 3, so that 84 is
arithmetic on two measured figures, not a direct measurement.

## Deviations from the plan

- **The plan's `lg:grid-cols-[1.2fr_1fr]` did not work and had to be
  corrected to `minmax(0,1.2fr)_minmax(0,1fr)`.** This was a defect in the plan
  I wrote, found by the test it specified. Detail below, because the reviewer
  should understand why the tracks are written the unusual way.
- Nothing else. U5 and U6 were built as approved.

## The bug the plan contained

The first build produced no bleed at all: the photo's right edge measured 1248
against a 1280 viewport -- exactly the container's right gutter. The new bleed
test caught it.

Diagnosis in the browser: `grid-template-columns` had resolved to
`521px 640px`. An `fr` track carries an automatic min-content floor, so rather
than letting the 640px (`50vw`) photo overflow its track, the grid **grew the
track to fit it** and shrank the text column from 641px to 521px to pay for it.
The layout looked plausible and was wrong in both halves at once.

`minmax(0, …)` removes that floor, so the track keeps its `fr` share and the
photo overflows it as intended. The tracks now resolve as designed and the photo
spans 705..1345. A comment at the grid records this, because a future editor
simplifying it back to `1.2fr_1fr` would silently undo the bleed.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output (run twice -- after the first build and after the grid fix) |
| `npm run build` | **pass**. Pre-existing >500 kB chunk-size warning, documented in `project.md`. |
| `npx playwright test tests/e2e/landing-layout.spec.js` | **pass 11/11** after the grid fix. Before it: **1 failed, 18 passed** -- the bleed test, exactly as intended. |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 19/19** in 1.6m (11 landing + 8 auth-smoke) |
| `md5sum client/src/styles.css` | **pass**, unchanged (AC8) |

Not run, and not required: `npm run test` and `npm run db:validate`. No server,
Prisma or server-test file was touched. **They were not run, so nothing here
claims they pass.**

Pre-existing failures confirmed: only the build's chunk-size warning.

## Manual checks

Done, in the in-app browser:

- **1280x760 (screenshot captured):** headline left in two lines with the orange
  turn-phrase, lede and both doors left-aligned beneath it, photograph filling
  the right side with a rounded left edge and a square right edge that runs off
  the page.
- **Computed at 1280:** photo `x=705`, `right=1345`, `640x416`,
  `naturalWidth 1452`, `complete: true`. `right > innerWidth`, so the bleed is
  real and not a rounding artifact.
- **390x844:** `overflow: 0`; the photo is an ordinary 350px plate with all four
  corners rounded (`24px`), stacked below the doors; both doors equal width and
  both above the fold.
- Section headings below the hero still compute `center`; the capability tiles,
  steps and prep rows are untouched by this plan.

Not done:

- **Signed-in hero.** The `dashboardPath` branch is still **unverified** --
  it needs a real patient session. Carried forward from plans 1 and 2. It is
  worth noting this plan changed the hero's grid, so the single-door branch now
  renders inside a 55% column it has never been seen in.
- **A screenshot at a wide viewport (1920).** The bleed is driven by `50vw` from
  a column that starts right of centre, which holds arithmetically at 1920, but
  I verified it at 1024, 1280 and 390 only.
- Screen reader and keyboard-only navigation, as the spec's Follow-ups notes.

## Notes for the reviewer

- **Three plans are now built and none is reviewed.** The working tree shows
  plans 1, 2 and 3 as a single diff. Per-plan baselines are in this session's
  scratchpad: `baseline/` (pre-plan-1) and `plan2-baseline/` (pre-plan-2).
  There is no pre-plan-3 snapshot.
- **`lg:w-[50vw]` is load-bearing and so is `overflow-x-hidden` on `main`.**
  Remove either and the page either stops bleeding or gains a horizontal
  scrollbar. Both failure modes are covered by the new test.
- **The grid tracks must stay `minmax(0, …)`.** See the bug section above.
- The first screenshot after the fix showed an empty grey plate. That was the
  pane failing to paint a decoded image, not a load failure -- `complete: true`
  and `naturalWidth: 1452` confirmed the image was there, and the next
  screenshot rendered it. The pane has now produced three distinct artifacts in
  this feature: screenshot timeouts, a non-clipping viewport, and this. Trust
  Playwright and computed values over the pane.
- U5 **partly reverses U2 from plan 2** -- centring, for the hero only. Both
  halves are now asserted in one test so neither can drift back silently.
- Still pre-existing and untouched: the duplicate local `LineIcon` at
  `PaymentWorkspacePage.jsx:79`, dead `.landing-hero` CSS, `PublicNavbar`'s
  uncalled `variant="overlay"`, `project.md`'s test-suite miscount, and the
  `sdd-doctor` failure on `project.md`'s `<!--` placeholder.
- Expert skills applied: **none**; `.agents/skills/` holds only the ten `sdd-*`
  workflow skills and `project.md`'s override table is empty.

## Outcome metrics

- Lead time: spec approved 2026-09-29; plans 1-3 planned, built and twice
  redirected on design grounds on 2026-10-04.
- Spec changes after implementation began: 0. No plan has reversed an in-force
  spec decision; plan 3 reverses a plan-2 user choice, which is recorded as U5.
- Review rounds: 0, on any plan.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6, AC7 asserted in
  `tests/e2e/landing-layout.spec.js`; AC8 proven by checksum; AC5 and AC9 remain
  reviewer judgement.
- Escaped defects: one caught in-session (the `fr` track floor), zero known
  outstanding.

## Revision 2 landing-only revalidation (2026-10-05)

The approved spec revision 2 leaves this plan's landing layout acceptance criteria unchanged. Its D10/AC8 logo exception is implemented by plans 6 and 7; this report's original revision 1 observations remain historical.

The staged landing snapshot is based on e-OPD `origin/main` at `f56ab2a`
and excludes the FAQ route and links. In that isolated snapshot, `npm run lint`,
`npm run build`, and `npm run db:validate` passed. The landing browser suite
passed 16/16 and the sign-in smoke suite passed 8/8 when run separately. An
earlier combined browser run passed 22/24; two timeouts coincided with
intermittent development Clerk fetch errors. The separate reruns passed.
`git diff --cached --check` passed.

`npm run test` was not run: its integration suites use the configured local
database and delete fixtures, while this staged feature changes no server or
schema files. The signed-in dashboard sidebar and PWA offline logo still need
visual checks; these limits are carried into independent review.
