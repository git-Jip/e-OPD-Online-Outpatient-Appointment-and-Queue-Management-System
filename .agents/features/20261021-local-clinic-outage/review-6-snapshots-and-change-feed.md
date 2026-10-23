---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
scope: full-plan-6-foundation
---

# Review 6: selected records and complete checkpoints

- Plan: `plan-6-snapshots-and-change-feed.md`; spec revision 1.
- Reviewer: independent reviewer agent `/root/phase1_review`, 2026-10-21.
- Independent from implementation: yes. Only this review artifact is edited by this reviewer; application/schema/tests/task state remain with the implementer.
- Baseline: sequential reviewed Plans 1-5 on root `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus existing uncommitted retirement/auth UI. Plan 6 schema deltas were compared with `.tmp/lan-phase3/cloud-access-before.prisma` and `local-access-before.prisma` snapshots: 12 new cloud lines and 33 LAN lines, all additive model/relations.
- Expert skills: `sdd-review`, `cavecrew` reviewer contract, `migration` (additive evidence storage and preservation), `lean-build` (bounded selected projection).

## Unit A1, Round 1 (2026-10-21)

- Scope: cloud selected projection/provider, strict preparation contracts, new cloud/LAN snapshot/checkpoint storage models and migrations `20261021150000_lan_prepared_snapshots` / `20261021151000_local_prepared_snapshots`, guarded helper allowlist changes and cloud preparation tests. Local import/feed/runtime UI are explicitly not ready and are outside this partial gate.
- Verdict: **changes-requested** for a financial eligibility misclassification. Full Plan 6 / AC08-AC10 is not approved by this partial review.

### Independent checks

| Command / experiment | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-preparation` | PASS, 2/2: consistent repeatable-read view across concurrent patient/visit/queue/rate/checkout writes; minimized signed/encrypted projection; exclusions/unsupported visits/unknown provider and old-row preservation checks. |
| `npm run db:validate` | PASS. |
| `npm --prefix server run prisma:lan:validate` | PASS. |
| Focused ESLint on contracts/projection/provider and new cloud test | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notices only. |
| Independent partial/legacy paid-provider fixture | **FAIL**: prepared bill with positive provider payment evidence and incomplete legacy linkage reported `gatewayUncertain:false` and `cashEligible:true`; F1 below. |

Tests use generated disposable loopback PostgreSQL databases and synthetic keys/rows; databases are dropped in `finally`. No configured clinic DB, actual gateway, real records, external identity/service or production key is accessed. The known pg concurrent-query deprecation warning remains recorded. No full application suite or deployment test is counted here.

### Finding

| ID | Severity | Where | Required fix |
| --- | --- | --- | --- |
| A1-F1 | major | `server/src/clinic-outage/projection.js:57`, `:65` | Gateway uncertainty looks only for an operation token, checkout ID, complete QR linkage and selected history states. It omits raw payment/provider facts and treats partial linkage as absence. In a fresh database, a completed visit with a posted doctor-owned CASH/UNPAID bill, `paymongoStatus='paid'` and nonempty `paymongoPaymentId`, but no checkout ID/QR-generated timestamp/history, is projected as cash-eligible. This could enable duplicate cash against an unresolved legacy gateway payment, contrary to D14 / AC08. Read the relevant provider/payment/intent/QR/webhook markers solely for eligibility, conservatively block partial/unknown/paid/unreconciled evidence unless supported complete inactive proof exists, and strip all raw provider references from the resulting projection. Add this exact partial/legacy paid case and related incomplete marker cases as regression tests. |

Independent reproduction output:

```text
Paid provider evidence with incomplete legacy linkage:
{"gatewayUncertain":false,"cashEligible":true,"status":"UNPAID"}
```

This finding concerns the new projection's eligibility contract, not a request to alter the existing online payment workflow. Clinical writes remain disabled today, but the prepared eligibility must be correct before later cash workflows depend on it.

### Acceptance and storage inspection

