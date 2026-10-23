---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Phase5 prerequisite fix round: reviewer F1 reproduced commit/abort followed immediately by a new reservation, including unseen aborted reservations. Supervisor now verifies the signed current intent against its signed head, imports complete predecessor receipts first, and adopts only a proven predecessor control sequence before normal exact-next invalidation. Permanent actual-controller regressions cover committed, acknowledged-aborted and multiple never-delivered-aborted predecessors. The focused14-test access/preparation/journal/controller/lifecycle run passes. Reviewer independently confirmed the unseen-abort fix experimentally, then hit a usage limit before final review9 sign-off; review9 remains changes-requested pending independent closure. No self-approval or new migration.

Implemented as bounded review units: A signed cloud control/probe transport and reachability detection; B durable boot/epoch lifecycle, drain/seal and server-owned supervisor; C explicit disabled runtime wiring, proof-authorized status and fault tests. Files: clinic-outage/control{,Protocol}.js; lan/authority/lifecycle.js; lan/connection/{exchange,reachability,supervisor}.js; existing authority/router/runtime/config/security/preparation seams. No browser selects ownership. TLS/auth/HTML/forgery failures pause; three spaced transport failures qualify only a previously authenticated READY scope. Two-second probe scheduling and bounded rejection backoff; complete signed feed/arming required. A restarted LOCAL journal is sealed, never rearmed. Reconnect drains/seals and durably marks cloud RECONCILING; it cannot resume cloud capture before Plans17/21. Dead cloud requests recover under the actual scope lock, preserving committed transactions and permanently aborting unused permits.

Database: no further Plan9 migration needed; existing LocalAuthority boot/control/desired/sealed counters and retained JSON evidence persist restart/seal provenance; existing cloud scope/fence states persist reconciliation. Existing statements still enforce protection. Release defaults disabled; foundation flags do not expose clinical routes. Later UI/domain/sync/handover/pilot work remains Plans10-22.

Checks: final complete state suite7/7 PASS; original fence13/13, preparation5/5, journal5/5, access8/8, runtime4/4 PASS. Meaningful cases include actual prepared data, real cloud mutation+checkpoint/ACK, qualified outage, reconnect with a pending intent, retained journal, expired access, invalid response/authentication, flapping, server loop without browser, process ownership loss, stale boot, append-vs-seal race and rollback on lost health. All data synthetic in generated loopback DBs. Build, lint, cloud/LAN validation and generation pass; schema comparison shows no differences for either migrated DB. Root unit131/131 pass. No real records, production migration, external provider call, commit/push/deploy or clinic enablement.

Final independent review remains required; reviewer workers were unavailable after usage/connection errors. sdd-implement forbids implementer approval. Real restricted-role qualification is still unproven because the disposable test account lacks CREATEROLE. No operational qualification/latency or multi-device pilot claim. Full configured-DB/end-to-end application suites were not run against existing clinic data.
