---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
scope: disabled-cloud-writer-foundation
---

# Plan8 review

Independent reviewer `/root/phase1_review`; spec/design revision1, Plan8, reviewed Plan7 baseline. Skills: sdd-review, cavecrew reviewer contract, migration, lean-build. Only this artifact is edited; no task row/source/schema/report edits, configured/nonlocal clinic DB, real records, commit/push or deployment.

## Unit A

**PASS for barrier foundation only.** Scope: additive `20261021170000_lan_writer_barrier`, generation/dirty-evidence schema additions, `barrier.js`, corresponding tests and allowlist/script. No unresolved major/blocker in this unit. Unallowlisted180000 row guard and its tests are explicitly excluded. Full Plan8 / AC13/AC14 is not approved.

| Independent check | Result |
| --- | --- |
| Direct `lan-writer-barrier.test.js` | **5 PASS, 1 SKIP**: actual old-writer drain/fresh snapshot, blocked zero-row writer during exclusive preparation, old-RR40001, callback rollback, timeout/backend loss cleanup, metadata/dirty evidence refusal. Restricted-role proof skipped because test account lacks CREATEROLE; not counted as pass. |
| Additional pre-migration RR experiment | **PASS**: begin RR and establish snapshot before170000; install migration; subsequent zero-row protected write rejects because singleton is invisible. Missing row never means disabled. |
| Trigger inventory and actual TRUNCATE | **PASS**: exactly25 enabled BEFORE STATEMENT triggers include INSERT/UPDATE/DELETE/TRUNCATE; actual TRUNCATE obtains the expected shared transaction advisory lock. |
| Cloud schema validation; focused lint; diff check | **PASS**, existing line-ending notices only. |

Shared advisory lock precedes singleton FOR SHARE; a committed generation UPDATE invalidates older RR writers. Exclusive preparation is pinned to one dedicated max-one backend across generation commit and genuinely new RR transaction. PID and actual exclusive lock are checked before/after the callback; callback/lock/transaction timeout and terminated-backend cases produce no proof and release/dispose the session. SECURITY DEFINER helpers use fixed pg_catalog search_path and qualified table/functions. Domain dirty evidence requires current owning XID, cannot regress, and cannot terminalize ABORTED.

**Required later gate:** restricted ordinary app-role proof is unverified, and role/DDL/restore exclusion plus row-level ownership enforcement/complete writer inventory/production wiring remain later Plan8 units. Owners/superusers or privileged trigger/DDL bypasses are not secured by ordinary row triggers; no coverage or arming may be claimed until the runtime role/deployment restrictions are verified. Full configured-DB suite/E2E and actual deployment are not run. All experiments used generated disposable loopback DBs and synthetic records; cleanup completed.

170000 is required for the new persisted generation/dirty evidence and statement triggers. No further migration is needed for this review. Rollback preserves policy/generation/intents/journal; no feature-flag expiry removes protection. Next unit may build the actual row ownership guard; this partial pass cannot enable readiness.

## Unit C, Round1

**Changes requested.** Scope: writerContext/client/runtime adapter, expected payload hash in authority.claim, structured409 error mapping and adapter tests. Selectors are dependency-only here; another reviewer owns UnitB SQL. No application services/config are yet wired; no full Plan8 approval.

| Finding | Evidence / required fix |
| --- | --- |
| **C-F1 major** — held gateway admission reuse skips content validation | `writerContext.js:78` returns immediately when `ctx.held` exists. Independently used a real disposable DB intent and signed ACK: first hold for amount100, mutate command input to200, second hold, then external-work counter; command returned200 and external work ran once against admission for the original hash. Revalidate current fingerprint and exact held payload/scope set on every reuse; prevent nested scope expansion after a hold and compare the scope set captured before awaited admission with the current set before returning. Changed input/scope must abort without reaching external work. |

