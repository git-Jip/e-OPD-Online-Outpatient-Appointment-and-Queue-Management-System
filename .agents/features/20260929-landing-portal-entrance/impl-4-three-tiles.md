---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 4: Three merged capability tiles

- Plan: `plan-4-three-tiles.md`
- Part: all (two phases)
- Date: 2026-10-04
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

The capability section is three tiles instead of six, grouped by stage of the
visit: `Book your visit`, `Follow your queue`, `Pay and collect`. All nine items
the original `features` and `services` arrays carried survive inside them, so
AC5 still holds. Measured at 1280: three tiles, one row, 384px each, one icon
apiece. `client/src/styles.css` is still byte-identical.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/LandingPage.jsx` | `capabilities` goes from six entries to three, with merged descriptions and the `calendar` / `queue` / `payment` glyphs. Grid `sm:grid-cols-2 lg:grid-cols-3` becomes `md:grid-cols-3`. The array's leading comment now records the nine-into-three absorption inline, so the AC5 mapping lives next to the data. |
| `tests/e2e/landing-layout.spec.js` | Tile-count assertion 6 -> 3 and the test renamed. The white-fill, grey-band and one-icon-per-tile assertions are unchanged. |

Not changed, and verified so: `client/src/styles.css`, md5
`e4281436f8a8de870613c3f5ee2fc2d2`.

## The merge, and the AC5 proof

| New tile | Icon | Absorbs |
| --- | --- | --- |
| Book your visit | `calendar` | Patient registration; Online booking; Book appointment; Doctor availability |
| Follow your queue | `queue` | Queue tracking; Queue status tracking; Prioritization |
| Pay and collect | `payment` | Payment status; Medical requests |

Nine in, nine out, none twice. Each description was checked against its row
before this report was written. The six titles plan 2 used were never spec
content -- they were plan 2's own grouping of the same nine items -- so
replacing them removes nothing the spec requires.

## Deviations from the plan

None. U7 was built as approved.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output |
| `npm run build` | **pass**, built in 910ms, pre-existing chunk-size warning |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 19/19** in 44.1s |
| `md5sum client/src/styles.css` | **pass**, unchanged (AC8) |

Not run, and not required: `npm run test` and `npm run db:validate`. No server,
Prisma or server-test file was touched. **They were not run, so nothing here
claims they pass.**

## Manual checks

- **1280x800 (screenshot captured):** three tiles in one row under the centred
  heading. Computed: `count: 3`, widths `384/384/384`, all on the same row, one
  `svg` each, titles `Book your visit` / `Follow your queue` / `Pay and
  collect`.
- Tile fill, grey band and icon chip are unchanged from plan 2 and still
  asserted by the existing test.

Not done:

- **390px visual confirmation of the new grid.** The `md:grid-cols-3` step means
  tiles stack below 768px; the existing 390px overflow test passes, but I did
  not re-measure tile stacking at 390 after this change specifically.
- **Signed-in hero**, still unverified across all four plans.
- Screen reader and keyboard-only navigation.

## Notes for the reviewer

- **Four plans are now built and none is reviewed.** The working tree shows
  plans 1-4 as one diff. Scratchpad baselines exist for pre-plan-1 and
  pre-plan-2 only.
- **AC5 is the criterion to check here**, and the absorption table above is the
  evidence. Read each tile's description against its row; a merged sentence that
  quietly drops one of the nine would pass every automated test in the suite.
- The pane produced another artifact during this plan: a scrolled screenshot
  rendered the header floating mid-page over blank space. Navigating directly to
  `#what-you-can-do` gave a clean frame. Four distinct pane artifacts in this
  feature now -- trust Playwright and computed values.
- Still pre-existing and untouched: duplicate local `LineIcon` at
  `PaymentWorkspacePage.jsx:79`, dead `.landing-hero` CSS, `PublicNavbar`'s
  uncalled `variant="overlay"`, `project.md`'s test-suite miscount, and the
  `sdd-doctor` `<!--` placeholder failure.
- Expert skills applied: **none**.

## Outcome metrics

- Lead time: spec approved 2026-09-29; plans 1-4 planned, built and three times
  redirected on design grounds on 2026-10-04.
- Spec changes after implementation began: 0. No plan has reversed an in-force
  spec decision. The user was offered a reduction that would have broken AC5 and
  declined it.
- Review rounds: 0, on any plan.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6, AC7 asserted;
  AC8 proven by checksum; AC5 and AC9 remain reviewer judgement, with AC5 now
  carrying an explicit absorption table in both the plan and the source.
- Escaped defects: one caught in-session (plan 3's `fr` track floor); zero known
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
