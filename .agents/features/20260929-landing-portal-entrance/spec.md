---
artifact: spec
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: spec-approved
risk: standard
---

# Landing page: portal entrance, not a brochure

- Feature id: 20260929-landing-portal-entrance
- Revision: 2
- Status: spec-approved
- Risk lane: standard
- Approved by: user, 2026-09-29
- Revision 2 approved by: user, 2026-10-05
- Related decisions: supersedes the LAYOUT decisions of
  `20260927-landing-minimal-orange` (its D7, D14, D16, D18). That spec's
  palette and typography decisions (D3, D9, D10, D14's type rules, D15, D17)
  remain in force.

## Problem

The landing page spends seven full-height sections on sixteen items of content,
so a patient scrolls roughly seven screens to learn four things. Worse, the two
actions the page exists to offer are pushed below the fold by a photograph.

The only public routes are `/`, `/terms`, `/privacy` and the auth pages
(`client/src/App.jsx:60-76`). Queue status, payments and appointments are all
behind login. The landing page therefore has exactly two doors -- sign up and
sign in -- and everything else on it is orientation for people who have not
walked through yet. The current design does not reflect that.

Facts found in the code:

- `client/src/pages/LandingPage.jsx` is 370 lines: 7 sections at
  `py-20 sm:py-28`, plus a footer.
- Its entire content is four arrays: `features` (3 items), `services` (6),
  `steps` (3), `preparation` (4). Sixteen items across seven sections.
- `features` and `services` restate each other -- "Online booking" against
  "Book appointment", "Queue tracking" against "Queue status tracking".
- **5 of the 7 images are Unsplash CDN placeholders** (`LandingPage.jsx:36-40`,
  the `CDN` / `shot()` block). Only `landing-hospital-bg.webp` is a real
  hospital asset.
- The header's section anchors are hardcoded as `#features`, `#services`,
  `#process`, `#about` in `client/src/components/navigation/PublicNavbar.jsx:10-15`.
  `PublicNavbar` is shared with `client/src/pages/legal/LegalPages.jsx`.
- The closing CTA section (`LandingPage.jsx:325`) repeats the hero's two
  actions, which exists only because the hero buries them.
- The design system is now consistent across all six modules after
  `20260927-app-wide-apple-repaint` (revision 12): one light hero family, one
  card tint, orange action / green support, zero gradients.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Risk lane | Standard | Public-facing and the first thing a patient sees, but no auth, data or money. |
| D2 | Purpose of the redesign | A portal entrance: put the two doors in front of the patient fast, with minimum orientation | Most visitors are patients who came to do something. Seven screens of marketing sits between them and the login. |
| D3 | Design system | Keep Apple typography, orange = action / green = support, white + `#f5f5f7`, flat surfaces and no gradients. D10 is the only approved shared-chrome exception. | The palette and type remain consistent across six modules; the later logo decision changes brand display, not their visual system. |
| D4 | Photography | Design around the ONE real hospital photo. The 5 stock placeholders are removed | A design that needs six photos the hospital does not have is a design that ships looking like a template. |
| D5 | Hero | Action-first: headline, one line of copy, then both doors. The photo is subordinate -- a supporting band, or absent | The hero's job is to present the two doors above the fold. Today half the fold is a photograph that tells a patient nothing they need. |
| D6 | Section count | Seven becomes four, plus footer: Hero, What you can do here, How it works, Before you visit | `features` and `services` say the same thing twice, so merging them costs nothing. `about` folds its address into "Before you visit". |
| D7 | Closing CTA | Removed | It duplicates the hero's actions, and only earns its place while the hero hides them. D5 fixes that. |
| D8 | Nav anchors | The four hardcoded anchors become three, matching the new sections | On a four-section page anchors still earn their place. Dropping them would leave the desktop header empty. |
| D9 | The returning patient | `Sign in` carries equal visual weight to `Book appointment` in the hero | Returning patients checking a queue or a bill are the highest-frequency visitors and need the same door every time. |
| D10 | Hospital logo in shared chrome | Use the supplied full logo in the public header, sign-in header, dashboard sidebar and PWA offline screen. Keep the public header compact and remove its duplicate `e-OPD` label; keep the sign-in and sidebar labels. Leave the PWA update toast's compact mark as it is. | The user approved plan 7's logo extension and smaller public header. These named surfaces can change without repainting module content or changing workflows. |

## Out of scope

- Adding marketing content (stats, testimonials, FAQ): rejected in favour of D2.
  It would require inventing content the hospital has not supplied.
- A third "Check my queue" action: rejected. Queue is behind login
  (`App.jsx:60-76`), so it would route to `/login` like `Sign in` already does --
  a shortcut that is not one.
- Changing the palette, typography, status styling or module content and workflows:
  D3 keeps them. D10 permits only the named logo and public-header treatment.
- Commissioning or sourcing new photography: D4 designs around what exists.
- Any change to the legal pages' own content, though they share `PublicNavbar`.
- Server, schema, role, authentication or business-behaviour changes. This is
  presentation only.

## Acceptance criteria

- AC1: THE SYSTEM SHALL render the landing page as exactly four content
  sections plus a footer.
- AC2: WHEN a visitor loads the landing page at a 1280x720 viewport, THE SYSTEM
  SHALL present both `Book appointment` and `Sign in` without scrolling.
- AC3: THE SYSTEM SHALL give `Book appointment` and `Sign in` equal visual
  weight in the hero.
- AC4: THE SYSTEM SHALL reference no `images.unsplash.com` URL.
- AC5: THE SYSTEM SHALL present the `features` and `services` content as one
  section, with no item stated twice.
- AC6: THE SYSTEM SHALL keep the `preparation` items and the hospital address
  reachable on the page.
- AC7: THE SYSTEM SHALL expose header anchors that all resolve to a section that
  exists on the page.
- AC8: THE SYSTEM SHALL limit this feature's changes outside the landing page
  to the supplied full logo in the public header, sign-in header, dashboard
  sidebar and PWA offline screen, plus the public header's approved sizing and
  duplicate-label removal. The six modules' page content, palette, typography,
  status styling and workflows SHALL remain unchanged.
- AC9: IF an element paints a background, THEN it SHALL be white or `#f5f5f7`,
  with green and orange appearing only as type, marks and controls.

Acceptance IDs are stable. Each AC maps to exactly one plan, one or more tasks,
and test or manual evidence.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Not applicable: presentation only, no data or auth paths touched. | No server file changed. |
| Privacy | Not applicable: the landing page renders no patient data. | - |
| Accessibility | Both hero actions >= 4.5:1; anchors resolve to real ids; headings keep one hierarchy; the logo-only public home link has an accessible name. | Contrast computed; anchor audit; home-link accessible-name check. |
| Performance | Removing 5 remote images eliminates 5 third-party requests and the `images.unsplash.com` dependency. | `npm run build`; network panel. |
| Observability | Not applicable: no runtime behaviour changes. | - |
| Rollback | Revert the landing and public-header presentation changes and the named logo replacements in sign-in, dashboard sidebar and PWA offline chrome. No data rollback is needed. | Review the feature diff before a revert. |

## Follow-ups

- Real photography for the hospital: D4 designs around one asset, but a second
  or third genuine image would let §2 or §3 carry one.
- `20260927-landing-minimal-orange` and `20260927-app-wide-apple-repaint` are
  both still `implemented (unreviewed)`. This spec adds a third unreviewed
  feature on top unless a review happens.
- The landing page has never been checked against a screen reader or keyboard
  -only navigation.

## Change log

- 2026-09-29: spec approved.
- 2026-10-05: revision 2 approved by user. D3 and AC8 now permit only the
  supplied full-logo changes in the public header, sign-in header, dashboard
  sidebar and PWA offline screen, with the smaller public header and no duplicate
  `e-OPD` label there; D10 records the decision. Out-of-scope, accessibility and
  rollback text now reflect those surfaces. The six modules' content, palette,
  typography, status styling and workflows remain protected. Plans 1-7 and their
  implementation reports target revision 1 and require revalidation against
  D3/D10/AC8 before review; their prior approval does not certify revision 2.