Direct adapter suite independently **5/5 PASS** before fix-round additions. The implementer added a fresh fingerprint check after awaited begin/before owning transaction, after claim, and before returning a newly acquired hold while review was running. Independently verified the real wait-gap variant now rejects, aborts the intent and performs zero external work. That fixed variant does not cover the separately reproduced early-return reuse case above. Original source inspection identified wait-time risk, but no pre-fix runtime reproduction is counted because code changed before the experiment ran.

Nested callbacks correctly reuse the owning transaction in the positive test, and SQL guards remain the final scope/ownership check. The adapter serializes standalone protected writes, reserves outside domain transactions, passes actual command hash to claim, completes each terminal in the mutation transaction, and recovers abort on failures. Fix C-F1 and add meaningful nested scope/held reuse negatives before C pass. A separate reviewer is investigating the activation-window race after the first generation bump; A's earlier partial pass cannot establish full activation readiness until that finding is resolved. No new migration is needed for C's in-memory adapter/context changes; row enforcement and generation migrations belong A/B. Reviewer changed only this artifact.

## Unit C, Round2

**PASS for adapter foundation. C-F1 fixed.** Every hold now validates fingerprint/payload/scopes, captures scopes before awaiting admission, rejects changes afterward, and denies nested expansion under a held or owning admission. Owning transaction additionally rechecks fresh command input after begin and claim, before domain work.

- Independent permanent adapter suite **7/7 PASS**, including wait-time input mutation and repeated-held-admission regression.
- Additional real intent/signed ACK experiments **PASS**: input changes during wait, on second hold reuse, or after claim stop before external/domain work; nested held and nested transaction scope expansion reject; every resulting intent is ABORTED, with no active or committed intent left.
- Structured adapter/raw SQL fence failures map to redacted409; ordinary validation400 remains. Focused lint/diff **PASS** after one transient unused test import was removed by implementer.
- No extra migration: adapter/context/runtime/error mapping adds no persisted field. Full Plan8 remains pending actual service wiring, complete writer/deployment/role checks, gateway evidence and job handling; selectors/SQL are owned by separate review units. Only this artifact was edited; all DBs were generated disposable loopback fixtures. No real gateway call occurred: the external-effect counter must remain zero in every refusal case.

## Unit B, independent review and activation fix round

