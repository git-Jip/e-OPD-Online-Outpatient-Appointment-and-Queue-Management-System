# Prompts: Public FAQ page

Paste one block per new session, in order. Run the doctor before implementation.

This feature has one plan. Its phases are a review and commit split, not a build
order; Phase 2 is a usable stopping point if the diff runs long.

## Before you start (every session)

`pwsh` is not on PATH on this machine; Windows PowerShell runs the doctor.

```text
powershell -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261005-public-faq-page
```

Expect **one** failure, pre-existing and not yours:

```text
FAIL: project.md still contains template placeholder: <!--
```

It comes from the empty Skill overrides table at `.agents/rules/project.md:169`
and is present in `HEAD`. Any other failure means something regressed.

## Plan 1: Public FAQ page at /faq

```text
/sdd-implement .agents/features/20261005-public-faq-page/plan-1-faq-page.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261005-public-faq-page/plan-1-faq-page.md
```

After a pass:

```text
/sdd-ship .agents/features/20261005-public-faq-page/plan-1-faq-page.md
```

### Notes for the implementer

- **Six files may change, and no others:**
  `client/src/pages/FaqPage.jsx` (new),
  `client/src/App.jsx`,
  `client/src/pages/legal/LegalPages.jsx`,
  `client/src/components/common/LegalLinks.jsx`,
  `client/src/pages/LandingPage.jsx` (footer only),
  `client/src/components/navigation/PublicNavbar.jsx`,
  plus `tests/e2e/faq.spec.js` (new).
  **`client/src/styles.css` must not change.**
- **Invent nothing.** Every answer restates behaviour cited in the plan with a
  `docs/proposed-project.md` line number. No opening hours, consultation fees,
  departments, locations or contact numbers -- none of those exist in this
  repository and this is a real hospital's public site.
- **Do not put `/faq` into `PUBLIC_NAV_SECTIONS`.** That array renders raw
  `<a href>`, which full-page-reloads the SPA, and it is gated by
  `showSections`, which is false on `/terms`, `/privacy` and `/faq`. The header
  link is a `<Link>` in the right-hand control group.
- `LegalShell` hardcodes an effective-date line. Make it optional with a default
  that keeps `/terms` and `/privacy` **byte-identical**; the FAQ passes
  `meta={null}`.
- Keep the FAQ link **after** the home link in DOM order, and out of
  `nav[aria-label="Site sections"]`. Three existing assertions in
  `landing-layout.spec.js` depend on both.
- This tree carries seven unreviewed landing plans and nothing is committed, so
  `git revert` is not a rollback path. Copy the files you touch to the
  scratchpad first.

### Checks for this plan

```text
npm run lint
```

```text
npm run build
```

```text
npx playwright test tests/e2e/faq.spec.js tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js
```

```text
git diff --stat
```

`npm run test` and `npm run db:validate` do not apply: no server, Prisma or
server-test change. Record that they were not run.

## All in one session (optional)

Allowed: Standard risk, presentation only. The independent review is still the
gate -- a `/sdd-review` in the same session as the implementation does not count.
