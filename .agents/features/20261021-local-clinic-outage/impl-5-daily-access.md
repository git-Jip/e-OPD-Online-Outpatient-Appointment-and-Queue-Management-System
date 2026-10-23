---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

# Plan5 daily preparation

User authorized Phase3 (Plans5-6) and explicitly requires changes limited to offlineMode. Existing login, role permissions, queue, diagnosis and pricing/payment implementations remain unchanged. Only dedicated outage routes, additive cloud/LAN storage and independent client preparation code are in scope. Prior uncommitted retirement/auth edits are retained; 257 baseline changed/untracked paths hashed before this work. Plan4 complete independent pass precedes this phase. No commit/push/deployment or real-record preparation is authorized.

Skills: sdd-implement, lean-build, migration and cavecrew independent investigation/review. Investigator identified live Clerk validation's conditional legacy branch: the new router must require the existing live Clerk identity middleware, application MFA release and recent proof explicitly, without changing normal auth middleware.

## Review units

PartA: native Ed25519 purpose/issuer/audience/identity/version/time envelopes, P256 IEEE-P1363 browser possession and dedicated AES256GCM storage helper; monotonic online-time anchor with bounded uncertainty, rollback/suspend/restart refusal. Unit tests cover altered messages, incompatible purpose/key/device, encryption AAD/tamper, midnight/12h and clock loss. Helpers are not public authorization routes.

Initial unit boundary: PartB covered additive preparation handoff/session/challenge storage and cloud issuance/redeem; PartC covered local scoped sessions and possession/CSRF; PartD covered separate cloud/LAN routes and nonextractable browser device/bootstrap. Those parts were pending at the first PartA report and are all complete at the final gate below.

Completion update: all four bounded parts subsequently implemented and independently reviewed. Whole Plan5 access-foundation gate now passes per review-5, including the B1 and D1 security fixes; eight server access checks and three actual Chrome checks, lint/build/schema/diff pass. The earlier paragraph records the initial unit boundary only. Plan6's real snapshot provider/import and Plan10's mounted initial/logout/account-change binding remain required before use; no clinic-ready claim is made.

PartB now implemented for independent service/storage review: new cloud `LanPreparationAccess` plus fixed enrolled origin; local challenge/session/request-nonce tables via additive `20261021140000_lan_daily_access` and `20261021141000_local_daily_access`. Original migrations are not edited. One-use handoff stores only hash, exact challenge, signed capability, public device key and cloud-only Clerk session ID. Issuance checks live route proof (next unit), active account/role/permission, active doctor/assignment and current recent application MFA; redemption rechecks actor and injected live Clerk session, device proof, one-use code, scope epoch and revocation. Snapshot builder is a required trusted dependency; the test uses a synthetic projection, and the real bounded snapshot implementation is Plan6. No production route can prepare without it.

Focused access tests4/4 pass: primitive security/clock plus populated disposable DB handoff race (one winner), challenge replay, non-MFA/foreign actor/doctor, changed proof, hashed-code retention and unchanged appointment state. Existing naive timestamp columns require ISO-string synthetic PG fixtures; using pg Date values initially encoded local host time and produced an expected MFA refusal. Corrected the fixture, preserving application checks. PostgreSQL's current adapter emits a deprecation warning during the simultaneous-redemption test; outcomes still serialize correctly. No existing authentication policy or clinical workflow edited.

## PartB fix round1

Independent review reproduced an appliance proof expiring during live Clerk validation while its code remained valid. Issuance now revalidates the original signed preparation challenge after snapshot work; redemption revalidates its exact purpose/code/challenge proof against fresh time and the current enrolled key/origin after actor checks and row locking, immediately before consuming. MFA time is evaluated after the actor's database queries. Regression advances time31s during live validation and121s during snapshot work; both refuse, retaining the unconsumed code/original grant count. Separate local session unit remains in progress.

## PartC local session enforcement

`security/access.js` imports only local/crypto contracts. A fresh signed cloud response bound to an unpredictable request nonce and local challenge establishes a bounded clock anchor. Atomically imports the verified snapshot (trusted required Plan6 seam), grant, one-use local handoff, and hashed token/CSRF session. Previous account/device sessions are revoked without deleting grants or journals. Each authorized read/write consumes an exact method/path/body/session/device-bound nonce, verifies signed grant against persisted actor/device/doctor/day/epoch, checks newer epochs and access bounds server-side. Local routes and clinical writers remain absent at this unit; no bare cookie confers data access. Socket helper requires a consumed device-possession handshake and independently disconnects on expiry/revocation/clock loss; Socket.IO stays denied in runtime.