**PASS for the database row-fence foundation only**, after resolving B-F1 below. Reviewer `/root/phase3_auth_investigator` did not implement `180000`, `lan-writer-database.test.js`, or the barrier fix. The reviewer implemented separate selector/test files earlier; those files and every selector verdict are explicitly excluded here. Skills: sdd-review, cavecrew, migration and lean-build. Baseline remains `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus prior uncommitted retirement/Phases1-3 and reviewed Plan7/A. Actual review scope is the complete untracked `20261021180000_lan_domain_fences/migration.sql` and database test file, plus the narrow prerequisite repair in `barrier.js`. This section appends evidence only; no code/test/schema/task/report changes were made by the reviewer.

| Finding / round | Independent evidence and resolution |
| --- | --- |
| **B-F1 major, initially reproduced; now fixed** | A read-only RR transaction established its snapshot **after** the first generation bump but **before** the preparation callback committed its new fence. It observed generation1/fences0; after the fence committed, its unadmitted Patient UPDATE committed (`STALE_RR_BYPASS`, current fence count1). The first bump alone did not invalidate that snapshot. The implementer added a final `LanFence_bump()` inside the same RR transaction as the callback's fence/preparation changes (`barrier.js:28`). Repeating the exact experiment now rejects with SQLSTATE40001; generation2/fence1 is visible and the patient remains unchanged. Added barrier regression at `lan-writer-barrier.test.js:82` independently passes. No unresolved blocker/major remains within B's bounded scope. |

| Independent check | Actual result |
| --- | --- |
| `lan-writer-database.test.js` | **3/3 PASS**: old/direct mutation refusal, unrelated dates/login metadata, actual claimed mutation+checkpoint atomicity, dirty abort refusal, shared scopes and expired retained preparation protection. |
| Updated barrier plus database suites | **9 PASS, 1 SKIP**. Skip is the restricted-role proof: local disposable account lacks CREATEROLE; it is not a pass. Tests include the new inside-callback RR activation regression. |
| Additional actual SQL cases in a generated disposable DB | **11/11 PASS**: MedicalRequest mutation and its Payment, checkout history, line item and discount child; history reparenting; prepared secretary profile/role changes; Patient User, MedicalRequest and QueueSession parent deletion all reject without exact admission. Provider history and patient remain retained. |
| Cloud schema validation; B focused lint; root lint rerun; client build; diff check | **PASS**. The first root lint attempt caught an unused import in concurrently edited Unit C; the implementer removed it and the independent rerun passes. Build retains the expected large-chunk warning; diff check emits existing line-ending notices only. |

`LanAffectedScopes` (`180000:4`) evaluates actual OLD and NEW parent/scope relationships, prepared actor permissions and immutable selected-patient membership; retained expired preparations continue to protect their current ownership epoch. The row guard (`180000:54`) checks the complete affected set for exact ACKNOWLEDGED/current-XID intent before acquiring sorted scope locks, then verifies current scope/epoch/server/checkpoint and marks irreversible dirty evidence. A setting containing arbitrary intent IDs is insufficient. Protected TRUNCATE fails at `180000:88`; normal login timestamps and authenticator freshness/replay-counter updates remain usable when authorization identity is unchanged. The migration adds functions/triggers, changes no historical migration or legacy data shape, and introduces no destructive down migration.

Traceability: T8.1 database enforcement and AC13 are **met for tested row boundaries**, including direct old-version writes; full T8.1/AC13 remain pending actual service/job/runtime admission wiring, complete inventory, safe restore/deployment-role constraints and maintenance evidence. AC14 gateway evidence ingestion is **not covered by B** and requires its later unit. No claim is made that owning/superuser credentials cannot disable triggers/drop/restore policy; ordinary production-role/DDL exclusion remains an explicit qualification gate, along with the skipped restricted-role proof. No full configured-clinic DB suite, real external service, physical LAN/browser rehearsal, production migration, commit/push or deployment was run. All database experiments used generated local synthetic databases and were cleaned up. Root owns task-state updates and full Plan8 approval; this partial pass cannot enable arming or clinical work.

## Units D / E1

**PASS for selectors and six core-service wrapper slice.** Independent reviewer `/root/phase1_review`. Scope: writerSelectors, configuredWriter, Prisma proxy initialization, wrapper-only imports/renames/exports in appointment/walk-in/doctorModule/staff/patient/patientArchive services, selector and actual doctor-service tests. Financial/security/job changes being built concurrently are excluded.

- Independent selector + actual diagnosis-service suites **2/2 PASS**. Selectors cover doctor/day, both schedule windows, parent IDs, actor assignment, shared selected patient, archival and missing lookups; they manufacture no admission. Actual diagnosis commits one audit/mutation/checkpoint, and absent ACK or LOCAL scope prevents another save.
- Additional actual profile-service experiment **PASS**: unfenced edit succeeds with writer flag disabled and creates no intent; fenced edit with disabled runtime or missing key configuration refuses before mutation. First custom attempt omitted the explicitly unallowlisted180000 dependency and got a missing-function error; corrected fixture installed it and passed. The failed fixture attempt is not counted as proof.
- Argument-to-selector mapping and real diffs checked: six service bodies retain existing business logic; added wrappers preserve exported names and use exact current parent/day/actor inputs. Nested restore/check-in helpers retain owning transaction context. Candidate misses cannot authorize a write; authoritative SQL rechecks actual OLD/NEW scopes.
- Focused lint/diff **PASS**. No unresolved major/blocker in this bounded slice. Actual-service coverage beyond diagnosis/profile and complete route/job/financial/outbound-effect inventory remain later Plan8 gates; no claim every wrapped service is end-to-end tested. In particular secretary queue notification/SMS behavior must be classified in that later inventory, since it is not a scoped clinical fact-table mutation.

No new migration is needed for D/E1: selectors/wrappers/configuration add no persisted fields, relationships, roles or statuses; authoritative functions/triggers are the already reviewed180000 dependency. All DB runs were synthetic disposable loopback fixtures; no configured clinic database, gateway/identity service or real records were used. Only this review artifact was edited. Full Plan8 and readiness remain unapproved.

## Gateway evidence foundation

**PASS for the unwired storage/helper slice.** Independent reviewer `/root/phase1_review`; schema additions LanGatewayEvidence/Application, additive190000 SQL, gatewayEvidence helper and its integration test only. Concurrent service-entry hold changes are outside this verdict.

- Focused real disposable DB gateway suite **1/1 PASS**: LOCAL retains evidence without changing payment; source/content retries deduplicate, changed content retains both REVIEW records, encrypted content survives restart, wrong keys/corruption refuse, and payment + APPLIED + terminal checkpoint roll back together on canonical transaction failure. APPLIED does not regress when later conflicting content arrives.
- Extra independent real DB cases **PASS**: twelve concurrent deliveries with two contents retain exactly two REVIEW records; payment/scope/source/key AAD substitutions all fail authentication; missing storage key leaves neither evidence nor application row; original financial amount remains unchanged.
- Schema validation, focused lint and diff check **PASS**. Migration creates only new evidence/application tables, index and immutability/nonregression triggers; existing fixture payment survives. Evidence is preserved during rollback by retaining the expanded schema, not dropping these records. Only generated disposable loopback databases were used and cleaned up.

Boundary: `applied(tx,id)` depends on its trusted canonical caller passing the actual financial transaction; the helper does not prove a financial effect or provider authentication by itself. `sanitiseGatewayEvidence` is a recursive secret-name filter, not a financial-field allowlist. Actual authenticated callback/outbound wiring must select a minimal payload and prove atomic application through that real entry. Pending unknown-scope evidence blocks every requested scope, but pending eligibility from this cloud helper does not deliver post-snapshot provider evidence to a disconnected appliance. Complete AC14/T8.1, cash reconciliation and full Plan8 remain pending those later gates. No unresolved major/blocker in this bounded foundation; no production DB, real provider call, commit, push or deployment.

## Final units E2, maintenance and activation — independent round

Reviewer `/root/phase4_final_review`, independent of every implementation file in this scope. Baseline `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus the previously retained uncommitted retirement and Phases1–3; complete untracked Phase4 files were read as additions, and tracked service diffs inspected. Concurrent Phase5 schema/UI/queue additions are excluded. Skills: sdd-review, cavecrew, lean-build and migration; approved spec/design revision1, Plan8 and both accepted reverification ADRs checked. Reviewer writes this artifact only.

