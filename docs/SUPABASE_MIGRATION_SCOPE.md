# First Supabase staging migration scope

Date: 2026-10-11
Scope: first rehearsal in an isolated Supabase staging project

## Selected code baseline

- Migration branch: `SupabaseMigration`.
- Pinned starting commit: `2d71a83f94aee089e3c7f265ad014a57c1162e97` (`docs(sms): record live verification and cleanup`).
- The commit descends from `origin/main` and has the same `server/prisma` schema and migration files as `origin/main`. Its UI changes have recorded review and branch checks in `.agents/state/2026-10-10-protected-ui-verification.md`; the SMS verification record is in `.agents/state/2026-10-10-sms-integration-verification-plan.md`.
- This is the first **staging rehearsal** baseline. The unreviewed `fullSystemPolishing` checkout and its local changes are excluded. Remaining payment and protected-screen checks in `.agents/state/tasks.md` still govern any later real-patient launch.

## Move in the first rehearsal

1. Apply the repository's reviewed Prisma migration history to a fresh staging Postgres database. This creates the database structure; it does not copy rows from local Postgres.
2. Initialize only the application-owned system roles, permissions, and default role-permission links using `server/prisma/seed.js`, after the schema is in place.

Fictional test accounts and records belong to a separate, later stage that this
rehearsal does not authorize. That stage also needs controlled SMS, email, and
payment checks before those integrations are enabled.

## Do not move in the first rehearsal

- Local patients, personnel accounts, appointments, queues, bills, payments, notifications, audit logs, reports, backups, or other operational rows.
- Local medical-request documents, exports, or backup files.
- Local Clerk identities or development integration keys.
- Rows created by `server/prisma/demo-seed.js`. That script creates patients and appointments with phone values; it is not the source for this migration.

## Decision reserved for a later stage

Whether any existing patient or hospital records should enter production is undecided. Before a real-data transfer, identify the authoritative source, obtain hospital authorization, map Clerk identities and file references, prepare a tested backup and restore path, and approve a separate migration and cutover plan. No real-data transfer is implied by the staging rehearsal.

## Source inventory and backup proof (step 3, 2026-10-11 local time)

The source inspected was the **local** development database `localhost:5433/e_opd` in the primary checkout. No Supabase connection was used. PostgreSQL is 17.10; the database occupied 13,833,907 bytes and had 34 public tables. Its only installed extension was `plpgsql` 1.0. All 40 recorded Prisma migrations were complete, with no unfinished migration. The pinned migration branch has 42 migration directories; the two not yet applied to this local database are `20261006060341_add_patient_account_pairing` and `20261008090000_add_registration_pairing_provenance`.

The restored database snapshot contained 40 users, 18 patient profiles, 45 appointments, 23 queue entries, 22 medical requests, 25 payments, 286 notifications, and 841 audit entries. These are aggregate verification counts only; no record contents were read for this inventory.

The primary checkout's `server/storage/medical-requests/` held 20 files totaling 7,800,788 bytes. It also held one 206-byte generated export. One older database backup dated 2026-08-04 existed but was not verified. The generated export and older backup are outside the first staging migration scope.

### Fresh protected backups

Both new files are in the primary checkout's ignored `server/storage/backups/` directory, not in Git or the `SupabaseMigration` worktree:

| Backup | File | Bytes | SHA-256 | Verification |
| --- | --- | ---: | --- | --- |
| PostgreSQL | `e-opd-database-2026-10-10T17-57-37-052Z.dump.enc` | 251,687 | `36246842c6a28c4398bd397d7c15cab03512d290afa382540f186d893a55439d` | App backup completed; checksum and archive list passed; restored to a separate local database with 34 tables and 40 migrations. |
| Medical files | `e-opd-medical-files-2026-10-10T17-59-38-243Z.tar.enc` | 7,817,764 | `371bdefb30fc8270fd69cfa6857d1f3a1eceec9558ea9286f0314943fa943775` | Decrypted, extracted, and matched all 20 source files by relative path, size, and SHA-256. |

The database backup is the app's `EOPDBAK1` encrypted format and created a local backup record and audit entry. The medical-file snapshot is a separate AES-256-GCM encrypted tar archive with `EOPDFIL1` magic, followed by a 12-byte IV, a 16-byte authentication tag, and ciphertext. Its key is SHA-256 of `e-opd-medical-files-backup:` followed by the local backup key material. There is no reusable file-archive restore command in the repository yet.

