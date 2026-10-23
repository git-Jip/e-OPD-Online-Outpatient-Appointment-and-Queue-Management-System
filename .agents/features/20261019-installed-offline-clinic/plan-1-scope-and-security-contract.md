---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 1: Establish the scope, security contracts and implementation baseline

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D1-D22; architectural prerequisite for every acceptance criterion.
- Spec revision: 1
- Depends on: none; coordinate the reviewed `20261019-secretary-price-rules` baseline before any shared schema, rate, or billing file is changed.
- Status: planned
- Approval note: implementation plans and the proposed ADR still need approval. The user's approved scope is not approval of every engineering detail below.
- Estimate: approximately 250-400 documentation lines per reviewed part, not a time estimate. Split after ownership/scope alignment, before security contracts, if the design exceeds the review budget.

## Goal

Produce and independently review `design.md` for the installed offline workspace. Align the source of truth with the approved future scope, resolve concrete protocol and recovery details, and make every later phase implementable without depending on this conversation. No operational offline feature is enabled by this phase.

## Evidence (checked in the repository)

- `docs/proposed-project.md:91`: current offline policy forbids this future capability; it must not be silently treated as already amended.
- `.agents/state/tasks.md:9`: reviewed pricing changes share the schema and billing consumers. Do not reset, overwrite, commit or push that work as part of this phase.
- `client/src/main.jsx:16`, `client/src/contexts/AuthContext.jsx:108`, `client/src/routes/ProtectedRoute.jsx:21`: normal authentication cannot serve as a cold offline bootstrap.
- `server/src/common/utils/date.js:1`: hospital business time is Asia/Manila; do not substitute browser/host timezone.
- `server/src/services/doctorModuleService.js:1043`, `:1355`: diagnosis/serving and completion/diagnosis guards must remain intact for normal online traffic.
- `server/src/services/staffOperationsService.js:632`, `:669`, `:677`: live billing requires official completion and can contact PayMongo, so it is not the offline replay implementation.
- `server/prisma/schema.prisma:634`, `:641`, `:660`: retain canonical queue identities/numbers.
- `server/src/services/queueOrderService.js:1`: existing order is shared clinic policy, not a place to invent a new offline priority system.
- `playwright.config.js:22`: default browser tests use development mode, not the built service worker.

## Phases

### Phase 1: Record the authoritative scope and ownership

- Confirm spec revision 1 and record the reviewed pricing baseline by commit and/or reviewed working-tree diff identity. A new commit/push is not required or authorized. If the shared owner is still editing it, order that work first and pause only the conflicting implementation phases.
- Update `docs/proposed-project.md` to distinguish **implemented connection-required behavior** from **approved, not yet implemented offline scope**. Include role limits, separate unlock, cash/new bills, pending registration, diagnosis dependency and independent-device/manual-handoff limitations.
- Register the proposed ADR 0003 in `.agents/decisions/README.md` with an explicit acceptance decision; do not silently mark it accepted before the plan/design review permits that.
- Preserve the older `20261016-offline-operation` folder as historical material. New implementations read this spec and these plans; old approval labels are not a shortcut past the new requirements.

### Phase 2: Write the high-risk design contract

