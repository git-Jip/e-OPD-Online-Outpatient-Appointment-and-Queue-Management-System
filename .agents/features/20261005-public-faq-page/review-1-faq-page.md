---
artifact: review
schema: 1
feature: 20261005-public-faq-page
revision: 2
status: pass
risk: standard
---

# Review 1: Public FAQ page

- Plan: `plan-1-faq-page.md`, revision 2, approved by the user.
- Spec: `spec.md`, revision 2, approved by the user.
- Implementation: `impl-1-faq-page.md`, revision 2 recovery addendum.
- Reviewer: independent `faq_formal_reviewer` agent; I did not implement this feature.
- Baseline: `2b01f9b71b85df7c65077bcb1d722a52648e0bb2` (reviewed landing commit).
- Diff scope: `git diff --cached` against that baseline, including newly added FAQ files. Unrelated untracked patient-feature plans and unstaged task-row changes were excluded. The staged FAQ diff has 13 paths, including its spec, plan, report, scope document, application code and browser tests.

## Round 1 (2026-10-05)

- Scope reviewed: all four phases of plan 1.
- Verdict: **pass**. No blocker or major findings.
- Expert skills: `sdd-review`. The folder scan found `document-module` absent from the generated index; it applies to `docs/modules/` role/module documentation, not this public FAQ review. No other expert skill matched.

### Checks run by the reviewer

The staged index was exported with `git checkout-index --all --force --prefix=...` to an isolated temporary snapshot with dependencies. The temporary Playwright configuration used ports 4002/5175. It was not staged. A local `DATABASE_URL` was supplied through `DOTENV_CONFIG_PATH`; the local client `.env` was copied into the temporary snapshot only for the auth smoke suite and then removed, with absence verified. No secret was copied into the repository.

| Command/check | Result |
| --- | --- |
| `git diff --cached --check` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Pass, exit 0 after supplying the local database URL. Initial attempt without that environment variable failed before validation; this was snapshot configuration, not a schema error. |
| `npx playwright test --config=playwright.review.config.js tests/e2e/faq.spec.js` | Pass, 9/9. |
| Same command for `tests/e2e/landing-layout.spec.js` | Pass, 16/16. |
| Same command for `tests/e2e/auth-smoke.spec.js` | Pass, 8/8 with local client configuration. Initial attempt without `client/.env` passed 6/8; the suite reads that file directly and the two failures displayed the unconfigured sign-in state. |
| Temporary Playwright check at 640, 768, 900 and 1023px on `/`, `/terms`, `/privacy`, `/faq` | Pass, 1/1 test covering all 16 combinations: FAQ visible, no document or header overflow, no logo/FAQ overlap, and controls in one row. The temporary test was removed after the run. |
| `./scripts/sync-skills.ps1 -CheckOnly` | Fails with `skill index drift detected`. `.agents/skills`, `.claude/skills` and the script are unchanged from `origin/main`; the omitted `document-module` index/mirror entry predates this branch. Unrelated to the FAQ diff. |

`npm run test` was not run: it includes server integration suites that mutate fixtures in the configured local database. This FAQ diff changes no server, Prisma, dependency or migration file. The database schema, roles, permissions, statuses, relationships and persisted fields are unchanged; no migration is needed. A real screen reader, signed-in production session and live SMS/payment integrations were not exercised.

### Acceptance and task traceability

| Criterion / tasks | Result and evidence |
| --- | --- |
| AC1 / T2.4 | Met: public `/faq` route in `client/src/App.jsx:65`; signed-out page test passed. |
| AC2 / T2.1 | Met: three group headings in `client/src/pages/FaqPage.jsx:19-113`; exact-heading test passed. |
| AC3-AC4 / T2.2 | Met: native `<details><summary>` rows in `FaqPage.jsx:124-139`; keyboard expand/collapse, focus outline and accessibility snapshot test passed. |
| AC5 / T2.3 | Met: all 13 answers in `FaqPage.jsx:23-110` were read against the current `docs/proposed-project.md`: account/walk-in `:21`, booking/doctor/cancellation `:128-130`, queue/SMS/priority `:37-41, :95, :141, :192-195`, record link `:171-175`, payment `:99, :147-158, :223`, document preparation/payment/release `:103, :163-165, :267`, and emergency care `:69-71`. The test also examines closed answers with `textContent()`. No hospital hours, fee amount, department list, location or contact number is stated. The emergency instruction is generic, without a hospital-specific claim. |
| AC6 / T3.1-T3.2 | Met: FAQ appears in `LegalLinks.jsx:14-16` and `LandingPage.jsx:368-370`; accessible nav label is `Public pages`; link test passed. |
| AC7 / T3.3-T3.4 | Met: desktop `<Link>` is outside the section-anchor array, and the mobile panel contains a route `<Link>` in `PublicNavbar.jsx:175-191,219-265`. FAQ is visible on all four header-bearing routes at desktop and 320px; the additional 640-1023px check passed. `/payment-return` remains exempt and its route/header flow is untouched. |
| AC8 / T3.3-T3.4 | Met: desktop and mobile no-reload marker checks passed. |
| AC9 / T1.1-T2.1 | Met: `FaqPage.jsx:118-123` reuses exported `LegalShell` from `LegalPages.jsx:9-33`; FAQ omits the effective-date line while `/terms` retains it. Shared-shell test passed. |
| AC10 / T4.1 | Met: `/faq` has no horizontal overflow at 320px; browser test passed. |
| AC11 / T5.1 | Met: staged landing diff only changes the footer and a comment; `LegalPages.jsx` changes the shell export and optional meta, not the legal body. Landing suite 16/16 and auth smoke 8/8 passed. |

### Findings and scope

No blocker, major or minor findings in the staged FAQ implementation. `FaqPage.jsx` is 143 lines; `PublicNavbar.jsx` is 271 lines and `LegalPages.jsx` is 425 lines, all below the 500-line limit. No new dependency, server file, Prisma file, style file, legal body or landing content section is in the staged diff. The source-document additions describe the FAQ and generic emergency limitation, and clarify the medical-document sequence used by the answer. Existing `.legal-document` colour/weight drift remains as D9 directs.

The plan and prompts retain a historical note saying the landing work is unreviewed and no commit exists (`prompts.md:68-70`); the plan's current dependency and the implementation recovery addendum accurately identify the committed landing baseline. This historical handoff note has no runtime or acceptance effect but should be refreshed if the prompt is reused.

Next step: `/sdd-ship` this approved FAQ plan, staging only its reviewed paths plus this review and its task row.
