# Handoff

After user approval, implement `.agents/features/20261016-patient-signup-registration/plan-1-patient-signup-flow.md` against spec revision 1. Work only in the `patient-signup` worktree. Run the focused auth checks, lint, and build. Record actual results in `impl-1-patient-signup-flow.md`, then have a separate reviewer review the diff, spec, and plan. Do not commit or push without a separate user request.

## Next step — Plan 2

After user approval, implement `.agents/features/20261016-patient-signup-registration/plan-2-patient-details-before-clerk.md` against spec revision 4 in the same isolated worktree. Keep a 30-minute tab draft through Clerk verification, save it through the verified Patient profile endpoint, and preserve `/signup/continue` for personnel invitations. Provide two-column Patient fields on wide screens and back navigation that keeps entered details. Run the listed focused checks, write `impl-2-patient-details-before-clerk.md`, and obtain independent review. Do not commit, push, or touch a hosted database.
