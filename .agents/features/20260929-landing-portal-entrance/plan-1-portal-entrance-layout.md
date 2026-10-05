---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: plan-approved
risk: standard
---

# Plan 1: Portal-entrance layout for the landing page

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D2, D3, D4, D5, D6, D7, D8, D9
- Spec revision: 2 (revalidated 2026-10-05; originally built against revision 1)
- Depends on: none
- Status: plan-approved
- Approved by: user, 2026-10-04
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 490 lines of diff (Phase 1 ~300, Phase 2 ~190).
  Split point: **end of Phase 1**. Phase 1 leaves a page that renders, lints
  and builds, with the four existing anchors still resolving. Phase 2 is the
  section restructure and the nav anchors, and must land together.

## Revision 2 revalidation

The original approval and implementation evidence below describe this first
layout phase. The user later approved D10 and AC8 in spec revision 2. This plan
still owns AC1-AC7 and AC9; plan 7 owns the final AC8 scope audit. The
`styles.css` zero-diff and landing-only limits in this plan apply at this phase,
before plans 6 and 7 changed the public header and named app chrome. No task in
this plan needs to be rebuilt for revision 2.

## Choices the user settled at plan approval

The spec left three things open. The user approved all three recommendations on
2026-10-04. They are decided; do not re-ask, and do not treat any of them as an
implementer judgement call.

| # | What was open | Approved answer |
| --- | --- | --- |
| P1 | D5 allows the hospital photograph as "a supporting band, **or absent**" | **A band**, below the doors and inside the hero section. Keeps the section count at four and signals there is more to scroll. |
| P2 | Whether AC3's "equal visual weight" requires equal **fill** | **No -- equal geometry.** `.landing-cta` and `.landing-secondary` already share `rounded-full px-6 py-3 font-semibold`, so the two controls are the same size and weight. The fill difference encodes role, not priority. Two identical orange pills were the rejected alternative. |
| P3 | Three merged capability entries have no existing sentence to reuse | **Write one new factual sentence each**, worded from `docs/proposed-project.md:111`. This is not the marketing content the spec's Out of scope rejects. |

## Goal

`/` opens as a portal entrance. A signed-out visitor sees the headline, one
line of copy, and both doors -- `Book appointment` and `Sign in` -- without
scrolling at 1280x720. Below that sit exactly three content sections (What you
can do here, How it works, Before you visit) and the footer. Every
`images.unsplash.com` reference is gone; the only photograph is the hospital's
own `landing-hospital-bg.webp`. The palette, typography, `styles.css` and every
shared component class are untouched, so the other six modules render exactly
as before.

## Evidence (checked in the repository)

- `client/src/pages/LandingPage.jsx:1-370`: the whole page. 370 lines, 7
  `<section>` children of `<main>` plus a `<footer>`.
- `client/src/pages/LandingPage.jsx:36-38`: the `CDN` constant and the `shot()`
  helper that build every `images.unsplash.com` URL. Deleting these two plus
  their five call sites (lines 45, 52, 59, 218, 299) satisfies AC4.
- `client/src/pages/LandingPage.jsx:40-96`: the four content arrays --
  `features` (3), `services` (6), `steps` (3), `preparation` (4).
- `client/src/pages/LandingPage.jsx:8-29`: the "Layout contract" comment. It
  states `structure image-led. Photographs carry the page`, which D4 and D5
  make false. It must be rewritten, not left behind.
- `client/src/pages/LandingPage.jsx:98-104`: the `section`, `shell`, `eyebrow`,
  `heading`, `lede`, `plate` class constants. All are local to this file and are
  reused by the new sections.
- `client/src/pages/LandingPage.jsx:122-123`: `useAuth()` and
  `getRoleDashboardPath`, which swap the primary door to `Open dashboard` for a
  signed-in user. This conditional stays.
- `client/src/pages/LandingPage.jsx:153`: the hero's secondary control is
  `<a href="#process">See how it works</a>`. D5 and D9 replace it with
  `Sign in`, so this is the only in-page anchor link and it disappears.
- `client/src/pages/LandingPage.jsx:325-343`: the closing CTA section that D7
  removes.
- `client/src/components/navigation/PublicNavbar.jsx:10-15`:
  `PUBLIC_NAV_SECTIONS`, the four hardcoded anchors. The only other reference to
  any of those four hrefs in `client/src`, `server/src`, `docs` or `tests` is
  `LandingPage.jsx:153`, so the ids are free to rename.
