---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
scope: full-plan-7-foundation
---

# Plan 7 review

Independent reviewer `/root/phase1_review`; spec/design revision1, Plan7, Phase3 reviewed baseline plus schema snapshots `.tmp/lan-phase4/{cloud,local}-before.prisma`. Skills: sdd-review, cavecrew reviewer contract, migration, lean-build. Reviewer edits only this artifact; no code, task row, schema, production DB, commit/push or deployment.

## Unit A, Round 1

**Changes requested.** Scope: additive migrations `20261021160000_lan_write_intents`, `20261021161000_local_ownership`, corresponding models, guarded harness allowlists and storage tests. Protocol, activation, domain adapter and complete AC11/AC12 are later units.

| Finding | Evidence / required fix |
| --- | --- |
| **A-F1 major** — terminal abort receipt does not permanently consume intent | Cloud migration lines70/78 enforce terminal intent -> checkpoint only when the intent is written and is owning/terminal; lines79-92 allow an abort checkpoint for a RESERVED non-owning intent without terminalizing it. Independent fresh-DB reproduction: create fenced CLOUD scope and RESERVED intent; insert `committed:false` checkpoint in its own transaction; commit succeeds with intent RESERVED; late ACK then commits ACKNOWLEDGED. This violates design's permanent intent consumption on terminal receipt. Add reciprocal deferred checkpoint -> exact terminal intent validation for protected scopes, including aborts; require both rows/disposition/scope/epoch/hash/previous sequence to agree at commit. Regress abort-checkpoint-only commit refusal, valid atomic RESERVED->ABORTED plus matching receipt, and rejection of a late ACK after that abort. |

| Independent check | Result |
| --- | --- |
| `npm --prefix server run test:lan-fence` | PASS 2/2; uniqueness/commit ownership/rollback/immutable terminal/local retention and legacy evidence checks. |
| `npm run db:validate` | PASS. |
| `npm --prefix server run prisma:lan:validate` | PASS. |
| Focused lint; `git diff --check` | PASS; existing line-ending notices only. |
| Abort-checkpoint-only and late ACK experiment | **FAIL**, A-F1 reproduced. |

Only generated disposable loopback DBs and synthetic records were used; cleanup completed. Existing schema delta is additive; no ordinary writer is changed. Unit A does not prove signature verification, activation/drain, mixed-version exclusion, takeover or automatic switching. The two migrations are required for new durable fields; this review itself changes no database contract. Fix A-F1 before the next dependent unit.

## Unit A, Round 2

**PASS, storage only. A-F1 fixed.** New deferred `LanCheckpoint_terminal_intent` requires a protected checkpoint's exact scope/server/epoch/previous sequence/hash and COMMITTED/ABORTED intent disposition at commit. Independent original reproduction now rejects and rolls back abort-checkpoint-only insertion; valid atomic RESERVED->ABORTED plus matching checkpoint commits; late ACK refuses and leaves one terminal receipt. Focused storage suite **2/2 PASS**, focused lint/diff **PASS**. Round1 schema validations still apply; fix adds SQL constraint enforcement without a Prisma field change.

The two new migrations remain required. No additional migration beyond the corrected not-yet-shipped Unit A migration is needed for this fix. Unreviewed Unit B protocol/authority/local invalidation and checkpoint publisher isolation change are excluded from this verdict. Full Plan7 / AC11/AC12 remain pending dependent units. Only this artifact was edited; no task row or implementation code changed by reviewer.

## Unit B, Round 1

**PASS, bounded protocol/transaction foundation.** Reviewed pure intent binding/control signing in `authorityProtocol.js`, cloud `authority.js`, local `authority/invalidation.js`, abort-only isolation exception in checkpoint publisher and protocol integration test. No unresolved major/blocker. Unit C arming/takeover and any generic arming contracts are excluded.

| Independent check | Result |
| --- | --- |
| Direct `lan-fence-protocol.test.js` run through guarded disposable harness | **5/5 PASS**: durable duplicate invalidation, signed identity rejection, exact claim/mutation/terminal commit, irreversible reserved/acknowledged abort, observed actual scope-lock drain before abort, forged ownership/missing-terminal rollback. |
| Additional two-scope transaction experiment | **PASS**: second unacknowledged scope rolls back all claims; omitting second terminal rolls back the domain mutation, both claims and all receipts; completing both commits two intents/checkpoints atomically. |
| Focused lint and diff check | **PASS**; existing line-ending notices only. |

