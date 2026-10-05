# Tasks

One line per active feature. Details live in the feature folder. Move `done`
lines to `archive/YYYY-MM.md` at the start of each month.

| Feature | Status | Current plan | Owner | Updated | Checks |
| --- | --- | --- | --- | --- | --- |
| <!-- [20260101-example](../features/20260101-example/) --> | <!-- in-progress --> | <!-- 2 of 3 --> | <!-- implementer --> | <!-- 2026-01-02 --> | <!-- types pass, lint pass, test pass, build pass --> |
| [20260927-landing-minimal-orange](../features/20260927-landing-minimal-orange/) | implemented (unreviewed) | none - implemented directly | reviewer | 2026-09-27 | lint pass, build pass |
| [20260927-app-wide-apple-repaint](../features/20260927-app-wide-apple-repaint/) | implemented (unreviewed) | none - implemented directly, 6 phases | reviewer | 2026-09-27 | lint pass, build pass |
| [20260929-landing-portal-entrance](../features/20260929-landing-portal-entrance/) | spec-approved | none yet | planner | 2026-09-29 | not started |
| [20261002-payment-release-reverification](../features/20261002-payment-release-reverification/) | done; live return check pending | 2 of 2 reviewed and committed | implementer | 2026-10-05 | Independent plans 1-2 review pass; final lint, build, db:validate, all server suites, and Playwright 8 pass; live PayMongo return unverified. |
| [20261003-payment-checkout-integrity](../features/20261003-payment-checkout-integrity/) | done; operational checks pending | spec r2; plans 1-4 independently reviewed and committed | implementer | 2026-10-05 | Final `npm run check` exit 0: lint, build, db:validate, all server suites, Playwright 8. Disposable migration/backfill and rollback proof passed locally. Live PayMongo test mode and protected signed-in secretary/patient UI remain unverified; see plan reviews. |
| [20261003-appointment-slot-integrity](../features/20261003-appointment-slot-integrity/) | done; protected UI check pending | spec r2; plans 1-2 independently reviewed and committed | implementer | 2026-10-05 | Focused interval, booking API, and availability tests passed; final `npm run check` exit 0 with Playwright 8. Signed-in patient scheduler rendering remains unverified. |
| [20261002-patient-directory-archive](../features/20261002-patient-directory-archive/) | done; protected UI checks pending | spec r5; plans 1-9 reviewed, reviews 5-9 pass and committed | implementer | 2026-10-05 | Independent focused directory-active, directory-race, admin-utils, lint, build, db:validate passed; final `npm run check` exit 0, including all server suites and Playwright 8 passed. Signed-in directory/admin navigation, keyboard behavior, and real Clerk MFA (AC11) remain unverified in `manual-verification.md`. |
| [20261002-assisted-patient-account-setup](../features/20261002-assisted-patient-account-setup/) | spec-approved | none yet | planner | 2026-10-02 | spec and scope document updated; implementation not started |
