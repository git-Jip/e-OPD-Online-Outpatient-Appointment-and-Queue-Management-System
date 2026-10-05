---
artifact: plan
schema: 1
feature: 20261005-public-faq-page
revision: 2
status: plan-approved
risk: standard
---

# Plan 1: Public FAQ page at /faq

- Feature: `.agents/features/20261005-public-faq-page/spec.md`
- Implements decisions: D1-D14 (all)
- Spec revision: 2
- Depends on: `20260929-landing-portal-entrance` plans 1-7 reviewed and
  shipped first; both features touch `LandingPage.jsx` and `PublicNavbar.jsx`.
- Status: plan-approved
- Approved by: user, 2026-10-05 (revision 2)
- Prior approval: user approved revision 1 on 2026-10-05.
- Revalidated for spec revision 2: D14 and AC7 changed; D1-D13 and the other
  acceptance criteria keep their approved meaning.
- Sequencing correction: the dependency above changes no FAQ scope, decision,
  acceptance criterion or revision 2 approval.
- Estimate: about 290 lines of diff. Split point: **end of Phase 2** -- the page
  and its route stand alone and are reachable by URL before any navigation
  wiring exists.

## Goal

`/faq` is a public page answering roughly thirteen questions about how e-OPD
works, grouped under three topic headings, each question an expandable row. It
is reachable from the landing footer, the shared public links component, and
the public header on `/`, `/terms`, `/privacy` and `/faq`, including narrow
screens. The focused `/payment-return` page has no public header and is exempt
(D14). The landing page's four sections and the content of `/terms` and
`/privacy` are untouched.

## Evidence (checked in the repository)

- `client/src/App.jsx:60-66`: the public route block. `/faq` is registered
  beside `/terms` and `/privacy`.
- `client/src/pages/legal/LegalPages.jsx:7,16-31`: `LegalShell` is now exported
  and accepts a `meta` prop. The legal pages retain their effective-date line
  by default; the FAQ passes `meta={null}` to omit it (D8, AC9).
- `client/src/pages/legal/LegalPages.jsx:248-263`: `legalDocuments` supplies
  `eyebrow`, `title`, `summary` and a `Content` component per document --
  the pattern the FAQ page follows.
- `client/src/pages/legal/LegalPages.jsx:265-277`: `TermsPage` and `PrivacyPage`
  are thin wrappers spreading that object into `LegalShell`.
- `client/src/styles.css:670-706`: `.legal-document` styles `section`, `h2`,
  `p`, `ul`, `li` and `a`. `section + section` draws a top border, so each topic
  group as a `<section>` gets a rule between groups for free.
- `client/src/components/common/LegalLinks.jsx:3-16`: the shared links nav now
  includes FAQ and has `aria-label="Public pages"` (D13).
- `client/src/components/common/LegalLinks.jsx:20-26`: `AuthLegalNotice` wraps
  it, and `client/src/pages/auth/LoginPage.jsx:5` uses that -- so an FAQ link
  added here also appears on the sign-in screen.
- `client/src/pages/LandingPage.jsx:351-369`: its separate footer nav now
  includes FAQ and uses `aria-label="Public pages"`.
- `client/src/components/navigation/PublicNavbar.jsx:158-171,248-255`: the
  section anchors render as raw `<a href={item.href}>` in the desktop nav and
  mobile panel. **This is why D7 forbids putting
  `/faq` in `PUBLIC_NAV_SECTIONS`** -- it would full-page-reload.
- `client/src/components/navigation/PublicNavbar.jsx:161`: that nav is
  `hidden items-center gap-1 lg:flex`, so below 1024px the pills are not in the
  bar at all. A header link costs no bar width at 320px.
- `client/src/components/navigation/PublicNavbar.jsx:63,118-131`: `showSections
  = sections.length > 0` controls the breakpoint for closing the mobile panel,
  while `LegalPages.jsx:25` passes `sections={[]}`. An anchors-array entry
  would never appear on `/terms`, `/privacy` or `/faq`.
- `client/src/components/navigation/PublicNavbar.jsx:174-216`: the right-hand
  control group, where the FAQ `<Link>` belongs. `Get Started` already uses a
  conditional `hidden lg:inline-flex` / `hidden sm:inline-flex`, so conditional
  visibility here is established practice.
- `client/src/components/navigation/PublicNavbar.jsx:218-265`: the current
  menu toggle and panel render even when `showSections` is false. The toggle
  is visible below `sm` on no-anchor pages and the panel contains a route
  `<Link>` to `/faq`. Keep that behavior when satisfying AC7 on all four
  header-bearing routes at 320px.
- `tests/e2e/landing-layout.spec.js`: three existing assertions constrain this
  work. `every header anchor resolves to a section on the page` expects
  **exactly 3** links in `nav[aria-label="Site sections"]` -- D7 keeps the FAQ
  link outside that nav, so it stays 3. `the public home link has an accessible
  name` and `the public header shows the real logo` both use
  `header.public-navbar a` / `a > div` with `.first()`, and the home link is
  first in DOM order, so adding a later link does not disturb them.
