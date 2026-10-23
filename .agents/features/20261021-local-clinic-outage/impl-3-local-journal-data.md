---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
---

# Plan 3 implementation

User approved Phase 2 on 2026-10-21. Plan 2 independent Round 2 passed before this dependent work started. Same sequential schema owner and root baseline as impl-2; unrelated removal/authentication work is retained.

## Part A: isolated local schema/config

- Separate LAN schema, generated client and migration directory; explicit config reads only LAN_DATABASE_URL. Loopback-only database name guard rejects cloud URLs, arbitrary query options and missing configuration. Validation/generation alone can use a nonconnecting dummy localhost URL; migration never falls back.
- Local scope rows are keyed by scope+epoch so old grants/journals survive a later epoch. Operation sequence is contiguous and allocated after a successful insert under the scope lock. Actor grants and dependency FKs bind scope+epoch; dependencies must point backward. Scope/grant/journal/dependency/mapping evidence cannot be deleted. Acknowledgment identity/hash and terminal progress are protected separately from operation capture.
- Ciphertext fields and key references are storage contracts only. No keys are issued, real records stored, signed capabilities accepted or operational routes exposed here.
- Split review units: schema/config/CLI boundary; generated additive DDL + integrity triggers; disposable schema tests. Cloud receipt data and transactional journal service are subsequent review units in this plan.

Checks so far: explicit LAN validation and generation pass. `test:lan-journal` 2/2 passes in fresh generated local databases, including wrong URL, skipped sequence, cross-grant scope, reverse dependency, new epoch with old evidence and absence of cloud Appointment table. Full historical cloud migrations are not replayed. Physical devices, real certificates and clinical records are not used.

Part A independently passed (`review-3-local-journal-data.md`). No release/commit/push/deployment.

## Part B: atomic journal and recovery

`src/lan/journal.js` provides an internal domain transaction callback plus journal/dependencies in one transaction. Exact retries recover retained capture after expiry; changed envelope/actor is rejected. Receipt acknowledgment is separate from application, and delayed retries cannot downgrade terminal/review evidence. No public route calls this seam. Capability signature/permission and ownership admission are later plan prerequisites.

`src/lan/client.js` enforces UTC on all pooled sessions: installed adapter-pg normalizes TIMESTAMPTZ offsets to UTC without shifting wall time, so a Manila server default otherwise moves bounds by eight hours. A Manila-configured disposable DB test proves instants remain exact with this connection setting. Tests force backend termination before commit (no domain row/journal/counter), reconnect after committed capture (one domain row on retry), six concurrent dependent saves, changed envelope/device rejection, and expired new-write refusal with retained retry recovery. Initial test failures exposed a nested Prisma dependency create mismatch and the timezone issue; both were fixed before this report.

## Part C: cloud receipt/review/application evidence

Additive `20261021120000_lan_sync_evidence` adds four cloud models and application-state enum. Receipts bind server/scope/epoch to immutable preparation provenance; valid old captures survive expiry/epoch advancement. Captured encrypted envelopes are bounded to 1MiB and protocol1. Stable server/operation and scope/epoch/sequence constraints distinguish retries from identity reuse; transport authentication/dedup responses remain Plan17. Work receipt/application progress, bounded attempts, append-only reviewer evidence and canonical mapping are separate from capture and old Offline tables. SQL/schema relation to reviewer User is restrictive. Old synthetic clinical/legacy rows remain byte-equivalent in the migration test.

Remaining gates: independent review of Parts B/C, complete checks, and then Plan4. No real record or production migration has been performed.

## Fix round 1 (Parts B/C)

Reviewer reproduced admission after expiry when a scope lock wait outlasted access. Replaced the frozen function-entry timestamp with a clock callback evaluated after the scope lock and grant read. Added a held-lock/advancing-clock regression proving the domain callback is never invoked after expiry, while exact retained retries remain recoverable. Improved cloud negative fixtures to use fresh operation/sequence identities, so duplicate constraints cannot mask wrong protocol/epoch/server/capture/size checks. `test:lan-journal` now passes 5/5. Lint/build and both schema validations pass; cloud and LAN clients generate separately. Reviewer's final rerun pending.

## Final evidence

Independent complete Plan3 Round2 passed, including the original real wall-clock expiry/held-lock reproduction (zero domain callbacks/rows/journal/counter), 5 focused tests, lint and diff. Final implementer rerun: authority3/3, journal5/5, cloud/LAN schema validation pass. Cloud/LAN generation and root build pass. No new dependency, scope change or legacy data/migration mutation. Local additive migration: `20261021130000_local_journal`; cloud additive migration: `20261021120000_lan_sync_evidence`. Both paths were applied only in generated disposable local databases. Actual LAN migration CLI was independently exercised with an invalid cloud URL; no cloud fallback occurred.

Rollback keeps schemas and all evidence; no destructive down script. The full historical cloud migration chain, actual encryption/key custody, capability/epoch admission, production integration and physical hardware qualification are not claimed. Clinical/financial domain callbacks are not exposed yet; signed caller authority and domain-specific rules remain their later plans. Complete Plan3/AC03 approval is the independent review's verdict, not a self-approval in this report.
