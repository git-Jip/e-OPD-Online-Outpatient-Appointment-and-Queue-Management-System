---
artifact: spec
schema: 1
feature: 20261005-public-faq-page
revision: 2
status: spec-approved
risk: standard
---

# Public FAQ page

- Feature id: 20261005-public-faq-page
- Revision: 2
- Status: spec-approved
- Risk lane: standard
- Approved by: user, 2026-10-05
- Related decisions: none project-wide. Relates to
  `20260929-landing-portal-entrance`, whose Out of scope rejects an FAQ **on the
  landing page**; this feature does not change the landing page's sections, and
  D3 answers that spec's stated reason for the rejection.

## Problem

At revision 1 approval, e-OPD had no page answering a patient's ordinary
questions about how the service works. The only public routes were the landing
page, the two legal documents and the payment return. A patient who wanted to
know whether booking needed an account, how they would be told it was their
turn, or how a medical certificate was released had to sign up and find out.

`20260929-landing-portal-entrance` rejected an FAQ because it "would require
inventing content the hospital has not supplied". That objection holds for
hospital facts, and does not hold for how the system behaves -- which is
documented in this repository.

Baseline facts found before the FAQ implementation, with later updates noted:

- Public routes are `/`, `/terms`, `/privacy` and `/payment-return`
  (`client/src/App.jsx:61-66`). There is no FAQ route.
- A `Faq` model already exists (`server/prisma/schema.prisma:894-909`) with
  `question`, `answer`, `category`, `isPublished`, `displayOrder`,
  `createdBy`/`updatedBy`, and an index on `[isPublished, displayOrder]` -- the
  shape of a published, ordered, public list.
- **It was never built.** `server/src/modules/faqs/` is an empty directory;
  there is no route, controller, service or Zod schema mentioning FAQ anywhere
  in `server/src`, and no seed data in `server/prisma/seed.js` or
  `demo-seed.js`.
- At revision 1 approval, `docs/proposed-project.md`, the scope of record, did
  not mention FAQ. This branch now includes a Public FAQ section and names the
  four shared-header pages while exempting the focused payment return.
- `client/src/pages/legal/LegalPages.jsx:9-31` holds `LegalShell`, a reusable
  public-document page shell: `PublicNavbar sections={[]}`,
  `public-header-offset mx-auto max-w-3xl`, eyebrow, title, summary, a
  `.legal-document` white card, `LegalLinks`, and a "Return to e-OPD" link. It
  is **module-private** -- not exported.
- `.legal-document` (`client/src/styles.css:670-706`) carries pre-existing drift
  from the design system: raw colour literals `#475569` and `#e2e8f0` rather
  than tokens, and `font-weight: 800` on `h2`. `project.md` requires colour to
  be a token, and the Apple rules cap weight at semibold.
- `client/src/components/common/LegalLinks.jsx:3-14` is the shared links nav,
  `aria-label="Legal"`, holding `/terms` and `/privacy`. It is used by
  `LegalPages.jsx:24` and, via `AuthLegalNotice`, by
  `client/src/pages/auth/LoginPage.jsx:5`.
- `client/src/components/navigation/PublicNavbar.jsx` renders section anchors
  as raw `<a href={item.href}>` in **both** the desktop nav and the mobile
  panel. A route placed in `PUBLIC_NAV_SECTIONS` would therefore trigger a full
  page reload.
- That nav is `hidden items-center gap-1 lg:flex`, so **below 1024px the pills
  are not in the bar at all** -- they appear only in the hamburger panel. Adding
  a header link costs no bar width at the supported 320px minimum.
- `showSections` is `sections.length > 0`, and the legal pages pass
  `sections={[]}`. An entry in `PUBLIC_NAV_SECTIONS` would not appear on
  `/terms`, `/privacy`, or on `/faq` itself.
- The landing footer (`client/src/pages/LandingPage.jsx`) has its own hardcoded
  nav linking `/terms` and `/privacy`, separate from `LegalLinks`.