- NEW `design.md`: define exact request/response schemas, errors, actor/role ownership, grant/vault/action versions, migrations and rollback. Proposed module names in subsequent plans become implementation contracts only after this review.
- Use one new `server/src/routes/offlineRoutes.js` mounted at `/api/offline`. Preparation/activation and key recovery are online-only. Capture transport is `POST /api/offline/actions`; status is `GET /api/offline/actions/:actionId` scoped by authenticated device/user. Allow only `patient.registration`, `queue.history`, `diagnosis.draft`, `bill.draft`, `cash.capture`.
- Define `OfflineActionReceipt` states `RECEIVED`, `WAITING_DEPENDENCY`, `NEEDS_REVIEW`, `APPLIED`, `RESOLVED`. `APPLIED`/resolved-with-recorded-outcome are durable terminal acknowledgements. Receipt alone is not an official registration, completion, or payment.
- Define progress triggers explicitly: receipt of a dependency, a successful domain application/resolution, and an authenticated repeat `POST /actions` with the same unchanged nonterminal action identity each request bounded reevaluation of related staged work. Terminal duplicates only return their result; `GET` stays read-only. Recheck each original author's current role/ownership without requiring their browser to remain open, and never let the triggering caller edit another actor's evidence. No global FIFO or always-on jobs framework is needed.
- Queue history has immutable revisions under one local consultation ID, with sequence/base-version and prefix consistency. A later compatible applied revision resolves covered earlier revisions with a durable `SUPERSEDED_BY_APPLIED_HISTORY` reason and canonical linkage. Different content for the same revision or a divergent branch becomes review; do not mutate old action bodies or leave covered unfinished captures pending forever.
- Define `OfflineDevice`, `OfflineAccessGrant`, `OfflineVaultRecoveryEnvelope`, `OfflineQueueClaim`, `OfflineActionReceipt`, `OfflineConsultationHistory`, `OfflineDiagnosisDraft`, `OfflineCashCapture`; the recovery envelope owns encrypted per-vault key/version retention. Store the bill snapshot with its receipt/history rather than building a generic jobs platform.
- Make preparation two-stage: fetch/validate projection and enroll recovery; persist/verify the local encrypted vault; then activate the signed grant/claim; finally durably save that grant before showing Ready. Handle a failed last save/release without leaving a misleading local Ready indicator.
- Server computes a secretary/doctor clinic boundary from the selected day's applicable clinic window; if it cannot establish a boundary, refuse preparation. Staff patient-only grants use the end of the hospital-local date. In both cases cap at preparation plus 12 hours and include the exact deadline in the signed grant/UI. Do not invent hospital opening hours.
- A claim allows one nominated offline queue device; it does not promise to prevent every online cancellation, booking, expiry or doctor action. Keep broad online freezes out of scope. Version conflicts become review items and the offline board stays labelled local/stale.
- Offline doctor entry targets only prepared existing appointments. For a visit first created by the secretary while disconnected, supply a post-sync Doctor-only identified pending-history view and note route; manual notes cover the outage. Never infer the link from independently generated local IDs or let the secretary author the diagnosis.
- Existing serving-row history that would leave a live pointer referring to completed work waits for explicit, fresh, owner-confirmed return-to-live reconciliation. Unrelated completed history never moves the live pointer or sends stale operational messages.

### Phase 3: Fix the vault, recovery and failure details

- Recommended built-in cryptography: random vault data key; AES-256-GCM with fresh per-record IVs and user/device/vault/schema authenticated metadata; passphrase-derived wrapping key using versioned salted PBKDF2-HMAC-SHA-256. Start with at least 600,000 iterations, benchmark supported low-end devices, and review changes rather than silently lowering security. The passphrase is never stored or sent as an account credential.
- Sign grants with a dedicated server asymmetric key; pin the trusted verification key ID/format in the prepared installation contract. Recommended ECDSA P-256/SHA-256, with a tested Node/WebCrypto signature encoding. Keep signing and recovery key material separate from MFA, gateway, database and backup keys.
- Use a dedicated recovery-public-key envelope for the vault data key. Store only its encrypted recovery envelope server-side. Recovery is exact-user/device, online, fresh Clerk first-factor plus e-OPD MFA, audited and rate-limited; rewrap locally under the replacement phrase. Forgotten phrase while offline requires reconnection. Explain escrow access in the privacy/operations guidance.
- Fix dataset/payload bounds, passphrase validation, inactivity lock interval, recovery throttles, clock-anomaly behavior and supported browsers in this design. These are engineering parameters requiring review, not claims that they have already been implemented. Readiness must fail clearly if required security/persistence features are unavailable.
- Preserve sealed pending work on expiry/logout/account switch/update. Expired capture authority does not prohibit later authorized submission of within-window observations. Signature/capture time is device evidence, not a tamper-proof clock or proof that physical cash changed hands.
- Separate two unlock modes: normal offline capture requires an unexpired grant; online drain-only unlock requires fresh same-user Clerk/MFA and the known phrase or authorized key recovery, using the old grant only as provenance. Drain-only access exposes pending work, not the expired prepared roster or new-capture controls. A lazy online auth bridge mounts only after API reachability or an explicit Sign in to sync action, so cold offline boot remains independent of Clerk while reconnection can acquire ephemeral same-user tokens.
- Define exact amount units/rounding from current billing helpers; store captured rates, line items, discounts, amount collected, paper reference and asserted collection time immutably. Never backdate the actual server verification time. No offline full-discount settlement or partial-payment expansion.
- Adopt a server preparation/capture feature gate defaulting off. Disabling new capture must leave authenticated recovery/status/replay available for existing valid work; a cached disconnected client cannot learn an emergency revocation instantly.
- Document browser limits: persistence is not a backup against user deletion/device loss; encryption does not protect an unlocked compromised origin; multiple disconnected devices cannot share new work. No guarantee of background sync while closed.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Source-of-truth future scope, pricing ownership, ADR index | Design prerequisite; D1-D3, D20, D22 | Reviewed policy diff; exact shared-file baseline recorded |
| T1.2 | T1.1 | NEW feature `design.md`: data/API/role and dependency contracts | Design prerequisite; D8-D19 | Cross-role scenario walkthrough and review checklist |
| T1.3 | T1.2 | NEW feature `design.md`: cryptography/recovery/retention/limits | Design prerequisite; D4-D7, D21 | Threat/failure table; independent security/design review |

