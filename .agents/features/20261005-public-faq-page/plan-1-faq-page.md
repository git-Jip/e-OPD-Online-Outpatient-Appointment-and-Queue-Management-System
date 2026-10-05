---
artifact: plan
schema: 1
feature: 20261005-public-faq-page
revision: 1
status: plan-approved
risk: standard
---

# Plan 1: Public FAQ page at /faq

- Feature: `.agents/features/20261005-public-faq-page/spec.md`
- Implements decisions: D1-D13 (all)
- Spec revision: 1
- Depends on: none
- Status: plan-approved
- Approved by: user, 2026-10-05
- Estimate: about 290 lines of diff. Split point: **end of Phase 2** -- the page
  and its route stand alone and are reachable by URL before any navigation
  wiring exists.

## Goal

`/faq` is a public page answering roughly thirteen questions about how e-OPD
works, grouped under three topic headings, each question an expandable row. It
is reachable from the landing footer, the shared public links component, and the
public header on every public page. The landing page's four sections and the
content of `/terms` and `/privacy` are untouched.

## Evidence (checked in the repository)

- `client/src/App.jsx:60-66`: the public route block. `/faq` is registered
  beside `/terms` and `/privacy`.
- `client/src/pages/legal/LegalPages.jsx:9-31`: `LegalShell({ eyebrow, title,
  summary, children })`. **Module-private** -- D8 requires exporting it.
- `client/src/pages/legal/LegalPages.jsx:7,19`: the shell hardcodes
  `const EFFECTIVE_DATE = "September 17, 2026"` and renders
  `Effective date: {EFFECTIVE_DATE} · Version 1.0`. **An FAQ page must not
  carry that line** -- it is legal-document metadata and would be a false claim
  on an FAQ. The spec did not anticipate this; see Phase 1.
- `client/src/pages/legal/LegalPages.jsx:235-250`: `legalDocuments` supplies
  `eyebrow`, `title`, `summary` and a `Content` component per document --
  the pattern the FAQ page follows.
- `client/src/pages/legal/LegalPages.jsx:252-266`: `TermsPage` and `PrivacyPage`
  are thin wrappers spreading that object into `LegalShell`.
- `client/src/styles.css:670-706`: `.legal-document` styles `section`, `h2`,
  `p`, `ul`, `li` and `a`. `section + section` draws a top border, so each topic
  group as a `<section>` gets a rule between groups for free.
- `client/src/components/common/LegalLinks.jsx:3-14`: the shared links nav,
  `aria-label="Legal"`, holding `/terms` and `/privacy`. D13 relabels it.
- `client/src/components/common/LegalLinks.jsx:16-23`: `AuthLegalNotice` wraps
  it, and `client/src/pages/auth/LoginPage.jsx:5` uses that -- so an FAQ link
  added here also appears on the sign-in screen.
- `client/src/pages/LandingPage.jsx` footer: its own hardcoded
  `<nav aria-label="Legal">` with `/terms` and `/privacy`, separate from
  `LegalLinks`. It needs the same link and the same relabel.
- `client/src/components/navigation/PublicNavbar.jsx:157-171`: the section
  anchors render as raw `<a href={item.href}>` in the desktop nav, and
  `:218-232` the same in the mobile panel. **This is why D7 forbids putting
  `/faq` in `PUBLIC_NAV_SECTIONS`** -- it would full-page-reload.
- `client/src/components/navigation/PublicNavbar.jsx:158`: that nav is
  `hidden items-center gap-1 lg:flex`, so below 1024px the pills are not in the
  bar at all. A header link costs no bar width at 320px.
- `client/src/components/navigation/PublicNavbar.jsx:64`: `showSections =
  sections.length > 0`, and `LegalPages.jsx:12` passes `sections={[]}`. An
  anchors-array entry would never appear on `/terms`, `/privacy` or `/faq`.
- `client/src/components/navigation/PublicNavbar.jsx:173-198`: the right-hand
  control group, where the FAQ `<Link>` belongs. `Get Started` already uses a
  conditional `hidden lg:inline-flex` / `hidden sm:inline-flex`, so conditional
  visibility here is established practice.
