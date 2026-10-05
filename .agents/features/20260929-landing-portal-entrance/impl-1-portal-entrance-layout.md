---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 1: Portal-entrance layout for the landing page

- Plan: `plan-1-portal-entrance-layout.md`
- Part: all (both phases, in one pass)
- Date: 2026-10-04
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

`/` is now a portal entrance. A signed-out visitor at 1280x720 sees the
headline, one line of copy and both doors -- `Book appointment` and `Sign in` --
with the doors ending at y=468 in a 720px viewport, and the hospital photograph
below them as a capped band starting at y=524, so it peeks in and signals the
page continues. Seven content sections became four plus the footer, the four
hardcoded nav anchors became three that all resolve and all scroll, and every
`images.unsplash.com` reference is gone. `client/src/styles.css` is
byte-identical to its pre-change state.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/LandingPage.jsx` | Rewritten: action-first hero with both doors then a subordinate photo band; `features`+`services`+`about` merged into `#what-you-can-do`; `steps` becomes `#how-it-works`; `preparation` becomes `#before-you-visit` with the address and `HospitalLogo` folded in; closing CTA, `CDN`, `shot()` and all five Unsplash images deleted; layout-contract comment rewritten. 370 -> 307 lines (105 insertions, 168 deletions). |
| `client/src/components/navigation/PublicNavbar.jsx` | `PUBLIC_NAV_SECTIONS`: four anchors become three (`#what-you-can-do`, `#how-it-works`, `#before-you-visit`). 3 insertions, 4 deletions. Nothing else touched; the array stays module-private. |
| `tests/e2e/landing-layout.spec.js` | New, 8 tests, 177 lines. Covers AC1, AC2, AC3, AC4, AC6, AC7, plus 390px overflow coverage that `/` did not have. |

`client/src/styles.css` was **not** changed. MD5 before and after:
`e4281436f8a8de870613c3f5ee2fc2d2`.

Real diff of this work, measured against copies taken before editing:
**424 changed lines** (273 in `LandingPage.jsx`, 7 in `PublicNavbar.jsx`, 144 new
test lines at the time of measurement, 177 after the anchor-scroll test was
added). The plan estimated about 490.

## Deviations from the plan

- **Both phases were built in one pass.** The `sdd-implement` skill says to stop
  at a named split point when the diff would pass about 400 lines. I did not,
  for two reasons: Phase 1 alone requires editing the three sections Phase 2
  deletes, which is throwaway work, and the plan itself states the boundary
  "exists only as a review and commit split". The measured diff came in at 424
  lines, close to the guideline rather than the estimated 490. **A reviewer who
  wants two passes can still use the phase boundary**, which is intact in the
  plan. Flagging this because it is a deliberate departure from the skill, not
  an oversight.
- **One test beyond the plan's list.** The plan's Tests section did not include
  an anchor-*scroll* assertion -- only that each href resolves (AC7 as written).
  I added "clicking a header anchor scrolls its section clear of the header"
  because the plan's Verification section asks for that as a manual check, and
  the browser pane could not confirm it (see Notes). It is the plan's manual
  check promoted to an automated one; it does not change any behaviour.
- Nothing else. P1, P2 and P3 were built as the user approved them on
  2026-10-04: the photo is a subordinate band, the doors share geometry rather
  than fill, and the three new capability sentences are grounded in
  `docs/proposed-project.md:111`.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output (run twice: after the page rewrite and again after the test edit) |
| `npm run build` | **pass**, built in 2.70s. Emits the pre-existing `Some chunks are larger than 500 kB` warning, which `project.md` records as expected. |
| `npx playwright test tests/e2e/landing-layout.spec.js` | **pass**, 8/8 in 57.1s |
| `npx playwright test tests/e2e/auth-smoke.spec.js` | **pass**, 8/8 in 59.5s -- including `landing navigation opens the Clerk auth routes`, the test that would break if the hero door were `Sign In` |
| `grep -rn "images.unsplash.com" client/src` | **pass**, no match |
| `md5sum client/src/styles.css` | **pass**, unchanged (AC8) |

Not run, and not required by the plan: `npm run test` and `npm run db:validate`.
No server, Prisma or server-test file was touched. **They were not run, so
nothing here claims they pass.**