Runtime acceptance criteria have their primary owners in Plans 2-17; this documentation gate does not double-claim their implementation.

## Tests

- Review staff-new-draft/existing-secretary-patient and new-bill/cash examples against the spec.
- Walk through doctor-first and history-first delivery, unknown offline-created visit, old serving pointer, changed bill, revoked assignment, clock rollback, forgotten phrase and data-store deletion.
- Review the declared grant expiry examples at midnight, overlapping windows and missing schedules, using Asia/Manila.
- Primary references for the design, paraphrased rather than copied: [Web Crypto security considerations](https://www.w3.org/TR/webcrypto/#security-considerations), [Storage persistence](https://storage.spec.whatwg.org/#persistence), [IndexedDB transactions](https://w3c.github.io/IndexedDB/#transaction-concept), [OWASP password work factors](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2).

## Out of scope

- Spec O1-O9 apply: no native/LAN/closed-app guarantee; no Patient/Admin offline; no secretary first-time records/queue; no non-cash/provider/refund/link/document/report/schedule/price-policy actions; no directory dump or stored Clerk credentials; no auto-merges or weakened permissions; no global-live/instant-revocation promise; no hardware/storage-loss guarantees; no disconnected discovery of new remote visits.
- This phase contains no application or schema implementation. Plans 2-17 own that work after approval/review.

## Acceptance

- Scope and current implementation are described separately; the ADR's actual status is explicit.
- `design.md` covers every contract above, privacy/security limits, forward path and rollback; independent review passes before Phase 2 implementation.
- Pricing/shared-file ownership is resolved before conflicting edits. If business scope needs to change, revise the spec rather than quietly adopting an older proposal.

## Verification

- `git diff --check` on the documentation diff; verify all relative links and primary D/AC ownership in the plan set.
- No application tests or migration are needed for this documentation-only phase; run the later phases' checks when their code/data changes exist.
- Manual: reviewer can follow preparation, offline restart, new bill/cash and recovery through concrete states without assuming a live Clerk session offline.

## Expert skills to apply

- `lean-build`: keep this to the approved personnel slice and existing PWA; reject generic sync infrastructure.
- `migration`: define compatibility, preservation and guarded rollback before introducing tables/formats.
- `document-module`: revise affected module documentation only when describing an implemented or explicitly planned state accurately.

## Risks and stop points

- Unresolved business/permission/data-loss decisions in the design: ask one concrete question with a recommendation; do not substitute a generic caveat for a working contract.
- No deployment, public tunnel, production data, dependency installation, commit or push is authorized here. Existing no-push instruction remains binding.
