---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
scope: full-plan
---

# Review 5: daily personnel and device preparation

- Plan: `plan-5-daily-access.md`; spec revision 1.
- Reviewer: independent reviewer agent `/root/phase1_review`, 2026-10-21.
- Independent from implementation: yes. The reviewer writes only this review artifact; all code, tests, schemas and task state remain owned by the implementer.
- Baseline: `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus earlier reviewed Plans 1-4 and existing uncommitted offline retirement/auth UI changes. The new user constraint keeps changes within the dedicated offline feature; no ordinary login/domain behavior is approved by this review.
- Expert skills: `sdd-review`, `cavecrew` reviewer contract, `lean-build` (bounded primitives), `migration` (purpose/version compatibility and preservation).

## Architecture preflight (2026-10-21)

The proposed separate Ed25519 cloud/appliance messages, origin-bound P256 browser possession, one-use POST-body handoff, strict local cookie/CSRF, bounded process-local clock anchor and dedicated authenticated-encryption keyring match D7-D10 and the reviewed design. No contradiction requires a changed business decision. This is a design consistency observation, not approval of incomplete cloud/local routes.

The remaining integration must bind proof to the exact origin/server/scope/epoch, user/device, HTTP method/path/body hash, session and fresh one-use nonce. Time anchors must come from fresh authenticated challenge/response with a bounded measured round trip, never from replaying an old signed timestamp. The clock anchor disappears on process restart; a server-side clock primitive alone does not establish authenticated time. All preparation stays `writeReady:false` until the later cloud-writer fence coverage is implemented.

## Part A, Round 1 (2026-10-21)

- Scope: `server/src/lan/security/envelopes.js`, `clock.js`, `server/tests/unit/lan-access-primitives.test.js` and the Part A implementation report.
- Verdict: **pass for Part A only**, no actionable blocker/major/minor findings. Complete Plan 5 / AC06 and AC07 remain pending issuance, one-use handoff, local sessions, routes and browser integration.

### Checks independently run

| Command / experiment | Actual result |
| --- | --- |
| `node --test tests/unit/lan-access-primitives.test.js` from server | PASS, 3/3: signed purpose/key/lifetime, device possession, authenticated encryption, Manila-midnight/12-hour limits and clock loss. |
| Additional synthetic crypto experiment | PASS: valid signed message checked against purpose/issuer/audience/server/scope/epoch; each expected-field substitution refused; shorter public-key validity window refused the message. |
| Actual WebCrypto P256 interoperability | PASS: generated a nonextractable ECDSA P256 private key with `webcrypto.subtle`, exported only its public JWK, signed canonical bytes, verified the raw IEEE-P1363 signature with verifyDevice; substituted scope refused. |
| Additional encryption / clock checks | PASS: wrong AES key and truncated ciphertext refused; maximum allowed round-trip contributes conservative upper uncertainty; explicit invalidation rejects time reads. |
| Focused ESLint on both helpers and their test | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |

The extra experiments were in-memory scripts with synthetic keys and records. No database/service, real credentials, patient records, OS trust changes or external network access was involved. Full-repository lint/build/schema/domain tests were not rerun merely for these isolated primitives while the implementer works on disjoint incomplete parts; they are not counted as passing independent Part A checks here.

### Acceptance and contract inspection

| Area | Result |
| --- | --- |
| Deterministic signed bytes | canonical supports JSON-compatible plain objects, arrays, safe integers and primitive values, sorting object keys and rejecting unsupported signed values. |
| Algorithm/version and key separation | Ed25519-only signing/verification, explicit key ID, protocol version 1, signed timestamps and configured key validity. Expected issuer/purpose/audience/identity fields are compared to signed payload values; the caller must supply the complete required contract. |
| Browser device proof | Only public P256 material accepted; private JWK rejected. IEEE-P1363 verification interoperates with WebCrypto's actual output. This does not itself prove origin enrollment or nonce replay prevention. |
| Storage authentication | AES256GCM uses random 12-byte IV, explicit 32-byte key and AAD; wrong purpose/scope, key and tampered/truncated data refuse decryption. Keyring custody/rotation/recovery remain integration/operational work. |
| Time refusal and bounded access | Unanchored/restarted state refuses reads; rollback, monotonic reversal, long heartbeat gap/suspend and wall/elapsed divergence invalidate the anchor. Twelve-hour and Asia/Manila clinic-day bounds are explicit. Signed online origin of the anchor is not implemented by this helper. |
| AC06 / AC07 / T5.1 / T5.2 complete capability/session boundary | **Pending**: this partial gate does not approve Clerk/MFA checks, permissions, appliance enrollment, one-use code consumption, nonce/device proof freshness, cookie/CSRF handling, logout/revocation or socket expiry. |

No new migration is required for these in-memory primitives because they add no persisted field, role, permission, status, enum or relationship. Separate additive storage changes underway in later parts require their own review and validation.

### Findings and retained limits

No actionable findings in Part A. Generic signing/verification helpers are not authorization endpoints: all callers must validate bounded schemas, require all expected identity/purpose fields, provide trusted finite current time and validated key metadata, and enforce nonce/replay/expiry state at the owning transaction boundary. This pass must not be presented as full device/session security or actual clinic outage readiness.

Existing system behavior must stay intact: new outage endpoints should impose their explicit live Clerk/current personnel MFA/assignment gates without changing ordinary login, queue, rate, payment or permission behavior. The user explicitly constrained this phase to offlineMode work.

Next: independently review Part B issuance/storage/handoff, then local session enforcement and the separate browser/router integration. Shared task state remains with the parent implementer. No commit, push, deployment or production access occurred.

## Part B, Round 1 (2026-10-21)

- Scope: `src/clinic-outage/actor.js` and `access.js`, LanServer.localOrigin / LanPreparationAccess and additive cloud `20261021140000_lan_daily_access`, new local challenge/session/nonce schema and `20261021141000_local_daily_access`, updated disposable harness/fixtures and cloud-access test.
- Verdict: **changes-requested for Part B**. Prior Part A primitive gate remains passed; complete Plan 5 / AC06/AC07 is still pending.
- Reviewer writes only this review artifact and uses synthetic disposable local databases, dropped after verification. No ordinary login/domain behavior is changed or approved here.

### Independent checks

| Command / experiment | Actual result |
| --- | --- |
| Primitive + cloud access tests | PASS, 4/4; role/doctor/MFA refusals, single-use challenge/handoff concurrency, changed possession proof, hashed retained code and unchanged appointment. |
| `npm --prefix server run test:lan-authority-data` | PASS, 3/3 with the additive cloud access migration included, including populated legacy-row preservation. |
| Cloud and LAN Prisma validation | PASS, both schemas valid. |
| Focused ESLint on new cloud service/actor and their fixture/harness/test | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |
| Extra actor and expiry negatives | PASS: suspended actor, changed MFA factor version and inactive role refused redemption without consuming the code. A fresh valid appliance proof after handoff expiry still fails the handoff bounds, so proof expiry does not mask that test. |
| Populated local migration preservation | PASS: applied the local daily-access migration after populating the original local scope/grant schema; before/after JSON was equal, new challenge/session tables were empty. |
| Delayed live-session proof test | **FAIL**, F1 below: expired appliance authentication proof accepted/consumed after an awaited live-session check advances time beyond proof expiry. |

The installed pg adapter emits its documented concurrent-query deprecation warning in these tests; outcomes pass except the independent F1 counterexample. This review records the warning rather than treating it as a failed or silently passing command.

### Findings

| ID | Severity | Where | Required fix |
| --- | --- | --- | --- |
| F1 | major | `server/src/clinic-outage/access.js:46`, `:51`, `:56` | The signed short-lived appliance request is verified before awaited live-session/database/row-lock work and is not revalidated at consumption. A synthetic test starts with a 30-second signed proof, advances time by 31 seconds inside liveSession while the 120-second handoff and MFA remain valid, and redemption still succeeds/consumes the code. Reverify the expected proof with fresh current time/current enrolled identity inside the locked transaction immediately before consumption. Apply the same fresh lifetime check to the preparation challenge before final issuance if transaction/snapshot waits outlast its validity. Add delayed live-session/lock regressions proving expiry refusal leaves the handoff unconsumed and creates no preparation on expired issuance. |

### Contract / preservation observations

- Actor checks are dedicated to the outage service: active user/role/profile assignment and existing module permission, active doctor, enrolled application factor, same Clerk-session MFA version/expiry and recent step-up. No general auth policy or clinical service is modified.
- Issuance still relies on the upcoming dedicated router for live Clerk and current first-factor proof; the internal service is not counted as a complete authenticated public endpoint. Its required trusted snapshot callback is synthetic here; real minimized data preparation remains Plan 6.
- Codes are random and persisted as hashes; exact challenge hash is unique. Redemption locks the handoff row and permits one consumer. Signed capability binds role/permission, user/device, origin/server/scope/day/epoch/checkpoint and manifest. Revocation and current epoch are rechecked before consuming.
- Cloud migration is additive, retains old null-origin enrollments until explicitly configured, and does not repurpose old Offline tables. Local migration adds separate access tables and append-only identity/sticky consumed/revoked/used evidence. Local runtime enforcement is Part C, not established by table shape alone.
- The complete route schemas must bound/validate envelope and device fields, require live identity, TLS/origin/CSRF and rate limits without changing ordinary login/domain behavior. These are pending integration gates, not additional Part B findings.

Next: fix F1's current short-lived-proof acceptance gap and rerun the exact counterexample before approving Part B. Parts C/D remain separate review gates.

## Part B, Round 2 (2026-10-21)

- Scope: F1 lifetime fix, fresh actor clock evaluation, strict preparation-challenge schema and their regression evidence. Parts C/D remain outside this gate.
- Verdict: **pass for Part B**, with no remaining blocker or major findings in the bounded issuance/storage service. This is still **not** complete Plan 5 / AC06/AC07 approval.

### Fix verification and independent checks

| Check | Result |
| --- | --- |
| Original live-session delay counterexample | PASS: advance clock 31 seconds in liveSession with a 30-second appliance proof and otherwise valid code/MFA; proof refused at consumption, code remains unconsumed. |
| Additional held-row-lock variant | PASS: hold LanPreparationAccess row in a separate transaction, let live identity verification complete, advance clock past proof expiry, release the lock; transaction refuses the now-expired proof and retains the unconsumed handoff. |
| Preparation snapshot-delay regression | PASS in updated suite: advancing snapshot work beyond the 120-second signed challenge prevents issuance; only the pre-existing grant remains. |
| Primitive + cloud access tests | PASS, 5/5. Existing pg concurrent-query deprecation warning remains recorded; no failed assertion. |
| Focused ESLint on actor/access/contracts and cloud test | PASS. |
| `git diff --check` | PASS; Windows line-ending notice only. |

The refreshed signed-proof check occurs after actor queries and current appliance lookup, inside the locked redemption transaction and before code consumption. Issuance rechecks the challenge after snapshot building; actor MFA uses a clock callback evaluated after its database queries. Exact purpose/code/challenge and enrolled-key bindings remain unchanged. Challenge payload parsing now uses a strict bounded schema.

The earlier round's independently passing schema/migration preservation checks still apply: this fix adds no persisted schema or SQL migration changes. Extra experiments used fresh disposable local databases and retained no real credential or patient data. The reviewer changed only this artifact.

Next: review local challenge/session/device/CSRF enforcement, then dedicated routes/browser bootstrap and live Clerk transport integration. Existing-system/offline-only constraints and always-false clinical write readiness remain in force. Shared task state stays with the parent implementer; no commit, push, deployment or production access is implied.

## Part C, Round 1 (2026-10-21)

- Scope: `src/lan/security/access.js`, the local use of `contracts.js`, `tests/integration/lan-access-local.test.js` and Part C report. Actual HTTP cookies/routes/browser enrollment and real snapshot import are outside this unit.
- Verdict: **pass for Part C**, no actionable blocker/major/minor findings in this internal local session/device boundary. Complete Plan 5 / AC06/AC07 approval still awaits Part D integration.

### Checks independently run

| Command / experiment | Actual result |
| --- | --- |
| Primitive + cloud + local access tests | PASS, 6/6: known primitives/issuance plus actual synthetic cloud-to-local handoff, proof/CSRF/body/request replay refusals, hash-at-rest, explicit logout and idle-socket expiry with retained grant/journal counts. |
| Extra valid-foreign-device and cross-session cases | PASS: a correctly formed signature from a different P256 private key is refused; a nonce/signature transferred to another persisted session/token/CSRF is refused. Failed substitutions do not consume the original valid proof, which then authorizes normally. |
| Independent restart / newer-epoch negatives | PASS: a newly constructed unanchored process clock rejects the retained session; a persisted higher epoch rejects old-epoch nonce issuance. Existing grant/evidence remains, no LocalOperation is created. |
| Focused ESLint on local access/contracts/test | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |

Synthetic cloud and LAN databases were independently generated on loopback and dropped in `finally`. The existing pg concurrent-query deprecation warning remains recorded. No real patient records, external identity/service, production database, operating-system trust change or browser credentials were accessed.

### Contract inspection / acceptance contribution

- Redemption binds the signed cloud time response to an unpredictable local request nonce plus the original challenge, appliance and exact origin. Measured round trip feeds the bounded process-local clock; capability verification then uses its conservative upper time. A consumed/expired challenge cannot create another local session.
- Local challenge consumption, required trusted snapshot import, grant/session creation and revocation of prior account/device sessions share one transaction. Tokens and CSRF values are stored as hashes; grants and journal evidence are retained.
- Session checks verify the signed capability against persisted grant/user/device/role/doctor/day/scope/epoch and public device thumbprint. Expiry is checked against the signed grant and persisted session/grant/scope bounds; a higher stored epoch blocks the old session. Snapshot integrity/minimized projections remain the required trusted Plan 6 seam.
- Per-request authorization locks the persisted session, checks CSRF and device signature bound to method/path/body hash/session/nonce, and conditionally consumes the single-use nonce in the same transaction as the provided work callback. Explicit logout uses that boundary and revokes only the session while retaining evidence.
- The socket helper requires an authorized possession-bound GET handshake for `/api/lan/v1/socket`, then performs independent 250-ms expiry/revocation/clock checks without waiting for another inbound message. The actual Socket.IO transport remains denied; future per-message clinical authorization is explicitly still required.

These checks support AC06/AC07 but do not complete their public/browser boundary. In particular HttpOnly/Secure/SameSite cookie flags, exact HTTP Origin/Host, rate limiting, caller schema validation, live Clerk/current first-factor routing, browser nonextractable-key retention/account change and complete HTTP expiry checks must pass in Part D. No clinical mutation or automatic takeover is enabled; session authority is not a cloud/local writer fence.

Part C changes no persisted schema beyond the reviewed additive Part B migration. The reviewer wrote only this artifact and left shared task state/code untouched. Next: independently review the dedicated route/browser integration and complete Plan 5 acceptance evidence. No commit, push, deployment or production access is implied.

## Part D / full-plan gate, Round 1 (2026-10-21)

- Scope: dedicated cloud/local routers and runtime/key-file configuration, optional local lifecycle initialization, one new cloud route mount, shared canonical helper, browser device module/panel and isolated Chrome tests.
- Verdict: **changes-requested for the full gate**, for missing account-transition/logout binding below. Passed Parts A-C remain retained. The snapshot builder/import intentionally fail closed until Plan 6, which is an approved scope boundary rather than an additional finding.

### Independently run checks

| Command | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-access` | PASS, 8/8; includes existing real live-Clerk/reverification middleware factories with synthetic dependencies, cookie/origin/schema checks, cloud/local access and primitives. Existing pg concurrent-query deprecation warning remains. |
| `npm run test:e2e:lan-device` | PASS, 2/2 in actual installed Chrome; nonextractable private key persisted across page reload and browser process restart, valid Node-verified device proofs, no token/capability/clinical payload storage, substituted nonce rejected. Uses a synthetic local HTTP loopback secure context, not managed clinic HTTPS/Clerk. |
| `npm run lint` | PASS. |
| `npm run build` | PASS; existing >500 kB bundle-size warning. |
| `npm run db:validate` | PASS. |
| `npm --prefix server run prisma:lan:validate` | PASS. |
| `git diff --check` | PASS; Windows line-ending notice only. |

