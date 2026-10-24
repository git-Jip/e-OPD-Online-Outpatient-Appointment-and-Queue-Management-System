---
artifact: review
schema: 1
feature: 20261023-online-only-cleanup
revision: 1
status: pass
risk: high-risk
---

# Review 1: Online-only baseline

- Plan: `plan-1-online-baseline.md`, revision 1; T1.1-T1.4.
- Spec: `spec.md`, revision 1; D1-D7 and AC1-AC8.
- Reviewer: independent formal review agent, 2026-10-23.
- Independent from implementation: **yes**. This reviewer did not implement the work and changed only this review and this feature's task-ledger line.
- Original baseline: `41bb7393aa37d05fec1cce5cf918e1b6f9f53930`.
- Current branch base: `d40e275` on `codex/online-only-cleanup`. Reviewer verified `git diff --quiet 41bb739 d40e275`: the baseline trees are identical.
- Diff scope: the complete uncommitted cleanup, including deletions and all 13 new cleanup files. The implementer's `.tmp/online-cleanup-push-manifest.json` enumerates 255 paths; the reviewer independently verified every recorded SHA-256/deleted marker against the working tree with zero mismatches before writing this review. Existing untracked `output/` and ignored verification artifacts are excluded.

## Round 1 (2026-10-23)

- Scope reviewed: all four tasks, retained online logic, deleted-runtime dependencies, both migration directions, tests, scripts and current documentation.
- Verdict: **pass**. No blocker, major or minor findings. This approves the bounded code cleanup; it does not establish production or device readiness.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| `npm run lint` | Pass. |
| `npm run build` | Pass, including generated PWA shell; existing bundle-size warning remains. |
| `npm run db:validate` | Pass. |
| `npm --prefix server run test:offline-retirement` | **38/38 pass**. Replayed historical SQL, unsafe-state atomic refusal, concurrent-writer timeout, row preservation, all archive write operations in origin/replica modes, ordinary writes/constraints, exact rollback/reapply, and real encrypted compatible/historical backup restore. |
| `npm --prefix server run test:retired-offline` | **3/3 pass**. Obsolete-client terminal responses and backup inventory compatibility. |
| Every command comprising root `npm run test`, run independently with the package-defined arguments | **26/33 suites pass; seven fail at the same assertions as the unchanged baseline.** Each suite used a newly created owned disposable database. Running independently allowed later workflows to execute after the first known failure. |
| Every remaining `server/tests/unit/*.test.js`, `node --import tsx --test --test-concurrency=2 ...` | **114/131 pass; 17 fail.** Every failure name matches the recorded baseline failures; see attribution below. |
| `npm run test:e2e:pwa` | **3/3 pass**: disconnect/reconnect, unavailable/wrong API, cached offline reopen with retained vault preservation and no operational preparation/replay. |
| `node tests/browser/patient-payment-history.test.mjs` | Pass: history filters, pagination, receipt, response ordering, desktop/mobile. |
| `node tests/browser/staff-payment-doctor-filter.test.mjs` | Pass: doctor/combined filters, both views, reset, mobile and search. |
| `node tests/browser/doctor-polishing.test.mjs` | Pass: appointment/queue separation, diagnosis, cancellation, refresh and mobile assertions. |
| Playwright FAQ and landing files through the existing isolated-server configuration, `--workers=1 --timeout=30000` | **24/24 pass**. No assertions changed. |
| Focused Playwright `-g 'Clerk owns both' --workers=1 --timeout=30000 --max-failures=1` through the isolated-server configuration | Fails at the same legacy `Sign-in is not configured` text assertion as the baseline. Real Supabase sign-in is unverified. |
| Initial isolated E2E/public attempts with the configuration's 12-second cap and multiple workers | Failed on page/menu timeouts. The full attempt stopped at one timeout, with two interrupted and 41 not run; the public attempt passed 23/24. The bounded single-worker retry above passed all 24 public cases; the auth-only retry isolated the known baseline assertion. These first attempts are not reported as passing. |
| Source/dependency scan and real service diff | No active imports of deleted LAN code, guarded-writer adapters or local bootstrap. Remaining runtime references are the terminal router and archive inventory. Normal authorization, transaction, MFA and payment confirmation bodies are preserved. |
| `git diff --check` | Pass. |

