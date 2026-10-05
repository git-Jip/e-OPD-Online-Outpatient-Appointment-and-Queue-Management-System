---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 3
status: plan-approved
risk: standard
---

# Plan 7: Logo sizing across the public header and the app chrome

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D3, D10
- Spec revision: 2 (revalidated 2026-10-05; original implementation used revision 1)
- Depends on: plan 6 (which added `HospitalLogo`'s `plated={false}` variant)
- Status: plan-approved
- Approved by: user, 2026-10-05
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 90 lines of diff.
- Plan revision 2: rewritten mid-planning after U10 arrived. Revision 1 grew the
  auth header to 96px to fit an 80px logo; U10 makes the logo smaller
  everywhere, which removes that growth and the risk that came with it.
- Plan revision 3: revalidated against spec revision 2 on 2026-10-05. The
  original plan approval and implementation report target plan revision 2;
  this alignment records no new implementation work. The user later approved
  revalidated plans 1-7 against spec revision 2.

## Revision 2 scope and acceptance ownership

Spec revision 2 explicitly names the public header, sign-in header, dashboard
sidebar and PWA offline screen in D10/AC8. It also approves the smaller public
header and removal of its duplicate `e-OPD` label. This plan owns final AC8:
audit those four logo surfaces and the public-header treatment, then confirm
the six modules' page content, palette, typography, status styling and
workflows are unchanged. Plan 1 owns AC1-AC7 and AC9; this plan reruns them
as regression checks. The PWA update toast remains outside D10's named
replacements and keeps its compact mark.

The original revision-1 scope warning reflected a real gap at implementation
time. The user's 2026-10-05 spec approval closed that gap; the implementation
reports remain historical evidence from before revision 2.

Current source inspection for this revalidation: `PublicNavbar.jsx:154-155`
uses the logo-only home link and 48/56px artwork; `AuthLayout.jsx:68-76`
uses the full logo and keeps its label; `DashboardLayout.jsx:973-976` uses
the full logo and keeps its label; `PwaExperience.jsx:44,145` uses the full
logo offline and retains the compact mark in the update toast. These are
source observations, not substitutes for the unperformed sidebar and offline
visual checks.

**File ownership checked:** `20261002-patient-directory-archive` is active and
cites `DashboardLayout.jsx:437` (a modal z-index) in its plan-4, impl-4 and two
reviews. Those are historical artifacts and the citation is a constraint, not an
edit; its live plans 5-9 do not mention the file. This plan edits the sidebar
brand block near line 971, a different region. **If that feature's implementer
reports a conflict, this plan yields.**

## Choices the user settled

| # | Decision |
| --- | --- |
| U9 | Use the real logo on the remaining chrome too. |
| U10 | **The public header is too big: shrink the logo, and remove the "e-OPD" text beside it.** Given after plan 6 was built and after revision 1 of this plan was written. |

**U10 partly reverses U8.** U8 grew the header to make an 80px logo legible;
U10 accepts a smaller, less legible wordmark in exchange for header proportion.
That is the user's trade to make, and it is recorded so a later session does not
"restore" the larger logo on legibility grounds.

## What U10 changes about the risk picture

Revision 1 of this plan grew the auth bar from 72px to 96px to fit an 80px logo,
at a measured cost: the auth form column is **647px holding 723px**, already
overflowing by 76px and scrolling internally, and the growth would have taken it
to 100px.

With a 48px logo the auth bar does not need to grow at all. **Phase 2 no longer
touches `styles.css` or the auth viewport maths.** The only remaining
`styles.css` change is reducing the public header back down.

## Evidence (checked in the repository)

- `client/src/components/navigation/PublicNavbar.jsx:~140`: the brand block
  after plan 6 -- `HospitalLogo plated={false} className="h-16 lg:h-20"` plus an
  "e-OPD" span that is `hidden sm:block`. U10 removes the span and shrinks the
  logo.
- `client/src/styles.css:185,213`: `--eopd-header-h`, currently `5.5rem` (88px)
  and `7rem` (112px) at `lg` from plan 6.
- `client/src/styles.css:502`: `.public-navbar-bar { min-height: var(--eopd-header-h) }`.
  The bar's padding is `py-3 lg:py-4` (24px / 32px), so the variable must equal
  logo height plus that padding.
- `client/src/layouts/AuthLayout.jsx:67`: the bar is a hard-coded
  `flex h-[4.5rem] items-center` -- 72px. A 48px logo fits inside it unchanged.
- `client/src/styles.css:193,641`: `--eopd-auth-header-h: 4.5625rem` mirrors
  that 72px, and feeds `.auth-shell-viewport`'s locked desktop height.
  **Unchanged by this revision.**
- `client/src/layouts/DashboardLayout.jsx:968`: sidebar `lg:w-80` (320px) with
  `px-5` -> **280px of content width**, no height constraint.
- `client/src/layouts/DashboardLayout.jsx:971-981`: `BrandMark h-11` plus
  "e-OPD" plus the duplicated hospital-name subtitle.
- `client/src/components/common/PwaExperience.jsx:40-41`: the offline card is
  `max-w-lg` with `p-7 sm:p-10` **and `text-center`**, so an inline-level child
  centres itself -- the bare `HospitalLogo` is `inline-flex` and needs no
  `mx-auto`.
- `client/src/components/common/PwaExperience.jsx:134,141-142`: the update toast
  is `sm:w-[24rem]` (384px), `p-4`, with `BrandMark h-10` in a
  `flex items-start gap-3` row **beside** two lines of text.
- `tests/e2e/landing-layout.spec.js`: plan 6's header test asserts the visible
  lockup is `>= 56px` and wider than it is tall. **The 56px floor must come
  down** -- U10 puts the mobile logo at 48px.

## Why the update toast keeps the cross

The one slot where the lockup cannot work. The mark sits in a horizontal row
beside text in a 384px chip. At `h-10` the lockup is 84px wide with a **6px**
wordmark; at `h-12`, 7.2px. Stacking it above the text turns a notification into
a branded panel.

A notification uses an app icon, not a wordmark -- that is what every operating
system does, and `BrandMark` is exactly that icon. **Keeping the cross here is
the correct answer, not a shortcut.** Report it; if the user wants it changed
anyway it is a one-line swap and a worse toast.

## Sizing

| Surface | Logo | Lockup width | Container |
| --- | --- | --- | --- |
| Public header | `h-12 lg:h-14` (48/56px) | 100/117px | `--eopd-header-h` -> `4.5rem` / `5.5rem` (72/88px) |
| Auth header | `h-12` (48px) | 100px | **unchanged** `h-[4.5rem]` (72px) |
| Dashboard sidebar | `h-14` (56px) | 117px of 280px | none |
| PWA offline | `h-16` (64px) | 134px of ~432px | none |
| PWA toast | unchanged `BrandMark h-10` | - | none |

Public header width budget with "e-OPD" gone, at the supported 320px minimum:
100 (logo) + 70 (Sign In) + 40 (menu) + 16 (gaps) = **226 of 280**. Comfortable,
where plan 6's version was at 260.

Wordmark legibility, stated plainly so nobody is surprised: 7.2px per line at
48px, 8.4px at 56px, 9.6px at 64px. All below plan 6's 12px. **This is the cost
U10 accepts.**

## Phases

### Phase 1: Public header -- smaller logo, no "e-OPD"

Files: `client/src/components/navigation/PublicNavbar.jsx`,
`client/src/styles.css`.

- Logo `h-16 lg:h-20` -> `h-12 lg:h-14`.
- Delete the "e-OPD" span. The `Link` then has **no text content**, so it needs
  `aria-label="e-OPD home"` -- the same pattern `AuthLayout.jsx:68` already uses.
  Without it the link is announced by its image alt alone or not at all.
- `--eopd-header-h`: `5.5rem` -> `4.5rem` (72px = 48 + py-3) and the `lg`
  override `7rem` -> `5.5rem` (88px = 56 + py-4).
- Leave `.public-header-offset`'s `1.5rem` additive as plan 6 set it.

### Phase 2: Auth shell

Files: `client/src/layouts/AuthLayout.jsx`.

- `BrandMark h-11` -> `<HospitalLogo plated={false} className="h-12" />`.
- Delete the duplicated hospital-name subtitle. **Keep "e-OPD" here** -- U10
  names the public header, and this bar is otherwise a single 48px logo on a
  wide empty bar. Flag it to the user as a deliberate difference.
- The bar stays `h-[4.5rem]`. **No `styles.css` change, no auth viewport change.**

### Phase 3: Dashboard sidebar and PWA offline screen

Files: `client/src/layouts/DashboardLayout.jsx`,
`client/src/components/common/PwaExperience.jsx`.

- Sidebar: `BrandMark h-11` -> `<HospitalLogo plated={false} className="h-14" />`;
  delete the duplicated subtitle; keep "e-OPD". Drop the now-unused `BrandMark`
  import -- lint errors on an unused binding.
- Offline screen: `BrandMark mx-auto h-16 w-16` ->
  `<HospitalLogo plated={false} className="h-16" />`. No `mx-auto`: the card is
  `text-center` and the bare variant is inline-level. **Verify it centres rather
  than assuming.**
- `PwaExperience` keeps its `BrandMark` import for the toast.

### Phase 4: Move the tests

Files: `tests/e2e/landing-layout.spec.js`.

- Lower the header-logo floor from `>= 56` to `>= 44`, keeping the
  width-greater-than-height assertion so a square mark still fails it.
- Add: the public header `Link` to `/` exposes an accessible name even with no
  text child.
- Add: `/login` renders `logo-full` in its header.
- The dashboard sidebar and the PWA screens are behind auth and behind a
  service-worker state. **Manual evidence only -- say so, do not pretend.**

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Public logo `h-12 lg:h-14`; "e-OPD" removed; `aria-label` added | AC8; AC2 regression | public-header logo and accessible-name tests; doors-above-fold test |
| T1.2 | T1.1 | `--eopd-header-h` 5.5/7rem -> 4.5/5.5rem | AC8; AC2 regression | measured bar height equals the variable |
| T2.1 | none | Auth header uses the real logo at 48px; subtitle dropped; bar unchanged | AC8 | `/login` logo assertion; measure the form column is no worse |
| T3.1 | none | Sidebar uses the real logo; subtitle dropped; import cleaned | AC8 | code inspection plus manual at `lg`, signed in |
| T3.2 | none | PWA offline screen uses the real logo, centred | AC8 | code inspection plus manual offline-screen check |
| T4.1 | T1.*, T2.1 | Test floor lowered; accessible-name and `/login` assertions | AC8 | the tests themselves |
| T5.1 | all | Landing and legal unaffected; plans 1-6 tests pass | AC1-AC7 and AC9 regression | full run |
| T5.2 | T1.*, T2.1, T3.* | Audit final changed files against the four D10 logo surfaces and public-header treatment; check module content, palette, typography, status styling and workflows | AC8 | final feature diff review; `/login` and public-header tests; manual signed-in sidebar and offline screen |

Claims **AC8 only**. Plan 1 owns AC1-AC7 and AC9. The sidebar and offline
runtime checks remain unverified in `impl-7-logo-app-chrome.md` and must not
be described as passing until independently observed.

## Out of scope

- The PWA update toast's mark. See above.
- `BrandMark.jsx` itself: still used by the toast, so it is not dead and is not
  deleted.
- Growing or shrinking the auth header. U10 is about the public header; the auth
  bar is left exactly as it is.
- Any palette, typography, status styling, module-content or workflow change
  beyond the named D10 logo sizing and public-header treatment.

## Acceptance

- Technical: the public header, `/login`, the dashboard sidebar and the PWA
  offline screen all render `logo-full.webp`; no "e-OPD" text in the public
  header and its home link still has an accessible name; the public bar's
  measured height equals `--eopd-header-h`; no horizontal overflow at 320, 390
  or 1280; the auth form column is no worse than its pre-plan measurement
  (647px holding 723px).
- Spec: AC8 is satisfied only if the final feature diff stays within D10's
  named logo surfaces and public-header treatment while the six modules'
  content, palette, typography, status styling and workflows stay unchanged.
  AC1-AC7 and AC9 are regressions. **AC2 must be re-measured** -- the header
  shrinks 24px at `lg`, moving the hero up.
- `styles.css` ends with the same three changed values as plan 6, at different
  numbers -- not four. The auth variable is untouched.

## Verification

- `npm run lint`, `npm run build`
- `npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `git diff` on `styles.css` against the plan-1 baseline -- three values, all
  public-header
- Manual: `/` and `/login` at 320, 390, 1280; dashboard sidebar signed in at
  `lg`; PWA offline screen. Confirm the public home link is reachable and
  announced with no visible text. Review the final changed-file list for
  unapproved module-content, palette, typography, status or workflow edits.

## Risks and stop points

- **The home link loses its text.** Without `aria-label` the public logo link
  has no accessible name. This is the one accessibility regression this plan can
  cause, and T4.1 asserts against it.
- **The wordmark gets smaller everywhere** -- 7.2px at 48px. If the user finds it
  illegible after seeing it, the lever is the header height again, and that is
  U8 versus U10. Do not re-litigate it in code.
- **The dashboard sidebar is cited by an active feature.** Yield on conflict.
- **The dashboard and PWA screens cannot be covered by the e2e suite.** Their
  evidence is manual and must be reported as manual.
