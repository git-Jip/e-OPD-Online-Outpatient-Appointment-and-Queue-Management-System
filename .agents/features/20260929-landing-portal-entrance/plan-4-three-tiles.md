---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: plan-approved
risk: standard
---

# Plan 4: Three merged capability tiles

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D6
- Spec revision: 2 (revalidated 2026-10-05; originally built against revision 1)
- Depends on: plan 2 (which built the six tiles) and plan 3
- Status: plan-approved
- Approved by: user, 2026-10-04
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 50 lines of diff.

## Revision 2 revalidation

The three-tile merge remains aligned with D6 and AC5. Its `styles.css`
checksum is phase-local evidence before the D10 logo work in plans 6 and 7.
Plan 1 owns AC1-AC7 and AC9; plan 7 owns final AC8. No tile task changes
under revision 2.

## Why this plan exists

Six equal tiles read as a feature dump: every capability claims the same weight,
so none has any. The user asked for fewer. Fewer cards cannot mean less content,
because **AC5 requires the old `features` and `services` content to be present**
and the six tiles absorb all nine of those items. So the six merge into three
grouped by stage of the visit, and every source item survives inside one of them.

## Choice the user settled before planning

| # | Decision |
| --- | --- |
| U7 | **Three tiles, merged by theme.** Chosen over four tiles, and over three tiles with the other capabilities deleted -- the user was shown that deleting them needs a spec revision and did not take it. |

## Evidence (checked in the repository)

- `client/src/pages/LandingPage.jsx:~60-100`: the `capabilities` array, six
  entries, each `{ title, icon, description }`.
- `client/src/pages/LandingPage.jsx:~230`: the tile grid,
  `grid gap-6 sm:grid-cols-2 lg:grid-cols-3`. With three tiles the `sm:` step
  must go: three tiles at 640px would be about 190px wide each inside `p-8`.
- `tests/e2e/landing-layout.spec.js:~123`: `the capability section is six white
  tiles on the grey band` asserts `toHaveCount(6)`. **This must become 3**, and
  the test name with it.
- `client/src/components/navigation/LineIcon.jsx:1-20`: `calendar`, `queue` and
  `payment` are all present; no new glyph is needed.
- Spec `AC5`: "present the `features` and `services` content as one section,
  with no item stated twice". The absorption table below is the evidence a
  reviewer checks it against.

## The merge, and the AC5 proof

All nine original items survive, each in exactly one tile:

| New tile | Icon | Absorbs (original `features` / `services` items) |
| --- | --- | --- |
| Book your visit | `calendar` | Patient registration; Online booking; Book appointment; Doctor availability |
| Follow your queue | `queue` | Queue tracking; Queue status tracking; Prioritization |
| Pay and collect | `payment` | Payment status; Medical requests |

Nine in, nine out, none twice. The six intermediate titles from plan 2
("Register and book", "Browse available doctors", "Priority lane",
"Request medical documents", …) were never spec content -- they were plan 2's
own grouping of the same nine items, so replacing them is not a content loss.

## Phases

### Phase 1: Merge the tiles

Files: `client/src/pages/LandingPage.jsx`.

- Replace the six `capabilities` entries with three, titled and iconed per the
  table above. Each description carries the merged content in one sentence;
  keep the existing wording where it already covers the item rather than
  rewriting it for its own sake.
- Grid becomes `grid gap-6 md:grid-cols-3` -- one column below `md`, three from
  768px up. Drop `sm:grid-cols-2`.
- Update the array's leading comment: the nine items now merge into **three**
  tiles, not six.
- The tile markup, the icon chip, the white fill and the `text-ink` glyph are
  unchanged from plan 2.

### Phase 2: Move the test with it

Files: `tests/e2e/landing-layout.spec.js`.

- `toHaveCount(6)` becomes `toHaveCount(3)`; rename the test accordingly. The
  white-fill, grey-band and one-icon-per-tile assertions are unchanged and still
  do the real work.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Six `capabilities` entries become three per the merge table | AC5 regression | reviewer checks the absorption table item by item; tile-count test |
| T1.2 | T1.1 | Grid becomes `md:grid-cols-3` | AC9 regression | tile background and band assertions unchanged |
| T2.1 | T1.1 | Tile count assertion 6 -> 3 | - | the test itself |
| T3.1 | T1.*, T2.* | `styles.css` byte-identical; plans 1-3 tests still pass | AC1, AC2, AC3, AC4, AC6, AC7, AC8 regression | full `landing-layout` + `auth-smoke` run; md5 `e4281436f8a8de870613c3f5ee2fc2d2` |

Claims **no new spec AC**. Plan 1 owns AC1-AC7 and AC9; plan 7 owns final
AC8. This plan's AC references are regression or phase-local checks.

## Out of scope

The original revision-1 exclusions apply at this phase; revision-2 D10 permits
the later named logo and public-header work. Plus:

- Deleting any capability from the page. The user was offered it and declined;
  it would need a spec revision because of AC5.
- Any change to the hero, the steps, the prep section, or `styles.css`.
- Varying the tile sizes into an uneven bento -- U6 (plan 3) keeps the grid even.

## Acceptance

- Technical: exactly three tiles; each white on the `#f5f5f7` band with one
  icon; `styles.css` md5 unchanged; only `LandingPage.jsx` and
  `landing-layout.spec.js` change.
- Spec regression: AC1-AC9 all still pass, with AC5 evidenced by the absorption
  table.

## Verification

- `npm run lint`, `npm run build`
- `npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `md5sum client/src/styles.css`
- `npm run test` / `npm run db:validate` do not apply; do not claim them.
- Manual: at 1280 confirm three tiles across one row; at 390 confirm they stack
  to one column with no overflow.

## Risks and stop points

- **AC5 is the one that can break here.** If a merged description quietly drops
  one of the nine items, the page no longer presents the `features` and
  `services` content. Check each description against the absorption table before
  claiming the plan done.
- Three tiles across a `max-w-7xl` row are wide. If they read as empty, the fix
  is a narrower container for that grid, not a change to `styles.css`.