- `client/src/components/navigation/PublicNavbar.jsx:54`: the array is a default
  parameter, and `client/src/pages/legal/LegalPages.jsx:12` passes
  `sections={[]}`. Changing the default therefore cannot change the legal pages.
- `client/src/components/navigation/PublicNavbar.jsx:7-9`: the comment explains
  the array is module-private to keep the fast-refresh boundary. Do not export
  it.
- `client/src/components/navigation/PublicNavbar.jsx:185`: the navbar's
  `Sign In` link -- capital `I`.
- `tests/e2e/auth-smoke.spec.js:160`:
  `getByRole("link", { name: "Sign In", exact: true })`. `exact: true` is
  case-sensitive, so today's closing-CTA `Sign in` at `LandingPage.jsx:339`
  does not collide with it. **The new hero door must be labelled `Sign in`, not
  `Sign In`**, or this selector matches two links and the test fails on strict
  mode.
- `playwright.config.js:3-13`: no `viewport` is set, so Chromium's default
  1280x720 applies -- the exact viewport AC2 names.
- `client/src/styles.css:372-383`: `.landing-cta` is
  `rounded-full px-6 py-3 font-semibold text-white` over `--color-accent-cta`;
  `.landing-secondary` is `rounded-full border border-hairline bg-white px-6
  py-3 font-semibold text-ink`. The two share geometry and weight, which is
  what makes AC3 reachable without touching `styles.css`.
- `client/src/styles.css:368`: records white on `--color-accent-cta` at 4.6:1.
  `.landing-secondary` is `#1d1d1f` on white. Both clear the 4.5:1 the spec's
  accessibility row asks for.
- `client/src/styles.css:357-364`: the `.landing-page` token block defines
  `--color-canvas` `#ffffff` and `--color-canvas-muted` `#f5f5f7`. Section
  backgrounds use only `bg-white` (default) and `bg-canvas-muted`, which is AC9.
- `client/src/styles.css:584-589`: `.public-header-offset` and
  `.public-anchor-offset`. Both stay; each new id-bearing section keeps
  `public-anchor-offset`.
- `client/src/styles.css:185,213`: `--eopd-header-h` is `4.25rem`, and
  `4.875rem` from 1024px up. With `.public-header-offset`'s `+4.25rem` at `lg`
  (`styles.css:619-621`) the hero's content starts about 146px down at 1280px
  wide. *Computed from these token values, not measured.*
- `client/src/styles.css:385-392`: `.landing-hero` is defined but used nowhere
  in `client/src`. Pre-existing dead CSS; this plan does not touch it.
- `client/src/components/common/HospitalLogo.jsx:20`: `HospitalLogo` takes only
  `className`. It moves from the deleted About section into Before you visit.
- `docs/proposed-project.md:111`: the authoritative list of patient
  capabilities -- "manages profile, browses available doctors, submits
  appointment and medical document requests, monitors queue status, and pays
  existing charges". The merged section's copy comes from here, not from
  invention.
- `client/src/App.jsx:61-66`: `/`, `/terms`, `/privacy`, `/payment-return` are
  the only public routes, which is why the page has exactly two doors.
- `eslint.config.js`: only `react-hooks` and `react-refresh`. There is no
  accessibility lint, so the anchor and contrast checks below are manual.
- `git status --porcelain` on 2026-10-04 reports `AM` for
  `client/src/pages/LandingPage.jsx`,
  `client/src/components/navigation/PublicNavbar.jsx` and
  `client/src/styles.css`: staged as added, with further unstaged edits. Those
  unstaged edits are the uncommitted output of
  `20260927-landing-minimal-orange` and `20260927-app-wide-apple-repaint`. **The
  working-tree copy is the baseline.** Do not reconcile against the index.

## Phases

> If both phases run in one session, apply Phase 2's structure directly instead
> of patching the three sections Phase 2 deletes. The boundary exists only as a
> review and commit split.

### Phase 1: Action-first hero, no placeholder photography

Files: `client/src/pages/LandingPage.jsx`.

