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

Use TLS with certificate and hostname validation for every hosted database
connection. Download the target project's root certificate from Supabase
Database Settings. The runtime Node/PostgreSQL driver uses `sslmode=verify-full`
with `sslrootcert`. Prisma's migration CLI uses a separate connection path:
for the pinned Prisma 7 CLI, include
`sslmode=require&sslcert=<URL-encoded absolute CA path>&sslaccept=strict`
in its server-only database URL. Keep the password and full URL out of Git,
logs, screenshots, and client environment variables. `sslmode=require` alone
only requires encryption and is insufficient for certificate verification.

The [staging follow-up](SUPABASE_MIGRATION_SCOPE.md#prisma-cli-certificate-follow-up-on-2026-10-12)
verified this CLI configuration on the Windows Session pooler with read-only
`prisma migrate status`: the supplied Supabase CA succeeded, an unrelated CA
failed, and a local hostname-mismatch control stopped before PostgreSQL startup.
That verifies this CLI version and staging route. Before a production migration,
repeat a read-only target, certificate, hostname, and migration-history
preflight against the actual production connection; the staging result is not
a production connection-security sign-off.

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