- `tests/e2e/landing-layout.spec.js`: three existing assertions constrain this
  work. `every header anchor resolves to a section on the page` expects
  **exactly 3** links in `nav[aria-label="Site sections"]` -- D7 keeps the FAQ
  link outside that nav, so it stays 3. `the public home link has an accessible
  name` and `the public header shows the real logo` both use
  `header.public-navbar a` / `a > div` with `.first()`, and the home link is
  first in DOM order, so adding a later link does not disturb them.
- `tests/e2e/auth-smoke.spec.js:160`: `getByRole("link", { name: "Sign In",
  exact: true })`. An "FAQ" label does not collide.
- `docs/proposed-project.md` grounds every answer: Clerk sign-up with verified
  email (21), appointment scheduling and cancellation (33), queue numbers and
  priority guidelines (37), in-app alerts plus exactly two PhilSMS events (41,
  87), patient module capabilities (45, 111), doctor cancellation (49),
  medical-request workflow across secretary and doctor (95), browsing doctors
  and cancelling from Appointments (122), payment only after the secretary posts
  the bill (148), released documents in the mailbox (257), and in-person
  verification before a counter record is linked (21).
- `.agents/rules/project.md`: e-OPD is "Explicitly **not** an EMR. No diagnostic
  records, laboratory results, prescriptions, teleconsultation, chat, or
  emergency-care module" -- grounds the emergencies answer.

## Phases

### Phase 1: Make the shell reusable

Files: `client/src/pages/legal/LegalPages.jsx`.

- Export `LegalShell`.
- Add a `meta` prop. It defaults to the existing
  `Effective date: {EFFECTIVE_DATE} · Version 1.0` string so `TermsPage` and
  `PrivacyPage` render **byte-identically**; `meta={null}` omits the line
  entirely. The FAQ page passes `null`.
- Nothing else in this file changes. `TermsContent`, `PrivacyContent`,
  `legalDocuments` and the modal host are untouched.

### Phase 2: The page and its route

Files: `client/src/pages/FaqPage.jsx` (new), `client/src/App.jsx`.

- `FaqPage.jsx` renders `<LegalShell eyebrow="Help" title="Frequently asked
  questions" summary="..." meta={null}>` around three `<section>` groups.
  `.legal-document`'s `section + section` rule draws the divider between groups.
- Each group is `<h2>` plus its questions. Each question is
  `<details><summary>…</summary><p>…</p></details>` -- native, keyboard-operable,
  and a closed row keeps its answer out of the accessibility tree (AC3, AC4).
- Give `<summary>` a `cursor-pointer` and a visible focus style; do **not**
  remove the default disclosure marker without replacing it.
- The content, grouped exactly as below. **Every answer restates documented
  behaviour -- invent nothing, and name no hospital fact** (D3, D4, AC5):

  **Booking**
  1. Do I need an account to book? -- Yes; you create an e-OPD account with a
     username and a verified email address, by password or Google
     (`proposed-project.md:21`).
  2. Is my appointment confirmed as soon as I send it? -- No; you send a
     preferred schedule and the hospital team reviews it against doctor
     availability and visit details before confirming (`:33`).
  3. Can I choose my doctor? -- You can browse available OPD doctors and review
     one before booking (`:45`, `:122`).
  4. Can I cancel? -- Eligible active appointments can be cancelled from your
     Appointments page (`:122`).

  **Your visit**
  5. How do I know when it is my turn? -- Queue status is visible in e-OPD while
     you wait; in-app alerts are the main channel (`:37`, `:41`).
  6. Will I get a text message? -- Only for two events: when you become third in
     the active queue, and when a doctor cancels your appointment. Everything
     else stays in-app, and SMS needs a valid Philippine mobile number on your
     profile (`:41`, `:87`).
  7. I qualify for priority -- how does that work? -- The hospital applies its
     priority guidelines, and approved priority patients are placed ahead of
     regular waiting patients in the queue order (`:37`, `:87`).
  8. What if my doctor cancels? -- The cancellation updates your appointment and
     sends an SMS alert (`:49`, `:87`).
  9. I already have a record from the counter -- can I link it? -- You can
     request it, and OPD staff verify your identity in person before the record
     is transferred; a matching email never links it automatically (`:21`).

  **Payments and documents**
  10. Can I pay online? -- Charges appear in your account and are paid online
      (`:111`).
  11. When can I pay? -- Only after the hospital posts the final bill; draft
      charges stay hidden until then (`:148`, `:213`).
  12. How do I request a medical certificate or other document? -- You submit a
      request, the doctor's secretary reviews it, payment is verified, and the
      doctor prepares and releases the document to your mailbox (`:95`, `:257`).
  13. Is e-OPD for emergencies? -- No. It supports outpatient administration,
      not emergency care; for urgent concerns go to the nearest emergency
      department (`project.md` "not an EMR"; the Terms already say this).

