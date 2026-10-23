# Design: shared local-server clinic outage fallback

- Feature: `.agents/features/20261021-local-clinic-outage/spec.md`
- Spec revision: 1; risk: high-risk
- Status: proposed for independent review; user authorized Plan 1 on 2026-10-21.
- Phase 1 code is an isolated nonclinical protocol model, not a deployed service.

## Context and constraints

The current PWA remains online-only and the previous operational browser runtime stays retired. The approved replacement uses one designated LAN server, prepared personnel/devices/patients, shared queues and diagnoses, draft-only new registrations, and full cash consultation payments with paper references. Online Clerk and application MFA remain the preparation authority. No new role or local password account is introduced.

Source observations: `server/src/server.js:19` launches cloud schedulers; `server/src/middleware/auth.js:214` verifies active Clerk sessions; `client/src/main.jsx:11` requires API reachability before normal bootstrap. Importing these unchanged as an offline runtime would be incorrect. The root contains the earlier uncommitted retirement and an unrelated Clerk security UI edit; retain both.

The earlier spec's D20 described the planning request. The later user instruction, "do 1. focus on code", authorizes this phase's prototype/design only; it does not authorize the remaining phases or production effects.

## Ownership and data flow

### Selected browser topology

Use a stable, trusted clinic HTTPS origin for participating staff devices throughout a prepared day. That server serves application assets and the prepared local bootstrap. Normal clinical operations still execute against the cloud; the local clinical database is not the normal primary. During a qualified outage, the same browser origin opens only the explicitly allowed local workflows.

The LAN origin and cloud API remain separate trust boundaries. A local gateway may forward normal authenticated requests to one fixed cloud API origin, preserving the Clerk bearer only in transit and never logging/caching it. The cloud validates its exact authorized party and normal role/MFA rules. Restrict forwarding by destination/path; never create an arbitrary proxy. The future implementation must test Clerk's selected hostname/origin configuration before marking daily preparation ready.

The public patient portal remains cloud-hosted. Its mutations affecting a prepared doctor/day use the same cloud transaction fence. Staff using a cloud URL directly do not bypass that fence. Participating devices use the designated server's LAN DNS name; their own localhost denotes a different machine.

Require a configured hostname and trusted certificate chain on each participating device, independent LAN DNS, and local assets without CDN dependencies during an outage. A managed private CA is an installation option, not something this phase installs. Certificate issuance/renewal must happen online in advance; expired/untrusted certificates block readiness. Do not disable browser TLS or private-network protections.

This topology avoids relying on a cloud page discovering a private IP or adopting another origin's service worker during the outage. Preparation still verifies the supported browser's network permissions, secure context and certificate trust. A separately prepared local origin would require an extra navigation/session boundary and unreliable outage-time handoff; it is not the selected default.

References checked 2026-10-21: [MDN secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts), [Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API), and [local network access](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access). These explain browser constraints; they do not verify the clinic's actual devices.

### Per-scope ownership

Protect `(doctorId, clinicDate in Asia/Manila)` with one designated appliance and a monotonic ownership epoch. Every mutating path for that scope must participate: APIs, patient bookings/cancellations, queue/priority, diagnoses, bills/payment actions, shared patient/archive/schedule/rate changes and background expiry/closure jobs. Shared changes acquire affected scope locks in a deterministic order.

The central rule is **invalidate the local standby before admitting a cloud writer**. A heartbeat timeout alone never transfers authority. Preparation is not ready until all deployed writers participate and the initial snapshot is complete at one guarded checkpoint.

```mermaid
sequenceDiagram
    participant C as Cloud scope transaction
    participant L as Local durable authority
    C->>C: Reserve unique intent under scope lock
    C->>L: WRITE_INTENT(epoch, checkpoint, intentId)
    L->>L: CAS READY to BLOCKED, persist intent
    L-->>C: Authenticated BLOCKED_ACK
    C->>C: Admit and commit or abort guarded mutation
    C-->>L: Terminal CHECKPOINT + complete verified delta
    L->>L: Apply contiguous checkpoint, return to READY
    Note over C,L: Any lost response before rearming leaves local BLOCKED
```

The cloud's durable reservation prevents another scope writer from proceeding while its outcome is unknown. The local compare-and-set and journal transactions are not in-memory locks in the implementation. At a quiet outage boundary, local READY can atomically become LOCAL. A subsequent cloud intent cannot obtain BLOCKED_ACK from LOCAL and cannot commit. If invalidation wins the race, local becomes BLOCKED before the cloud may commit, so takeover pauses until its terminal outcome and data are known.

