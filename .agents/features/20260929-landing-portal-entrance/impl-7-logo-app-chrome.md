---
artifact: implementation
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 7: Logo sizing across the public header and the app chrome

- Plan: `plan-7-logo-app-chrome.md` (plan revision 2)
- Part: all (four phases)
- Date: 2026-10-05
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

The public header shrank from 112px to 88px at `lg`, the "e-OPD" text beside the
logo is gone, and the hospital's real logo now appears on the auth shell, the
dashboard sidebar and the PWA offline screen. The PWA update toast deliberately
keeps the cross-only `BrandMark`. The auth shell's bar height and locked desktop
viewport are **unchanged**, so the form column carries no new pressure.

## Files changed

| File | Change |
| --- | --- |
| `client/src/components/navigation/PublicNavbar.jsx` | Logo `h-16 lg:h-20` -> `h-12 lg:h-14`. "e-OPD" span deleted; the link gains `aria-label="e-OPD home"` because it now has no text child. |
| `client/src/styles.css` | `--eopd-header-h` `5.5rem` -> `4.5rem` and the `lg` override `7rem` -> `5.5rem`. The auth variable is untouched. |
| `client/src/layouts/AuthLayout.jsx` | `BrandMark h-11` -> `HospitalLogo plated={false} h-12`; import swapped; duplicated hospital-name subtitle deleted; "e-OPD" kept. Bar stays `h-[4.5rem]`. |
| `client/src/layouts/DashboardLayout.jsx` | `BrandMark h-11` -> `HospitalLogo plated={false} h-14`; import swapped; duplicated subtitle deleted; "e-OPD" kept. |
| `client/src/components/common/PwaExperience.jsx` | Offline screen `BrandMark mx-auto h-16 w-16` -> `HospitalLogo plated={false} h-16`; `HospitalLogo` imported alongside `BrandMark`, which the toast still uses. |
| `tests/e2e/landing-layout.spec.js` | Header-logo floor `>=56` -> `>=44`. Two new tests: the home link has an accessible name with no visible text, and the auth header renders `logo-full`. |

`BrandMark.jsx` and `HospitalLogo`'s `INK` constant were not edited.

## Measured result

| | Plan 6 | Now |
| --- | --- | --- |
| Public header, `lg` | 112px | **88px** |
| Public logo, `lg` | 80x167 | **56x117** |
| "e-OPD" beside the logo | present from `sm` | **removed** |
| Bar height vs `--eopd-header-h` | agreed | **agrees** (88 = 88) |
| Hero top padding, `lg` | 180px | **156px** |
| Doors at 1280x760 | bottom 537 | **bottom 513**, above the fold |
| Horizontal overflow 320 / 390 / 1280 | 0 / 0 / 0 | **0 / 0 / 0** |
| Auth bar | 72px | **72px, unchanged** |
| Auth shell viewport | 647px | **647px, unchanged** |
| Auth logo | traced cross 44px | **real artwork, 48px** |

Wordmark legibility is now 7.2px at 48px and 8.4px at 56px, down from plan 6's
12px. **That is the trade U10 accepts**, and it is recorded in the `styles.css`
comment so a later session does not "restore" the larger header on legibility
grounds.

## Deviations from the plan

- **The plan itself was rewritten mid-flight** (revision 2) when U10 arrived
  while revision 1 was still being written. Revision 1 would have grown the auth
  bar to 96px to fit an 80px logo; U10 made that unnecessary, which removed the
  plan's main risk rather than realising it.
- Nothing else. U9 and U10 were built as approved.

## What was deliberately not changed

- **The PWA update toast keeps `BrandMark`.** It is a 40px mark in a horizontal
  row beside two lines of text inside a 384px chip. The lockup there would be
  84px wide with a 6px wordmark. A notification uses an app icon, not a
  wordmark; `BrandMark` is exactly that icon. **If the user disagrees it is a
  one-line swap and a worse toast.**
- **The auth header keeps its "e-OPD" text.** U10 names the public header; this
  bar would otherwise be a single 48px logo on a wide empty bar. Flagging it as
  a deliberate inconsistency rather than an oversight.
- **The auth bar height and `--eopd-auth-header-h`.** Untouched, so the locked
  desktop viewport maths is exactly as it was.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output |
| `npm run build` | **pass**, built in 1.10s, pre-existing chunk-size warning |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 24/24** in 1.0m (16 landing + 8 auth-smoke) |

