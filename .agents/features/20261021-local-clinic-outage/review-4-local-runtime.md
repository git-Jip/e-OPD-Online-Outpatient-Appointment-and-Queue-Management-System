---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
scope: full-plan
---

# Review 4: restricted LAN application service

- Plan: `plan-4-local-runtime.md`; spec revision 1.
- Reviewer: independent reviewer agent `/root/phase1_review`, 2026-10-21.
- Independent from implementation: yes. Only this artifact was written by the reviewer.
- Baseline: `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus previously reviewed Plans 1-3 and pre-existing offline retirement/auth UI changes. This is an uncommitted sequential baseline, not a clean Phase 2 commit range.
- Expert skills: `sdd-review`, `cavecrew` reviewer contract, `lean-build` (restricted foundation), `migration` (existing evidence and safe lifecycle preservation).

## Part A, Round 1 (2026-10-21)

- Scope: `server/src/lan/config.js`, `database.js`, `lifecycle.js`, `tests/integration/lan-runtime-lifecycle.test.js`, optional TestFile support in `tests/prototypes/lan-entry-trust.ps1`, lifecycle package script and Part A report.
- Verdict: **pass for Part A only**, no actionable blocker/major/minor findings. Complete Plan 4 / AC04 remains pending static/API routing, explicit process entry and their boundary tests.

### Checks run by this reviewer

| Command | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-lifecycle` | PASS, 2/2. Disabled/no-cloud-config mode, invalid config/TLS refusal, competing process refusal, shutdown/restart journal retention and database-lock-loss HTTPS shutdown. |
| `npm --prefix server run test:lan-entry-design` | PASS. Default helper behavior preserved: two simulated strict-TLS clients, two entry assets each; unknown certificate and wrong hostname refused. No certificate files, OS trust changes or external requests. |
| `npm run lint` | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |

Tests use the reviewed disposable local database harness and synthetic rows; no configured clinic database, real records, public service or production credentials are accessed. The script-only certificate helper creates ephemeral in-memory material, restores environment values and disposes keys/certificate. No file is installed into the operating-system trust store.

### Acceptance and lifecycle inspection

| Required behavior | Result / evidence |
| --- | --- |
| Explicit local configuration, disabled by default | Met: readLanConfig returns only `{ enabled: false }` before reading database or TLS settings. Foundation is the only enabled mode; there is no operational mode. |
| LAN-only database and single process | Met as foundation: guarded local URL, UTC sessions, dedicated PostgreSQL session advisory lock, expected local tables and absence of the cloud Appointment table. No automatic migration/seed occurs. A second open fails; closing releases the session for restart. |
| Lock/error/end refusal and cleanup | Met for tested running-service path: lock-connection loss marks the resource dead, invokes failure callback and closes HTTPS/pools. Heartbeat probes detect query failures. The cleanup promise is reused across close requests; normal shutdown preserves scope/journal rows. |
| Startup failure handling | Inspected: opening/schema/connect errors close the database; create-handler/TLS/listen failures reach outer cleanup. Lock loss before startup completion sets lockLost, and the post-listen check fails/cleans up rather than returning an orphan listener. This specific early timing branch was inspected, not independently forced by the current two tests. |
| TLS identity and bounded transport | Met as local launch validation: certificate SAN host match, date bounds and private-key match; TLS 1.2 minimum and bounded request/header/keep-alive timeouts. Actual trust distribution, certificate-chain selection/renewal and DNS are installation gates, not proved by server-side certificate parsing. |
| AC04 / T4.1 complete restricted runtime | **Pending Part B**: app/static routing, unavailable integrations, no-external-effect proof and real process entry are not in this partial scope. |
| T4.2 physical devices without WAN | **Not delivered here**: two simulated clients do not prove physical clinic-device/browser/CA behavior. Preserve the downstream AC05 / qualification gates. |

### Findings and limits

No actionable findings in Part A. The chosen advisory lock is a process-lifecycle exclusion, not a transaction fence or write-ownership proof: later domain admission must still enforce epoch/authority inside its own transactions. Loss detection can take the heartbeat/query bound; foundation mode currently exposes no clinical mutation.

No new database migration is needed for Part A because it uses existing Plan 3 storage and PostgreSQL session locks, with no persisted field, status, enum, permission or relationship change. The reviewer changed no schema, test, application or task-row file and made no commit, push, deployment, production-data access or certificate installation.

