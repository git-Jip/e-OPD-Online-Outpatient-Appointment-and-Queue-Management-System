---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 2: Apple craft pass over the portal-entrance layout

- Plan: `plan-2-apple-craft.md`
- Part: all (three phases)
- Date: 2026-10-04
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

The landing page is now centred and the capability section is a bento of six
white tiles on the `#f5f5f7` band, each carrying a line icon in a `#f5f5f7`
chip. `how-it-works` became a centred heading over a 3-up step row, and
`before-you-visit` a centred heading over a centred prep column with the address
and hospital logo beneath. `client/src/styles.css` is byte-identical: every
visual change is a Tailwind utility, which is decision U1. All nine of plan 1's
acceptance criteria still hold, verified rather than assumed.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/LandingPage.jsx` | Hero, and all three section heading blocks, centred via a new local `headingBlock` constant. `capabilities` gains an `icon` key; `LineIcon` imported and rendered in a chip inside each tile. `how-it-works` and `before-you-visit` restructured from two-column splits to centred-heading-over-content. Layout-contract comment rewritten with a new `composition` rule. 307 -> 345 lines (78 insertions, 40 deletions). |
| `tests/e2e/landing-layout.spec.js` | Two tests added (38 insertions): centred hero and section headings; six white tiles with one icon each on a grey band. No existing assertion altered. 179 -> 217 lines. |

Not changed, and verified so:

- `client/src/styles.css` -- md5 `e4281436f8a8de870613c3f5ee2fc2d2` before and
  after.
- `client/src/components/navigation/LineIcon.jsx` -- imported, never edited.

Real diff for this plan, measured against copies taken before editing:
**116 lines** (78 + 40 in the page, 38 added tests). The plan estimated about
220, so it came in well under.

## Deviations from the plan

- **Phases 1 and 2 were applied in a single write**, not as two passes. They
  edit the same regions of the same file, and the plan names no split point.
  The plan's instruction to *re-measure the doors at 1280x720 at the end of
  Phase 1, before building tiles* was honoured in substance rather than
  sequence: the existing eight-test suite was run against the combined change
  before Phase 3 added anything, and `both doors are above the fold at 1280x720`
  passed. If centring had broken AC2 it would have failed there.
- Nothing else. U1-U4 were built exactly as approved: no CSS change, centred
  composition, white bento tiles, existing `LineIcon` glyphs.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output |
| `npm run build` | **pass**. Emits the pre-existing `Some chunks are larger than 500 kB` warning that `project.md` records as expected. |
| `npx playwright test tests/e2e/landing-layout.spec.js` (before Phase 3) | **pass 8/8** -- the AC-regression gate, run deliberately before new tests existed |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 18/18** in 1.5m (10 landing + 8 auth-smoke) |
| `md5sum client/src/styles.css` | **pass**, `e4281436f8a8de870613c3f5ee2fc2d2`, unchanged (AC8) |
| `git diff --stat` on `LineIcon.jsx` | **pass**, no output -- untouched |

Not run, and not required by the plan: `npm run test` and `npm run db:validate`.
No server, Prisma or server-test file was touched. **They were not run, so
nothing here claims they pass.**

Pre-existing failures confirmed: only the `npm run build` chunk-size warning,
which `project.md` documents. No test failures were observed.

## Manual checks

Done, in the in-app browser. Screenshots worked this time, unlike plan 1.

- **Hero at 1280x900 (screenshot captured):** centred headline with the orange
  turn-phrase on "Online OPD", centred lede, centred door pair, photograph band
  beneath. Reads as an Apple hero rather than a left-aligned SaaS header.
- **Capability section (screenshot captured):** six white tiles on the grey
  band, icon chip top-left of each, title, description. Computed values:
  6 tiles, all `rgb(255,255,255)`, `box-shadow: none`, `border-radius: 24px`,
  chip `rgb(245,245,247)`, icon colour `rgb(29,29,31)` (ink, not orange, per the
  plan), icon rendered at exactly 24px, tile body text `start`-aligned.
- **`how-it-works` (screenshot captured):** centred heading over three centred
  steps with orange numerals. The old `divide-y` column rules are gone.
- **`before-you-visit`:** heading computes `center`, background
  `rgb(245,245,247)`, four preparation rows still `left`-aligned, address string
  present, logo horizontally centred.
- **Section background alternation:** transparent (over `main`'s white),
  `rgb(245,245,247)`, transparent, `rgb(245,245,247)` -- AC9 intact.
- **390x844:** zero horizontal overflow, tiles collapse to **one** column at
  350px wide, both doors stack at an equal 350px, both above the fold.

Not done:

- **Signed-in hero.** The `dashboardPath` branch rendering a single
  `Open dashboard` door is still **unverified** -- it needs a real patient
  session. Unchanged from plan 1, and carried forward as an open item.
- **`before-you-visit` screenshot.** The fourth scroll landed past the content
  and returned a blank frame, because the pane does not clip (see Notes). That
  section was verified by computed values instead, not by eye.
- Screen reader and keyboard-only navigation, as the spec's Follow-ups notes.

## Notes for the reviewer

- **Plan 1 has not been reviewed.** Its `impl-1` report is still
  `ready-for-review` and nothing is committed, so a reviewer looking at the
  working tree sees **both plans' changes in one diff**. The plan anticipated
  this and asked me to say so. If you want them separated, the plan-1 baseline
  is in this session's scratchpad at `scratchpad/baseline/` and the plan-2
  baseline at `scratchpad/plan2-baseline/`.
- **The in-app browser pane does not clip its emulated viewport.** It reports
  `innerHeight` correctly but `documentElement.clientHeight` equals the full
  page height, so scrolling behaves oddly and a clicked anchor leaves `scrollY`
  at 0. This produced a blank screenshot here and a false "broken anchors"
  reading during plan 1. Verify anything scroll-dependent in Playwright.
- **Icon colour is a judgement call, not a rule.** `text-ink` was chosen to
  protect the orange accent that D17 reserves for action, so the
  `Book appointment` pill keeps the only strong colour on the page. One class
  per tile flips it to `text-accent-600` if the user prefers orange glyphs.
- `client/src/pages/common/PaymentWorkspacePage.jsx:79` declares its **own**
  local `LineIcon` with a different icon set (`qr`, `check`, `refresh`, `x`,
  `trash`) instead of importing the shared component. Pre-existing duplication,
  found while checking that reuse was safe. Reported, not fixed.
- Still pre-existing and still untouched: `.landing-hero` dead CSS
  (`styles.css:385-392`), `PublicNavbar`'s uncalled `variant="overlay"`,
  `project.md`'s seventeen-vs-twenty-four test-suite count, and the
  `sdd-doctor` failure on `project.md`'s `<!--` placeholder.
- **Follow-up worth doing:** U2-U4 are recorded in `plan-2` but not in `spec.md`.
  Nothing in force contradicts them, which is why no amendment was required --
  but a later session could un-centre the page and still be compliant. One
  `/sdd-specify` pass adding D10-D12 and matching ACs at revision 2 would close
  that.
- Expert skills applied: **none**. `.agents/skills/` holds only the ten `sdd-*`
  workflow skills, all tagged `sdd-steps: workflow`, and `project.md`'s override
  table is empty.

## Outcome metrics

- Lead time: spec approved 2026-09-29; plan 1 built, rejected on look, plan 2
  planned, approved and built 2026-10-04.
- Spec changes after implementation began: 0. Plan 2 reverses no in-force
  decision -- D18 was already superseded by this spec, and no decision covers
  alignment.
- Review rounds: 0 so far, on either plan.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6 and AC7 asserted in
  `tests/e2e/landing-layout.spec.js`; AC8 proven by checksum; AC5 and AC9 are
  reviewer judgement, with AC9 partly covered by the new section-background
  assertion.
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
