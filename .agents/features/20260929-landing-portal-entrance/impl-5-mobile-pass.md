---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 5: Mobile design pass

- Plan: `plan-5-mobile-pass.md`
- Part: all (two phases)
- Date: 2026-10-05
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

The 390px view is now designed rather than inherited. The two full-width button
slabs became a proper control row, the photograph runs edge to edge instead of
floating in gutters, and the mobile hero dropped from **824px to 740px** on an
844px screen. `client/src/styles.css` is still byte-identical.

## Before and after, measured at 390x844

| | Before | After |
| --- | --- | --- |
| Hero height | 824px | **740px** |
| Section bottom padding | 80px | **56px** |
| Doors | two slabs, both 350px, stacked | **one row**, 188px + 101px, ending at 322 of 350 |
| Photograph | 350px, floating in 20px gutters | **390px, x=0, edge to edge**, square corners |
| Horizontal overflow | 0 | 0 |

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/LandingPage.jsx` | `section` base padding `py-20` -> `py-14` (`sm:py-28` untouched). Door row `flex flex-col gap-3 sm:flex-row` -> `flex flex-wrap gap-3`. Photo wrapper gains `-mx-5 sm:mx-0` and `sm:rounded-3xl` in place of the unconditional `rounded-3xl`. Tiles `p-8` -> `p-6 sm:p-8`. Photo comment rewritten to record that it bleeds at both ends by two different mechanisms. |
| `tests/e2e/landing-layout.spec.js` | New test: at 390px the doors share one row and the photo spans the full viewport width. |

Not changed, and verified so: `client/src/styles.css`, md5
`e4281436f8a8de870613c3f5ee2fc2d2`.

## Deviations from the plan

None.

## What I deliberately did not fix

The mobile top padding is still **100px**, which is 12% of the screen.
`.public-header-offset` sets it, lives in `client/src/styles.css`, and is
**unlayered on purpose** (`styles.css:581-586`) precisely so Tailwind utilities
cannot override it. U1 forbids touching that file, so a utility cannot win and
the plan did not try. 68px of the 100 is the fixed header itself, leaving 32px
of real clearance, which is defensible. **If the user wants it tighter on
mobile, that needs U1 relaxed** -- it is a one-line media query in `styles.css`,
not a page change.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output |
| `npm run build` | **pass**, built in 1.56s, pre-existing chunk-size warning |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 20/20** in 55.1s (12 landing + 8 auth-smoke) |
| `md5sum client/src/styles.css` | **pass**, unchanged (AC8) |

Not run, and not required: `npm run test` and `npm run db:validate`. No server,
Prisma or server-test file was touched. **They were not run, so nothing here
claims they pass.**

## Manual checks

- **390x844 (screenshot captured):** headline, lede, both doors side by side,
  and the full-bleed photograph all on one screen, with the grey band of the
  next section just visible beneath. Hero 740px.
- **320px, the stated minimum (`styles.css:501`):** the doors **wrap to two
  lines** rather than overflowing -- `wrapped: true`, `overflow: 0`, photo still
  edge to edge at 320px. This is why the plan specified `flex-wrap` rather than
  `flex-row`; `flex-row` would have overflowed here.
- **Photo integrity after the wrapper change:** `complete: true`,
  `naturalWidth: 1452`, and `img.decode()` resolved, at `x=0 w=390 h=224`,
  `opacity: 1`. The first screenshot showed a grey block; this confirmed it was
  the pane capturing before paint, not a broken image. The retry rendered it.
- Desktop unaffected: the `lg` bleed, three tiles, centred sections and
  left-aligned hero all still pass their tests.

Not done:

- **Signed-in hero**, still unverified across all five plans. It needs a real
  patient session.
- Real-device testing. All measurements are emulated viewports.
- Screen reader and keyboard-only navigation.

## Notes for the reviewer

- **Five plans are built and none is reviewed.** The working tree shows plans
  1-5 as one diff.
- **The negative margin is the thing to check.** `-mx-5` cancels the section's
  `px-5`; `sm:mx-0` restores the gutter above 640px. If either half is edited
  independently, every phone gets a horizontal scrollbar. The 390px overflow
  test is the guard.
- **`flex-wrap` is deliberate.** Reinstating `flex-col` at base brings the two
  slabs back; `flex-row` overflows at 320px. Both failure modes were measured,
  not assumed.
- The in-app browser pane produced its paint artifact again here. Five distinct
  pane artifacts across this feature now: screenshot timeouts, a non-clipping
  viewport, blank image paints (twice) and a scrolled frame rendering the header
  mid-page. Trust Playwright and computed values over the pane.
- Untracked files `client/src/components/patient/PatientDirectoryRow.jsx`,
  `PatientRecordModal.jsx`, `client/src/pages/PaymentReturnPage.jsx` and
  `client/src/utils/patientDirectory.js` are **not mine** -- they are
  pre-existing uncommitted work from other features in this tree.
- Still pre-existing and untouched: duplicate local `LineIcon` at
  `PaymentWorkspacePage.jsx:79`, dead `.landing-hero` CSS, `PublicNavbar`'s
  uncalled `variant="overlay"`, `project.md`'s test-suite miscount, and the
  `sdd-doctor` `<!--` placeholder failure.
- Expert skills applied: **none**.

## Outcome metrics

- Lead time: spec approved 2026-09-29; plans 1-4 on 2026-10-04, plan 5 on
  2026-10-05.
- Spec changes after implementation began: 0.
- Review rounds: 0, on any plan.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6, AC7 asserted;
  AC8 proven by checksum; AC5 and AC9 remain reviewer judgement.
- Escaped defects: one caught in-session across the feature (plan 3's `fr`
  track floor); zero known outstanding.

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