### Finding

| ID | Severity | Where | Required fix |
| --- | --- | --- | --- |
| D1 | major | `client/src/lan/device.js:64` (`preparedRequest`), `client/src/lan/PreparationPanel.jsx:6` | The module retains an authorized local session/key/CSRF independently of the current online account. It has explicit `lockPreparedDevice`, but no account binding/transition API or subscription to logout/account change; the panel is intentionally unmounted until Plan 10. Consequently changing the online account does not invalidate the old account's local session, and preparedRequest continues with the retained old authority. Plan 5 T5.1 explicitly requires logout/account changes to lock the corresponding local session; the explicit local-lock test does not prove that behavior. Add a feature-only account-transition/logout binding with tests, without changing existing normal authentication behavior. The Plan 10 mount must consume this contract before local work is exposed. At minimum, the new module/panel must refuse/lock an old session after an account change or failed preparation for another account, rather than silently retaining its authority. |

This is a missing specified security boundary in the new feature, not a request to rewrite existing login. The retained private key is correctly nonextractable, but same-origin code can still ask it to sign; it does not identify the human's newly selected online account. Offline authority is intentionally distinct from Clerk, so the bridge must explicitly lock on observed online logout/account transitions rather than pretending a live Clerk check is available during an outage.

### Reviewed boundaries that pass