Cloud reservation and all domain claims use sorted scope locks; only exact admitted current-epoch intents claim their owning XID. Signed purpose/audience/server/doctor/day/epoch/control/intent/checkpoint/hash are bound at invalidation/acknowledgment; local durable BLOCKED and immutable receipt precede return. Recovery acquires the same scope lock and reads the terminal outcome after drain, so committed work is preserved and delayed callbacks cannot reopen an aborted intent. Committed publication still requires consistent isolation; RC abort publication performs no projection and serializes the control rows under the scope lock. No network call is made within these transaction methods.

**Retained integration requirements:** globalGuard is explicitly DI/no-op here until Plan8, and no production caller/arming exists. Plan8 must supply the global activation barrier before scope locks and bind each actual mutation's freshly computed payload hash to the reserved intent IDs; `claim` alone accepts IDs and cannot infer arbitrary domain payload semantics. All business writer call sites/mixed-version exclusion remain Plan8. Arming, READY-to-LOCAL races, restart provenance, clocks/takeover and automatic control transport remain later units. Full AC11/AC12 are not approved by B alone. No additional migration: B uses Unit A's reviewed durable fields without a schema change. Only this artifact was edited; generated disposable synthetic DBs were cleaned up.

## Unit C and final Plan 7 gate

**PASS for the approved Plan7 foundation; no unresolved major/blocker.** Scope: cloud arming, local takeover/ownership gate, pure arming contracts, journal global-before-scope locking and final clock checks. Helpers remain unmounted. Plan8 activation/coverage and Plan9 lifecycle/transport remain required before operational readiness.

| Independent checks | Result |
| --- | --- |
| Direct `lan-fence-takeover.test.js` | **6/6 PASS**: real signed capability/encrypted records; complete arming/takeover; invalidation race has one winner; exact terminal feed before rearming; identity/data/key/grant rejection; restart/rollback/suspend/expiry refusal; clock failure rolls back mutation/journal. |
| `npm --prefix server run test:lan-journal` | **5/5 PASS**, including real backend loss/reconnect/concurrency and expiry across a scope-lock wait. |
| Extra post-journal-insert clock-loss experiment | **PASS**: actual operation insert and sequence trigger ran, then clock invalidated; domain fact, operation and sequence all rolled back. |
| Root lint/build; both Prisma validations; diff check | **PASS**; existing chunk-size/line-ending notices and recorded pg deprecation warning only. |

Arming binds nonce/request hash, boot, scope/epoch/control/checkpoint, current coverage hash and exact sorted prepared manifest hashes; it requires post-protection consumed current grants and no active intent. Local arm verifies complete authorized records and exact pending terminal receipt before READY. Takeover and invalidation serialize on the same durable scope lock; a winning LOCAL state cannot acknowledge a cloud writer, while a winning invalidation blocks takeover. Retained verified arming evidence is valid only within bounded preparation/current boot/epoch/coverage, not as a renewed time lease. Per-user/device/domain authorization remains mandatory in future clinical handlers; `authorizeWrite` grants ownership only.

| Ownership | Evidence / boundary |
| --- | --- |
| T7.1 / AC11 | A/B durable intent+ACK+owning-XID/terminal constraints and tested actual mutation, including two-scope atomic rollback. This is the adapter invariant; every real writer and old-version exclusion are Plan8, not yet claimed. |
| T7.1 / AC12 | C actual prepared-data arming, one-winner race, exact pending outcome, bounded clock and restart refusal; no timeout-only abort or cloud release. Activation barrier and runtime process wiring remain Plans8-9. |
| T7.2 | Independent storage2 + protocol5 + takeover6 cases, journal5 and extra repro/race/rollback experiments across the reviewed units; required static/build/schema checks passed. No production/full configured-DB/E2E result is claimed. |

Required migrations are Unit A's additive `20261021160000_lan_write_intents` and separate LAN `20261021161000_local_ownership`. B/C need no further migration: existing durable fields suffice. Existing evidence and old migrations remain; rollback disables capture while preserving fences/intents/journals/keys. Implementation report now contains compact A-F1/B/C evidence. Only this review artifact was edited; no task state/code/schema changes by reviewer, real records, nonlocal DB, commit/push or deployment. Plan8 may proceed sequentially; clinic writes remain disabled pending its barrier/complete coverage and later runtime/qualification gates.