- `App.jsx`: import `FaqPage` and add
  `<Route path="/faq" element={<FaqPage />} />` beside `/terms` and `/privacy`.

**Phase 2 exit state:** `/faq` renders correctly and is reachable by URL. AC1-AC5
and AC9 are met. Nothing links to it yet.

### Phase 3: Navigation

Files: `client/src/components/common/LegalLinks.jsx`,
`client/src/pages/LandingPage.jsx`,
`client/src/components/navigation/PublicNavbar.jsx`.

- `LegalLinks`: add an FAQ link in the same style, and change
  `aria-label="Legal"` to something that covers all three (D13). This also puts
  FAQ on the sign-in screen through `AuthLegalNotice`.
- Landing footer: add the same FAQ link to its own `<nav>`, and relabel that nav
  for the same reason.
- `PublicNavbar`: add `<Link to="/faq">FAQ</Link>` to the **right-hand control
  group** (`:173`), styled like the `Sign In` link, with `hidden sm:inline-flex`
  so it stays out of the bar at 320px. **Do not add it to
  `PUBLIC_NAV_SECTIONS`** (D7).
- `PublicNavbar` mobile panel: add the same destination as a `<Link>` inside the
  panel, after the section anchors, so it is reachable below `sm` on the landing
  page. The panel only exists when `showSections` is true; on `/terms`,
  `/privacy` and `/faq` below `sm` the footer links carry it, which is why
  Phase 3 does both.

### Phase 4: Tests

Files: `tests/e2e/faq.spec.js` (new).

- `/faq` renders signed out, with exactly three group headings.
- Every question is a `<summary>`; a collapsed `<details>` hides its answer from
  the accessibility tree, and activating one by keyboard reveals it.
- The page names none of the forbidden hospital facts -- assert the rendered text
  matches no `/opening hours|consultation fee|₱|department|contact number/i`.
- The landing footer and `LegalLinks` both expose a `/faq` link.
- The public header exposes an FAQ link on `/`, `/terms` and `/faq`.
- Activating the header FAQ link does not reload the page -- set a marker on
  `window`, click, and assert the marker survives (AC8).
- No horizontal overflow on `/faq` at 320px.
- Run the existing `landing-layout` and `auth-smoke` suites unchanged as the
  regression net.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `LegalShell` exported; optional `meta` prop defaulting to today's line | AC9 | `/terms` and `/privacy` render unchanged; `/faq` shows no effective-date line |
| T2.1 | T1.1 | `FaqPage.jsx` renders the shell with three `<section>` groups | AC2, AC9 | three-group-heading assertion |
| T2.2 | T2.1 | Each question is a `<details>`/`<summary>` row | AC3, AC4 | keyboard-expand assertion; collapsed answer absent from the accessibility tree |
| T2.3 | T2.1 | The thirteen answers, each traceable to the cited line | AC5 | forbidden-facts regex assertion; reviewer checks each answer against its citation |
| T2.4 | T2.1 | `/faq` route registered | AC1 | page renders signed out |
| T3.1 | T2.4 | `LegalLinks` gains FAQ; nav relabelled | AC6 | link assertion |
| T3.2 | T2.4 | Landing footer gains FAQ; nav relabelled | AC6 | link assertion |
| T3.3 | T2.4 | Header `<Link>` in the control group, outside `PUBLIC_NAV_SECTIONS` | AC7, AC8 | header-link assertion on `/`, `/terms`, `/faq`; no-reload assertion |
| T3.4 | T3.3 | Mobile panel entry | AC7 | reachable below `sm` on `/` |
| T4.1 | all | 320px overflow | AC10 | overflow assertion |
| T5.1 | all | Landing sections and legal content unchanged | AC11 | existing `landing-layout` and `auth-smoke` suites pass unchanged |