| Area / task | Result |
| --- | --- |
| AC08 selected authorized records and minimized data | Partial: active/unarchived selected patients, doctor relationship, doctor/day eligible visits, permitted queue/schedule/priority/rate/discount/bill projection, explicit exclusions and unprepared-active-queue blocker exist. Raw credentials/provider URLs are excluded. A1-F1 prevents approval of the financial prerequisites. |
| AC09 one consistent checkpoint snapshot | Met for tested cloud projection boundary: existing issuance uses RepeatableRead and scope row lock; independent suite commits five facts from a second connection between reads and retains the old consistent set. Full writer participation/checkpoint admission remains later Plans 7-8. |
| AC10 missing changes refuse readiness | Not reviewed / not delivered in A1: local contiguous consumer is a later unit. `writeReady` must stay false; a consistent checkpoint alone does not prove no unguarded writer changed the cloud. |
| T6.1 storage identity, signatures and encryption | New immutable versions bind manifest to exact grant/user/device/role/permission/server/doctor/day/epoch/checkpoint/data hash and selected IDs. AES256GCM AAD binds grant/scope/epoch/checkpoint/hash; cloud ciphertext is bounded. Strict projection/manifest contracts and per-array/total-byte caps reject overflow. |
| T6.2 preservation and negative evidence | Tested old synthetic rows preserved. New local snapshot FK is intentionally deferred so import before grant creation can still commit atomically with its grant/session. Actual local import, deferred-constraint commit/rollback evidence and feed replay checks remain future review units. |

The queue query's final reviewed form filters to eligible appointment IDs; unsupported selected visits are excluded and their active queue entries contribute a blocker rather than silently appearing as eligible. No ordinary cloud writer, authentication policy, rate/payment service or existing dashboard is modified by this unit. Snapshot metadata/keys and immutable evidence are retained; rollback is non-destructive disable-and-preserve, not table reversal.

Next: fix A1-F1 and add focused negative eligibility tests, then request A1 Round 2 before local import/feed implementation. Only the independent review artifact was written; no shared task status, commit, push, migration on a configured database or deployment occurred.

## Unit A1, Round 2 (2026-10-21)

The original paid-legacy finding is corrected: independently tested completed posted cash baseline is eligible; paid status/payment ID without checkout/QR, lone intent without status, and webhook evidence even with terminal status all set gatewayUncertain and deny cash. Raw IDs remain absent from the projection; removing the synthetic markers restores the same eligible baseline. The two snapshot tests, focused lint and diff checks independently pass after this change. No SQL/schema change belongs to this fix.

The final delta also reads `paymongoQrExpiresAt` and checkout URL solely as private presence markers. The added QR-expiry-only/null-status regression now rejects cash while omitting the raw field, and the implementation strips every selected raw provider marker before strict projection parsing. This completes the same partial-record fix; no existing online payment workflow changes.

- **A1-F1: fixed.** Paid/payment/webhook evidence always blocks, incomplete or unknown provider markers block, operation residue blocks, and only recognized terminal inactive evidence can clear nonpayment markers.
- Independently reran `test:lan-preparation` after the final delta: **2/2 PASS** (including QR-expiry-only case), focused lint **PASS**, `git diff --check` **PASS**. Original paid-legacy/lone-intent/terminal-webhook reproduction also **PASS**. Prior independent cloud/LAN schema validations still apply; this fix changed no schema or SQL.
- **Unit A1 verdict: PASS.** Selected cloud projection, signatures/encryption and additive storage contracts may proceed to local import review. This is **not full Plan 6 / AC08-AC10 approval**: actual local import, atomic rollback/preservation, contiguous feed and readiness rejection remain subsequent independent gates. `writeReady` remains false pending writer-fence coverage in Plans 7-8.

Only this review document was edited by the reviewer. A1 includes the additive migrations listed in Round 1; the F1 fix and review require no further migration because only derived projection eligibility changed, with no persisted-field or relationship change.

## Unit A2, Round 1 (2026-10-21)

- Scope: pure preparation bindings, encrypted local snapshot store, dedicated proof-authorized counts/status router, optional LAN runtime/mount wiring, cloud provider AAD import move and the real cloud-to-LAN import integration test. Change feed is not implemented or approved by this unit.
- **Verdict: PASS for A2 atomic local import foundation.** No unresolved major/blocker finding. Full Plan 6 / AC08-AC10 still awaits the contiguous feed and its negative cases.

