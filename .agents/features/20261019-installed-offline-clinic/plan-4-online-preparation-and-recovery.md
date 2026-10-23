---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 4: Issue bounded online preparation and recover vault access

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D2, D3, D4, D5, D7, D15, D18, D20, D21, D22.
- Spec revision: 1
- Depends on: Plans 1-2 reviewed; Plan 1 fixes exact cryptographic, time, enrollment-proof, recovery and activation contracts.
- Status: planned
- Estimate: about 740 lines of diff in separately reviewed 4A issuance/validation (~380) and 4B recovery/authorization tests (~360). Split before extending either part beyond about 400 lines.

## Goal

An authenticated personnel user can enroll their installation, request only permitted daily offline scope and recover their sealed vault online without losing pending work. Preparation is provisional until the bounded dataset and local storage checks in Plans 5-7 complete; this backend alone must never claim Ready for offline.

## Evidence (checked in the repository)

- `server/src/middleware/auth.js:135-179` checks current Clerk identity, active local account/role and personnel assurance; `:273-315` implements recent first-factor plus application-MFA step-up for sensitive recovery.
- `server/src/security/clerkSessionStatus.js:21-47` checks live Clerk session status and refuses unavailable verification. Offline grants cannot replace this at issuance/recovery/sync.
- `server/src/services/applicationMfaService.js:43-74` grants session-specific assurance; `:80-98` checks expiry/factor version/revocation. Do not extend that assurance into an offline login.
- `server/src/common/utils/date.js:1` uses `Asia/Manila` for hospital time. `server/src/services/queueSessionClosureService.js:28-81` derives clinic ends from schedules/exceptions and queued appointments, but its helper is private.
- `server/src/security/applicationMfaCrypto.js:16-27`, `:133-169` demonstrates purpose-specific encrypted envelopes; its MFA key must not be reused for grant signing or vault recovery.
- `server/src/app.js:40-43`, `:68-69` provides no-store API responses and a health endpoint. `server/src/services/auditService.js:12-33` accepts a transaction database for attributable audits.

## Phases

### Part 4A: Online identity, scope and signed grant

- New `server/src/routes/offlineRoutes.js`, mounted in existing `server/src/app.js` at `/api/offline`; add new `server/src/controllers/offlinePreparationController.js`, `server/src/services/offlinePreparationService.js` and `offlineGrantService.js`. Extend this one router sequentially in later plans.
- All routes use existing `authenticate`, explicit OPD Staff/Doctor Secretary/Doctor role gates and existing relevant operational permissions; resolve doctor assignment server-side. Patient/Admin, inactive profiles, missing MFA and arbitrary requested actions are denied. No new broad role permission or Clerk token bypass.
- Add bounded Zod inputs at the service boundary. Enrollment proves possession of the installation key using the reviewed challenge format. Owner identity comes from current auth; supplied user/doctor/role values do not confer authority.
- Proposed endpoint contract: `POST /preparations` creates/returns a versioned provisional preparation, `POST /preparations/:id/activate` confirms the matching complete snapshot manifest, grant version, escrow envelope and local readiness attestation. First persist/verify the encrypted dataset, then activate/sign the grant and acquire the claim, then durably save the activated grant before showing Ready. A lost response or failed final save returns the same preparation/claim identity for retry or explicit cleanup; it never creates a misleading Ready state. Exact payloads/status codes come from reviewed design. Local readiness attestation is not server authorization. Queue acquisition uses Plan 2's serialized helper.
- New `server/src/security/offlineGrantCrypto.js` signs deterministic versioned grant bytes using a dedicated asymmetric signing key; new `client/src/offline/grant.js` verifies with trusted cached public keys. Follow reviewed algorithm/signature encoding exactly. Bind issuer/audience, grant/user/device/key thumbprint, role/actions, doctor/session/date, issue/expiry, dataset manifest and format. Unsupported algorithms/key IDs/versions or altered/foreign identities fail closed.
- Compute boundary from server hospital time and the reviewed clinic window. Doctor/secretary require the selected applicable clinic boundary; patient-only staff preparation uses the reviewed hospital-date boundary when no clinic applies. Set expiry to `min(boundary, serverNow + 12h)`; missing/ended boundary refuses preparation. Do not use the browser's date, user's display timezone or invented hospital hours.
- Existing `server/src/config/env.js` receives purpose-specific validated signing/recovery configuration only after Plan 1 settles names/rotation. Keys are server-only; no private keys in `VITE_`, responses or logs. Keep trusted old verification keys while pending old work is accepted. Preparation/capture feature gates default off and require valid configuration before enabling; disabling new preparation/capture retains authenticated recovery/status/safe draining for existing work.

### Part 4B: Recover the exact user's key online

