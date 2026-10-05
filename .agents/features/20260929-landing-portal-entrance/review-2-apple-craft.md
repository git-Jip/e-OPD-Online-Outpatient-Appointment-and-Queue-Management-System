---
artifact: review
schema: 1
feature: 20260929-landing-portal-entrance
revision: 1
status: pass
risk: standard
---

# Review 2: Apple craft

- Plan: `plan-2-apple-craft.md`, reapproved against spec revision 2 on 2026-10-05.
- Reviewer: independent Codex reviewer agent, separate from implementer.
- Baseline and scope: `f56ab2a2a9ffc4fdbd3f8dd1905b3ea2582a2464` to the final 26-path staged index. Plan 3 superseded the centred hero; plan 4 superseded six tiles with three; plans 6-7 superseded the phase-local CSS checksum. Those transitions are explicitly approved in the later plans.
- Expert skills: none matched; `document-module` does not cover this landing UI.

## Round 1 (2026-10-05)

- Verdict: **pass** for the cumulative final result.
- Reviewer checks: isolated staged snapshot `npm run lint`, `npm run build`, `npm run db:validate` passed; landing browser 16/16 and auth smoke 8/8 passed; `git diff --cached --check` passed. Three safe server unit suites passed after supplying localhost env. Full server integration suite was not run because it deletes local database fixtures and no server file changed. Skill mirror `-CheckOnly` failed on proven pre-existing index drift. See review 1 for exact commands and first-attempt env failure.

### Acceptance and task trace

| Plan task | Result and evidence |
| --- | --- |
| T1.1 | Hero was centred in this intermediate phase; approved plan 3 changed it to left alignment. Final AC2/AC3 tests pass at `landing-layout.spec.js:25,41`. |
| T1.2 | Three section heading blocks remain centred at `LandingPage.jsx:136,245,283,315`; alignment test `landing-layout.spec.js:80`. |
| T1.3 | Three ordered steps remain under centred heading at `LandingPage.jsx:280-307`; AC1 count passes. |
| T1.4 | Four prep rows, address and logo remain under centred heading at `LandingPage.jsx:311-341`; AC6 test passes. |
| T2.1 | Existing `LineIcon` imported and used in final three tiles at `LandingPage.jsx:3,265-266`; plan 4 approved the three-item merge. |
| T2.2 | Final three white tiles on grey band, with grey icon chips, at `LandingPage.jsx:242-277`; computed-style/icon test `landing-layout.spec.js:123`. |
| T2.3 | Layout-contract text at `LandingPage.jsx:8-56` describes final visual approach, with minor stale numerals noted in review 7. |
| T3.1 | CSS checksum held at this phase per `impl-2`; final CSS changes are exclusively the D10 public-header exception in plans 6-7, audited in review 7. |
| T3.2 | Final no-Unsplash and anchor tests pass at `landing-layout.spec.js:143,157,184`; full suite 16/16. |

Plan 2 claims no new acceptance criterion. AC1-AC7 and AC9 remain met in review 1; AC8 is owned by review 7. No blocker or major finding. The intermediate six-tile and centred-hero descriptions are historical, not requirements for the final approved design.

### Scope and limits

Final diff changes no dependency, server, schema, or module workflow. Real signed-in hero remains unverified; no database migration is needed.