Database checks never connected to the configured clinic database. The reviewer validated that the recorded PostgreSQL 17 data directory resolved inside workspace `.tmp/online-cleanup-pg-*`, verified it was stopped, restarted it bound to `127.0.0.1:56765`, and supplied its loopback URL as `TEST_DATABASE_ADMIN_URL`. The helper created and dropped only owned random `eopd_test_*` databases. External server providers were disabled; browser identity configuration was explicitly blanked for these public/unconfigured-auth checks. The cluster was stopped after all reviewer checks, and `pg_ctl status` confirmed no server running.

Prisma generation was previously run by the implementer, not rerun by this reviewer: its pass is attributed to `impl-1-online-baseline.md`. Schema validation, build, and SQL proofs above were independently rerun. There is no separate typecheck command.

### Proven baseline failures and evidence attribution

The reviewer read the existing implementer-produced `.tmp/online-cleanup-baseline-results.json`, its seven baseline suite logs, `.tmp/online-cleanup-baseline-tests.log`, and `.tmp/online-cleanup-baseline-e2e.log`. These baseline executions were **not rerun by this reviewer**. To validate their source provenance, the reviewer hashed all 619 relevant source/test/schema/package files in the preserved baseline archive against their Git blobs at `41bb739`; all matched. The current cleanup's 255-path manifest also matched before reviewer-only documentation edits. The current suite and unit results in the table above were independently rerun rather than reused from the implementation report.

| Failing suite | Reviewer failure compared with baseline |
| --- | --- |
| `test:record-claim` | Same profile assertion at `patient-record-claim-flow.test.js:298`: 400 instead of 409. |
| `test:account-pairing` | Same missing-email fixture error at `patient-account-pairing-flow.test.js:120`. |
| `test:account-pairing-api` | Same missing-email fixture error at `patient-account-pairing-api-flow.test.js:219`. |
| `test:account-connection` | Same 400/403 assertion at `patient-account-connection-flow.test.js:188`. |
| `test:account-automatic` | Same missing-email fixture error at `patient-account-automatic-flow.test.js:135`. |
| `test:walk-in-invitation` | Same legacy invitation arguments at `walk-in-invitation-flow.test.js:390`. |
| `test:admin-utils` | Same archived-session error-message assertion at `admin-utilities-flow.test.js:256`. |