- The new cloud path uses existing live Clerk identity and recent first-factor/application-MFA middleware, then dedicated role/assignment checks. Client-supplied actor identity is rejected by strict schema. Existing login, queue, diagnosis, rates/payment and permission code remains outside this feature's edits.
- The local router accepts exact-origin JSON POST requests, rate limits before body parsing, rejects query-string variants and uses strict input contracts. Its `__Host-` cookie is HttpOnly/Secure/SameSiteStrict with Path=/ and no Domain; response JSON excludes its bearer. Cookie alone still cannot authorize protected requests without CSRF/device/nonce proof.
- Optional preparation mode reads explicit dedicated signer, verification-history and storage-key files; the local side imports no Clerk/cloud database secret. Server-to-server exchange fixes its HTTPS destination, rejects redirects, bounds time and streamed response size. Missing snapshot provider/import throws instead of issuing an empty patient dataset.
- Browser preparation is serialized through the Web Locks API; unsupported browsers refuse preparation. Only origin-scoped nonextractable device keys and session/CSRF metadata are stored. Handoff codes remain in memory; shared canonical bytes match browser and server signatures. Actual ordinary cloud sign-in on the LAN entry remains Plan 10/qualification.
- Startup failure/lock loss invalidates the optional security clock and closes its heartbeat; default modes stay disabled and all clinical writes remain refused. No actual Socket.IO endpoint has been enabled.