Pre-existing failures confirmed: the `npm run build` chunk-size warning is
documented in `project.md` as expected and is a warning, not a failure. No test
failures were observed, pre-existing or otherwise.

## Manual checks

Done, in the in-app browser at emulated 1280x720 and 390x844, via computed
geometry rather than screenshots (see Notes):

- Four `<section>` children of `main.landing-page` plus one `<footer>`; ids are
  `(hero)`, `what-you-can-do`, `how-it-works`, `before-you-visit`.
- Both doors at 1280x720: identical `top` 418, `bottom` 468, `height` 50,
  `font-weight` 600. Fills differ (`rgb(194,84,0)` and `rgb(255,255,255)`),
  which is the approved P2 reading of AC3.
- Photo band top at y=524, inside the 720px fold.
- Section backgrounds alternate `transparent` (over `main`'s white),
  `rgb(245,245,247)`, `transparent`, `rgb(245,245,247)`. No other field colour
  (AC9).
- All three header anchors resolve; all three scroll and land clear of the
  78px header (asserted in Playwright, see Notes).
- No `images.unsplash.com` string in the rendered DOM.
- 390x844: zero horizontal overflow; both doors stack at an equal 350px wide
  and both sit above the fold.
- `/terms` renders with zero section pills and zero hamburger, confirming the
  shared `PublicNavbar` change did not reach the legal pages.
- Browser console: no errors.

Not done:

- **Signed-in hero.** The `dashboardPath` branch rendering a single
  `Open dashboard` door was not exercised; it needs a real patient session.
  The conditional is unchanged from the previous version, and the navbar's
  equivalent swap is covered by existing behaviour, but the hero's branch is
  **unverified**.
- **Screenshots.** Not captured. Every attempt timed out after 5s with "the
  page did not finish rendering in time" -- the Claude window was behind another
  window. The visual claims above rest on computed geometry and styles instead,
  which is stronger for these particular assertions but is not a picture.
- Screen reader and keyboard-only navigation. Still untested, as the spec's
  Follow-ups already notes.

## Notes for the reviewer

- **The browser pane's viewport emulation does not clip.** At emulated 1280x720
  the pane reported `innerHeight` 720 but `documentElement.clientHeight` 2918,
  equal to `scrollHeight`, so nothing scrolled and a clicked anchor left
  `scrollY` at 0. That made the pane look like it had found a broken nav. It had
  not: in real Chromium under Playwright all three anchors scroll and land below
  the header. If you verify anchors in the pane, you will see the same false
  negative -- use Playwright.
- `.landing-hero` (`client/src/styles.css:385-392`) is still dead CSS, and
  `PublicNavbar`'s `variant="overlay"` still has no caller. Both are
  pre-existing and were deliberately left alone, because AC8 requires
  `styles.css` untouched. Not fixed, as the plan instructs.
- `project.md` says `npm run test` is seventeen suites; the root
  `package.json` chains twenty-four. Pre-existing documentation drift, not
  fixed.
- `scripts/sdd-doctor.ps1` still fails on `project.md still contains template
  placeholder: <!--` (the empty Skill overrides table at
  `.agents/rules/project.md:169`). Present in `HEAD`; not mine, not fixed.
- The working tree remains the baseline for these files: all three are `AM`
  over the uncommitted output of `20260927-landing-minimal-orange` and
  `20260927-app-wide-apple-repaint`, both still `implemented (unreviewed)`.
  Nothing in this feature is committed, so `git revert` is still not a rollback
  path. Pre-edit copies of all three files are in this session's scratchpad at
  `scratchpad/baseline/`.
- Expert skills applied: **none**. `.agents/skills/` holds only the ten `sdd-*`
  workflow skills, all tagged `sdd-steps: workflow`, and `project.md`'s override
  table is empty. The accessibility and contrast checks were therefore done by
  hand against the figures recorded in `styles.css:368`.

## Outcome metrics

- Lead time: spec approved 2026-09-29, planned and implemented 2026-10-04.
- Spec changes after implementation began: 0.
- Review rounds: 0 so far.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6, AC7 are asserted in
  `tests/e2e/landing-layout.spec.js`. AC5 (no item said twice) and AC9
  (background colours) are reviewer judgement against the plan's absorption
  table; AC8 is proven by the `styles.css` checksum.
- Escaped defects: unknown.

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