- `tests/e2e/auth-smoke.spec.js:160`: `getByRole("link", { name: "Sign In",
  exact: true })`. An "FAQ" label does not collide.
- `docs/proposed-project.md:21,45,128,130,140,188`: online access needs an
  account, while staff can register a walk-in; reserved appointment requests
  need secretary approval, but same-day by-schedule bookings enter the queue
  immediately. Doctor browsing and eligible cancellation are documented.
- `docs/proposed-project.md:41,95,141,192,195`: in-app notifications are the
  main channel; the two SMS events have delivery prerequisites; approved
  priority claims take every third by-schedule position, while reserved
  appointments keep scheduled order.
- `docs/proposed-project.md:99,103,147-158,223,267`: posted bills gate patient
  payment; online checkout needs gateway configuration and onsite payment is
  available; doctor secretaries review medical requests, and doctors release
  documents to the mailbox after payment verification.
- `docs/proposed-project.md:49`: the public FAQ is now in the product scope of
  record. Its answers must be checked against that document's current
  behavior, not copied from this plan's revision 1 wording.
- `docs/proposed-project.md:69-71`: the new Emergency Care section grounds the
  emergency FAQ answer without needing unsupported hospital facts.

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
- Keep roughly thirteen questions in the three D11 groups. Every answer must be
  checked against the **current** `docs/proposed-project.md`; the revision 1
  answer wording is not copy to preserve (D3, D4, AC5). The content topics and
  required qualifications are:

  | Group | Question topic | Source and required qualification |
  | --- | --- | --- |
  | Booking | Account for online booking | `:21`: verified-email patient account; staff can register a walk-in without online access. |
  | Booking | Confirmation timing | `:128, :140, :188`: reserved by-appointment requests need secretary approval; same-day by-schedule bookings enter the queue immediately. Do not imply every booking waits for approval. |
  | Booking | Doctor choice | `:45, :130`: browse and review available doctors before booking. |
  | Booking | Cancellation | `:130`: eligible active appointments can be cancelled from Appointments. |
  | Your visit | Turn in queue | `:37, :41, :260`: queue position is visible; in-app alerts are the main notification channel. |
  | Your visit | Text alerts | `:41, :95`: only third place in the active queue and doctor cancellation; delivery needs configured SMS service and a valid Philippine mobile number. Never promise receipt. |
  | Your visit | Priority | `:141, :195`: secretary verifies each visit's claim; approved by-schedule claims take every third position, while by-appointment order stays scheduled. |
  | Your visit | Doctor cancellation | `:41, :95, :193`: appointment and in-app status update; SMS is attempted subject to delivery prerequisites. |
  | Your visit | Counter record link | `:21, :171-175`: patient requests linkage; OPD staff verify physical ID in person; email match alone never links records. |
  | Payments and documents | Online payment | `:99, :149-155`: posted bill and configured gateway are prerequisites; onsite payment remains possible. |
  | Payments and documents | When a bill is payable | `:147-158, :223`: draft charges are hidden until the secretary posts the final bill. |
  | Payments and documents | Medical document request | `:103, :158, :267`: request, secretary review and payment verification precede doctor release; released document appears in the mailbox. |
  | Payments and documents | Emergency use | `:69-71`: e-OPD is not emergency care or a substitute for medical advice; urgent or life-threatening concerns go to emergency services. Do not add any hospital-specific emergency facts. |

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
  group** (`:174`), styled like the `Sign In` link, with `hidden sm:inline-flex`
  so it stays out of the bar at 320px. **Do not add it to
  `PUBLIC_NAV_SECTIONS`** (D7).
- `PublicNavbar` mobile panel: include the same route `<Link>` after any
  section anchors. Keep the menu toggle and panel available below `sm` even
  when `sections=[]`, so the header FAQ link is accessible at 320px on `/`,
  `/terms`, `/privacy` and `/faq`. Let `showSections` control the section
  anchors and the breakpoint at which the menu closes, not whether the menu
  exists. At and above `sm`, the control-group FAQ link serves no-anchor pages;
  on the landing page the menu remains available until `lg` (D6, D7, AC7).
- Do not add a public header to `/payment-return` or change its checkout result
  flow solely for FAQ access (D14).

### Phase 4: Tests

Files: `tests/e2e/faq.spec.js` (new).

- `/faq` renders signed out, with exactly three group headings.
- Every question is a `<summary>`; a collapsed `<details>` hides its answer from
  the accessibility tree, and activating one by keyboard reveals it.
- The page names none of the forbidden hospital facts. Assert against hour,
  price, hospital-department, location and phone-number shapes, then manually
  read the answers for unsupported claims that a regex cannot catch.
- The landing footer and `LegalLinks` both expose a `/faq` link.
- At desktop width, the public header exposes an FAQ link on `/`, `/terms`,
  `/privacy` and `/faq`. At 320px, open the header menu on each of those four
  routes and assert its FAQ link is visible (AC7). `/payment-return` has no
  public-header requirement.