**Changes requested for E2-F1; other bounded units pass code review.**

| Finding | Exact required fix |
| --- | --- |
| **E2-F1 major — hosted checkout provider POST bypasses renewed admission and evidence** | `server/src/services/paymentService.js:1961` directly calls `fetch` for `/checkout_sessions`. Its original held admission has already been consumed by the PREPARING canonical transaction (and potentially subsequent expiry transactions). The appliance may import that terminal checkpoint, rearm and take local ownership before this independent provider call. Route this remaining raw request/response branch through `retainedGatewayCall`, preserving current 4xx/uncertain-result handling. Exercise the actual `createPatientPayMongoCheckout` entry: after PREPARING commits, withhold the next acknowledgment and prove zero provider calls; on the positive path require REVIEW outbound evidence before the provider stub runs. The existing synthetic retainedGatewayCall test does not cover this real path. |

Independent verification: `npm run test:lan-cloud-coverage` **24 PASS /1 SKIP**, `npm run test:lan-state` **7/7 PASS**, root lint, cloud validation, LAN validation and `git diff --check` **PASS** (line-ending notices only). Restricted-role proof is the explicit skip because the disposable owner lacks CREATEROLE; it remains unverified rather than counted as passing.

Unit E2 review covers the eight financial/security service wrappers, account-redemption binding, top-level/nested pre-effect admission, actual signed webhook ingestion, gatewayTraffic/webhookEvidence and conservative projection eligibility. Wrapper selectors retain actual existing service arguments and business checks. Authenticated LOCAL callbacks preserve evidence and acknowledge deferral; changed event content is retained for review. The canonical financial transaction takes the same-source advisory lock and application-row version lock, then checks fresh content multiplicity before APPLIED; the actual admission-race regression passes. Selected financial fields omit billing/contact data and credentials. The remaining raw checkout request above is the uncovered independent external writer.