- New `server/src/security/offlineRecoveryCrypto.js` and `server/src/services/offlineRecoveryService.js` handle encrypted escrow envelopes, with an independent recovery key and key ID. Store no plaintext passphrase or reusable raw browser data key. Browser rewrapping is completed in Plan 6.
- Add `POST /vaults/:vaultId/recover` to the same router. Require current exact original user, active permitted role/ownership, live session checks and existing recent Clerk/application-MFA reverification **before** releasing any recovery material. These checks are not covered by payment/account-link no-extra-prompt exceptions.
- Recovery accepts an expired offline grant as provenance when online authorization is freshly established; it cannot issue new offline capture authority implicitly. Bind the response to the proved installation/recovery challenge as specified by design; set no-store, redact sensitive values and audit actor/device/vault/key version/result.
- Retain the prior valid envelope until rewrapping and new escrow acknowledgement complete. Failed/wrong-user/partial recovery never replaces the vault, deletes pending payloads or resets a passphrase offline. Key rotation keeps old decryption support for unresolved vaults.
- New `client/src/services/offlineService.js` exposes typed-by-contract plain JavaScript preparation/recovery calls through existing API auth. User-facing preparation/unlock and recovery entrypoints belong to Plans 7 and 16; Plan 17 qualifies them.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T4.1 | Plans 1-2 | New offline router/controller/preparation/grant services; existing app/env | AC07 | New `server/tests/integration/offline-preparation-flow.test.js`: allowed personnel scope and denied role/permission/MFA/assignment/device inputs |
| T4.2 | T4.1 | New server grant expiry helper within `offlineGrantService.js`; existing date primitives | AC08 | New `server/tests/unit/offline-grant-crypto.test.js`: hospital-date/clinic-end/12h boundaries, missing window and ended window |
| T4.3 | T4.1, T4.2 | New `offlineGrantCrypto.js`, `client/src/offline/grant.js` | AC09 | Grant unit cross-runtime fixtures: altered payload/signature, unknown format/key/algorithm, foreign device/user/scope |
| T4.4 | T4.1 | New recovery crypto/service/route and client offline API adapter | AC10 | New `server/tests/integration/offline-recovery-flow.test.js`: fresh exact-user recovery after expiry, audit, cross-user denial, no mutation/deletion on failure |

## Tests

- Use real cryptographic fixtures and Node WebCrypto for signature interoperability, no mocked always-true verifier. Verify key rotation, response redaction and missing-key fail-closed behavior.
- Auth HTTP tests exercise the real middleware seam in application-MFA mode as well as isolated database fixtures; legacy test login alone does not prove production MFA/recovery checks.
- Concurrent preparation cannot grant a second queue owner. Snapshot/escrow/local-readiness failure cannot produce an activated preparation.
- Recovery retains ciphertext, action identities and prior valid wrapper after wrong account, stale assurance, unsupported key or interrupted response. No implicit new daily grant.

## Out of scope

- O1: native packaging, LAN sharing, cross-device networking and closed-app sync guarantees.
- O2: Patient or Administrator operational offline work.
- O3: secretary first-time patient creation or queueing unsynced staff registrations.
- O4: offline gateways/non-cash/refunds/full discounts, linking/invitations, MFA enrollment/recovery changes, documents, SMS, reports, backups, schedules or price editing. Online **vault unlock recovery** here is distinct from MFA-factor recovery.
- O5: full directories/history, generic API caching or Clerk credentials as offline identity.
- O6: automatic merges, amount corrections/refunds or permission/MFA weakening.
- O7: globally live ordering, instant disconnected revocation or a broad online freeze.
- O8: hardware attestation, tamper-proof clock, compromised-app protection or device/storage-loss recovery guarantees.
- O9: doctor discovery of visits first created on another disconnected device.
- Role datasets belong to Plan 5; browser encryption to Plan 6; preparation/unlock page to Plan 7; end-to-end user recovery return to Plan 16. No clinical/cash capture is enabled here.

## Acceptance

- Spec: AC07, AC08, AC09, AC10.

- Primary spec ownership: AC07-AC10 as mapped once in the task table; D1-D22 remain binding cross-plan boundaries.
- No plaintext persisted recovery/client-signing secrets, raw payload logging, new Clerk login path or weakening of existing MFA. Issuance and recovery audit writes are attributable and recovery side effects follow fresh checks.

## Verification

- Existing: `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`; new direct unit command after adding its file: `node server/tests/unit/offline-grant-crypto.test.js`.
- Add `test:offline-preparation` and `test:offline-recovery` scripts to existing `server/package.json` using its integration-runner pattern, and run `npm --prefix server run test:offline-preparation` plus `npm --prefix server run test:offline-recovery` against verified disposable local PostgreSQL only.
- Extend existing `server/tests/unit/application-mfa-authorization-http.test.js` or a focused new fixture to prove actual MFA checks. No external invitation, gateway or production changes.
- Manual at integration: observe hospital-local expiry displayed from server data, failed preparation without readiness, and exact-user recovery retaining the pending count. Full UI ownership is later.

## Expert skills to apply

- `lean-build`: reuse live auth, date, validation and audit seams; no general offline identity provider.
- `migration`: keep grant/envelope versions and old recovery keys compatible with pending work.

## Risks and stop points

- No reviewed signing bytes/algorithm, recovery-envelope protocol, key rotation policy, clinic boundary or active shared-file owner: stop before implementation of that contract.
- Recovery escrow allows authorized server-side decryption by design; do not claim end-to-end encryption. Browser/time tampering and offline revocation limits remain explicit.
- No-data-loss recovery is possible only while ciphertext/envelopes still exist; never promise recovery after storage destruction.