Cloud commit/abort receipts consume the intent permanently. A late acknowledgment for an aborted/completed intent cannot reopen it. A checkpoint binds intent, previous sequence, new sequence, epoch and payload hash. It is issued only after the transaction is durably terminal. Local rearming requires that exact terminal result and complete data, not the absence of a network error. Authentic purpose-bound messages are necessary; a cloud WRITE_INTENT is never a local BLOCKED_ACK.

The appliance opens an outbound authenticated TLS control channel to the fixed cloud service (dedicated WebSocket or equivalent resumable delivery); the cloud does not need inbound access through the clinic router. Its service identity authorizes only enrolled scopes. Reserve the intent in a short cloud transaction, commit that reservation, then request local invalidation over the channel. Do not hold a database row lock across a network round trip. The eventual domain transaction reacquires the scope lock, checks that exact admitted intent/epoch, and commits its terminal outcome and change-feed entry atomically. Recovery must acquire that same lock and establish transaction drain before proving an uncertain intent aborted; a process timeout alone cannot authorize abort/rearming.

**Availability cost:** while a scope is prepared, a protected cloud mutation depends on the designated appliance's durable acknowledgment. If the appliance or network fails during admission, affected work may pause even while the public cloud is reachable. This is the spec's single-server/uncertain-authority failure boundary (D18); it preserves outage-only clinical ownership, not uninterrupted availability. There is no force-cloud or automatic replacement-appliance shortcut.

### Freshness and preparation

The initial selected snapshot is read consistently while the guarded scope has no admitted writer. Its manifest binds schema/protocol, scope, epoch, prepared actors/devices, selected IDs, exact rates/bills/gateway eligibility, checkpoint and content hashes. Import the entire verified manifest atomically before READY.

Every subsequent protected cloud mutation first invalidates standby and produces a contiguous terminal checkpoint/delta. Repeated/aborted intents retain terminal provenance. An unknown transaction, missing delta, omitted selected record, unsupported schema or failed durable import leaves the local server BLOCKED. A booking involving an unprepared patient invalidates readiness until its permitted preparation is explicitly complete; it must not disappear from the authoritative queue.

Gateway event ingestion is an independent evidence stream, not a conflicting clinic bill mutation. Accept and durably deduplicate valid provider callbacks during local ownership; defer incompatible canonical bill application. Any bill whose gateway inactivity/payment eligibility is active, uncertain, stale or unreconciled is excluded from local cash. Locally created bills cannot acquire a new cloud gateway operation because that protected cloud writer is fenced.

### States and reconnect

| State | Cloud domain writes | Local domain writes | Exit evidence |
| --- | --- | --- | --- |
| Unprepared | Ordinary cloud policy | Denied | Valid preparation and consistent checkpoint |
| CLOUD / local READY | Only after durable local invalidation | Denied | Guarded intent or qualified outage |
| CLOUD / local BLOCKED | Only the specifically admitted transaction | Denied | Proven terminal result and complete checkpoint |
| LOCAL | No new admitted cloud writer | Prepared permitted writes | Stable reconnect or access lock |
| RECONCILING / SEALED | Denied | Denied | Contiguous final outcomes, no required unresolved review |
| HANDOVER | Still requires fresh local epoch acknowledgment | Denied under sealed old epoch | Durable cloud handover receipt accepted locally |
| Paused/expired | No implicit authority release | Denied | Proven recovery under the same evidence trail |

On reconnect, stop local admission, drain transactions, and durably seal the final journal sequence. Upload through that sequence. Received, Applied, Waiting and Review are distinct outcomes. New registration applies patient-only duplicate checks; clinical import respects original doctor/queue provenance; financial import preserves amounts and gateway evidence.

Only after required outcomes are applied or explicitly resolved can the cloud durably issue the next epoch. The old local epoch remains SEALED. Until the appliance accepts the new epoch/checkpoint, another normal cloud mutation still cannot obtain its required acknowledgment. A lost final response is recovered by its stable handover identity, never by unsealing the old writer. Retain original operations after handover.

## Contracts

The following are implementation contracts for later phases; no endpoint is added in Phase 1.

