---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 6: The real logo in the public header

- Plan: `plan-6-real-logo-header.md`
- Part: all (four phases)
- Date: 2026-10-05
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

The public header now shows the hospital's actual logo -- orange cross,
three-line wordmark and green swoosh -- instead of `BrandMark`, a hand-traced
SVG of the cross alone. The header grew from 68/78px to 88/112px so the wordmark
renders legibly, and the duplicated hospital-name subtitle is gone because the
logo carries it. `client/src/styles.css` changed for the first time in this
feature: exactly three values.

## Files changed

| File | Change |
| --- | --- |
| `client/src/components/common/HospitalLogo.jsx` | New `plated` prop, default `true`. `plated={false}` renders the same `INK` crop with no card, padding or ring, sized by height. Existing callers unaffected. |
| `client/src/components/navigation/PublicNavbar.jsx` | `BrandMark` replaced by `<HospitalLogo plated={false} className="h-16 lg:h-20" />`; import swapped. The two-line brand span becomes just "e-OPD", `hidden sm:block`. The hospital-name subtitle and its stale comment are deleted. |
| `client/src/styles.css` | Three values: `--eopd-header-h` `4.25rem`->`5.5rem`, the `lg` override `4.875rem`->`7rem`, and `.public-header-offset`'s base additive `2rem`->`1.5rem`. |
| `tests/e2e/landing-layout.spec.js` | Two tests: the header renders `logo-full` as a horizontal lockup at >=56px, and the page survives 320px. |

`BrandMark.jsx` itself was **not** edited. `INK` in `HospitalLogo` was **not**
touched -- the crop maths was reused, not re-derived.

## The exact `styles.css` diff

AC8's checksum proof no longer applies, so here is the whole change, measured
against the pre-plan-1 copy that was byte-identical through plans 1-5:

```
-  --eopd-header-h: 4.25rem;              +  --eopd-header-h: 5.5rem;
-    --eopd-header-h: 4.875rem; /* 78px */ +    --eopd-header-h: 7rem; /* 112px */
-  padding-top: calc(... + 2rem);          +  padding-top: calc(... + 1.5rem);
```

Three values and their comments. No palette, typography or component class
moved. `--eopd-header-h` and `--eopd-header-total` are consumed only by
`.public-navbar-bar`, `.public-header-offset` and `.public-anchor-offset`, whose
only JSX consumers are `LandingPage.jsx` and `LegalPages.jsx` -- verified by
grep before the edit. The auth shell uses `--eopd-auth-header-h` and the
dashboard uses `--eopd-tabbar-h`, both untouched.

## Deviations from the plan

- **One test was wrong and I fixed it mid-run.** The first version asserted on
  the `<img>` element's height. The artwork is deliberately oversized and
  clipped by its crop box, so that element measures ~174px; the assertion would
  have passed even if the logo rendered at 4px. It now measures the visible
  lockup container and additionally asserts width > height, so a square mark
  cannot satisfy it.
- Nothing else. U8 was built as approved.

## Measured result

| | Before | After |
| --- | --- | --- |
| Header height, mobile | 68px | **88px** (`--eopd-header-h` 5.5rem) |
| Header height, desktop | 78px | **112px** (7rem) |
| Logo | traced cross SVG, 40/44px square | **real artwork**, 64x134 mobile, 80x167 desktop |
| Wordmark line height | absent | **12px** desktop, **9.6px** mobile |
| Bar natural height vs `min-height` | - | 112 vs 112, **agree** |
| Desktop hero top padding | 146px | 180px |
| Doors at 1280x760 | - | bottom at **537**, above the fold |
| Horizontal overflow at 320 / 390 / 1280 | - | **0 / 0 / 0** |

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0 (run twice -- after the build and after the test fix) |
| `npm run build` | **pass**, built in 1.30s, pre-existing chunk-size warning |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 22/22** in 41.0s (14 landing + 8 auth-smoke) |
| `git diff` on `styles.css` vs the plan-1 baseline | **three values**, as listed above |

Not run, and not required: `npm run test` and `npm run db:validate`. No server,
Prisma or server-test file was touched. **They were not run, so nothing here
claims they pass.**

## Manual checks

- **1280 (screenshot captured, then zoomed):** the wordmark reads --
  "BALAYAN BAYVIEW HOSPITAL & MEDICAL CENTER" -- with the cross and the green
  swoosh present.
- **390:** header 88px, lockup 64x134, "e-OPD" correctly hidden, overflow 0.
- **320, the stated minimum:** overflow 0, asserted by a new test.
- **`/terms`:** logo present, `h1` at y=144 against a header bottom of 88 --
  clear of the taller header, overflow 0. The legal pages inherit this header
  and were checked because they were not part of the design conversation.
- **AC2 re-measured**, not assumed: the desktop hero starts 34px lower and the
  doors still finish at 537 of 760.

Not done:

- **Signed-in hero**, still unverified across all six plans.
- Real-device testing; all measurements are emulated viewports.
- Screen reader and keyboard-only navigation.

## Notes for the reviewer

- **AC8 changes character here and needs a judgement call.** Its literal text
  ("leave the palette, typography and shared component classes unchanged") still
  holds; its implementation detail does not, because `styles.css` now differs.
  Its purpose clause -- "so the other six modules render exactly as before" --
  holds, and the grep above is the evidence. The user explicitly relaxed U1 for
  this, recorded as U8 in `plan-6`.
- **The mobile wordmark is 9.6px.** That is small. It is `h-16` rather than
  `h-20` because at the supported 320px minimum the logo plus controls already
  take about 260 of 280 available pixels, and `h-20` (167px wide) overflows
  there. Raising it needs either a smaller control set on phones or dropping
  320px support. **Flagged for the user rather than decided.**
- **Four other surfaces still show the cross-only `BrandMark`:**
  `AuthLayout.jsx:69`, `DashboardLayout.jsx:971`, and `PwaExperience.jsx:41,142`.
  The plan deliberately left them -- those slots are narrow and the cross is the
  right mark there -- but if the user's objection extends to the sign-in screen
  and the dashboard sidebar, that is a separate change.
- `BrandMark.jsx` is now unused by the public navbar but still used by those
  four. It is not dead.
- The in-app pane again failed to paint the hero photograph in one screenshot
  and refused a region zoom ("region crop not yet supported"). Six distinct pane
  artifacts across this feature.
- Still pre-existing and untouched: duplicate local `LineIcon` at
  `PaymentWorkspacePage.jsx:79`, dead `.landing-hero` CSS, `PublicNavbar`'s
  uncalled `variant="overlay"`, `project.md`'s test-suite miscount, and the
  `sdd-doctor` `<!--` placeholder failure.
- Expert skills applied: **none**.

## Outcome metrics

- Lead time: spec approved 2026-09-29; plans 1-4 on 2026-10-04, plans 5-6 on
  2026-10-05.
- Spec changes after implementation began: 0. One user decision (U1) was
  explicitly relaxed by a later user decision (U8), both recorded in plans.
- Review rounds: 0, on any plan.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6, AC7 asserted; AC5 and
  AC9 remain reviewer judgement; **AC8 now needs a reviewer judgement too**, on
  purpose rather than on checksum.
- Escaped defects: two caught in-session across the feature (plan 3's `fr` track
  floor, and this plan's test measuring the wrong element); zero known
  outstanding.

## Revision 2 landing-only revalidation (2026-10-05)

The approved spec revision 2 permits the supplied full logo in the public header and the named sign-in, dashboard-sidebar, and PWA-offline surfaces. The final logo scope and AC8 are owned by plan 7.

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