- `docs/proposed-project.md` documents the behaviours the answers draw on:
  Clerk sign-up with a verified email (line 21), appointment scheduling and
  cancellation (33), queue numbers and priority guidelines (37), in-app alerts
  plus exactly two PhilSMS events -- third place in the queue, and a doctor
  cancellation (41, 87), the patient module's capabilities (45, 111), the
  medical-request workflow across secretary and doctor (95), payment only after
  the secretary posts the bill (148), and in-person verification before a
  counter-created record is linked to an online account (21). Its Emergency
  Care limitation now also supports the answer about urgent care.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Risk lane | Standard | New public route touching shared navigation and the landing footer; no auth, data, money or schema. |
| D2 | Where does the FAQ live | A separate public page at `/faq`, not a section on the landing page | Keeps the landing page's portal-entrance premise, and leaves `20260929-landing-portal-entrance` AC1 ("exactly four content sections") untouched. |
| D3 | What do the questions cover | How the e-OPD system behaves, every answer traceable to `docs/proposed-project.md` | This is what answers the landing spec's objection: system behaviour is documented in the repository. |
| D4 | Hospital facts | Excluded: opening hours, consultation fees, departments, locations, contact numbers | Nothing in the repository states them. Inventing them on a real hospital's public site is not acceptable. |
| D5 | Where does the content live | Hardcoded in the page file | The answers describe system behaviour, so they change when the code changes. The `Faq` model stays dormant and can be adopted later without changing the URL or the content. |
| D6 | How is `/faq` reached | From the footer **and** the public header | User's choice over footer-only. The header nav collapses into the hamburger below `lg`, so it costs no bar width at 320px. |
| D7 | How is the header link rendered | A `react-router` `<Link>` rendered **outside** `PUBLIC_NAV_SECTIONS`: in the right-hand control group, hidden below `sm`, plus an entry in the mobile panel where one exists | The anchors array renders raw `<a href>`, which would full-page-reload a route; and `showSections` is false on pages passing `sections={[]}`, so an array entry would never appear on the legal pages or on `/faq` itself. |
| D8 | How is the page built | Reuses `LegalShell` and `.legal-document` from `LegalPages.jsx`; `LegalShell` is exported for the purpose | `/faq` is a sibling of `/terms` and `/privacy` and should read as one. |
| D9 | `.legal-document`'s design drift | Inherited, not fixed | Fixing the raw literals and the 800 weight changes `/terms` and `/privacy` too. That is a separate concern with its own regression surface. |
| D10 | Presentation | Native `<details>`/`<summary>` expandable rows | Keyboard-operable and accessible with no JavaScript, and a closed row keeps its answer out of the accessibility tree. |
| D11 | Grouping | Three topics: Booking · Your visit · Payments and documents | Matches the patient journey and the module boundaries in `docs/proposed-project.md`. The `Faq` model's `category` field carries the grouping if the content later moves to the database. |
| D12 | How many questions | About twelve | Enough to be useful, few enough to scan. |
| D13 | `LegalLinks`' accessible label | Relabelled, since it will no longer hold only legal links | `aria-label="Legal"` would misdescribe a nav containing an FAQ link. |
| D14 | Does the public-header FAQ link belong on `/payment-return` | No. AC7 covers `/`, `/terms`, `/privacy` and `/faq`; `/payment-return` is exempt. | The checkout return is a focused payment result page and currently has no public header. Adding one would change that flow solely to carry the FAQ link. |

## Out of scope

- **Hospital facts**: opening hours, consultation fees, departments, locations,
  contact numbers. D4 -- the repository does not state them.
- **Wiring the `Faq` database model**: a public endpoint, an admin CRUD screen
  and seed content. Postponed by D5. The schema already exists, so adopting it
  later needs no migration.
- **Any change to the landing page's four content sections.** D2 is what keeps
  `20260929-landing-portal-entrance` AC1 intact.