### Independent checks and inspection

| Check / invariant | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-preparation` after final binding delta | PASS, 3/3. Real cloud preparation and handoff create local snapshot/grant/session atomically; injected failure and deferred FK commit refusal leave neither local scope nor snapshot; bad projection/scope rejects, reconnect recovers identical facts, pending journal and prior snapshot/session remain. |
| Additional correctly signed but inconsistent records | PASS: queue patient differing from its linked appointment is rejected even with both patients selected and data/manifest/cap hashes recomputed; correctly signed wrong doctor, wrong day and unknown bill appointment also reject at the record boundary. |
| Additional actual HTTP router with real prepared DB session | PASS: valid nonce/device proof returns counts and `writeReady:false` without a patient name; replay, proof for another path, extra body field, foreign Origin and GET all return 403. This narrow router check used ephemeral loopback HTTP; strict TLS/origin foundation evidence remains Plan 4's separate reviewed tests, not a new hardware/TLS claim. |
| Focused lint on preparation/runtime/mount/provider/test files | PASS. |
| `git diff --check` | PASS; existing line-ending notices only. |

The reviewer noticed queue/priority references were originally only independently checked for selected IDs. During this review the implementer added equality of each queue patient to its linked visit, priority patient to all referenced visit/queue rows, and dual priority references to the same visit, plus a correctly signed corruption regression. The final independent run includes that delta. This is snapshot integrity validation within the new feature; no old business workflow or schema was changed. The reviewer's first custom experiment used an unsupported default visit, so no queue was projected and that attempt did not count as evidence; the corrected current-day CONFIRMED fixture produced the expected queue and passed the rejection checks.

`importInitial` serializes scope creation and appliance capacity checks with a transaction advisory lock and scope lock, refuses newer epochs, active ownership, changed same-checkpoint facts and existing journal evidence, and leaves new scopes BLOCKED. Per-grant encrypted versions are immutable and use exact scope/epoch/checkpoint/hash AAD. The caps (five active scopes, ten active device identities, fifty MiB retained preparation ciphertext) fail closed while retaining evidence. The required import seam, grant, session and challenge consumption run in the same transaction; deferred grant FK refuses an isolated snapshot commit. Status loads and verifies retained content before returning bounded metadata; ordinary online routes remain untouched.

No additional migration is needed in A2: it uses the already-reviewed A1 snapshot/checkpoint tables and existing access/scope fields, with no new persisted fields, relationships, enum/status or permission definitions. All DB checks used generated disposable loopback databases and synthetic records/keys; no configured clinic DB, production identity/gateway or real record was accessed. The pg concurrent-query deprecation warning remains visible. The reviewer edited only this artifact and did not change shared task state, code or schema, commit, push or deploy.

Next permitted unit: the cloud/local contiguous change-feed contract, replay/gap/lost-ack/incomplete-batch rejection and readiness invalidation. `writeReady` remains false until later Plans 7-8 writer-fence coverage is independently delivered; passing atomic preparation does not establish takeover freshness.

## Unit B1, Round 1 (2026-10-21)

- Scope: strict signed feed contracts and semantic receipt hashing; internal transactional cloud terminal checkpoint publisher; exact snapshot-version loading; enrolled-appliance proof-authorized whole-response reader and its dedicated cloud route/runtime connection; cloud feed integration test. Local consumer is not implemented or approved here.
- **Verdict: PASS for B1 cloud terminal publication/feed foundation.** No unresolved major/blocker finding. Full Plan 6 / AC10 still awaits B2 local consumption and rejection evidence.

| Independent check | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-preparation` | PASS, 4/4 including new feed integration. Domain mutation, encrypted refreshed versions and terminal checkpoint roll back/commit together; abort0 and commit1 remain, exact retry returns the same intent row and changed disposition rejects; original handoff loads initial version while checkpoint1 loads new facts; signed nonce/head binds full body, invalid scope/epoch/cursor/expiry/enrollment reject, changed actor deletion produces REVOKE and old OfflineDevice stays. |
| Additional generated DB transaction/cursor experiment | PASS: ReadCommitted publication refuses and leaves no checkpoint; cursor1 correctly returns abort1, commit2, abort2 in order with head2, rather than dropping same-sequence aborts. |
| Additional delayed reader experiment | PASS: valid request at entry expires while referenced snapshots load; final fresh proof validation refuses the response. |
| Focused lint and `git diff --check` | PASS; existing line-ending notices only. |