| Boundary | Owner / purpose |
| --- | --- |
| `/api/clinic-outage/v1/preparations` | Cloud; online Clerk + current personnel MFA, explicit selected data/device/appliance scope |
| `/api/clinic-outage/v1/scopes/...` | Cloud; guarded intent/checkpoint and authority status, service credential with restricted audience |
| `/api/lan/v1/...` | LAN; allowlisted local capabilities, readiness, shared clinical/cash workflows only |
| `/api/lan-sync/v1/...` | Cloud; authenticated durable receipt/status/review/handover traffic for the enrolled appliance |
| `/api/offline/...` | Existing retirement response; never accept LAN envelopes here |

Every authenticated control message binds `protocolVersion`, `kind`, issuer/audience, `serverId`, doctor/day scope, epoch, intent/handover identity, sequence/checkpoint and payload hash. Sign canonical bytes with the expected purpose/key; do not trust a JSON `kind` alone. Check replay/terminal identity durably. Reject unsupported versions or identity/content mismatches without deleting work.

An operation envelope additionally binds original user/device/grant, stable operation ID, monotonic journal sequence, dependency IDs, capture time, expected entity/bill versions and payload. A durable receipt binds that identity/hash and distinguishes Received from final application. A changed payload under the same identity is a conflict. The applied/review result keeps canonical mappings and resolution attribution separate from original capture.

One local domain save, its deduplication identity and journal append form one transaction. One canonical application, its deduplication identity and mapping form one cloud transaction. Provider sends/notifications are not transaction retries. Reference/sequence numbers cannot be acknowledged before commit.

### Identity, keys and local access

- Online preparation uses existing Clerk identity, active local role/permissions, current personnel MFA and assigned-doctor scope. The cloud signs a separate bounded capability; never reuse a cached Clerk token as offline identity.
- Use a single-use short-lived preparation code bound to exact local origin, appliance, user and device. Redeem through authenticated server-to-server traffic; never put a bearer in a URL or accept a wildcard return origin.
- The device establishes an origin-bound nonextractable key while online. Local sessions require its prepared possession proof and an HttpOnly, Secure, host-only SameSite cookie. Require CSRF/origin checks and scoped socket authorization. New accounts/devices cannot enroll offline.
- Appliance secrets: local TLS key, purpose-restricted appliance signing/transport private key, local database credential and wrapped storage/backup keys. Keep OS-protected and out of logs/browser bundles. No cloud database admin credential, Clerk secret, MFA seed/recovery code, PayMongo, SMS, storage-service or SMTP secret is needed on the appliance.
- The cloud signing private key stays in the cloud; the appliance verifies configured public keys with bounded offline validity. Rotation cannot strand pending signed operations: retain verification provenance or require a reviewed recovery path.
- Encrypt designated server storage and backups, restrict service/OS accounts, and escrow recovery keys separately with recorded custody. Encryption does not defeat a compromised unlocked server. No clinical payload, token or usable receipt capability belongs in ordinary service-worker caches, localStorage or public logs.
- Expiry is the earlier of preparation + 12 hours and the next Asia/Manila clinic-day boundary. Anchor to server-observed time plus a bounded uncertainty interval and monotonic elapsed time. Suspend/restart, rollback, excessive uncertainty or missing anchors lock access until online revalidation. Timeouts never prove ownership. Sealing/restricted evidence upload may proceed after access expiry; operational reads/capture cannot.
- Current-role revocation may not arrive during total disconnection. Reconnection rechecks application eligibility and holds denied actors' evidence for authorized review; it does not erase the evidence or impersonate its author.

### Data and compatibility

Plan 2 adds cloud enrollment/scope/epoch/checkpoint metadata with restrictive uniqueness. Plan 3 adds separate LAN schema/config/client and cloud receipts/review/application work. Later domain plans add local visit/queue/diagnosis/draft/bill/cash tables. The ordinary `DATABASE_URL`/cloud Prisma config must never silently select the LAN database. Both use PostgreSQL and the installed Prisma adapter; no new dependency is assumed.

Retain the fourteen existing `Offline*` models and original migration history. This phase inventories schema names only; no database rows or browser vaults are opened, imported, counted or deleted. Existing `SyncOperation` is not a substitute for the new scope/epoch/provenance contract. Old installed clients continue to receive retirement responses.

Start at protocol/snapshot schema version 1. A daily readiness manifest fixes compatible cloud/LAN/client versions. Require all protected cloud writers to support fencing before enabling a scope; an old cloud process with unguarded write access blocks readiness. A mixed LAN/client version that cannot interpret the manifest refuses capture, retains work and offers recovery. Do not update the running appliance during local ownership/reconciliation; drain, hand over, back up, update, validate, then prepare again.