`BACKUP_ENCRYPTION_KEY` was not configured locally, so **both** fresh backups depend on the current local `JWT_SECRET` through their respective key derivations. Keep that secret available in a secure location until a separately managed backup key and recovery procedure are established; do not put it in Git or this document.

Both backups currently reside on the same computer as the source. No off-device copy was made; one is needed before any real-data cutover.

The first disposable database restore stopped because PostgreSQL had already created a `public` schema. A retry using `pg_restore --clean --if-exists` succeeded. The first medical archive attempt stopped before writing a backup because the encryption tag was read too early; the corrected attempt succeeded. Both failed attempts removed their temporary files. After verification, the disposable restore databases remaining count was zero and the temporary plaintext dumps and extraction were removed.

## Step 4: isolated staging rehearsal

The staging target is a **new**, separately named Supabase project in the existing Free organization. Use Singapore (`ap-southeast-1`), the default Postgres engine, a strong new database password, disabled Data API, and disabled automatic table exposure. Do not connect GitHub or make the medical document bucket public. The existing paused Supabase project is unrelated and must remain untouched. If Supabase asks for a paid upgrade, stop before accepting it.

### Staging preparation observed on 2026-10-11

- The user created the separate Free project `e-opd-staging` (`cvztirltawmexeaymcht`), and its dashboard reported **Healthy** in Singapore. No GitHub repository was connected.
- A read-only SQL query before migration found **0** public tables, **no** `_prisma_migrations` table, and **0** medical document buckets.
- The `e-opd-medical-requests` bucket was then created. Its settings showed **Public bucket off**, and its contents were empty. No document was uploaded.
- The Data API remained disabled; the dashboard's connection panel warned that client-library database queries require it. The app's Prisma database path uses a Postgres connection instead.
- The local direct database hostname resolved to IPv6 but a TCP connectivity check failed. The documented Supabase session pooler at `aws-0-ap-southeast-1.pooler.supabase.com:5432` passed the TCP check. The database password has not been placed in this document or Git.
- The user supplied the staging database password through a temporary loopback-only local form. It was passed to the migration and seed processes without being written to this repository or printed in their output.

### Staging rehearsal result on 2026-10-11

- Prisma validation passed. `prisma migrate status` initially reported all 42 migrations pending, and `prisma migrate deploy` applied all 42 successfully. A read-only database check then found 42 completed migrations and 35 public tables, including `Role` and the actual patient table, `PatientProfile`.
- The first post-migration check stopped before seeding because it incorrectly expected a table called `Patient`. A later seed attempt stopped on a Node TLS certificate error. Supabase's published root certificate was downloaded from the project's Database Settings page; an independent Node TLS check verified the pooler certificate and hostname. A further status command could not use the certificate path with Prisma's schema engine, so the final seed preflight used verified-TLS `psql` queries instead. One password entry was rejected and no seed ran on that attempt.
- The final `npm run seed` exited successfully. Read-only checks found 5 roles, 11 permissions, 17 role-permission links, 0 users, 0 patient profiles, 0 appointments, and 1 private `e-opd-medical-requests` bucket. No local rows or medical files were copied; `seed:demo` was not run.
- The schema migration used TLS with `sslmode=require`. The system seed and its database checks used Supabase's root certificate with `verify-full`. Full certificate verification for the Prisma migration CLI through this Windows session-pooler configuration remains to be resolved before production use.
- No database reset, schema drop, local-source change, application deployment, commit, or push was performed.

### Prisma CLI certificate follow-up on 2026-10-12

- This follow-up used the same fixed staging Session pooler target and Prisma
  7.10.0 CLI. It ran only read-only `prisma migrate status`; it did not rerun
  `migrate deploy`, seed data, or change the schema. The staging password entered
  through a one-use loopback form was used by the local preflight and Prisma
  child processes; it was not saved in the repository or printed in output.
- A separate PostgreSQL client first verified the published Supabase Root 2021
  CA fingerprint (`700723581420DD1AC98FD7E9AC529F0EF210EADCAF87FC868A3AD7D114C2F3B7`),
  authorized TLS, the fixed staging connection target, and 42 completed
  migrations. The pooler reports `current_user = postgres` even though the
  login username includes the staging project reference. The first preflight
  incorrectly expected those two names to match and stopped before invoking
  Prisma; the corrected preflight passed.