The publisher requires RepeatableRead/Serializable, locks and checks exact scope/epoch/cloud state, validates immutable intent hash/disposition, builds each active preparation's exact prior selected set or revokes a changed principal, and stores all versions/references/terminal result in the caller's transaction. Existing DB triggers provide contiguous commit advancement and immutable provenance. Aborts retain sequence and do not publish snapshots. Snapshot handoff's default loader now reads the preparation's original checkpoint; feed references resolve an explicit later checkpoint. Raw patient data is absent from checkpoint references, while encrypted snapshots remain bounded and exact.

The reader authenticates the enrolled appliance and scope, rejects ahead cursors, reads one RepeatableRead view, returns complete bounded rows and referenced versions without silent truncation, signs each checkpoint and a nonce/from/to/body-hash head, and repeats fresh enrollment/proof validation after reads. The new anonymous HTTP route is authenticated by that appliance proof; no ordinary authentication or business route was changed. Missing/expired/oversized evidence refuses the whole read instead of claiming completeness.

The `appendPreparedCheckpoint` seam deliberately assumes the caller has already admitted the exact intent and performed only its permitted mutation in that same transaction. No legacy writer calls it, and this review does not claim authority admission, complete mutation coverage, unknown-intent drain, local acknowledgment or takeover freshness. Those remain Plans 7-8 and the later consumer gates. Ordinary MFA-session age expiry is not treated as prepared-grant revocation; explicit revoked assurance/factor changes, role/assignment/permission and doctor availability are checked for refreshed grants. Prepared access remains bounded by its existing capability.

No additional migration is needed in B1: it uses the reviewed immutable cloud checkpoint/snapshot rows and existing relationships. Tests used generated disposable loopback DBs, synthetic records and keys; no configured clinic DB or real identity/payment/provider was used. The pg concurrent-query deprecation warning remains recorded. Only this reviewer artifact was edited. B2 may proceed; `writeReady` remains false and full Plan 6 is not approved by this partial gate.

## Unit B2 and full Plan 6, Round 1 (2026-10-21)

- Scope: local whole-feed validation/atomic application, proof-authorized refresh orchestration and dedicated route, fixed-destination bounded runtime exchange reuse, feature-only preparation panel counts/prerequisites/refresh action, and the two-device consumer integration test. A1/A2/B1 verdicts above remain applicable; A1-F1 is fixed.
- **Final Plan 6 verdict: PASS for the approved preparation/checkpoint foundation.** No unresolved blocker or major findings. This is implementation review, not clinic qualification, permission to capture real records, commit/push or release. `writeReady` is false and remains false because ownership admission and complete writer coverage are still Plans 7-8.

### Independent final verification