Paper references preserve the written receipt series/book plus number and collector/time. Enforce uniqueness within hospital/series/number; keep the original reference distinct from a globally namespaced cloud `externalReference`. Never auto-renumber a duplicate paper receipt or call a local observation a verified cloud receipt. New bill arithmetic uses exact decimal/minor units and captured rate revisions; zero/full-discount, partial or noncash settlement is outside this version.

## Failure, security, and rollback

- A process health response is not readiness, ownership or a saved clinical record. Missing preparation, data, transaction outcome, storage, LAN or authority produces a specific paused reason and manual fallback instruction.
- Database row locks/CAS and restrictive database roles must enforce the modeled atomic steps. Holding a JavaScript flag, having one browser tab or trusting a route middleware check does not prove transaction drain.
- Rollback first disables new local admission, retains current authority, seals/drains committed work, backs it up and reconciles or explicitly holds it. Keep the cloud fenced while unknown/unresolved local work exists. A release flag, expired grant or lost appliance must not erase the fence.
- An empty current epoch with a proven no-capture outcome may return through the normal handover protocol. An unresolved journal or destroyed appliance cannot be assumed empty. Recovery on another machine must verify the old epoch is no longer writable before promotion; automatic standby promotion is excluded.
- Expand-only migrations preserve old readers while the feature is unprepared. An older app may resume only after safe handover and verified absence of prepared/unresolved scopes. No destructive down migration or edits to old migration files are part of this feature.

## Non-functional evidence and targets

These are proposed support limits/acceptance targets, not measured hospital capacity or service guarantees. Plan 22 must measure them on the designated clinic equipment before a pilot.

| Area | Initial target / check |
| --- | --- |
| Workload | One appliance; up to 10 simultaneous prepared staff devices and 5 prepared doctor/day scopes |
| Dataset | At most 1,000 selected patients, 500 same-day visits and 50 MiB prepared projection data per appliance; reject overflow, never silently truncate |
| Save | Local durable mutation p95 <= 2 seconds and p99 <= 5 seconds at the support limit; no success before transaction commit |
| Quiet failover | Qualify cloud probes over 3 failed attempts at 2-second spacing; enter local <= 15 seconds only when READY, access and authority checks pass |
| Recovery | Recover a committed journal after process restart <= 60 seconds; authority uncertainty can legitimately delay writes longer |
| Backup | Encrypted committed-journal checkpoint at least every 60 seconds while capturing; target recovery point <= 60 seconds only when an independent durable backup exists |
| Restore | Target isolated restore <= 30 minutes; never advertise as achieved before a timed recovery drill |
| Retention | Never auto-delete pending operations/deduplication identities. Finalized local projections become eligible for removal only after durable final receipt plus a recorded approved retention policy. No automatic purge until that policy exists |
| Accessibility | Existing semantic tokens plus text/glyphs, keyboard-accessible forms and narrow-screen queue/cash controls |
| Observability | Scope/epoch, checkpoint and sequence lag, paused reason, capture/received/applied/review totals, receipt-series cash totals; redact names, diagnosis, codes and credentials |

The protocol model checks sequencing, identity fields, expiry and clock refusal under assumed authentic messages and atomic durable transitions. It does not prove database isolation, actual TLS/device trust, cryptographic authentication, payload completeness, gateway reconciliation, physical receipt custody or real hardware recovery. Those require the later implementation gates and independent review.

## Alternatives rejected

- Timeout/short lease as sole authority: cannot establish transaction drain or a complete final checkpoint.
- Always-local clinical primary: contradicts the user's outage-only selection.
- Independent browser outboxes: cannot provide the agreed shared queue and revives the retired model.
- Arbitrary cloud-to-LAN origin discovery at outage time: cannot assume origin trust, permission or a prepared session.
- Full cloud database replication/admin credentials on the appliance: exceeds selected-record access and adds unnecessary data/key exposure.
- Feature-flag rollback or immediate replacement server: cannot establish that pending local clinical/cash evidence is empty.

## Review and deployment boundary

Code ownership in this phase is limited to the nonclinical test prototype, its tests/script, design, source-of-truth future-scope note and this feature's state. Pricing/launch services, Prisma schema/migrations, normal auth/UI and retirement routes remain unchanged. Before Plan 2, independently review this design and confirm sequential ownership of shared schema/auth/payment files against the current reviewed pricing/launch baseline.

Simulated clients on one development computer do not replace two physical clinic devices, production hostname/CA/Clerk configuration or a real-record pilot. Record that distinction in the implementation report. Approval of the design and completion of the remaining phases are still required before any operational release.
