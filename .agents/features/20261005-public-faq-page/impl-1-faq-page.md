---
artifact: implementation
schema: 1
feature: 20261005-public-faq-page
revision: 2
status: ready-for-review
risk: standard
---

# Implementation 1: Public FAQ page at /faq

- Plan: `plan-1-faq-page.md` (revision 2 approved)
- Part: all (four phases)
- Date: 2026-10-05
- Spec revision: 1 at original implementation; 2 revalidated 2026-10-05

## Summary

`/faq` is live as a public page: thirteen questions about how e-OPD works,
grouped under Booking, Your visit, and Payments and documents, each an
expandable native `<details>` row. It reuses the same shell as `/terms` and
`/privacy`, without their effective-date line. It is reachable from the landing
footer, the shared links component and the public header on `/`, `/terms`,
`/privacy` and `/faq`; `/payment-return` is exempt.
The landing page's four sections and the legal documents' content are unchanged.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/FaqPage.jsx` | **New, 144 lines.** Thirteen questions in three groups, each entry carrying the `docs/proposed-project.md` line it restates as a code comment. |
| `tests/e2e/faq.spec.js` | **New, 169 lines.** Nine tests covering AC1-AC10. |
| `client/src/pages/legal/LegalPages.jsx` | +15 -2. `LegalShell` exported and given a `meta` prop defaulting to the existing effective-date string. |
| `client/src/components/navigation/PublicNavbar.jsx` | +27 -0. An FAQ `<Link>` in the right-hand control group (`hidden sm:inline-flex`) and another in the mobile panel. |
| `client/src/components/common/LegalLinks.jsx` | +5 -1. FAQ link added; `aria-label` "Legal" -> "Public pages". |
| `client/src/pages/LandingPage.jsx` | +5 -1. Footer FAQ link; same relabel. Nothing above the footer touched. |
| `client/src/App.jsx` | +2 -0. Import and route. |

`client/src/styles.css` was **not** changed: md5
`0ccb5de673d2be693a9145747064c208` before and after.

Total: **313 new lines plus 54 changed**, against an estimate of about 290.

## Deviations from the plan

- **One self-inflicted correction.** My first draft of `FaqPage.jsx` put a
  `className="faq-row"` on each `<details>` -- a class that does not exist, and
  which I could not add because the plan forbids touching `styles.css`. It would
  have silently done nothing. Replaced with `mt-4` before any check ran.
- Nothing else. The thirteen questions, the three groups, the `<details>`
  presentation and the D7 header-link placement were built as planned.

## The effective-date problem, and how it was solved

`LegalShell` hardcoded `Effective date: September 17, 2026 · Version 1.0`. An
FAQ has no effective date or version, so reusing the shell unchanged would have
published a false line.

`meta` now defaults to that exact string, so `TermsPage` and `PrivacyPage` pass
nothing and render as before; `FaqPage` passes `meta={null}` and the line is
omitted. A test asserts both halves: `/faq` shows no effective-date line and
`/terms` still shows exactly one.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output |
| `npm run build` | **pass**, built in 2.44s, pre-existing chunk-size warning |
| `npx playwright test tests/e2e/faq.spec.js` | **pass 9/9** in 23.2s |
| `npx playwright test landing-layout.spec.js auth-smoke.spec.js` | **pass 24/24** in 1.3m, both suites **unedited** |
| `md5sum client/src/styles.css` | **pass**, unchanged |

Not run, and not required: `npm run test` and `npm run db:validate`. No server,
Prisma or server-test file was touched. **They were not run, so nothing here
claims they pass.**

Pre-existing failures confirmed: only the build's chunk-size warning, which
`project.md` documents.

## What the tests actually prove

- AC1 `/faq` renders signed out. AC2 exactly three group headings, in order.
- AC3/AC4 the first row's answer is hidden while collapsed, is revealed by
  focusing the `<summary>` and pressing Enter, and hides again on a second
  Enter -- keyboard only, no mouse.
- AC5 the rendered text matches none of eight forbidden patterns (opening hours,
  consultation fee, a peso amount, "PHP <digits>", "Department of", hotline,
  contact number, a phone-number shape).
- AC6 the landing footer and the legal pages' links both point at `/faq`.
- AC7 the header exposes FAQ on `/`, `/terms` **and** `/faq` -- the two
  `sections={[]}` pages an entry in `PUBLIC_NAV_SECTIONS` could never have
  reached.
- AC8 a marker set on `window` survives clicking the header FAQ link, which it
  would not across a document reload.
- AC9 one `.legal-document` card, no effective-date line on `/faq`, one on
  `/terms`.
- AC10 no horizontal overflow at 320px.
- AC11 is carried by the two untouched suites passing 24/24.

## Manual checks

- **`/faq` at 1280x860 (screenshot captured):** "Help" eyebrow, title, summary,
  the white `.legal-document` card, three groups separated by the shell's own
  `section + section` rule, orange disclosure markers.
- **Expanded a row by clicking:** the marker rotates and the answer renders --
  confirmed on "Will I get a text message?", which returns the grounded answer
  about exactly two SMS events and the Philippine mobile number requirement.
- Header FAQ link visible on `/faq` itself.

Not done:

- **Mobile visual check.** The 320px overflow assertion passes, but I did not
  look at `/faq` or the hamburger panel's FAQ entry at phone width. The panel
  entry is covered by no test either -- it only exists when `showSections` is
  true, which is the landing page, and the header test runs at 1280 where the
  bar link is visible instead. **The mobile panel FAQ link is unverified.**
- Screen reader. `<details>` is the right primitive for this and the collapsed
  answer is genuinely absent from the tree, but no assistive technology was run.

## Notes for the reviewer

- **AC5 is the criterion to check by hand.** The regex catches obvious shapes; a
  plausible invented sentence would pass every automated check in this suite.
  Each entry in `FaqPage.jsx` carries a comment naming the
  `docs/proposed-project.md` line it restates. **Read the thirteen answers
  against those citations.** The one that is not from that document is the
  emergencies answer, grounded instead in `.agents/rules/project.md`
  ("explicitly not an EMR... no emergency-care module") and in the existing
  Terms, which say the same.
- **The FAQ link is deliberately not in `PUBLIC_NAV_SECTIONS`.** That array
  renders raw `<a href>`, which would reload the document, and it is gated by
  `showSections`, false on `/terms`, `/privacy` and `/faq`. AC7 and AC8 both
  exist to catch a future edit that moves it there.
- **Three existing landing assertions were at risk and all still pass**: the
  sections nav still holds exactly three anchors, and both `.first()` locators
  on `header.public-navbar a` still resolve to the home link, which remains
  first in DOM order.
- **`LegalLinks` is now reachable from the sign-in screen** through
  `AuthLegalNotice`, so `/login` gained an FAQ link as a side effect. That
  follows from the spec's D6 and is desirable, but it was not called out
  explicitly in the plan.
- `.legal-document`'s pre-existing drift (`#475569`, `#e2e8f0`,
  `font-weight: 800`) is inherited as D9 requires, not fixed.
