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

Use the Supabase direct database connection URL for Prisma migrations when the
deployment network can reach it. On an IPv4-only network, use the Session
pooler URL from that project's Connect panel. Avoid running migrations against
a database that already has unmanaged tables unless the migration history is
checked first.

For local development, `npm run db:migrate` uses `prisma migrate dev`.
For a staging or production Supabase database, run the reviewed migration
history with `prisma migrate deploy` from `server/` instead:

```powershell
npx prisma validate
npx prisma migrate deploy
npx prisma generate
```

Use TLS for every hosted database connection. For certificate and hostname
verification, download the project's root certificate from Supabase Database
Settings and configure the client with `sslmode=verify-full` and `sslrootcert`.
The staging rehearsal in [SUPABASE_MIGRATION_SCOPE.md](SUPABASE_MIGRATION_SCOPE.md)
proved this with the Node database client, but full certificate verification
for Prisma's migration CLI through the Windows Session pooler remains open.
Resolve that before production migration; do not treat the staging run as a
production connection-security sign-off.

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
