---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Review units: A typed LAN state/provenance and signed-snapshot hydration; B allocation, arrival, status/session and priority commands; C proof/authority/journal/receipt transaction and failure tests. Existing shared/queueOrder.js is reused unchanged. DOCTOR reads; secretary owns queue/session/priority actions; secretary and OPD may receive prepared existing patients. Completion remains unavailable until diagnosis/billing phases. New registrations cannot enter this API.

Additive LAN migration20261021210000_local_shared_queue creates LocalQueueState, LocalClinicVisit, LocalQueueEntry and immutable LocalQueueCommand receipts. Composite relationships preserve scope/epoch/patient provenance; unique numbers and partial indexes enforce one active patient entry and one called/serving entry. Existing canonical IDs are retained; new IDs, actor/device, command/result and predecessor dependencies enter the encrypted journal. Visit reasons are encrypted. Domain, journal and stable receipt commit together under global-before-session lock order and optimistic revision. Clock, process ownership, epoch, signed capability and prepared selection are checked; stale updates return409. Receipt lookup remains possible after sealing while the prepared session is valid.

Checks: four guarded integration tests pass, including actual concurrent arrivals/calls/serves, exact operation retry/changed-envelope refusal, role isolation, priority equivalence, pause rules, duplicate/draft IDs, lost-result lookup, seal, new epoch, lock-wait expiry, lease loss and injected journal failure rollback. Five pure policy tests pass. Migration applied only to generated disposable loopback databases; both schemas validate and migrated schema comparisons report no difference. No cloud migration is needed for these local-only tables. Existing permission/role labels and online workflow bodies are preserved.

Skills: sdd-implement, lean-build, migration, cavecrew. Rollback disables the new entry/queue flags and retains all tables, journals and receipts; no destructive down migration. Independent review, real restricted-runtime-role proof and Phase10 installation/pilot qualification remain pending. No production use, push or deployment.