- **This is the eighth unreviewed plan in this tree and nothing is committed.**
  One `git diff` now spans two features: seven landing plans and this one.
  Pre-edit copies of this plan's five modified files are in the session
  scratchpad at `faq-baseline/`.
- Expert skills applied: **none**. `.agents/skills/` holds only the ten `sdd-*`
  workflow skills and `project.md`'s override table is empty.

## Outcome metrics

- Lead time: spec approved and implemented 2026-10-05.
- Spec changes after implementation began: 0. One gap the spec missed (the
  shell's effective-date line) was solved inside D8 rather than by amending it.
- Review rounds: 0.
- Automated acceptance coverage: AC1-AC10 asserted in `tests/e2e/faq.spec.js`;
  AC11 by the two untouched suites. **AC5's assertion is partial by nature** and
  needs the human read described above.
- Escaped defects: one caught in-session (the non-existent `faq-row` class);
  zero known outstanding.

## Clean-branch recovery (2026-10-05)

The original report above records the first implementation against spec r1.
This recovery places the FAQ on a branch based on the e-OPD app's `f56ab2a`
main commit instead of copying the unrelated SDD starter-kit history. The
current spec is r2: the user exempted `/payment-return` from the public-header
link requirement while retaining the link on `/`, `/terms`, `/privacy`, and
`/faq`.

- The mobile header now opens an FAQ menu on pages without section anchors, so
  the link is reachable at 320px on the legal and FAQ pages as well as the
  landing page. The AC7 browser test covers all four pages at desktop and
  mobile widths.
- FAQ answers now distinguish online booking from counter walk-ins, reserved
  requests from immediately queued same-day bookings, and attempted SMS from
  guaranteed delivery. The priority answer states the every-third-place rule
  for the by-schedule queue. Online payment is conditional on gateway setup.
- A final content audit corrected the medical-document sequence: the doctor
  prepares the approved document before the bill is posted, and verified
  payment gates release. Source citations and SMS wording were aligned with
  the current project document; its workflow sentence was clarified too.
- The forbidden-hospital-facts test reads closed answers with `textContent()`.
  `docs/proposed-project.md` now grounds the public FAQ and emergency answer.
- Each question has an explicit keyboard focus outline. The browser test
  checks the computed outline and that the answer enters and leaves the
  accessibility snapshot when the row opens and closes.
- The recovered implementation does not change `server/`, Prisma schema, or
  migrations. No database migration is needed.

Checks run in this worktree: `npm run lint` passed; `npm run build` passed with
the existing chunk-size warning; `npm run db:validate` passed; the isolated FAQ
browser suite passed 9/9. The separate auth smoke suite passed 8/8 after the
worktree's temporary local client configuration was supplied and then removed.
An earlier combined browser run passed 31/33; its two auth failures were caused
by that missing local configuration, not by a code change. `npm run test` was
not run because no server or database code was transferred.

The user approved plan revision 2. The landing feature shares
`LandingPage.jsx` and `PublicNavbar.jsx` with this FAQ implementation. Its
seven plans passed independent review and were committed first as `2b01f9b`.
The FAQ implementation is now ready for independent review against that
landing baseline.