- With `sslmode=require`, `sslcert` pointing to that CA, and
  `sslaccept=strict`, Prisma status exited 0 and reported 42 migrations with
  the schema up to date. The same command and target with an unrelated valid
  CA exited 1 with Prisma's generic `Schema engine error`. The only changed
  connection parameter was the CA file, so this is evidence that the CLI
  enforced certificate trust.
- A separate local PostgreSQL TLS mock used a test CA and a certificate valid
  for `127.0.0.1` only, with a deliberately invalid database password. Both
  `127.0.0.1` and `127.0.0.2` reached the same IPv4 listener and began TLS.
  Under the same CLI TLS parameters, the matching address sent PostgreSQL
  startup data once; the mismatched address sent none. Prisma displayed the
  same generic error for both mock cases, so the observed startup-data
  difference is the hostname-validation evidence.
- The previously open **staging CLI** certificate and hostname verification gap
  is resolved for this pinned CLI and Session pooler route. The original 2026-10-11
  schema deployment still used `sslmode=require`; this follow-up does not
  retroactively change that historical run. The actual production host, CA,
  access route, migration history, and backup/cutover gates remain unverified.

The Prisma CLI configuration follows the [Prisma PostgreSQL connector
documentation](https://docs.prisma.io/docs/orm/core-concepts/supported-databases/postgresql)
and its [strict certificate option](https://docs.prisma.io/docs/orm/v6/overview/databases/postgresql).
Supabase's [connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres)
distinguishes encryption from certificate and hostname verification.

### Forward sequence and stop points

1. Confirm the new project reference and that its `public` schema has no e-OPD tables or `_prisma_migrations` history. Supabase-owned schemas may already have their own tables; do not clear or modify them.
2. Obtain a staging-only Postgres connection for Prisma. Keep its password in an ignored local environment or secure secret store, never in Git, chat, screenshots, command output, or a client `VITE_` variable. Use TLS. A direct connection is preferred for migrations; if the local network cannot reach its IPv6 host, use the project session pooler after confirming its documented migration support.
3. From this branch's `server/`, run `npx prisma validate` and inspect `npx prisma migrate status`. If the target is not fresh or migration history differs, stop; do not baseline or reset it automatically. Run `npx prisma migrate deploy` once against this staging target, then verify the recorded migration count and schema objects. Never use `prisma migrate dev` against Supabase.
4. With a staging-only `JWT_SECRET` and the same staging `DATABASE_URL`, run `npm run seed` once. The current seed calls `ensureSystemRoles()`; it creates/upserts only system roles, permissions, and their default links. Verify those counts and confirm operational tables still have zero rows. Do not run `seed:demo`.
5. Create only a private `e-opd-medical-requests` Storage bucket. Confirm `public = false`. Keep the service-role key in a server-only secret store; do not put it in the frontend or local development checkout. Do not upload local medical files.
6. Record command exit codes, migration count, bucket privacy, the presence/absence of non-system rows, and any mismatch. Fictional application tests are a later controlled check; SMS, email, and payments stay disabled or in test mode.

### Rollback and retry

- Before the first schema command, a fresh empty project can be left idle if access or configuration checks fail. Do not reuse an ambiguous or populated project.
- `prisma migrate deploy` is resumable only after inspecting `_prisma_migrations` and the failed migration. Never use `migrate reset`, `db push`, manual migration-row edits, or a blanket schema drop on this hosted project.
- If a migration fails, stop writes, capture the failing migration name and non-secret error, and repair or replace the isolated staging project under a separately reviewed plan. Keep the local source database and its encrypted backups unchanged.
- `npm run seed` is designed to be repeatable through upserts, but retry only after verifying no unexpected rows or permission changes were introduced.
- A bucket failure leaves database schema in staging for diagnosis; do not delete the database or its project as an automatic rollback. Remove only individually identified disposable staging objects after a separate review.

## Boundary

This document covers a schema-only staging rehearsal. It does not authorize copying local rows or files, creating live Clerk identities, sending messages, taking payments, deploying the app, or moving production traffic. Production cutover and any real-data transfer need a separate decision and plan.