- **Fixing `.legal-document`'s drift** (raw literals, `font-weight: 800`). D9 --
  it would change `/terms` and `/privacy`.
- Changing the content of `/terms` or `/privacy`.
- Search, filtering or deep-linking to an individual question.
- Multi-language content.
- Server, schema or behaviour changes. This is presentation only.

## Acceptance criteria

- AC1: THE SYSTEM SHALL serve a page at `/faq` that renders without a signed-in
  session.
- AC2: WHEN a visitor opens `/faq`, THE SYSTEM SHALL present its questions
  grouped under exactly three topic headings.
- AC3: THE SYSTEM SHALL present each question as a control that expands to
  reveal its answer and collapses again, operable by keyboard alone.
- AC4: WHILE a question is collapsed, THE SYSTEM SHALL keep its answer out of
  the accessibility tree.
- AC5: THE SYSTEM SHALL state no hospital opening hours, consultation fee,
  department, location or contact number.
- AC6: THE SYSTEM SHALL link to `/faq` from the landing page footer and from the
  shared public links component.
- AC7: THE SYSTEM SHALL expose a link to `/faq` in the public header on `/`,
  `/terms`, `/privacy` and `/faq`, including pages that supply no section anchors.
  `/payment-return` is exempt because it has no public header.
- AC8: WHEN a visitor activates the header's FAQ link, THE SYSTEM SHALL navigate
  without a full page reload.
- AC9: THE SYSTEM SHALL render `/faq` using the same page shell as `/terms` and
  `/privacy`.
- AC10: IF the viewport is 320 pixels wide, THEN THE SYSTEM SHALL render `/faq`
  and the public header with no horizontal overflow.
- AC11: THE SYSTEM SHALL leave the landing page's four content sections, and the
  content of `/terms` and `/privacy`, unchanged.

Acceptance IDs are stable. Each AC maps to exactly one plan, one or more tasks,
and test or manual evidence.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Not applicable: a public page with static content, no inputs, no data access and no new endpoint. | No server file changed. |
| Privacy | Not applicable: renders no patient data and collects nothing. | - |
| Accessibility | Rows keyboard-operable; one heading hierarchy; collapsed answers out of the accessibility tree; link contrast >= 4.5:1. | Keyboard pass; computed contrast; AC3 and AC4 assertions. |
| Performance | No network request -- the content ships in the page bundle. | `npm run build`; no request on `/faq` beyond the app shell. |
| Observability | Not applicable: no runtime behaviour. | - |
| Rollback | Delete the page file, its route, and the three link sites. **Nothing in this working tree is committed**, so `git revert` does not apply; keep pre-edit copies. | Scratchpad copies. |

## Follow-ups

- Wire the dormant `Faq` model: a public endpoint, the page reading from it, and
  an admin screen, so staff can edit without a developer. D5 postpones this; the
  schema is already in place.
- `.legal-document`'s design drift (D9): raw `#475569` and `#e2e8f0`, and
  `font-weight: 800`, against `project.md`'s token rule and the Apple weight cap.
- Hospital facts (D4) could be added once the hospital supplies them.
- Keep the Public FAQ section of `docs/proposed-project.md` aligned with the
  page's answers as system behaviour changes.
- The FAQ answers restate behaviour documented elsewhere. If the system changes,
  these answers go stale with no test to catch it.

## Change log

- 2026-10-05: revision 1 approved.
- 2026-10-05: revision 2 records the user's payment-return exception. Added
  D14 and narrowed AC7 to the four pages with a public header; D1-D13 and
  AC1-AC6/AC8-AC11 are unchanged. The revision 1 plan and implementation must
  be revalidated against D14/AC7 before independent review; the exception does
  not call for a header or FAQ link on `/payment-return`.
- 2026-10-05: revision 2 factual cleanup distinguishes the original problem
  from the current branch's Public FAQ and Emergency Care scope text. No
  decision or acceptance criterion changed.