No new migration belongs to this Part D integration; the two new Plan 5 storage migrations were independently reviewed in Part B and remain applied only to synthetic disposable databases. No real record, live Clerk service, production key, DNS/firewall/trust change, commit, push or deployment was accessed by this reviewer.

Next: implement/test D1's feature-only account-transition contract, then request the full Plan 5 gate again. Plan 6's selected snapshot provider remains a separate scoped dependency and must retain `writeReady:false` until writer coverage is implemented.

## Part D, Round 2 / full Plan 5 access gate (2026-10-21)

- Scope: D1's explicit account binding and feature-only React hook/panel gate, trusted subject in cloud/local responses, browser regressions and unchanged Parts A-D access boundaries.
- Verdict: **pass for Plan 5's access foundation / AC06 and AC07**, with no remaining blocker or major findings. This permits Plan 6 dataset implementation; it does not claim the current production stub can prepare a clinic or that Plan 10's prepared entry is already mounted.

### Independent fix verification

| Command / experiment | Actual result |
| --- | --- |
| `npm run test:e2e:lan-device` | PASS, 3/3 in actual installed Chrome: persistence/restart, nonce substitution, account A-to-B transition and signed-out cold-entry locking before any protected read. |
| Additional independent Chrome account-mismatch cases | PASS: an authenticated preparation response for a different subject is refused before local redemption; a local redemption response for a different grant subject is refused before session metadata is retained. |
| Additional independent Chrome logout-transport-failure case | PASS: failure while obtaining the old-session logout nonce rejects the transition/revocation request, clears session/CSRF metadata, retains the nonextractable device key and sends no protected-data request. No falsely confirmed server revocation is returned. |
| `npm --prefix server run test:lan-access` | PASS, 8/8; known pg concurrent-query deprecation warning remains. |
| `npm run lint` | PASS. |
| `git diff --check` | PASS; Windows line-ending notice only. |

