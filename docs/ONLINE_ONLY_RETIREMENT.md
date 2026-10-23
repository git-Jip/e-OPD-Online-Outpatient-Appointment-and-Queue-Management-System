# Online-only database retirement

The 2026-10-23 cleanup removes operational browser-offline and clinic LAN code.
PWA installation, a shell-only cache, the update prompt, and the connection
screen remain. Every clinical, queue, payment and account action needs the API.

## Preserved data

Existing patient records, diagnoses, payments, identity/MFA settings, audit
history, encrypted vaults, standalone clinic databases and backups are not
deleted. The Prisma Offline and LAN models remain as archived evidence. All
historical cloud and local migration files and feature specifications remain.

## Before database retirement

Migration `20261023010000_retire_operational_offline` is transactional and has a
companion `rollback.sql`. This task tests it only on disposable loopback
databases. It does not authorize applying it to a live installation.

For a live rollout, first inventory all local appliances, browser vaults and
unsent work; stop old application instances, workers and local devices; and take
a verified backup. Do not serve old and online-only application versions together.
SQL cannot discover a disconnected device's unsent journal.

The migration refuses any retained LAN fence, unresolved ownership/write/work/
gateway evidence, pending old offline work, active preparation/grant, or active
maintenance. A refusal changes nothing. Do not delete records or disable checks
to force success; those installations need a separately reviewed recovery.

On success the migration disables only the 75 LAN guard triggers attached to
25 ordinary tables, preserves their definitions, and seals all 34 retained
operational tables against insert, update, delete and truncate, including
replica-mode writes. The old barrier functions return an explicit retired error.
Normal online transactions no longer depend on LAN authority or evidence.

## Backup restore

The application checks the authenticated backup's PostgreSQL archive listing
before destructive restore. A compatible archive must contain the retirement
function and each expected table-specific evidence seal, with no unknown
operational tables. This checks compatibility; the listing alone does not prove
every function body or trigger's enabled state.

Older or incomplete backups remain downloadable. Recover them in an isolated
database, preserve/resolve all pending evidence, apply retirement there, verify
the result, and create a compatible backup. An older dump must not be restored
directly over the online-only installation, because it can restore active SQL
ownership guards. A refused restore leaves the original backup unchanged.

## Rollback

Stop all application instances and workers before using the companion rollback.
It restores the original barrier functions and enables the exact ordinary-table
guards, then removes only the new archive seals. It does not delete evidence or
undo any earlier migration. Restore the matching prior application version and
requalify/reprepare any local system before operation; code rollback alone does
not make an old appliance current.

The retirement preflight deliberately blocks even a historically reconciled
scope that retains a fence. Supporting that case requires explicit appliance
closure evidence and a reviewed transition rather than an automatic override.

## Local verification

`npm --prefix server run test:offline-retirement` replays the historical migrations
in randomly named disposable databases and tests retirement, preservation,
rollback, archive seals and real encrypted backup restore. Set
`TEST_DATABASE_ADMIN_URL` to a disposable loopback PostgreSQL superuser connection.
The URL guard rejects remote hosts and connection-option overrides. The tests
never migrate or restore the configured clinic database; only databases created
by the test helper are dropped. Historical-state fixtures require superuser
privileges to arrange terminal evidence under replica mode.
