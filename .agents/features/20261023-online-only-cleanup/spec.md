---
artifact: spec
schema: 1
feature: 20261023-online-only-cleanup
revision: 1
status: spec-approved
risk: high-risk
---

# Restore an online-only application baseline

- Feature id: 20261023-online-only-cleanup
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-23, "okay proceed" after the complete cleanup summary and the choice to keep installation and the connection screen.
- Execution authorization: the user authorized this bounded removal, preservation, documentation, migration, and verification work. This does not authorize production data access, production migration, deployment, data deletion, commit, or push.
- Supersedes operational implementation work in `20261021-local-clinic-outage`; its specifications and earlier migrations remain historical.
- Related decisions: accepted account-connection and payment reverification exceptions remain unchanged.

## Problem

The current application contains a retired browser offline mode and a shared LAN outage implementation. The user wants a clean, verified online-only system before designing another offline implementation. Removing only screens would leave ordinary database writes and payment handling coupled to the retired ownership protocol.

Facts found in the code:

- `client/src/main.jsx:10` imports the local application and probes a local bootstrap before opening the online application.
- `server/src/app.js:19` registers clinic preparation and appliance synchronization APIs.
- `server/src/config/prisma.js:4` configures a guarded client; service exports throughout `server/src/services/` wrap normal mutations in clinic ownership checks.
- `server/src/services/paymentService.js:2` routes ordinary gateway calls and webhooks through LAN evidence handling.
- `server/src/services/backupService.js:365` delegates restore to a LAN guard.
- `server/prisma/schema.prisma:686` retains legacy offline evidence; `:1474` begins LAN foundations. Historical migrations install LAN triggers on ordinary business tables.
- `client/src/components/common/PwaExperience.jsx:10` provides the connection-required screen; it must remain.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What is removed? | Current operational browser-offline/LAN execution, preparation, replay, synchronization, switching, exclusive-writer adapters, local setup and qualification entry points. | Establish one online runtime before future offline work. |
| D2 | Does installation remain? | Keep the PWA manifest, shell-only cache, update prompt, and connection-required screen. | Explicit user selection; installation grants no disconnected clinical access. |
| D3 | What survives? | Preserve all ordinary patient, diagnosis, payment, identity, MFA and audit behavior and data. Preserve retained offline evidence, local databases/vaults/backups, and applied migration files. | Cleanup is not authorization to erase history. |
| D4 | How is the database retired? | Add a reversible, transactional migration that refuses unsafe active/unresolved operation, detaches ordinary online writes from LAN guards, and seals retained operational evidence against mutation. Retain archive models with explicit Prisma documentation. | Deleting code alone does not retire SQL ownership enforcement. |
| D5 | How much cleanup? | Remove feature-specific dead code/config/tests; adapt shared online tests and keep only a terminal compatibility response for obsolete clients. No unrelated refactoring, dependencies, auth or business-policy changes. | Bound regressions and preserve installed-client safety. |
| D6 | What happens to documentation? | Update current scope and affected module/stack notes. Preserve old specs as history and identify the LAN proposal as superseded. | Future work must start from the verified online baseline. |
| D7 | What is verified? | Lint, build, schema, migration forward/rollback/preservation, auth, appointments/queue/diagnosis, payments, staff/admin/backup paths, and PWA disconnection/reconnection. | Prove normal care and account workflows survive removal. |

## Out of scope

- Designing or implementing the replacement offline mode.
- Deleting clinical/financial/audit/evidence rows, local vaults, backup files, or past migration/spec artifacts.
- Broad architecture cleanup, changes to Supabase identity/MFA/roles, queue ordering or payment confirmation policy.
- Applying migrations to a live database, enabling public release, deploying, committing, or pushing.

## Acceptance criteria

- AC1: WHEN the browser starts, THE SYSTEM SHALL open only the online application without probing or selecting a local clinic runtime.
- AC2: WHILE the API is unreachable, THE SYSTEM SHALL show the connection-required screen without exposing clinical data or replaying actions, and SHALL retain installation and safe updates.
- AC3: WHEN obsolete offline/LAN endpoints are called, THE SYSTEM SHALL return a terminal response without executing or deleting retained work.
- AC4: WHEN normal online services execute, THE SYSTEM SHALL preserve existing authorization and business behavior without reading LAN authority tables or emitting local operational evidence.
- AC5: WHEN database retirement runs with active or unresolved offline/LAN authority or work, THE SYSTEM SHALL refuse atomically and preserve every record and guard.
- AC6: WHEN database retirement succeeds, THE SYSTEM SHALL preserve stored records and schema history, allow normal online writes independently of LAN guards, and reject all writes to retained operational archives.
- AC7: WHEN retirement is rolled back under its documented maintenance prerequisites, THE SYSTEM SHALL restore prior enforcement without deleting evidence.
- AC8: THE SYSTEM SHALL contain no runnable local clinic server, synchronization/preparation tooling, or obsolete operational tests/configuration; current documentation SHALL describe the online-only baseline.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Preserve Supabase exact identity links, MFA, permissions and normal payment verification; old clients cannot resume captures. | Focused auth and terminal-route tests. |
| Privacy | No vault/database/history destruction or API caching of patient information. | Migration snapshots and PWA tests. |
| Accessibility | Keep the existing connection and update UI. | Browser disconnection/retry tests. |
| Performance | No local bootstrap probing or per-write LAN admission queries. | Source checks and normal online flow tests. |
| Observability | Failed migration states must name the unresolved condition; no success claims for unrun checks. | Test output and implementation report. |
| Rollback | Preserve historical migrations and provide a rollback script and maintenance/version prerequisites. | Disposable-database forward/rollback tests. |

## Follow-ups

- Specify a new offline mode only after this baseline is reviewed.
- Real devices, local vaults and any live SQL installation require an operator inventory before rollout; this change does not inspect or migrate production.

## Change log

- 2026-10-23: User approved the cleanup scope and execution; installation and connection screen retained.