## Tests

- New `tests/e2e/faq.spec.js` as described in Phase 4. It loads public routes
  only and needs no Clerk key, like `landing-layout.spec.js`.
- `tests/e2e/landing-layout.spec.js` and `auth-smoke.spec.js` are **not edited**.
  They are the AC11 regression net. Three of their assertions could be disturbed
  by careless work -- the 3-anchor count, and two `.first()` locators on
  `header.public-navbar a` -- and D7 plus DOM order keep all three valid.
- No unit or server test applies: no server, Prisma or schema file changes.

## Out of scope

From the spec, unchanged:

- Hospital facts: opening hours, consultation fees, departments, locations,
  contact numbers.
- Wiring the `Faq` database model, a public endpoint, an admin CRUD screen or
  seed content.
- Any change to the landing page's four content sections.
- Fixing `.legal-document`'s drift (raw `#475569` / `#e2e8f0`,
  `font-weight: 800`).
- Changing the content of `/terms` or `/privacy`.
- Search, filtering or deep-linking to an individual question.
- Multi-language content.
- Server, schema or behaviour changes.

Deferred by this plan:

- Moving `LegalShell` into `components/common/` as a properly shared
  `PublicDocumentShell`. D8 says export it where it is, and a page importing
  from another page file is the smaller change today. Worth revisiting if a
  fourth public document appears.

## Acceptance

- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10, AC11 -- all eleven.
  This is the feature's only plan.
- Technical: `FaqPage.jsx` under 300 lines; no file over 500; no new dependency;
  no server, Prisma or `styles.css` change; `/terms` and `/privacy` render
  identically to before.

## Verification

- Commands, from the repository root:
  - `npm run lint`
  - `npm run build` (the >500 kB chunk-size warning is pre-existing)
  - `npx playwright test tests/e2e/faq.spec.js`
  - `npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
  - `git diff --stat` -- six paths only
  - `npm run test` and `npm run db:validate` do not apply: no server or Prisma
    change. Say so; do not claim a pass.
- Manual, at 320, 390 and 1280:
  - `/faq` renders, groups divide, rows expand and collapse by keyboard alone.
  - The header FAQ link appears on `/`, `/terms` and `/faq`, and navigating by
    it does not flash a full reload.
  - Below `sm` on `/`, FAQ is reachable from the hamburger panel; on `/terms`
    below `sm`, from the footer.
  - `/terms` and `/privacy` still show their effective-date line.

## Expert skills to apply

- None available in the repository. `.agents/skills/` holds only the ten `sdd-*`
  workflow skills, all tagged `sdd-steps: workflow`, and `project.md`'s override
  table is empty.

## Risks and stop points

- **The effective-date line.** `LegalShell` hardcodes
  `Effective date: … · Version 1.0`. Reusing the shell without making it
  optional would print a false claim on the FAQ. T1.1 is the fix, and the
  default must keep `/terms` and `/privacy` byte-identical.
- **AC5 is the one no test fully protects.** The regex catches the obvious
  cases, but a plausible-sounding invented sentence would pass every check.
  **The reviewer must read each answer against its cited line.** If an answer
  needs a fact `docs/proposed-project.md` does not state, stop and ask.
- **Do not put `/faq` into `PUBLIC_NAV_SECTIONS`.** It renders as a raw
  `<a href>`, which full-page-reloads and remounts the app, and it would not
  appear on pages passing `sections={[]}`. AC8 exists to catch exactly this.
- **Three existing assertions are load-bearing**: the 3-anchor count and two
  `.first()` locators in `landing-layout.spec.js`. Keep the FAQ link out of the
  sections nav and after the home link in DOM order.
- **The answers can go stale silently.** They restate behaviour documented
  elsewhere; if the system changes, no test catches the drift. Recorded as a
  spec follow-up.