- Rewrite the hero section (`LandingPage.jsx:131-174`) as a single column:
  - Keep `public-header-offset` and the `section` / `shell` constants.
  - Keep the `h1` text and its `text-accent-600` span on "Online OPD" (D3).
    Cap the measure with `max-w-4xl`.
  - Keep the one-line lede, capped `max-w-2xl`.
  - Replace the two-control row with the two doors:
    - signed out: `<Link to="/signup" className="landing-cta text-center">Book
      appointment</Link>` then `<Link to="/login" className="landing-secondary
      text-center">Sign in</Link>`, in the existing
      `flex flex-col gap-3 sm:flex-row` wrapper.
    - signed in (`dashboardPath` is truthy): the single `Open dashboard` door,
      as today. AC2 and AC3 describe the signed-out page.
  - `Sign in` is sentence case. See the `auth-smoke.spec.js:160` evidence.
  - Delete the `<a href="#process">See how it works</a>` control.
- Move the hospital photograph below the doors, still inside the hero section,
  as a full-width `plate` band: keep the existing `<img>` attributes
  (`fetchPriority="high"`, `width`, `height`, `decoding`, the alt text), and cap
  the band height so the doors stay above the fold. The band is the last child
  of the hero section, so the hero stays one section and AC1's count is
  unaffected.
- Delete `const CDN` and `shot()` (`LandingPage.jsx:36-38`).
- Delete the `image` and `alt` keys from every `features` entry, and delete the
  five `<img>` plates that used `shot()` (lines 186-194, 212-220, 293-301).
  Where removing the image leaves a two-column grid with one child, drop the
  grid wrapper.
- Delete the closing CTA section (`LandingPage.jsx:325-343`) entirely (D7).
- Rewrite the "Layout contract" comment (`LandingPage.jsx:8-29`): `structure`
  becomes action-led, four sections, one photograph; the sentence claiming
  photographs carry the page goes.

**Phase 1 exit state:** six content sections (Hero, Features, Services,
Process, About, Before you book) plus the footer. `#features`, `#services`,
`#process` and `#about` all still resolve, so AC7 is not broken in transit.
AC1, AC5 and AC6 are not yet met.

### Phase 2: Four sections, three anchors

Files: `client/src/pages/LandingPage.jsx`,
`client/src/components/navigation/PublicNavbar.jsx`,
`tests/e2e/landing-layout.spec.js` (new).

- Replace the `features` and `services` arrays with one `capabilities` array of
  six `{ title, description }` entries. Every one of the nine source items is
  absorbed exactly once (AC5):

  | New entry | Absorbs |
  | --- | --- |
  | Register and book | `services` "Patient registration", `features` "Online booking", `services` "Book appointment" |
  | Follow your queue | `features` "Queue tracking", `services` "Queue status tracking" |
  | Browse available doctors | `services` "Doctor availability" |
  | Priority lane | `features` "Prioritization" |
  | Pay existing charges | `services` "Payment status" |
  | Request medical documents | `services` "Medical requests" |

  Reuse the existing descriptions verbatim for "Follow your queue"
  (`LandingPage.jsx:50-51`) and "Priority lane" (`LandingPage.jsx:57-58`), and
  adapt `LandingPage.jsx:43-44` for "Register and book". The other three need
  one new factual sentence each; take the capability wording from
  `docs/proposed-project.md:111` and claim nothing the product does not do.
- Replace the `features`, `services` and `about` sections with one section:
  `id="what-you-can-do"`, `public-anchor-offset`, `bg-canvas-muted`, eyebrow
  "What you can do here", and the six entries in a
  `grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3`. Text and type only --
  no image plates, no boxed cards.
- Keep the `steps` section, content unchanged, as `id="how-it-works"` on a white
  background, with its eyebrow and heading reworded to "How it works".
- Rename the final `preparation` section to `id="before-you-visit"`,
  `public-anchor-offset`, `bg-canvas-muted`, eyebrow "Before you visit", and
  fold the deleted About section's two surviving pieces into it (AC6): the
  address line `Balayan-Batangas Rd, Balayan, Batangas` and
  `<HospitalLogo className="mt-8 max-w-xs" />`.
- Confirm the final background order is white, `#f5f5f7`, white, `#f5f5f7`, then
  the white footer, and that nothing else paints a field colour (AC9).
