---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
---

# Plan 4 implementation

Phase2 is user-approved; complete Plan3 independently passed before this code. Same sequential baseline/ownership as prior reports; unrelated removal/authentication changes retained. Skills: sdd-implement, lean-build, migration preservation, cavecrew independent review.

## Part A: configuration, TLS and process/database lifecycle

- `src/lan/config.js`: disabled by default. Explicit foundation mode reads only LAN settings, requires stable HTTPS DNS origin/certificate paths and guarded LAN-only PostgreSQL URL. It cannot activate clinical work. No dotenv/cloud environment module, cloud credentials or normal server startup is imported.
- `database.js`: dedicated local PG connection holds a session advisory lock (one process per DB). Rejects missing LAN tables or cloud Appointment table. Explicit migrations are required; startup never migrates or seeds. Heartbeat/error/end detects lock loss; runtime then closes HTTPS and local pools. Sessions use UTC.
- `lifecycle.js`: current SAN hostname/key-matching certificate, TLS1.2 minimum, bounded HTTP request timeouts, graceful close. A startup-time lock loss is recorded until listen resolves then fails closed, avoiding an orphan listening socket. Shutdown retains all data.
- Reused in-memory .NET certificate test helper with an optional test-file argument; default Phase1 experiment remains. No certificate files, OS trust changes or browser warning bypass.
- Review units: lifecycle/config (~160 lines); lifecycle negative/integration tests + helper (~100); app/static routing and production entry are subsequent PartB.

Initial `test:lan-lifecycle` 2/2 passes against one UUID-generated disposable local DB and synthetic preparation: wrong mode/HTTP/path/cloud URL/bind/missing key/name/expiry refusals; concurrent process refusal; shutdown/restart and lock-loss HTTPS stop. Retained journal assertion added for final rerun. Root lint passes. No physical device or real credential used. No new persisted fields: Plan4 uses Plan3 tables and PostgreSQL session locks, so no Plan4 migration is needed.

PartA independently passed in `review-4-local-runtime.md`. No clinic activation, production data/migration, commit, push or deployment.

## Part B: restricted app and entry

- `app.js`: only health/readiness plus built assets/navigation shell. Health is liveness; readiness explicitly reports `writeReady:false`. All /api/lan/v1 operational paths return503 before body parsing. Former offline API still410; ordinary cloud APIs/sockets404; foreign Host/Origin403. No domain routers, identity/provider integrations or schedulers imported. CSP restricts connections/scripts to this origin; the current normal React app remains connection-required until Plan10 supplies local bootstrap.
- `server.js`: disabled mode returns before TLS/database/client loading. Foundation boot validates built shell, reads only dedicated certificate paths and local configuration, lazily loads the local lifecycle, and installs graceful termination. Public startup errors are redacted. No migration, seed or cloud credentials loaded.
- `README.md`: explicit local-only setup/migrations, trusted DNS/SAN/CA, private-key ACL, staff-subnet firewall, one supervised service, power protection and retained journal rollback. No actual operator settings changed.
- Separate smoke subprocess receives only OS basics, LAN settings and in-memory synthetic TLS material. Outgoing socket destinations other than loopback and all fetch calls throw. Two separate strict-TLS Node clients request actual built shell/assets/health. Forged tokens cannot reach patient/clinical/cash/sync endpoints; malformed bodies are denied before parsing. Wrong certificates/hostname fail. Tests do not disable TLS security or write certificate files.

Initial HTTP smoke correctly rejected a foreign Host at TLS because Node used that header for SNI. The HTTP Host refusal test now explicitly keeps the correct TLS servername while forging only the HTTP header; the separate wrong-hostname test keeps strict verification. Final test/review gate pending.

## Final implementer checks

| Check | Result |
| --- | --- |
| `test:lan-runtime` | PASS,4/4: lifecycle2 + subprocess HTTP/TLS2. All fixtures use generated disposable local DBs. |
| `start:lan` with no LAN settings | PASS: exits disabled without DB/TLS/cloud setup. |
| `test:lan-entry-design` | PASS: default Phase1 memory-TLS experiment still reaches actual built assets with two simulated clients and rejects bad trust/hostname. |
| `test:lan-authority-data` / `test:lan-journal` | PASS,3/3 and5/5 after all Phase2 changes. |
| `test:lan-design` / `test:retired-offline` | PASS,11/11 including20,000 adversarial steps; retired API1/1. |
| `node --test tests/unit/*.test.js` | PASS,23/23; normal build restored afterward because those tests overwrite ignored dist. |
| `npm run test:e2e:pwa` | PASS,3/3; current cached app remains connection-required and retained vault sentinel survives. |
| `npm run lint`, build, cloud/LAN schema validations and client generation | PASS; existing large chunk warning remains. |
| Preservation comparison | 144 prior changed paths checked:143 identical, only intended server/package.json scripts differ. No tracked historical migration changed. |

Full DB-dependent cloud suite and regular signed-in cloud E2E were not run against the configured clinic DB; this slice uses only the guarded synthetic harness. The earlier unrelated staff billing baseline failure is not counted as passing or re-investigated. No physical devices, real-record outage, DNS/CA/OS provisioning, provider callbacks, production database or service were used. Plan4's session lock is process exclusion, not the later transactional cloud/local ownership fence. Clinical fallback stays disabled; Plans5-22 and separately authorized pilot gates remain.

Independent final PartB/full-plan verdict PASS is recorded in review4 with runtime4/4, build/lint/both schema checks and no findings. SDD doctor with the explicit project-template flag passes with0 failures/0 warnings; final diff check passes. Implementation remains uncommitted and unpushed.
