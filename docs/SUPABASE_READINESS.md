# Supabase Readiness

This project can keep local development on local PostgreSQL and local file
storage while preparing production to use Supabase Postgres and Supabase
Storage.

## Current Approach

- Prisma remains the database migration tool.
- Medical request document metadata stays in Postgres.
- Medical request document files can use either:
  - `local` storage for development
  - `supabase` storage for deployment

The storage driver is selected by `STORAGE_DRIVER`.

## Environment Variables

For local development:

```env
STORAGE_DRIVER="local"
```

For Supabase Storage:

```env
STORAGE_DRIVER="supabase"
SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE_KEY"
SUPABASE_STORAGE_BUCKET="e-opd-medical-requests"
SUPABASE_SIGNED_URL_TTL_SECONDS=300
```

Use the service role key only on the server. Never expose it in the client app.

## Supabase Storage Setup

Create a private bucket named:

```txt
e-opd-medical-requests
```

The bucket must not be public. The server reads and writes files using the
service role key, then streams authorized downloads through the backend.

## Database Setup

Use the Supabase direct database connection URL for Prisma migrations. Avoid
running migrations against a database that already has unmanaged tables unless
the migration history is checked first.

Set `MIGRATION_DATABASE_URL` to the direct project URL with
`?schema=public&sslmode=require`. Keep the application `DATABASE_URL` separate.
The existing `db:migrate` command runs `prisma migrate dev` and is for local
development only. For a reviewed Supabase migration, run:

```powershell
npm.cmd run db:validate
node scripts/deploy-schema.mjs --status --project-ref YOUR_PROJECT_REF
# After reviewing migration history and backup, set SCHEMA_MIGRATION_CONFIRM to YOUR_PROJECT_REF:
node scripts/deploy-schema.mjs --apply --project-ref YOUR_PROJECT_REF
npm.cmd run db:generate
```

## Required Safety Checks

Before using Supabase for real hospital data:

- Confirm all Prisma migrations apply cleanly.
- Confirm the storage bucket is private.
- Confirm the service role key is server-only.
- Test doctor upload, replacement, removal, release, and patient download.
- Test that a patient cannot download another patient's document.
- Test that a secretary cannot access another doctor's request.

## Production Warning

Local file storage is for development only. A deployed server can lose local
files during restarts, redeployments, or host migration. Use Supabase Storage
or another private object storage provider for real deployments.
