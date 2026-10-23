---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: changes-requested
risk: high-risk
scope: disabled-controller-foundation
---

# Plan9 independent review

**Changes requested for controller F1.** Reviewer `/root/phase4_final_review` implemented none of the reviewed code. Approved spec/design revision1, Plan9, implementation report, project rules and accepted reverification decisions read. Skills: sdd-review, cavecrew, lean-build and migration. Baseline `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus preserved prior uncommitted work; new control/lifecycle/connection files reviewed in full and wiring diffs checked. Concurrent Phase5 changes are excluded. Only review artifacts are written; root owns task-state updates.

Review units were bounded separately: A authenticated control transport and reachability; B durable restart/drain/seal lifecycle and orchestration; C disabled runtime/router/status wiring and tests. An additional real consecutive-command experiment found the major orchestration gap below after the initial seven passing tests. Plan8 E2-F1 also remains a prerequisite integration finding until its fix is independently rerun.

| Finding | Exact required fix |
| --- | --- |
| **F1 major — new intent prevents importing its predecessor's terminal checkpoint** | `server/src/lan/connection/supervisor.js:51` processes `response.intent` before fetching the prior terminal feed. If command1 commits and command2 reserves before the next poll, intent2 binds checkpoint1 while local remains at checkpoint0/pendingIntent1. Invalidation rejects; every poll repeats without fetching the missing receipt, and ordinary multi-transaction services time out. Independently reproduced with actual prepared DBs: two polls left local BLOCKED/checkpoint0, intent2 RESERVED and imported receipts0. Import the complete predecessor feed before new invalidation when required; do not adopt head controlSequence through reconcileControl before invalidation, which must advance the old sequence by exactly one. Add commit1/reserve2 and abort1/reserve2 same-checkpoint tests without an intermediate rearming tick. |

First fix independently **1/1 PASS** for the new seen-predecessor commit/abort regression. F1 is still open for an unseen predecessor: reserve1, abort1 **before any local poll/ACK**, immediately reserve2, then two ticks independently leave local BLOCKED/controlSequence0, intent2 RESERVED and receipts0. The refresh condition misses equal-cursor/no-pending gaps, and importing a receipt alone cannot advance the missing control sequence. Reconcile the verified complete predecessor control position safely before acknowledging the next signed intent; add this delivery-loss case. Do not simply skip sequence validation.

| Task / criterion | Independent evidence |
| --- | --- |
| T9.1 / AC15 | `connection/exchange.js` fixes HTTPS origin, forbids redirects and bounds responses; TLS, authentication, HTML and malformed responses do not qualify outage. `reachability.js` requires prior authenticated readiness plus three spaced transport failures. `supervisor.js` verifies purpose/server/scope/epoch/boot/nonce/request/intent/coverage bindings and bounds RTT before anchoring time; only READY can take over. Actual prepared cloud/local test exercises invalidation, real admitted mutation and checkpoint import before qualified takeover. |
| T9.1 / AC16 | `authority/lifecycle.js` initializes under global-to-scope locks, rejects stale boot/epoch and seals retained LOCAL journals. Restart never accepts old standby proof as READY. Reconnect drains and seals before notifying cloud RECONCILING; neither controller releases the scope or manufactures a new cloud epoch. Existing process-lease loss closes the runtime; earlier runtime/fence tests remain prerequisite evidence. |
| T9.2 | Independent `npm run test:lan-state` **7/7 PASS**: signed prepared control/real mutation/checkpoint, three-failure takeover, pending intent drain on reconnect, journal retention, authentication rejection, forged response, WAN flapping, access expiry, server-owned loop without browser, health loss, restart/stale process, append-versus-seal race and transactional rollback on health loss. Root lint, cloud/LAN schema validation and diff check **PASS**. Cloud coverage suite independently **24 PASS /1 SKIP**; the privilege skip is not a pass. |

Dead cloud reservations are recovered only after acquiring the same scope lock that drains owning transactions; timeout age does not itself supply ownership. Retained terminal and seal records survive restart. Repeated reconnection stays SEALED/RECONCILING until the separately planned sync and handover protocols exist. Capture readiness remains false in HTTP status; no clinical route, browser ownership choice, unrestricted startup, local password or external gateway operation is introduced by this controller slice.

No Plan9 migration is required: existing LocalAuthority boot/control/pending/sealed counters and retained evidence, LocalScope journal/state, cloud scope and sticky fence persist these transitions. Earlier additive ownership migrations remain necessary and must be retained on rollback. No historical migration or legacy evidence changed.

Limits: passing fault-injected tests does not qualify actual clinic DNS/TLS, multiple physical devices, timing targets, role grants, restart/restore hardware or a real-record pilot. The real restricted-role positive remains unproven because the disposable test owner lacks CREATEROLE. Final synchronization and new-epoch handover remain Plans17/21, UI routing Plan10, and release/pilot qualification Plan22. No configured/nonlocal clinic database, patient data, actual provider request, real restore, commit, push, deployment or clinic enablement occurred. All DB tests used generated disposable loopback fixtures and cleaned them up.