| Command / experiment | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-preparation` | PASS, 5/5. New two-device case verifies durable BLOCKED before WAN, no scope lock across WAN via second-connection FOR UPDATE NOWAIT, dropped record/signed gap/reordering/wrong nonce/incomplete grant/corrupt facts rollback, complete batch durability, lost-response reconnect retry deduplication, changed terminal rejection, and two-grant revocation without evidence loss. |
| Additional controlled-clock transaction experiment | PASS: clock advances past signed-head expiry after the encrypted version insert; final check rejects and rolls back version/receipt/cursor, preserving one original snapshot, checkpoint0 and BLOCKED. |
| Additional signed extra-version experiment | PASS: a correctly signed but unreferenced original snapshot added to a correctly rehashed head rejects; transaction leaves the original version/cursor/receipt counts unchanged. |
| Additional re-signed replay experiment | PASS: new valid delivery timestamps/signatures on the same semantic terminal result deduplicate; one receipt, two versions, checkpoint1 and BLOCKED remain. |
| `npm --prefix server run test:lan-access` | PASS, 8/8; current new preparation access paths preserve existing signed session/device/CSRF/replay/expiry and live identity gates. |
| `npm run lint` | PASS. |
| `npm run build` | PASS; existing large-chunk warning only. |
| `npm run db:validate` | PASS. |
| `npm --prefix server run prisma:lan:validate` | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notices only. |

The consumer commits a pause before networking or parsing the untrusted batch. It validates signed purpose/version/server/scope/epoch/nonce/head/body, all referenced snapshot schemas/content/record bindings, contiguous previous/next counters and abort arithmetic, stable terminal IDs/content hashes, complete local active-grant coverage, and absence of duplicate/unreferenced versions. Immutable snapshot versions, receipts, revocations and cursor commit together; errors preserve the earlier durable BLOCKED state. Unknown or incomplete state never enables writes. Final time validation occurs after locking and encrypted persistence; the reviewer independently exercised the late-expiry rollback rather than relying only on the guard's presence.

Refresh first verifies the current device-bound request, consumes its nonce, commits BLOCKED, releases the transaction, and then calls one fixed cloud endpoint. Failed network access leaves the durable block and old data. Owned/sealed/newer-epoch/expired scopes and pending local operations refuse refresh without erasure. The feature-only panel uses counts and readable prerequisite messages; it is intentionally unmounted until Plan 10 and its account-binding entry obligation remains. Existing online login, domain services, navigation and business UI are outside this delta. Broad root differences remain the recorded earlier retirement/auth baseline, not new Plan 6 behavior.

### Final acceptance and task mapping

| Plan ownership | Verdict and evidence | Retained boundary |
| --- | --- | --- |
| T6.1 / AC08 selected authorized minimized preparation | PASS: A1 selection, doctor/day/permission context, exact rates/bill revisions/discount/gateway prerequisites; fixed conservative partial-provider eligibility; signed exact manifest; A2 strict bound import/record validation; feature counts/exclusions/prerequisites. | Only selected existing records and approved role/device/day authority. No clinical/cash mutation is enabled; real gateway reconciliation is later. |
| T6.1 / AC09 one consistent checkpoint boundary | PASS for Plan 6's boundary: concurrent five-fact RepeatableRead snapshot test; signed scope/epoch/checkpoint/content identity; atomic local grant/snapshot/session import; B1 same-transaction terminal publication and exact later-version references. | Protected-writer admission and complete deployed mutation participation are expressly future Plans 7-8; this gate does not assert numeric checkpoint alone proves takeover freshness. |
| T6.1 / AC10 reject missing changes | PASS for Plan 6's consumer contract: signed complete head, contiguous intent arithmetic and full active-grant versions, atomic receipts/cursor, dropped/gapped/reordered/incomplete/corrupt/lost-ack/changed-replay cases and durable block. | Qualified takeover must consume this contract together with later drain/fence proof. No periodic download or absence of a network error grants authority. |
| T6.2 verification | PASS: independent runs and extra negative/race experiments above, A1 finding reproduced then corrected, preservation and migration inspection recorded. | No hardware/pilot, external identity/gateway, restore or operational throughput claim. |

Plan 6 adds the two expand-only migrations `20261021150000_lan_prepared_snapshots` and `20261021151000_local_prepared_snapshots`, reviewed and exercised in generated cloud/LAN databases in A1/A2. Later units require no extra migration because they use those rows and the existing checkpoint/access contracts without changing persisted fields, roles, statuses, enums, permissions or relationships. Rollback remains disable-and-preserve, retaining immutable evidence and keys, never destructive table reversal or a write-fence bypass.

All DB checks here were synthetic and disposable on guarded loopback database identities. The known pg concurrent-query deprecation warning is recorded; build chunk size warning is pre-existing. The full configured-DB application suite and signed-in production/cloud E2E were not run and are not counted as passing. Actual devices/certificate distribution/LAN, live Clerk topology, backup/key recovery, measured performance and real clinic rehearsal remain their later qualification gates. Full Plan 6 has no remaining required implementation work within this approved foundation scope; the next sequential dependency is Plan 7. Only this review artifact was changed by the reviewer; shared task state, code, reports and schema remain with the implementer. No commit, push, production migration or deployment occurred.