Next: independently review Part B's restricted handler/static routes, direct LAN entry and no-cloud-side-effect tests before approving complete Plan 4 / AC04. No clinic activation follows from this partial gate.

## Part B and full-plan gate, Round 1 (2026-10-21)

- Scope: new LAN `app.js`, `server.js`, operator README, HTTP integration test and its restricted smoke subprocess, runtime/start scripts and Part B report. The already reviewed lifecycle inputs remain unchanged.
- Verdict: **pass for complete Plan 4 / AC04 as the restricted foundation service**. No actionable blocker, major or minor findings. Only this artifact was edited by this independent reviewer.

### Checks independently run

| Command | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-runtime` | PASS, 4/4 total: lifecycle 2/2 plus disabled entry / isolated HTTPS routing 2/2. |
| `npm --prefix server run start:lan` | PASS: actual process entry prints `LAN runtime is disabled.` and exits without database/TLS startup under the ordinary current environment. |
| `npm run lint` | PASS. |
| `npm run build` | PASS; existing >500 kB chunk-size warning. |
| `npm run db:validate` | PASS. |
| `npm --prefix server run prisma:lan:validate` | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |

The smoke subprocess is provided OS basics, only explicit LAN configuration and ephemeral in-memory certificate material. It refuses non-loopback socket destinations and all fetch calls before lazy runtime/database startup. It reaches only the synthetic disposable local database. Two separate strict-TLS agents retrieve the actual built index and entry assets. Test setup does not suppress TLS verification, install trust or open real records.

### Acceptance and boundary evidence

| Criterion / task | Result / evidence |
| --- | --- |
| AC04, local data source | Met: separate guarded LAN URL and generated client; no cloud environment module or unrestricted cloud app/server import. Default disabled entry returns before local lifecycle/database/client loading. |
| AC04, unauthorized routes and external side effects | Met for foundation scope: local operational paths return 503 before body parsing, forged bearer tokens change nothing, ordinary cloud API/socket paths return 404, former offline API remains terminal 410. No domain router, Clerk, PayMongo, SMS, invitation, document/report or cloud scheduler is started by the LAN import graph. |
| T4.1 restricted application and launch | Met: explicit local process entry, built shell/assets, health, service readiness with `writeReady:false`, HTTPS/TLS lifecycle, graceful stop and private operator setup instructions. CSP connections/scripts are constrained to self; the current normal app still requires its online bootstrap and does not become a prepared local workspace in this phase. |
| T4.2 route/credential refusal | Met in synthetic test: GET/POST/DELETE against patient, queue, diagnosis, registration, billing, cash, preparation, sync and authority paths are refused; malformed POST bodies are never admitted to a domain parser. Foreign Host/Origin is denied, wrong trust/hostname fails TLS and no operation row is created. |
| T4.2 two-device trust/asset experiment | Met only as two simulated strict-TLS clients on the development machine. Actual physical clinic devices, managed browser/CA/DNS and offline cold-start of the eventual prepared workspace remain downstream AC05 / qualification evidence. No physical-device pass is claimed. |

The static server is rooted at the built distribution with dotfile denial. API/socket boundary refusal precedes static/navigation handling; no API failure is forwarded to cloud integrations. Navigation fallback is only for GET/HEAD paths without file extensions or dot segments. Startup errors are redacted, and the operator notes keep TLS keys/environment separate from cloud settings and prohibit journal-clearing recovery.

Plan 4 adds no schema, persisted status, enum, permission or relationship: it uses Plan 3 storage and a PostgreSQL session advisory lock. Therefore no Plan 4 migration is needed. Earlier Phase 2 migrations remain additive and unapplied to any configured clinic database by this reviewer.

### Retained limits and next step

This approves a foundation that can serve static assets and liveness/readiness while denying clinical work. It does not approve actual clinic outage operation, online forwarding, personnel/device preparation, signed local capabilities, snapshots, automatic cloud/local ownership transfer, shared clinical/billing/cash routes, synchronization or reconciliation. Those remain later approved-scope plans and release gates.

The session lock excludes competing foundation processes on the same local database; it does not replace durable cloud/local scope fencing or stale-epoch checks. Real DNS, firewall/service installation, certificate custody/renewal, encrypted backup/recovery, physical-device/load testing and the separately authorized clinic pilot remain unverified.

Phase 2's Plans 2-4 have now passed their independent bounded reviews. Next development is Phase 3 daily preparation, subject to the user's instruction. No production migration, real-record preparation, deployment, commit or push occurred in this review. Shared task state remains with the parent implementer.
