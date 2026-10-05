---
artifact: review
schema: 1
feature: 20260929-landing-portal-entrance
revision: 1
status: pass
risk: standard
---

# Review 7: Full logo in named app chrome

- Plan: `plan-7-logo-app-chrome.md`, revision 3, reapproved for spec revision 2 on 2026-10-05.
- Reviewer: independent Codex reviewer agent, separate from implementer.
- Baseline: app `origin/main` at `f56ab2a2a9ffc4fdbd3f8dd1905b3ea2582a2464`.
- Diff scope: full 26-path staged landing snapshot, including new artifacts/tests. Unstaged FAQ and other feature work are excluded. App paths are `LandingPage`, `PublicNavbar`, `HospitalLogo`, `AuthLayout`, `DashboardLayout`, `PwaExperience`, and `styles.css`; no other module body, auth logic, server, schema, package or lockfile path is staged.
- Expert skills: none matched the project scan. Untagged `document-module` is for role/module documentation, not this landing and logo review.

## Round 1 (2026-10-05)

- Verdict: **pass**. No blocker or major finding.

### Checks run by reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Pass, exit 0, isolated staged snapshot. |
| `npm run build` | Pass, exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Pass, exit 0, with original localhost env. |
| `npm run test:e2e -- --config=playwright.review.config.js tests/e2e/landing-layout.spec.js` | Pass, 16/16. |
| Same command for `tests/e2e/auth-smoke.spec.js` | Pass, 8/8 with temporary client env copied into snapshot and then removed. |
| `npm --prefix server run test:sms-unit`, `test:queue-order`, `test:appointment-check-in` | Pass after setting the localhost env. First attempt of SMS/check-in failed due missing snapshot env; reruns passed. |
| `git diff --cached --check` | Pass, exit 0. |
| `./scripts/sync-skills.ps1 -CheckOnly` | Exit 1: `skill index drift detected`. The skill index/mirror files have zero diff from `origin/main`; this failure is pre-existing. |
| `npm run test` | Not run: integration tests delete fixtures in a mutable local database, and this diff has no server/schema changes. |

### Acceptance

| Criterion | Result and evidence |
| --- | --- |
| AC8 | Met in the staged source: supplied `logo-full.webp` is reused via `HospitalLogo.jsx:24-43` in public header `PublicNavbar.jsx:137-138`, sign-in header `AuthLayout.jsx:74`, dashboard sidebar `DashboardLayout.jsx:974`, and offline screen `PwaExperience.jsx:44`. Public home link has an accessible name at `PublicNavbar.jsx:137`, tested at `landing-layout.spec.js:280`. Update toast retains `BrandMark` at `PwaExperience.jsx:145`. Staged diff has no module-content, palette, typography, status, workflow, server or schema edit. |
| AC1-AC7, AC9 | Met as reviewed in review 1; final 16/16 landing suite passes. |

### Decision audit

| Decisions | Final staged evidence |
| --- | --- |
| D1-D2 | Standard-risk public presentation; two account doors at `LandingPage.jsx:198-210`. |
| D3-D4 | Theme tokens and six modules' content/workflows are unchanged; the hero uses the one supplied hospital photograph at `LandingPage.jsx:6,223-237`. |
| D5-D7 | Doors appear before the subordinate photo in source order, exactly four content sections remain, and the old closing CTA is absent; browser tests at `landing-layout.spec.js:25,69` pass. |
| D8-D9 | Three current section anchors at `PublicNavbar.jsx:10-13`; equal-geometry hero doors pass `landing-layout.spec.js:41,157,184`. |
| D10 | Full logo appears only in the four named surfaces, with approved compact public header and no adjacent e-OPD label; the toast keeps its compact mark. |

### Task trace

| Plan task | Result and evidence |
| --- | --- |
| T1.1 | 48/56px public logo, no adjacent e-OPD text, accessible home link at `PublicNavbar.jsx:137-138`; browser tests `landing-layout.spec.js:258,280` pass. |
| T1.2 | 72/88px header values at `styles.css:194,222`; 1280x720 doors remain in viewport. |
| T2.1 | Full logo in unchanged-height auth bar at `AuthLayout.jsx:67-78`; `/login` logo test `landing-layout.spec.js:292` and auth smoke 8/8 pass. |
| T3.1 | Sidebar uses full logo at `DashboardLayout.jsx:974`. A browser-only mocked auth/security render at 1365x850 shows it fits the 320px sidebar with no clipping or label overlap. Real Clerk signed-in flow remains unverified. |
| T3.2 | Offline screen uses full logo at `PwaExperience.jsx:44`. Built staged-snapshot offline captures at 1280x800 and 375x812 show the lockup centered without clipping. |
| T4.1 | Logo floor, accessible-name and auth-logo assertions at `landing-layout.spec.js:258-299` pass. |
| T5.1 | Final landing 16/16 and auth smoke 8/8 pass; legal pages fit mobile viewport in auth smoke. |
| T5.2 | Final staged changed-file list and CSS diff satisfy D10's named scope; PWA toast stays compact; module body and behavior unchanged. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | minor | Some explanatory comments still describe superseded phase values: `py-20`, six tile icons, the old About block, a 20px mobile header growth, and every landing test loading `/`. Runtime code/tests use the approved final values. | `client/src/pages/LandingPage.jsx:20,41`; `client/src/components/common/HospitalLogo.jsx:5`; `client/src/styles.css:594`; `tests/e2e/landing-layout.spec.js:6,121,257` | Bring those comments into line with final three-tile, `py-14`, current header, and `/login` test state during a later documentation tidy-up. |

### Manual and operational limits

The offline captures are direct offline-render evidence. The sidebar capture uses mocked authentication/security hooks for layout only; no real signed-in Clerk session or role workflow was exercised. Signed-in hero and screen-reader navigation remain unverified. Plan 7's low-risk direct component swaps and the inspected source are sufficient for this review verdict; do not describe the missing real-session checks as passed. The user's U10 choice accepts a smaller public wordmark. No database migration is needed because no schema, role, permission, status, relationship or persisted field changed.
