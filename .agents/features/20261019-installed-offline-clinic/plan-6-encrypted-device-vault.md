---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 6: Encrypt and preserve the per-user device vault

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D1, D3, D4, D5, D6, D7, D17, D20, D21, D22.
- Spec revision: 1
- Depends on: reviewed Plans 1 and 4; consume the approved envelope/recovery/installation contracts. Snapshot integration follows Plan 5 without changing its data scope.
- Status: planned
- Estimate: about 760 lines of diff, with independent review after 6A crypto/wrapping (~370) and 6B transactional storage/isolation (~390). Split before a part exceeds about 400 lines; do not omit failure tests to meet an estimate.

## Goal

Prepared data and captured work survive a normal restart as encrypted, account-isolated records. A local save is acknowledged only after its storage transaction commits. Expiry, logout and updates lock rather than erase pending clinical/cash work. Unsupported or unreliable storage blocks new offline preparation.

## Evidence (checked in the repository)

- `client/vite.config.js:105-115`: the current service worker precaches shell files, with API/socket paths excluded from navigation fallback. Preserve this static-only boundary; no sensitive response cache.
- `client/src/contexts/AuthContext.jsx:114-119` installs an ephemeral Clerk token provider; `:233-241` clears current session state on expiry; `:351-361` signs out. Add vault locking, not persisted token authentication.
- `client/src/services/api.js:20-27` gets bearer tokens per request. Offline envelopes/outbox records must never serialize Axios configs, headers or token-provider results.
- `server/src/security/applicationMfaCrypto.js:133-169` uses user-bound authenticated encryption on the server; it is precedent for purpose separation, not a reusable browser key store.
- `client/package.json:14-23` has no IndexedDB/crypto package; builtin WebCrypto and IndexedDB satisfy the proposed design without new runtime dependencies.
- Historical `.agents/features/20261016-offline-operation/plan-2-client-outbox-engine.md:195-197` deletes expired clinical payloads. D21/D22 explicitly supersede that retention rule.

## Phases

### Part 6A: Versioned encryption and key lifecycle

- New `client/src/offline/vaultCrypto.js` implements only reviewed key/envelope primitives with builtin WebCrypto: random data key, authenticated AES-GCM per record with fresh random IV, and authenticated metadata binding user/device/vault/record/schema identity. Reject swapped records, altered ciphertext, unsupported versions and invalid parameters.
- Derive the passphrase wrapping key with salted, versioned PBKDF2-HMAC-SHA-256 at least 600,000 iterations, subject to Plan 1's approved benchmark and strength policy. Benchmark on the supported low-end device; never silently lower the floor when slow. Keep algorithm/salt/work parameters in a bounded public envelope; never save the phrase or raw unwrapped data key.
- Keep usable keys in memory only while unlocked; import as non-extractable where compatible with the reviewed wrapping flow. Non-extractability is not hardware storage or XSS protection. Passphrase and device-signing material follow the separate reviewed wrapping contract.
- Add browser-side recovery-envelope generation/rewrapping consuming Plan 4. Retain the old working wrapper until a replacement wrapper is committed and escrow acknowledgement verified; interrupted recovery cannot orphan pending records. Recovery does not rotate action identities or grant new capture authority.
- Explicit lock clears component data, decrypted projections and key references. Javascript cannot promise physical memory zeroization or encryption against a compromised unlocked app; use accurate guidance.

### Part 6B: IndexedDB transactions, readiness and identity isolation

- New `client/src/offline/vault.js` owns versioned IndexedDB stores for public envelope metadata, encrypted prepared snapshots, encrypted pending captures and durable acknowledgement metadata. Use exact user/device/vault partitions and allowlisted payloads, never a generic API-response/config serializer.
- Write each capture plus its local state/dependency record atomically; resolve save success on transaction completion, not request success. Abort/quota/security/blocked-upgrade failures return a visible failure and preserve the form for correction. Use the reviewed crash/durability strategy; do not promise survival of device failure beyond browser guarantees.
- Readiness requires secure context, working required crypto, IndexedDB transactional round trip, compatible vault format, capacity estimate and persistent-storage status per the supported-browser contract. Request `navigator.storage.persist()` and inspect its result. A denied/unavailable required persistence check withholds readiness; do not attempt unreliable private-browsing detection as proof of safety.
- Existing `AuthContext.jsx` logout, session-expiry and account-change paths call an idempotent vault lock/clear-memory hook before exposing a different account. A failed live MFA revoke must not leave decrypted offline data visible. Cross-tab lock signals enforce ordinary UI isolation while encrypted pending stores remain intact.
- Restart always begins locked. Access expiry marks the vault inaccessible for normal offline actions without deleting payloads or wrappers. Another user's login cannot decrypt/read/replay this user's pending items; the original user can return through fresh online auth/recovery.
- Expose separate normal-capture and online-drain-only unwrap APIs. The latter requires Plan 7/9's freshly authenticated same-user assurance plus the phrase or Plan 4 recovery; it may open pending captures under an expired grant without opening its stale roster or re-enabling capture. Record that mode explicitly so an expired-grant guard cannot accidentally prevent authorized late sync.
- Keep pending registration/diagnosis/cash ciphertext regardless of age. Local payload removal requires durable terminal application/resolution evidence from Plans 9/16; received/waiting acknowledgement alone is insufficient. Plan 17 qualifies that preservation behavior. Retain minimal deduplication provenance as designed.
- Store upgrades are additive and transactionally preserve older versions. On blocked/corrupt/unsupported data, stop and offer the reviewed recovery path; never delete/recreate or replace with an empty vault. Detailed service-worker/update UX is Plan 7.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T6.1 | Plans 1, 4 | New `vaultCrypto.js`; recovery envelope client integration | AC14 | New `tests/unit/offline-vault-crypto.test.js`: round trip, IV uniqueness, AAD tamper/cross-user swap, no raw phrase/token/plaintext cache |
| T6.2 | T6.1 | New `vault.js` transaction API | AC15 | New `tests/e2e/offline-vault.spec.js`: request-success then transaction-abort, quota/write interruption; no false saved state |
| T6.3 | T6.1, T6.2 | Vault partition/lock hook; existing AuthContext lifecycle integration | AC16 | Vault browser suite: expiry, logout failure, switch account, reopen and original-user recovery preserve unreadable pending records |
| T6.4 | T6.2 | Vault readiness probes and supported-browser prerequisite results | AC17 | Vault browser suite: missing crypto/IDB, denied persistence, quota/round-trip failure all block readiness with a reason |