The 17 unit failures are the baseline's Clerk-era recovery/session/MFA mock failures, including the missing Clerk session helper test. The baseline's additional eighteenth failure was its stale migration/table inventory assertion; the updated inventory test now passes and includes the already-existing `UserAuthSession` table and this retirement migration. No authentication assertions were weakened to conceal the failures. The independently rerun focused auth browser failure matches the recorded unchanged-baseline assertion in `auth-smoke.spec.js:42`. Full E2E is therefore not passing.

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC1 | Yes | `client/src/main.jsx:8` opens only `ConnectivityGate` and the online application; no bootstrap probe or local-runtime import. PWA request assertions and source scan pass. |
| AC2 | Yes | `tests/e2e/connection-required.spec.js` three passing cases; existing manifest/cache/update configuration retained in `client/vite.config.js` and `PwaExperience.jsx`. No patient API runtime cache is introduced. Actual update-version rollout is not exercised. |
| AC3 | Yes | `server/src/app.js:63` registers the four retired route prefixes before parsing/identity middleware; terminal test sends malformed stale captures and verifies 410/no-store without reaching live middleware. |
| AC4 | Yes, within local regression proof | `server/src/config/prisma.js:7`, direct service exports, canonical payment handling in `paymentService.js`, and 26 passing ordinary suites, workflow browsers and diff inspection. Seven application and 17 unit failures are proven pre-existing. Real identity/provider checks remain operational limits. |
| AC5 | Yes | `offline-retirement.test.js`: all unsafe authority/work/guard/maintenance fixtures and concurrent old writer refuse without changing any stored row or enforcement definition. |
| AC6 | Yes | Same SQL test snapshots every public table, checks all 34 actual archives reject INSERT/UPDATE/DELETE/TRUNCATE in both replication modes, verifies 75 ordinary guards disabled while unrelated definitions/FKs/uniqueness remain, and exercises online writes. Genuine historical backup is refused before replacement. |
| AC7 | Yes | SQL test compares all original guard OIDs/definitions/states and four barrier functions after rollback, then reapplies retirement with unchanged rows. `rollback.sql` and `docs/ONLINE_ONLY_RETIREMENT.md` state maintenance, matching prior application, inventory and new preparation prerequisites. |
| AC8 | Yes | Operational runtime directories, local schema entry point, scripts, configurations and feature-only tests removed. Historical migrations/specifications retained. `README.md`, current scope/stack, Administrator restore prose and retirement runbook match the resulting code. |

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T1.1 | Online entry-point diff; deleted dependency scan; terminal 3/3 and PWA 3/3. | Met. |
| T1.2 | Shared-service diff preserving policy bodies; ordinary 26/33 with proven baseline failures; units 114/131 with baseline failures; three passing workflow browsers; real backup restore. | Met with stated provider/manual limits. |
| T1.3 | Historical migration replay and 38/38 retirement/backup checks, forward and exact rollback/reapply, schema validation. | Met. |
| T1.4 | Scripts/docs/report inspected; lint/build/schema/diff pass; current source scope agrees with D1-D7. | Met. |

### Findings

None. No blocker or major finding remains, and the observed nonpassing checks either have matched baseline proof or passed the bounded harness retry without assertion changes.

### Scope, rules and operational limits

- No out-of-plan product changes, new dependencies, role/permission changes, identity policy changes, queue ordering changes or historical migration edits found. Large mechanical deletions are covered by the plan's explicit diff-size exception. New source/test/SQL files remain under the 500-line hard limit.
- **A database migration is required and supplied**: `20261023010000_retire_operational_offline`. Prisma model/field/enum/relationship data shapes are retained; SQL enforcement changes to detach ordinary writes and seal operational archives. Its companion rollback is independently proved. This review did not migrate a live database.
- Current `docs/proposed-project.md` governs Supabase identity and the retirement scope. `.agents/rules/project.md` still contains pre-existing Clerk/hosting statements; they were not treated as permission to change current identity behavior. Accepted reverification exceptions remain intact. The proposed offline ADR is superseded for operational execution by the approved cleanup.
- Skills applied: `sdd-review`, `migration`, `verify-and-stop`, `surgical-patch`, `cavecrew` (independent reviewer delegation), `document-module` (targeted Administrator restore prose verification) and `supabase` (preserved identity/security boundaries). Skill index and folders were checked. The two document-module shared rule files are absent, as already recorded by implementation; the existing module hierarchy/numbering is preserved.
- Real verified Supabase sign-in and personnel MFA, live PayMongo/SMS/invitations, physical installations, old vault/journal inventory, and hosted rollout remain unverified. Test-only password authentication and mocked provider checks do not establish those behaviors.
- Backup compatibility checks authenticate and inspect the expected archive object inventory; they do not attest arbitrary modified function bodies or disabled trigger states inside a dump. The real supported create/restore round trip and historical-dump refusal passed.
- SQL cannot discover disconnected unsent device journals. Live retirement requires the documented operator inventory, preserved/resolved work, stopped old writers and verified backup. Mixed versions are prohibited. Rollback requires maintenance, matching prior code and newly qualified preparation.
- No commit, push, live migration or deployment was performed by this reviewer. The parent may execute the separately user-authorized commit/push after this pass. Next workflow step: `/sdd-ship .agents/features/20261023-online-only-cleanup/plan-1-online-baseline.md`.
