# Staging migration design and recovery

The source is local PostgreSQL; the target is a new Supabase project. There is no overlapping application traffic and no source-to-target row copy. Existing application readers and writers keep using local development until a separate deployment decision. The repository's 42 SQL migrations are the sole schema source of truth; Supabase's managed `auth` and `storage` schemas are not modified by this plan.

The staging connection is formed only in a short-lived local process from the password entered by the user. Prisma uses `DATABASE_URL` with TLS and the Supabase session pooler on port 5432. The password is not placed in a tracked file or passed on a command line. No service-role key is needed for this schema and bucket readiness step.

Forward path: verify an empty `public` schema and no `_prisma_migrations`; validate schema; inspect migration status; deploy once; verify 42 completed migrations and expected tables; run the idempotent system seed; verify five roles, eleven permissions, default role links, and zero patients or appointments. The private bucket is created separately through the dashboard and remains empty.

Retry path: a failed migration leaves the hosted project untouched until the migration record and SQL error are inspected. Do not run `migrate reset`, `db push`, a blanket `DROP SCHEMA`, or manually edit Prisma history. A seed retry is allowed only after confirming the existing rows match its definitions. An isolated replacement project is possible only through a new reviewed plan; deleting the failed project is not an automatic rollback. The local source and encrypted backups remain unchanged.

The branch baseline is `2d71a83f94aee089e3c7f265ad014a57c1162e97`; local unreviewed work in the primary checkout is excluded. The documented source backup and restoration proof are in `docs/SUPABASE_MIGRATION_SCOPE.md`.
