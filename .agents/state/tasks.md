# Tasks

One line per active feature. Details live in the feature folder. Move `done`
lines to `archive/YYYY-MM.md` at the start of each month.

| Feature | Status | Current plan | Owner | Updated | Checks |
| --- | --- | --- | --- | --- | --- |
| <!-- [20260101-example](../features/20260101-example/) --> | <!-- in-progress --> | <!-- 2 of 3 --> | <!-- implementer --> | <!-- 2026-01-02 --> | <!-- types pass, lint pass, test pass, build pass --> |
| [20260927-landing-minimal-orange](../features/20260927-landing-minimal-orange/) | implemented (unreviewed) | none - implemented directly | reviewer | 2026-09-27 | lint pass, build pass |
| [20260927-app-wide-apple-repaint](../features/20260927-app-wide-apple-repaint/) | implemented (unreviewed) | none - implemented directly, 6 phases | reviewer | 2026-09-27 | lint pass, build pass |
| [20260929-landing-portal-entrance](../features/20260929-landing-portal-entrance/) | spec-approved | none yet | planner | 2026-09-29 | not started |
| [20261002-payment-release-reverification](../features/20261002-payment-release-reverification/) | approved | 2 of 2 | implementer | 2026-10-02 | plan 1 and 2 review pass; lint, build, db:validate, test, test:e2e pass; live PayMongo return unverified |
| [20261002-patient-directory-archive](../features/20261002-patient-directory-archive/) | ready-for-review (plan 4, fix round 2) | spec r3; plans 1-4 built; reviews 1-4 all answered | reviewer | 2026-10-02 | lint, db:validate, build, test (19 suites, exit 0), test:e2e (8 passed). No schema change; no file over 500 lines. Review 4 findings all closed. Also fixed a pre-existing time-of-day flake in patient-flow.test.js (hardcoded 22:45 collided with the derived slot between 22:31 and 22:35) and removed 8 leftover fixture users from the local database. Residual archive race against walk-in and bill posting accepted, recorded in spec Follow-ups. Still unverified: the whole UI (manual-verification.md) and AC11 (needs real Clerk + MFA). Open question: five requireReverification removals in doctorModuleRoutes.js |
| [20261002-assisted-patient-account-setup](../features/20261002-assisted-patient-account-setup/) | spec-approved | none yet | planner | 2026-10-02 | spec and scope document updated; implementation not started |
