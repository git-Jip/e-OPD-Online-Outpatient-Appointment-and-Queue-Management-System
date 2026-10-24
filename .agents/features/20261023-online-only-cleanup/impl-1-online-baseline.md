---
artifact: implementation
schema: 1
feature: 20261023-online-only-cleanup
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Online-only baseline

- Plan: `plan-1-online-baseline.md`, revision 1; all four tasks.
- Spec revision: 1.
- Date: 2026-10-23.
- Baseline commit: `41bb7393aa37d05fec1cce5cf918e1b6f9f53930`.

## Summary

The browser opens one online application. Operational offline/LAN screens,
servers, preparation, switching, synchronization, replay, writer adapters and
qualification tools are removed. Installation, shell caching, update handling
and the connection-required screen remain. Former operational endpoints return
HTTP 410 without entering normal authenticated handlers.

Ordinary services use Prisma and the canonical payment gateway directly, with
their existing authorization, transaction and validation rules. Retained
operational evidence is preserved through a reversible SQL retirement. Restore
rejects incompatible historical backups before replacing the database.

## Files changed

| Files | Change |
| --- | --- |
| `client/src/main.jsx`, `contexts/AuthContext.jsx`, `hooks/useRealtimeRefresh.js`, `services/api.js` | Remove local bootstrap and local-runtime branches. |
| `client/src/lan/`, `server/src/lan/`, `server/src/clinic-outage/`, `shared/lan*.js`, `shared/localQueuePolicy.js` | Remove operational runtime and its feature-only dependencies. |
| `server/src/app.js`, `config/prisma.js`, `middleware/errorHandler.js`, affected online services | Retire endpoints and remove LAN admission/evidence adapters; preserve canonical online behavior. |
| `server/src/security/authSessionStatus.js` | Remove obsolete LAN session inspection helper; Supabase session checks remain. |
| `server/src/services/backupService.js`, `server/src/security/onlineOnlyBackup.js` | Validate retirement archive inventory during creation and before destructive restore. |
| `server/prisma/schema.prisma` | Document retained Offline/LAN models as archives; retain models, fields, enums and relationships. |
| `server/prisma/migrations/20261023010000_retire_operational_offline/` | New transactional retirement and companion rollback; no historical SQL edits. |
| Root/server package scripts and Playwright configuration | Remove LAN commands/configuration; retain PWA coverage and add focused retirement checks. |
| Feature-only LAN tests and fixtures | Remove tests of the removed runtime; adapt shared online fixtures only where they imported retired helpers. |
| New retirement/backup integration tests and `support/test-database.js` | Full historical SQL replay, preservation/refusal/rollback proof and real encrypted backup restore. |
| `README.md`, `docs/proposed-project.md`, `docs/tech-stack.md`, `docs/ONLINE_ONLY_RETIREMENT.md`, `docs/modules/admin/modules.md` | Describe current scope, preserved evidence, migration prerequisites and backup restriction. |
| This feature folder and `.agents/state/tasks.md` | Record approval, execution, evidence and review handoff. |

Existing untracked `output/`, browser vaults, standalone clinic databases,
backups, historical local/cloud migrations and earlier feature specifications
were preserved. The cancelled LAN feature remains historical in the task ledger.

## Database behavior

Migration `20261023010000_retire_operational_offline` refuses retained ownership
fences, unresolved receipts/application work/gateway evidence, live preparations
or grants, unreleased claims, incomplete handovers and deployment maintenance.
It validates guard shape, locks relevant tables and uses the deployment barrier.
Refusal rolls back without changing rows or enforcement.

Success disables the 75 admission triggers on 25 ordinary tables and adds
ALWAYS write-rejection triggers to all 34 operational evidence tables. Existing
records, unrelated constraints/triggers and historical guard definitions remain.
The four old barrier entry points explicitly reject operational use. Rollback
restores the exact original functions and guard states, removes the new seals
and preserves rows; retirement can then be reapplied.

Only randomly named owned loopback databases were migrated. The configured local
account lacked the superuser privileges needed to arrange historical fixtures,
so the final checks used a separate temporary PostgreSQL 17 cluster listening
only on loopback. No clinic or hosted database was migrated or restored.

## Checks actually run

