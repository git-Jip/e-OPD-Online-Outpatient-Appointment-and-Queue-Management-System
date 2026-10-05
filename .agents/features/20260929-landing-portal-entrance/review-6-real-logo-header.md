---
artifact: review
schema: 1
feature: 20260929-landing-portal-entrance
revision: 1
status: pass
risk: standard
---

# Review 6: Full logo in the public header

- Plan: `plan-6-real-logo-header.md`, reapproved for spec revision 2 on 2026-10-05.
- Reviewer: independent Codex reviewer agent, separate from implementer.
- Baseline and scope: app `origin/main` at `f56ab2a2a9ffc4fdbd3f8dd1905b3ea2582a2464` to final staged landing diff. Plan 7 subsequently shrank this plan's intermediate 88/112px header to 72/88px and removed its adjacent e-OPD label, both approved by D10.
- Expert skills: none matched the project scan.

## Round 1 (2026-10-05)

- Verdict: **pass** for the final cumulative state.
- Reviewer checks: isolated staged lint/build/db:validate pass; landing browser 16/16, auth smoke 8/8, three safe server unit suites pass; staged diff check pass. Full server integration suite skipped because it deletes local fixtures. Skill mirror check fails for proven pre-existing index drift. Exact commands/results are in review 1.

### Acceptance and task trace

| Plan task | Result and evidence |
| --- | --- |
| T1.1 | `HospitalLogo` keeps `plated=true` default and adds bare rendering at `HospitalLogo.jsx:24-43`; the landing's plated caller remains at `LandingPage.jsx:341`. |
| T2.1 | Public navbar imports and renders the supplied full logo at `PublicNavbar.jsx:3,137-138`; browser logo test `landing-layout.spec.js:258` passes. |
| T2.2 | Duplicate hospital subtitle is absent from the final header; plan 7 also removed the adjacent e-OPD label with an accessible home-link name. |
| T3.1 | Final `--eopd-header-h` values 72/88px and base offset +1.5rem are at `styles.css:194,222,593-597`; AC2 viewport test passes. Intermediate 88/112px values were intentionally superseded by plan 7. |
| T4.1 | Full-logo and 320px overflow assertions pass at `landing-layout.spec.js:258,301`. |
| T5.1 | Legal mobile fit and public routes pass in `auth-smoke.spec.js`; the final default solid header and shared offset were inspected in source. Independent visual heading-clearance measurement was not repeated. |
| T5.2 | Landing 16/16 and auth smoke 8/8 pass, covering AC1-AC7/AC9 regressions. |
| T5.3 | Staged `styles.css` diff changes only two header-height values and the base header offset (plus explanatory comments); no palette, status, auth-height or module style tokens change. Final AC8 is reviewed in review 7. |

No blocker or major finding. The real artwork is reused without editing its crop constants or changing its asset. No schema, server, role or persisted-field change; no migration.
