---
artifact: review
schema: 1
feature: 20260929-landing-portal-entrance
revision: 1
status: pass
risk: standard
---

# Review 1: Portal-entrance layout

- Plan: `plan-1-portal-entrance-layout.md`, reapproved for spec revision 2 on 2026-10-05.
- Spec: `spec.md`, revision 2.
- Reviewer: independent Codex reviewer agent; I did not implement this feature.
- Baseline: `f56ab2a2a9ffc4fdbd3f8dd1905b3ea2582a2464` (app `origin/main`).
- Diff scope: the 26 paths in `git diff --cached`, including new plan, implementation, and test files. FAQ and other unstaged work are excluded. Plans 1-7 are reviewed as one final staged result; intermediate plan-1 geometry was superseded by approved plans 2-7.
- Expert skills: none matched this landing review. The scanned `document-module` skill concerns role/module documentation.

## Round 1 (2026-10-05)

- Scope reviewed: final staged landing snapshot and the plan-1 trace.
- Verdict: **pass**.

### Checks run by reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Pass, exit 0, isolated staged snapshot. |
| `npm run build` | Pass, exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Pass, exit 0, using the original localhost server env for schema validation. |
| `npm run test:e2e -- --config=playwright.review.config.js tests/e2e/landing-layout.spec.js` | Pass, 16/16 on isolated ports 4002/5175. |
| Same command for `tests/e2e/auth-smoke.spec.js` | Pass, 8/8. Temporary client env copy was removed after the run. |
| Three safe server unit scripts: `test:sms-unit`, `test:queue-order`, `test:appointment-check-in` | Pass after setting the original localhost env. The first attempt of two scripts failed only because the snapshot had no env; their reruns passed. |
| `git diff --cached --check` | Pass, exit 0. No server, schema, package or lockfile path is staged. |
| `./scripts/sync-skills.ps1 -CheckOnly` | Exit 1, `skill index drift detected`; proven present on `origin/main` and outside this diff. |
| `npm run test` | Not run: integration suites delete fixtures in the configured local database; no server code or schema changed. |

### Acceptance

| Criterion | Result and evidence |
| --- | --- |
| AC1 | Met: four sections and footer in `LandingPage.jsx:163,242,280,311,346`; browser test at `landing-layout.spec.js:69`. |
| AC2 | Met: both doors at `LandingPage.jsx:204-207`; 1280x720 viewport test at `landing-layout.spec.js:25`. |
| AC3 | Met: same pill geometry and font weight in `styles.css:381-394`; browser test at `landing-layout.spec.js:41`; the approved P2 choice allows different fills. |
| AC4 | Met: no Unsplash URL in staged client source; no-request browser test at `landing-layout.spec.js:143`. |
| AC5 | Met: the old nine feature/service items map once into three descriptions at `LandingPage.jsx:77-96`; see plan 4's absorption table. |
| AC6 | Met: preparation list and address at `LandingPage.jsx:311-341`; browser test at `landing-layout.spec.js:217`. |
| AC7 | Met: three hrefs at `PublicNavbar.jsx:10-13` match section ids; resolve and scroll tests at `landing-layout.spec.js:157,184`. |
| AC9 | Met: white/grey section backgrounds at `LandingPage.jsx:163,242-245,280,311-314`; tile-band computed-style test at `landing-layout.spec.js:123`. |
| AC8 | Final ownership is plan 7; see `review-7-logo-app-chrome.md`. |

### Task trace

| Plan task | Review evidence and disposition |
| --- | --- |
| T1.1, T1.2 | Doors and real photograph in the hero at `LandingPage.jsx:163-237`; approved plan 3 later moves photo beside text at desktop. AC2 test passes. |
| T1.3 | CDN helper and five placeholder plates absent; AC4 no-request test passes. |
| T1.4 | Closing CTA gone; four-section test passes. |
| T1.5 | Layout contract rewritten at `LandingPage.jsx:8-56`; small stale wording is noted in review 7. |
| T2.1 | One `#what-you-can-do` section with three merged tiles, and named process/preparation sections; AC1 and AC5 checked. |
| T2.2 | Address, plated logo and four preparation items preserved; AC6 test passes. |
| T2.3 | Three named anchors resolve and scroll; AC7 tests pass. |
| T2.4 | White/grey fields only; source and computed-style test checked. |
| T2.5 | Phase-local zero CSS/shared-component diff is historical; plans 6-7 made the exact D10 exception and own final AC8. |

### Findings and limits

No blocker or major finding. Final source has a few stale explanatory comments, recorded as a minor finding in review 7. Signed-in hero was not exercised with a real patient session; its unchanged role-path branch is inspected at `LandingPage.jsx:158-210`. A full server integration run was excluded for the database reason above.

### Scope

The staged app changes are limited to the landing page, the shared public header, named D10 logo surfaces, and their tests/docs. No database migration is needed because no schema, persisted field, role, or server path changes.