Maintenance unit: `restoreGuard.js`, additive200000 and actual backup entry integration **PASS**. Persistent maintenance survives owner loss, excludes zero-row fact writes, activation, preparation and a second restore, invalidates old RR snapshots and clears only the exact owning token. The external callback retains no database session barrier; no real pg_restore was invoked. Existing CLOUD protection refuses restore before backup-file lookup. Additive maintenance metadata preserves retained ownership/evidence; rollback must retain expanded tables and fences.

Activation unit: `activation.js`, writerCoverage and pinned preparation integration **PASS as a disabled foundation**. Exact shipped function bodies, trigger OIDs/types/enabled state, deferred terminal constraints, current deployment generation and restricted role properties are checked from catalogs. Owner/DDL/replication-bypass credentials fail qualification; a stored coverage hash alone is insufficient. First activation occurs under the exclusive preparation barrier and refuses earlier access-only provenance. Expiry and disabled flags do not remove sticky protection. No actual restricted runtime-role positive or designated deployment qualification is claimed.

Task mapping: T8.1/AC13 remains open specifically for E2-F1. Database refusal, actual doctor save,21 actual LOCAL service entry refusals, unchanged verified Clerk sign-in metadata and unrelated-doctor expiry/closure continuation pass. T8.1/AC14 is met for the tested authenticated callback/evidence boundary; canonical cash/provider reconciliation remains Plans16/20. T8.2 checks above ran independently, with the one explicit operational privilege gap. Startup role/rate seeds conservatively skip protected scopes. No production DB, real patient data, actual provider request, physical device rehearsal, deployment, commit or push was used. A full Plan8 pass awaits the checkout fix and independent rerun; this review does not enable clinic capture.

## E2-F1 fix round

**PASS for Plan8's disabled cloud-writer foundation; E2-F1 closed.** The remaining hosted checkout POST now uses `retainedGatewayCall` at `paymentService.js:1966`, obtains a fresh durable admission after PREPARING and retains selected encrypted request/result evidence. Existing definite4xx cleanup and uncertain-result token retention remain unchanged. Independent updated cloud suite **25 PASS /1 SKIP (26 tests)**, including the actual checkout entry: withheld post-PREPARING acknowledgment performs zero provider calls; successful provider stub observes already committed REVIEW request evidence;422 leaves FAILED and clears the operation token; uncertain504 retains PREPARING/token. Client build independently **PASS**, with the existing chunk-size warning. No provider network request occurred.

T8.1/AC13 and AC14 meet the tested disabled implementation boundaries; T8.2 verification is recorded above. The one restricted-role positive remains skipped and explicitly blocks actual operational qualification, along with designated deployment and physical rehearsal requirements. Plan9 has its own consecutive-control finding under review; this Plan8 pass does not approve that controller or enable clinic use. No additional migration is needed for E2-F1 because it changes admission/evidence routing and tests only; the additive190000/200000 schema dependencies remain required and validated. Only this review artifact was changed by the reviewer.