- `PublicNavbar.jsx:10-15`: `PUBLIC_NAV_SECTIONS` becomes three entries --
  `{ label: "What you can do", href: "#what-you-can-do" }`,
  `{ label: "How it works", href: "#how-it-works" }`,
  `{ label: "Before you visit", href: "#before-you-visit" }`. Keep the array
  module-private (see the comment at lines 7-9). Nothing else in the file
  changes.
- Add `tests/e2e/landing-layout.spec.js`. It loads `/` only and needs no Clerk
  key, so it runs wherever `auth-smoke.spec.js` runs.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Hero rewritten action-first, single column, both doors in one row | AC2, AC3 | `landing-layout.spec.js` "both doors are above the fold at 1280x720" (`toBeInViewport`); screenshot at 1280x720 |
| T1.2 | T1.1 | Photograph becomes a capped band below the doors inside the hero section | AC2 | same as T1.1 |
| T1.3 | none | `CDN`, `shot()`, the five `<img>` plates and the `image`/`alt` keys deleted | AC4 | `grep -rn "images.unsplash.com" client/src` returns nothing; `landing-layout.spec.js` asserts no request to that host |
| T1.4 | none | Closing CTA section deleted | AC1 | section-count assertion in T2.1 |
| T1.5 | T1.1-T1.4 | "Layout contract" comment rewritten to match the built page | - | reviewer reads the comment against the JSX |
| T2.1 | T1.* | `features`+`services`+`about` collapse into `#what-you-can-do`; `steps` becomes `#how-it-works`; `preparation` becomes `#before-you-visit` | AC1, AC5 | `landing-layout.spec.js` asserts `main.landing-page > section` count is 4; reviewer checks the absorption table item by item |
| T2.2 | T2.1 | Address line and `HospitalLogo` folded into Before you visit; four `preparation` items kept | AC6 | `landing-layout.spec.js` asserts the address text and all four preparation strings are visible |
| T2.3 | T2.1 | `PUBLIC_NAV_SECTIONS` becomes the three new anchors | AC7 | `landing-layout.spec.js` asserts every header anchor href resolves to an element on the page |
| T2.4 | T2.1 | Section backgrounds are white / `#f5f5f7` only | AC9 | manual: reviewer reads the four section class lists; computed-style spot-check |
| T2.5 | T1.*, T2.* | `styles.css` and every shared component file are byte-identical at this phase | AC8 partial evidence; final owner is plan 7 | phase-local diff audit; later plans 6-7 have the approved D10 exception |

## Tests

- Both doors above the fold at 1280x720 -> `tests/e2e/landing-layout.spec.js`,
  `await expect(locator).toBeInViewport()` on each door (Playwright 1.61.1,
  confirmed in the root `package.json` and resolvable from the root).
- Exactly four content sections -> same spec,
  `expect(page.locator("main.landing-page > section")).toHaveCount(4)`.
- No Unsplash request -> same spec, a `page.on("request")` collector asserted
  empty after the page settles.
- Every header anchor resolves -> same spec: read each
  `nav[aria-label="Site sections"] a` href, then `page.evaluate` that
  `document.querySelector(href)` is not null.
- Address and preparation items present -> same spec, `toBeVisible` per string.
- No horizontal overflow at 390px on `/` -> same spec, reusing the
  `expectNoHorizontalOverflow` body from `tests/e2e/auth-smoke.spec.js:16-22`.
  This is new coverage: `/` has no overflow test today.
- `tests/e2e/auth-smoke.spec.js` is **not** edited. Its `Sign In` selector keeps
  working because the new hero door is `Sign in`.
- No unit or server test applies: nothing outside `client/src/pages` and
  `client/src/components/navigation` changes.

## Out of scope

Original revision-1 exclusions for this phase. Revision-2 D10 permits the
named logo and public-header work in plans 6 and 7:

- Adding marketing content (stats, testimonials, FAQ).
- A third "Check my queue" action.
- Changing the palette, typography or component classes.
- Commissioning or sourcing new photography.
- The legal pages' own content.
- Server, schema or behaviour changes.

Deferred by this plan:

- `.landing-hero` in `client/src/styles.css:385-392` is dead CSS, and
  `variant="overlay"` in `PublicNavbar.jsx` has no caller. Both are
  pre-existing and stay. Report them; do not remove them here -- AC8 requires
  `styles.css` untouched.
- `project.md` says `npm run test` is seventeen suites; the root
  `package.json` chains twenty-four. Report only.
