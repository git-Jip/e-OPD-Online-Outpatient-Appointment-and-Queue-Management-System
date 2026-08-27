## Project Rules

Do not agree with the user by default. Critically evaluate ideas, decisions, strategies, documentation, and assumptions. Identify weak points, risks, trade-offs, gaps, and better alternatives before concluding.

## Project Source of Truth

Before making feature, API, database, UI, or documentation changes, read:

- docs/proposed-project.md

Treat this document as the project source of truth. If it conflicts with the existing implementation or a user request, surface the conflict before changing code.

## Documentation Revision Command

When the user says `revise project documentation`, `sync project documentation`, or asks to update project documentation, inspect the relevant implementation and then revise the affected documentation files instead of only reporting that changes are needed.

For source-of-truth changes, update `docs/proposed-project.md`. For implemented role or module changes, update the affected files under `docs/modules/`. If the user asks only to review, verify, audit, or check documentation, report discrepancies without editing unless the user explicitly requests revisions.

## Database Changes

Before finishing any feature or fix, always check whether the change affects the database schema, roles, permissions, statuses, enums, relationships, or persisted fields.

If a database change is needed:
- update the Prisma schema
- create or update the Prisma migration
- run database validation
- mention the migration in the final summary

If no migration is needed, explicitly say why.