| Check | Result |
| --- | --- |
| `npm run lint` | Pass after resolving cleanup-helper error handling and EOF whitespace. |
| `npm run build` | Pass; existing large-bundle warning remains. |
| `npm run db:validate` | Pass. |
| `npm run db:generate` | Pass. |
| `npm --prefix server run test:offline-retirement` with disposable loopback admin URL | **38/38 pass**: historical migration replay, unsafe-state atomic refusal, bounded concurrent-writer refusal, exact row preservation, 34 archive seals in origin/replica modes, ordinary writes/constraints, exact rollback/reapply, compatible encrypted restore and rejection of a genuine pre-retirement encrypted dump. |
| `npm --prefix server run test:retired-offline` | **3/3 pass**: terminal endpoints and archive-list validation. |
| All 33 commands comprising root `npm run test`, executed independently against fresh owned databases | **26 pass; 7 fail**, all seven reproduced on the unchanged baseline. The chain was expanded so its first failing suite did not prevent verification of later workflows. |
| Remaining server unit files, `node --import tsx --test --test-concurrency=2 ...` | **114/131 pass; 17 fail**. Every failing test name also fails in the recorded unchanged-baseline run. |
| `npm run test:e2e:pwa` | **3/3 pass**: disconnected/reconnected app, unavailable/wrong API and cached offline reopen without exposing or deleting retained vaults. |
| `node tests/browser/patient-payment-history.test.mjs` | Pass. |
| `node tests/browser/staff-payment-doctor-filter.test.mjs` | Pass. |
| `node tests/browser/doctor-polishing.test.mjs` | Pass: appointment/queue split, diagnosis, cancellation, realtime and mobile assertions. |
| Playwright E2E with temporary isolated-server config and `--max-failures=1` | 14 pass, 1 failure in the unchanged Clerk-era auth assertion, 2 interrupted and 27 not run. The same auth failure was replayed against the unchanged baseline. Full auth E2E is not passing. |
| Separate FAQ and landing Playwright files with the isolated-server config | **24/24 pass**. |
| `git diff --check` | Pass. |
| Supplemental independent audit | No outstanding findings; source scan found no imports of deleted files among 367 tracked source files. This is not formal SDD approval. |

Verification logs and temporary runners are under `.tmp/online-cleanup-*`.
The disposable fixture environment disabled external providers; mocked gateway
and invitation assertions do not establish live provider behavior.

## Pre-existing failures and limits

The seven failing application suites reproduce the same assertions on a fresh
`git archive` of the baseline, with pre-retirement SQL and identical isolated
configuration: `test:record-claim`, `test:account-pairing`,
`test:account-pairing-api`, `test:account-connection`, `test:account-automatic`,
`test:walk-in-invitation` and `test:admin-utils`. They concern legacy identity
fixtures, invitation arguments and the archived-session error message.

The 17 failing unit tests concern removed Clerk APIs/session helpers and
Clerk-shaped MFA mocks. Their failure names are a subset of the earlier
baseline's 18 failures; the remaining old failure was a stale release inventory
expectation. That inventory now includes the existing UserAuthSession migration
and the new retirement migration (77 migrations and 74 retained tables).
The auth browser check still expects Clerk configuration text and also fails
on the unchanged baseline. No authorization policy or tests were weakened to
hide these failures.

Real verified Supabase sign-in, personnel MFA, live payments/SMS, physical
devices, disconnected journals and hosted rollout were not exercised. Local
integration authentication is the existing test-only password harness. The
backup archive listing proves the expected object inventory, not function bodies
or trigger enablement inside an arbitrarily modified dump.

## Deviations and audit fixes

No product-scope deviation. The plan explicitly authorizes the full mechanical
removal despite its large deleted-line count. Supplemental audit caught missing
restore-time compatibility enforcement; that check now runs before `--clean`,
and a real historical-dump regression test proves refusal before replacement.
Historical fixture values were corrected to satisfy existing CHECK constraints;
the guards were not relaxed. PostgreSQL cleanup errors now preserve their cause.

Expert skills: sdd-implement, migration, cavecrew (supplemental independent
audits), surgical-patch, verify-and-stop and document-module (Administrator
backup prose). The document-module skill's two referenced shared rule files
are absent from this checkout; existing numbering, diagram and prose were
preserved. `.agents/rules/project.md` still contains stale Clerk descriptions;
the current Supabase source of truth governed this cleanup. Those broader
documentation repairs are outside this bounded feature.

## Acceptance and handoff

- AC1: online-only entry point and deleted-import source audit.
- AC2: three PWA connection/privacy tests.
- AC3: terminal route tests for old offline/LAN prefixes.
- AC4: passing ordinary workflow suites, payment/browser tests and preserved-policy diff audit; real identity/provider checks remain unverified.
- AC5-AC7: historical SQL preservation/refusal/sealing/rollback tests.
- AC8: deleted runtime/tooling/configuration/tests and revised current documentation.

Status: **ready-for-review**, with known baseline failures and manual limits.
Next: `/sdd-review .agents/features/20261023-online-only-cleanup/plan-1-online-baseline.md`
in a new review session. No formal review verdict, commit, push, deployment or
live migration is recorded or authorized by this report.

Outcome metrics: lead time not measured; spec changes after implementation: 0;
formal review rounds: 0; all eight ACs mapped to evidence above; escaped defects
unknown. Optional clarify/checklist/analyze/converge artifacts were not produced.

## Shipping preparation (2026-10-23)

The user requested commit and push after implementation. Independent formal
review passed in `review-1-online-baseline.md`. This changeset records completion
on `codex/online-only-cleanup`; the existing untracked output artifacts are
excluded. The reversible database migration is included but has not been applied
to a clinic or hosted database. Deployment and merge remain separate actions.