Not run, and not required: `npm run test` and `npm run db:validate`. No server,
Prisma or server-test file was touched. **They were not run, so nothing here
claims they pass.**

## Manual checks

- **`/` at 1280x760 (screenshot captured):** header 88px, logo 56x117, no
  "e-OPD", bar height equals `--eopd-header-h`, doors at 513, overflow 0.
- **`/login` at 1280x720:** bar **72px unchanged**, logo is `logo-full.webp` at
  48px, shell viewport **647px unchanged**, page overflow 0.
- **The auth form column**: measured 647/647 this run against 647/723 before the
  plan. **I am not claiming I improved it** -- the form's content height is
  Clerk's and varies between loads and states. The defensible claim is narrower
  and is what matters: the bar and the shell viewport are byte-identical, so
  this plan applied no new pressure to that column.

Not done:

- **The dashboard sidebar and the PWA offline screen were not visually
  verified.** One is behind authentication and the other behind a
  service-worker offline state; neither is reachable from the e2e suite or from
  a signed-out browser session. The code change is a like-for-like component
  swap in both, and the sidebar's 117px lockup against 280px of content width
  is arithmetic, not observation. **Both remain unverified by eye** and should
  be checked by someone who can sign in.
- **The PWA offline screen's centring** relies on the card's `text-center` and
  the bare variant being inline-level. The plan said to verify rather than
  assume; I could not reach the screen, so **this is unverified**.
- Signed-in hero, still unverified across all seven plans.
- Screen reader and keyboard-only navigation.

## Notes for the reviewer

- **Seven plans are built and none is reviewed.** The working tree shows all
  seven as one diff.
- **This plan leaves the feature's scope**, which the plan states up front: the
  spec is about `/`, and this touches the auth shell, the dashboard and the PWA
  screens. It claims no AC and the full landing suite still passes.
- **File ownership:** `20261002-patient-directory-archive` cites
  `DashboardLayout.jsx:437` in historical artifacts; its live plans 5-9 do not
  mention the file, and this edit is at the sidebar brand block near line 971.
  Low collision risk, but worth a glance if that feature is mid-flight.
- **`styles.css` is still only the three public-header values** from plan 6, at
  smaller numbers. The auth variable is untouched. AC8 still needs the purpose-
  clause judgement plan 6 introduced.
- **Two unverifiable surfaces** are listed under Manual checks. I would rather
  flag them than claim them.
- Still pre-existing and untouched: duplicate local `LineIcon` at
  `PaymentWorkspacePage.jsx:79`, dead `.landing-hero` CSS, `PublicNavbar`'s
  uncalled `variant="overlay"`, `project.md`'s test-suite miscount, and the
  `sdd-doctor` `<!--` placeholder failure.
- Expert skills applied: **none**.

## Outcome metrics

- Lead time: spec approved 2026-09-29; plans 1-4 on 2026-10-04, plans 5-7 on
  2026-10-05.
- Spec changes after implementation began: 0. Three user decisions have now
  superseded earlier ones (U8 relaxed U1; U10 partly reversed U8), all recorded
  in plans.
- Review rounds: 0, on any plan.
- Automated acceptance coverage: AC1, AC2, AC3, AC4, AC6, AC7 asserted; AC5 and
  AC9 reviewer judgement; AC8 reviewer judgement since plan 6.
- Escaped defects: two caught in-session across the feature; zero known
  outstanding.

## Clean-branch recovery (2026-10-05)

The original report above records implementation against spec r1. The landing
and full-logo UI changes were restored onto a branch based on the e-OPD app's
`f56ab2a` main commit. The user approved spec r2's explicit exception for the
sign-in header, dashboard sidebar, and PWA offline logo; the payment,
appointment, archive, server, and database files from current app main remain
unchanged. There is no database migration.

In this worktree, `npm run lint` and `npm run build` passed, with the existing
build chunk-size warning. The isolated browser run passed all 16 landing-layout
tests. The signed-in dashboard and offline PWA logo remain unverified by eye.
Plan 7 was revalidated against spec r2. An independent review is still required
before shipping, and the signed-in sidebar and offline screen remain unverified
by eye.

## Revision 2 landing-only revalidation (2026-10-05)

The approved spec revision 2 explicitly permits the full logo in the public header, sign-in header, dashboard sidebar, and PWA offline screen, with the compact public header and no duplicate e-OPD label. The PWA update toast keeps its compact mark. This plan owns the final AC8 audit.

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