- Activating either the visible control-group link or the mobile-menu link
  navigates without a full page reload -- set a marker on `window`, click, and
  assert the marker survives (AC8).
- No horizontal overflow on `/faq` or its public header at 320px.
- Run the existing `landing-layout` and `auth-smoke` suites unchanged as the
  regression net.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `LegalShell` exported; optional `meta` prop defaulting to today's line | AC9 | `/terms` and `/privacy` render unchanged; `/faq` shows no effective-date line |
| T2.1 | T1.1 | `FaqPage.jsx` renders the shell with three `<section>` groups | AC2, AC9 | three-group-heading assertion |
| T2.2 | T2.1 | Each question is a `<details>`/`<summary>` row | AC3, AC4 | keyboard-expand assertion; collapsed answer absent from the accessibility tree |
| T2.3 | T2.1 | Roughly thirteen answers, each traceable to current `docs/proposed-project.md` | AC5 | forbidden-facts regex assertion; reviewer checks every answer against its cited source and the source-backed qualifications above |
| T2.4 | T2.1 | `/faq` route registered | AC1 | page renders signed out |
| T3.1 | T2.4 | `LegalLinks` gains FAQ; nav relabelled | AC6 | link assertion |
| T3.2 | T2.4 | Landing footer gains FAQ; nav relabelled | AC6 | link assertion |
| T3.3 | T2.4 | Header `<Link>` in the control group, outside `PUBLIC_NAV_SECTIONS` | AC7, AC8 | desktop header-link assertion on `/`, `/terms`, `/privacy`, `/faq`; no-reload assertion |
| T3.4 | T3.3 | Mobile menu remains available with `sections=[]` and contains FAQ `<Link>` | AC7, AC8 | at 320px, open the header menu on all four routes; FAQ visible and its navigation does not reload |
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
- Adding a public header or FAQ link to `/payment-return` (D14).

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
  - `git status --short -- client/src/App.jsx client/src/pages/FaqPage.jsx client/src/pages/legal/LegalPages.jsx client/src/components/common/LegalLinks.jsx client/src/pages/LandingPage.jsx client/src/components/navigation/PublicNavbar.jsx tests/e2e/faq.spec.js` and `git diff --stat --` with the same paths -- inspect both tracked and untracked FAQ files; this recovery branch also contains other feature work.
  - `npm run test` and `npm run db:validate` do not apply: no server or Prisma
    change. Say so; do not claim a pass.
- Manual, at 320, 390 and 1280:
  - `/faq` renders, groups divide, rows expand and collapse by keyboard alone.
  - The header FAQ link appears on `/`, `/terms`, `/privacy` and `/faq` at
    desktop width; navigating by it does not flash a full reload.
  - Below `sm`, the hamburger panel opens and contains FAQ on all four routes,
    including the pages with no section anchors. The menu link navigates
    without a full reload; the FAQ page and header do not overflow at 320px.
  - `/payment-return` remains the focused checkout result page without a
    public header (D14).
  - `/terms` and `/privacy` still show their effective-date line.

## Expert skills to apply

- None apply to this page plan. `document-module` concerns role/module
  documentation under `docs/modules/`; the ten `sdd-*` entries are workflow
  skills, and `project.md` has no override.

## Risks and stop points

- **The effective-date line.** `LegalShell` hardcodes
  `Effective date: … · Version 1.0`. Reusing the shell without making it
  optional would print a false claim on the FAQ. T1.1 is the fix, and the
  default must keep `/terms` and `/privacy` byte-identical.
- **AC5 is the one no test fully protects.** The regex catches the obvious
  cases, but a plausible-sounding invented sentence would pass every check.
  **The reviewer must read each answer against its cited line in the current
  `docs/proposed-project.md`.** The revision 1 appointment, priority, payment
  and guaranteed-SMS phrasing is stale. If an answer needs a fact the scope
  document does not state, omit that optional answer or request a source-of-
  truth decision before publishing it.
- **Header reachability below `sm`.** Hiding the bar FAQ link is valid only
  while the mobile menu stays accessible on pages with `sections=[]`. Footer
  links do not satisfy AC7. Regress this on all four header-bearing routes;
  leave `/payment-return` exempt (D14).
- **Do not put `/faq` into `PUBLIC_NAV_SECTIONS`.** It renders as a raw
  `<a href>`, which full-page-reloads and remounts the app, and it would not
  appear on pages passing `sections={[]}`. AC8 exists to catch exactly this.
- **Three existing assertions are load-bearing**: the 3-anchor count and two
  `.first()` locators in `landing-layout.spec.js`. Keep the FAQ link out of the
  sections nav and after the home link in DOM order.
- **The answers can go stale silently.** They restate behaviour documented
  elsewhere; if the system changes, no test catches the drift. Recorded as a
  spec follow-up.
- **Shared landing files.** The landing-portal feature also owns
  `LandingPage.jsx` and `PublicNavbar.jsx`. Finish, review and ship that feature
  before proceeding with FAQ work on those paths; do not let a FAQ-only change
  erase landing behavior (the one-feature-per-file workflow rule).
