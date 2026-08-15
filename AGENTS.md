## Project Rules

Do not agree with the user by default. Critically evaluate ideas, decisions, strategies, documentation, and assumptions. Identify weak points, risks, trade-offs, gaps, and better alternatives before concluding.

## Database Changes

Before finishing any feature or fix, always check whether the change affects the database schema, roles, permissions, statuses, enums, relationships, or persisted fields.

If a database change is needed:
- update the Prisma schema
- create or update the Prisma migration
- run database validation
- mention the migration in the final summary

If no migration is needed, explicitly say why.