Tests now cover a complete synthetic cloud-to-LAN handoff, one-use replay, wrongCSRF/key/body, request replay, hashes at rest, actual logout refusal and socket expiry, with retained grant/journal counts. Browser/router integration and real snapshot provider remain PartD/Plan6.

## PartD route/browser integration

Dedicated cloud router is mounted only at `/api/clinic-outage/v1`; default disabled and also requires application-MFA release. It uses unchanged `authenticateMfaIdentity` (active live Clerk, no legacy) and unchanged recent first-factor/application MFA middleware. Fresh actor/profile/permission checks stay in the dedicated service. A fixed server-to-server redeem endpoint verifies enrolled appliance/device proofs; no arbitrary URL/proxy. Existing route implementations and permission definitions are unchanged.

LAN access router is optional `LAN_ACCESS=preparation`: origin-bound JSON POST only, rate limits, strict request schemas, HttpOnly/Secure/host-only/SameSiteStrict cookie, hashed CSRF, server-derived identity and nonce proof. All clinical paths remain503. Dedicated file configuration loads only appliance signing key, cloud public verification history and separate32-byte storage keyring; no cloud credentials. Runtime signed handoff transport uses fixed HTTPS origin, redirect refusal, timeout and streamed size bound. Clock heartbeat fails closed after suspend/rollback/process restart. Snapshot provider/import currently refuse until Plan6 implements them; no empty dataset can gain access.

New browser device module persists only nonextractable origin-scoped CryptoKeys, random device ID and CSRF/session metadata in IndexedDB. It never receives the Clerk bearer: caller uses the existing authenticated cloud API. Codes stay in memory, redeemed over trusted origin; exact per-request bytes shared through new feature-only `shared/lanProtocol.js`. New preparation status panel is provided for Plan10's prepared entry; no existing dashboard/navigation is changed. Real personnel sign-in on the designated LAN origin remains Plan10/qualification, not a new login flow here.

HTTP tests2/2 verify cookie flags, foreignOrigin/unknownbody rejection, actual existing liveClerk/reverification middleware (both factors, legacy refusal, forced actor identity). An initially too-short synthetic Clerk session ID failed the existing validation; fixture corrected, auth unchanged. Browser investigator builds a two-file isolated Chrome test for key persistence/reload/full browser restart and Node signature verification; results pending. WholePlan5 final independent gate pending.

Browser code has a same-origin Web Lock around preparation so tabs cannot replace the device key/session concurrently; unsupported browsers refuse preparation. Root's dedicated `test:e2e:lan-device` runs tests under `tests/lan-browser`, preserving the default cloud E2E discovery. Actual system Chrome2/2 passes, including nonextractable IndexedDB key persistence across full browser shutdown/relaunch, Node verification of every possession signature, no bearer/capability/record/code storage, nonce-session substitution and local logout metadata removal. Mock loopback backend only; physical devices and live Clerk/CA/origin provisioning are not claimed. All8 server access tests pass after correcting the synthetic session ID. Normal cloud auth/service/page files remain equal to the Phase3 baseline; only the new outage router mount modifies cloud app registration.

## PartD fix round1: account transitions

Reviewer found explicit lock alone did not bind account changes/logout. New feature-only `bindPreparedAccount` and `usePreparedAccountBinding` gate the preparation panel and lock the old device session on a changed or null account, including initial mount after a restart. Browser preparation compares both authenticated cloud response and signed-grant-derived local response user IDs to the current local personnel account; only that subject is retained in session metadata. Every prepared request requires that same current bound account and checks it again around async proof/request work so an old response cannot cross an account transition. Logout uses the original proof solely to revoke; metadata clears even on transport failure and failure is propagated (server revocation is not reported confirmed). The old on-line AuthProvider remains unchanged; Plan10 must mount this binding at the prepared-entry account boundary. Chrome regression adds A-to-B locking and signed-out cold-entry locking without a protected read. These are feature-adapter checks, not a claim that current cloud dashboards mount the future prepared workspace.