Round 1's independently passing build and both schema validations remain applicable to their unchanged build/schema inputs. The fix changed only the dedicated feature adapter/hook, browser fixtures and subject fields on existing new-feature responses; no new database migration was introduced by the fix.

D1 is fixed at the feature adapter boundary: browser preparation requires an explicit account ID and matches both authenticated cloud response and verified-grant-derived local response to it. Stored session metadata retains only that bound subject plus scoped CSRF/session IDs. `preparedRequest` requires the same current bound account and checks it around asynchronous signing/request work. A changed or null subject invokes old-proof logout and removes retained session metadata even if the network cannot confirm revocation. The panel's feature-only hook gates actions until binding succeeds, without editing the ordinary AuthProvider or login/logout implementation.

### Complete acceptance mapping

| Criterion / task | Evidence and result |
| --- | --- |
| AC06 / T5.1 active permitted actor, assignment and current MFA | Met for the access boundary: dedicated live Clerk/current first-factor/application-MFA route, active role/module/profile/doctor assignment service checks, actor/device/scope-bound signed capabilities and repeated checks at redemption. Synthetic tests use the existing middleware factories and current role/MFA records; real provider/origin provisioning remains qualification evidence. |
| AC07 / T5.1 bounded local access and account separation | Met for the access boundary: conservative clock upper bound, 12-hour/Manila-midnight limits, grant/session/persisted epoch checks, device/CSRF/nonce proof, explicit local logout and feature account-transition contract, independent idle-socket expiry and unanchored restart refusal. Evidence remains retained. |
| T5.2 substitutions, replay, expiry and preservation | Focused server tests and independent negative experiments from prior rounds pass; browser restart/private-key/non-storage and account-transition checks pass in actual Chrome. |
| Ordinary system preservation | New code is confined to the dedicated outage modules, additive storage/configuration and new feature route mount. Existing business permission, queue, diagnosis, rate/payment and login policies are reused rather than rewritten. Earlier uncommitted retirement/auth UI changes remain acknowledged baseline, not falsely attributed to Plan 5. |

### Required downstream assembly and release limits

- Plan 6 must replace the deliberately throwing trusted snapshot provider/import with minimized, consistent, verified data; no empty fallback is permitted. Dataset preparation is explicitly outside Plan 5. The live runtime still fails closed without it.
- Plan 10 must mount `usePreparedAccountBinding` at the prepared entry's actual account boundary on initial load, logout and account changes. Tests prove the new adapter contract, not a nonexistent connection to current cloud dashboards. Current normal auth remains untouched; no local login is invented.
- Keep write readiness false until complete cloud-writer fencing/checkpoint coverage and local authority are implemented. A prepared access capability is not ownership or permission to perform the future clinical/cash workflows.
- Actual managed LAN HTTPS/DNS/CA, Clerk production origin/session behavior, devices, hardware, encryption custody/backup/restore and the supervised real-record pilot remain later qualification/release gates.

The two additive Plan 5 migrations remain required for new persisted handoff/session/nonce/origin fields and have been validated only on generated local synthetic databases in this review. Existing Offline evidence and migration history were not changed by the reviewer. No production service, real record, real key, operating-system trust, DNS/firewall, commit, push or deployment was accessed. Shared task state remains with the parent implementer. Next: user-authorized Plan 6.