- The spec's rollback row says `git revert`. Nothing is committed yet, so that
  is wrong today. See Risks.

## Acceptance

- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7 and AC9.
  Final AC8 belongs to plan 7; this plan's check is phase-local evidence only.
- AC3 is met when both doors are `<Link>` elements in the same flex row with
  the same padding, font size and font weight, and neither is a bare text link.
  `.landing-cta` and `.landing-secondary` already share
  `rounded-full px-6 py-3 font-semibold` (`styles.css:372-383`), so the controls
  are the same size and weight and the fill difference encodes role, not
  priority. This reading is **approved** (P2), so a reviewer must not fail AC3
  for the fills differing.
- Technical: `LandingPage.jsx` stays under 300 lines; no file over 500 lines;
  `client/src/styles.css` has a zero-line diff; no new dependency; no file
  outside the three named above is touched.

## Verification

- Commands, from the repository root:
  - `npm run lint`
  - `npm run build` (the >500 kB chunk-size warning is pre-existing, per
    `project.md`; it is a warning, not a failure)
  - `npx playwright test tests/e2e/landing-layout.spec.js`
  - `npx playwright test tests/e2e/auth-smoke.spec.js` -- proves the `Sign In`
    selector still resolves to one link
  - `grep -rn "images.unsplash.com" client/src` -- must print nothing
  - `git diff --stat` -- must list only the three expected paths
  - `npm run test` and `npm run db:validate` are not required: no server or
    Prisma file changes. Say so in the report rather than claiming they passed.
- Manual, at 1280x720 and at 390x844:
  - Signed out, `Book appointment` and `Sign in` are both fully visible with no
    scrolling at 1280x720. Capture the screenshot.
  - Click each of the three header anchors and confirm each lands on its
    section with the heading clear of the fixed header.
  - Signed in as a patient, the hero shows `Open dashboard` and the navbar
    shows `Dashboard`.
  - `/terms` and `/privacy` render with no section pills and no hamburger.
  - Reload while scrolled partway down and confirm the header is solid.

## Expert skills to apply

- None applies. The original inventory had the ten `sdd-*` workflow skills;
  the current scan also finds the untagged `document-module` skill, which is
  for role/module documentation rather than this landing layout.
- The implementer should still run the manual contrast and anchor checks in
  Verification by hand, since there is no accessibility lint
  (`eslint.config.js` loads only `react-hooks` and `react-refresh`).

## Risks and stop points

- **The `Sign In` / `Sign in` collision.** Labelling the hero door `Sign In`
  makes `tests/e2e/auth-smoke.spec.js:160` match two links and fail on strict
  mode. Mitigation: the door is `Sign in`. If a future change needs capital
  `I`, that test has to be made specific first.
- **AC2 is a measurement, not a layout opinion.** The computed start of the
  hero content at 1280px is about 146px (`styles.css:185,213,619-621`), which
  leaves room, but the headline's wrap count decides it. If both doors are not
  in the viewport at 1280x720, shorten the lede or step the `h1` down one size
  before touching `styles.css` -- `styles.css` must stay at a zero-line diff
  (AC8). If neither works, stop and ask.
- **AC8 is the easiest thing to break.** Any edit to `client/src/styles.css` or
  to a shared component fails it. If the layout seems to need a new utility
  class, stop and ask instead of adding one.
- **Rollback.** The spec's `git revert` is not available: all three files are
  uncommitted (`AM`). `git stash` is also unsafe here, because the staged copy
  is the older pre-redesign version. Copy the two working-tree files to the
  scratchpad before editing and restore from there if the work is abandoned.
- **Three new copy lines.** "Browse available doctors", "Pay existing charges"
  and "Request medical documents" have no existing sentence to reuse; the
  `services` array held bare labels. Writing them is **approved** (P3). Ground
  each one in `docs/proposed-project.md:111` and keep it to one factual
  sentence. If a sentence would need a fact that document does not state, stop
  and ask -- that is the remaining stop point here, not the copy itself.
- **Two unreviewed features sit underneath this one.**
  `20260927-landing-minimal-orange` and `20260927-app-wide-apple-repaint` are
  both `implemented (unreviewed)` and uncommitted. This plan builds on their
  working-tree output. A failure in that baseline is not this plan's to fix --
  report it.