## Tests

- Real WebCrypto vectors and round trips; altered metadata, ciphertext/tag/IV, unsupported parameters, wrong phrase and cross-vault swaps fail without plaintext exposure.
- Actual browser IndexedDB commit/abort/upgrade tests rather than an in-memory mock alone; inspect IndexedDB, Cache API and localStorage for sensitive plaintext and tokens.
- Pending fixtures include one registration, one diagnosis and one cash capture; verify unchanged identity/ciphertext after lock/restart, failed recovery and account switch. New records remain disabled until later role plans.
- Record PBKDF2 timings and readiness checks on the supported low-end physical device; virtual browser evidence alone does not qualify all devices.

## Out of scope

- O1: native packaging, LAN sharing, cross-device networking and closed-app sync guarantees.
- O2: Patient or Administrator operational offline work.
- O3: secretary first-time patient creation or queueing unsynced staff registrations.
- O4: offline gateways/non-cash/refunds/full discounts, linking/invitations, MFA changes, documents, SMS, reports, backups, schedules or price editing.
- O5: full directories/history, generic API caching or Clerk credentials as offline identity.
- O6: automatic merges, amount corrections/refunds or permission/MFA weakening.
- O7: globally live ordering, instant disconnected revocation or a broad online freeze.
- O8: hardware attestation, tamper-proof clock, compromised-app protection or device/storage-loss recovery guarantees.
- O9: doctor discovery of visits first created on another disconnected device.
- Server escrow authority is Plan 4; role snapshot contents are Plan 5; offline bootstrap/unlock is Plan 7; sync/terminal payload removal is Plan 9/16. Stronger removable backup exports are a separate future decision.

## Acceptance

- Spec: AC14, AC15, AC16, AC17.

- Primary AC14-AC17 are mapped once in the task table. D1-D22 remain binding; local security does not authorize additional data or actions.
- No server database migration is expected: local IndexedDB versioning consumes Plan 2 server authority/recovery tables. Document the local upgrade/rollback path and retain old readers while pending work exists.

## Verification

- Existing: `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- New test file command after creation: `node tests/unit/offline-vault-crypto.test.js`.
- New storage-only browser suite, using existing Playwright command/config: `npm run test:e2e -- tests/e2e/offline-vault.spec.js`. Exercise actual vault modules through a synthetic browser fixture on the existing development origin with no patient/API fixtures or external calls. This is transaction/isolation proof only, and does not claim service-worker or cold-start qualification. It avoids making Plan 6 depend on its successor.
- After Plan 7 introduces its built-preview harness, adapt/reuse those storage fixtures and rerun the integration under `npm run test:e2e -- --config playwright.offline.config.js tests/e2e/offline-vault.spec.js`. No runtime production auth bypass or debug secret is added for either fixture.
- Manual: inspect storage with synthetic fixtures, lock across two tabs/accounts, reload offline, force failed persistence/storage and record exactly which device/browser versions passed.

## Expert skills to apply

- `migration`: preserve older vault/envelope readers, transactional upgrades and recoverable keys throughout updates/rollback.
- `lean-build`: builtin crypto and bounded IndexedDB API only; no general cache/authentication framework or unapproved dependencies.

## Risks and stop points

- A browser may deny persistence, users can clear even persistent storage, and a lost device can lose unsynced work. Refuse unqualified readiness; state the remaining limit without claiming permanent storage.
- Missing reviewed recovery/crypto policy, unavailable old recovery key or failed target-device benchmark blocks qualification. Do not lower security or clear the vault to unblock it.
- No normal application-auth user can be synthesized from cached data. Existing Clerk and MFA policy remains unchanged.
