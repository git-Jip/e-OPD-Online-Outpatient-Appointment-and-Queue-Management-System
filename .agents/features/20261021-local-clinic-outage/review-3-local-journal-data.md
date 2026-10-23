---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
scope: full-plan
---

# Review 3: local storage and synchronization evidence

- Plan: `plan-3-local-journal-data.md`; spec revision 1.
- Reviewer: independent reviewer agent `/root/phase1_review`, 2026-10-21.
- Independent from implementation: yes. The reviewer changed only this review artifact; application/schema/test/config files were read-only except ignored client generation and synthetic database setup required for verification.
- Baseline: `fb4b226ca71ab243c6798d423400d2f6b30bef04` plus prior retirement/auth UI work and reviewed Plans 1-2. No clean commit isolates the preceding uncommitted work.
- Expert skills: `sdd-review`, `cavecrew` reviewer contract, `migration` (independent schemas/configs, preservation and append-only evidence), `lean-build` (bounded data capability).

## Part A, Round 1 (2026-10-21)

- Scope: isolated LAN schema/config/client/CLI scripts, local journal migration, local fixture/harness, `lan-journal.test.js`, package scripts and generated-output ignore rule. Cloud receipt storage and transactional journal service are outside this partial gate.
- Verdict: **pass for Part A only**, no blocker/major/minor findings in those inputs. **The complete Plan 3 / AC03 is not yet approved.** The parent may continue the remaining review units after this schema/config gate.

### Checks independently run

| Command / experiment | Actual result |
| --- | --- |
| `npm --prefix server run prisma:lan:validate` | PASS; explicitly loaded `prisma.lan.config.ts` / `prisma/lan/schema.prisma`. |
| `npm --prefix server run prisma:lan:generate` | PASS; generated only `src/generated/lan-prisma` with its own schema/client output. |
| `npm --prefix server run test:lan-journal` | PASS, 2/2; config refusal, contiguous operations, same-epoch scope/grant/dependency FKs, reverse-dependency refusal, immutable evidence and retained older-epoch operations. |
| Explicit `scripts/lan-prisma.js deploy` into a new generated disposable local DB, with `DATABASE_URL=intentionally-invalid-cloud-url` | PASS; applied the `local_journal` migration, created LocalScope and no cloud Appointment table. This tests the actual migration CLI/config boundary, not only direct SQL. |
| Additional local DB negative checks | PASS: ignored conflicting operation insert kept sequence 1 and one row; mismatched acknowledgment hash refused; REVIEW-to-RECEIVED and RESOLVED-to-REVIEW refused; acknowledgment deletion refused. |
| `npm run lint` | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |

Every database was a UUID-generated disposable local database created by the previously reviewed local-only harness and dropped in `finally`. No configured clinic database, real records, non-local service or production integration was opened. Generation changed only ignored generated code. No build was rerun for this schema/config-only partial gate; the preceding independently passing build remains relevant to unchanged client source.

### Acceptance / traceability for this partial gate

| Required behavior | Status | Evidence |
| --- | --- | --- |
| Separate local schema, migration path and generated client | Met | `server/prisma/lan/schema.prisma:1`, `server/prisma.lan.config.ts:5`, explicit validate/generate/deploy checks. Ordinary cloud config still reads only DATABASE_URL; LAN config reads only LAN_DATABASE_URL. |
| No silent cloud-URL fallback / arbitrary destination override | Met | `server/src/lan/databaseUrl.js:3`; scheme, loopback, database-name, hash/query checks; localhost pinned to 127.0.0.1. Only nonconnecting validate/generate may receive a dummy LAN URL; deploy has no fallback. |
| Durable scoped operation, dependencies and acknowledgment identity | Met as schema foundation | Composite scope/epoch/grant FKs and immutable operations/dependencies/mappings; contiguous sequence trigger; hash-bound acknowledgment and terminal progress guards. Independently tested negative cases above. |
| Retain older-epoch evidence | Met as storage foundation | Composite LocalScope primary key `(id,epoch)`; old grants/journals remain referenced and cannot be deleted. New epoch fixture retains both old operations. |
| Legacy cloud evidence preservation | Met for this partial scope | New LAN migration uses a separate path/database; no cloud/Offline table appears in the LAN database; Part A does not modify old cloud migrations or records. |
| AC03 / T3.1 complete local/cloud evidence and transactional journal | **Not yet reviewed / incomplete** | This partial gate does not include the journal transaction service, cloud receipt/review/work/mapping schema or their crash/retry tests. |
| T3.2 crash/duplicate/acknowledgment/recovery proof | **Partial** | Schema refusal/retention/isolation passes; whole domain-save/journal atomicity and process-loss evidence require the remaining review units. |

### Findings

No actionable findings in Part A. The counter update occurs AFTER a successful local operation insert; the ignored-conflict counter corruption previously found in Plan 2 does not recur. Scope/grant/evidence DELETE guards preserve their identity, and scoped composite FKs reject a foreign grant/dependency without relying on the calling application to infer scope.

### Limits retained for subsequent implementation

- Multiple LocalScope epochs are historical storage, not a proof that only one epoch is writable. Later authority activation and journal admission must refuse stale writers and preserve sealed/expired epochs. A composite key alone does not establish active ownership.
- Captured ciphertext/key-reference fields are storage contracts, not proof of encryption/key custody. Synthetic buffers and capability bytes are explicitly not real signed capabilities or real patient snapshots.
- The schema does not authenticate grants, compute clock confidence, establish takeover readiness, implement a journal transaction callback, deliver synchronization or apply canonical effects. Those remain current/future plan work as assigned.
- A local migration rollback must retain unresolved evidence; operational rollback, backup/restore, encryption and device/hardware qualification are not verified by this partial pass.
- This reviewer leaves shared task state unchanged for the parent implementer. No complete Plan 3 approval, clinic activation, production migration, commit, push or deployment is implied.

Next: review cloud receipt/review/application-work storage and the local transactional journal service with their independent failure/retry evidence, then evaluate AC03 for the complete plan.

## Parts B/C and final Part A delta, Round 1 (2026-10-21)

- Scope: `src/lan/journal.js`, `src/lan/client.js`, journal service/recovery tests, explicit local client timezone assertion, cloud LanOperationReceipt/LanApplicationWork/LanReviewOutcome/LanApplicationMapping models and `20261021120000_lan_sync_evidence`, synthetic receipt tests and the corresponding helper/package/report changes.
- Verdict: **changes-requested** for one major journal-admission defect. The earlier Part A gate remains passed; full Plan 3 approval is pending this fix.
- Reviewer independence remains unchanged. Only this review artifact was edited; extra experiments used fresh disposable local databases, dropped in `finally`.

### Checks independently run

| Command / experiment | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-journal` | PASS, 4/4: URL/schema, domain/journal crash-reconnect-concurrency, cloud capture/application evidence. The suite did not test a request waiting past its expiry. |
| `npm --prefix server run test:lan-authority-data` | PASS, 3/3 with the new receipt migration included. |
| `npm run lint` | PASS. |
| `npm run db:validate` | PASS. |
| `npm --prefix server run prisma:lan:validate` | PASS. |
| `git diff --check` | PASS; Windows line-ending notice only. |
| Independent cloud invalid-row checks, each with a fresh operation ID and unique sequence | PASS: wrong preparation epoch/foreign server reject via FK 23503; protocol and oversize envelope reject via CHECK 23514; expired capture rejects via bounds trigger P0001. Pre-revocation capture remains retainable; post-revocation capture is refused. These cases were not masked by duplicate operation identity. |
| Independent request blocked on scope lock until after expiry | **FAIL**: domain callback admitted after scope expiry and committed, as described in F1 below. |

The UTC local-client change is justified by inspected installed adapter code: `normalize_timestamptz` replaces an offset with +00:00 instead of shifting wall time. The new fixture sets the generated database default to Asia/Manila; tests independently pass exact preparedAt equality and `SHOW timezone = UTC` through the local client. No broad cloud-client change is requested here.

### Findings

| ID | Severity | Location | Problem and required fix |
| --- | --- | --- | --- |
| F1 | major | `server/src/lan/journal.js:6`, `:26` | The default `now = new Date()` is captured before waiting for the transaction/scope row lock. A new request that enters before expiry but acquires its scope after expiry still passes authority checks and performs a new domain mutation. Obtain the admission time after acquiring the scope lock (an injected clock callback can preserve deterministic tests), and use that fresh value for prepared/grant/capture bounds. Exact retained retries should remain recoverable after expiry. Add a regression that holds the scope lock across expiry, then releases it and proves no new domain row, journal row or sequence advancement occurs. |
| F2 | minor | `server/tests/integration/lan-sync-evidence.test.js:24` | The protocol/epoch/server/size invalid-row loop reuses the existing operationId and sequence; a uniqueness failure can mask a broken intended constraint. Keep the explicit changed-content identity-reuse case, and give other negative variants unique operation identities/sequences plus expected constraint/error assertions. Independent experiments verified the intended production constraints currently work. |

F1 reproduction (real disposable PostgreSQL database, actual clock and default function argument): set LocalScope.expiresAt approximately 1.2 seconds ahead, hold its row `FOR UPDATE` in another transaction, call appendJournal, wait 1.7 seconds and release the lock. The domain callback ran roughly 0.55 seconds after expiry and the new journal/domain save committed. This is a defect in the authority checks already implemented by this seam; it does not request future signed-capability or takeover runtime work.

### Acceptance / traceability

| Required behavior | Result |
| --- | --- |
| AC03 / T3.1 local operations, dependencies, acknowledgments, review and mappings are distinct and retained | Storage representation and ordinary atomic path meet the contract; new journal seam needs F1 fixed before complete approval. |
| T3.2 crash before commit / retry after commit | Existing real backend-termination and reconnect tests pass: no domain/journal/counter before commit; retained retry yields one domain effect. |
| T3.2 concurrent dependent saves | Six concurrent operations serialize under the scope lock and retain dependencies and monotonic journal sequence. |
| T3.2 identity mismatch / delayed acknowledgment | Changed hash/kind/device are refused; late RECEIVED cannot downgrade APPLIED; conflicting terminal outcome is refused. |
| Historical cloud evidence and late receipt preservation | Additive migration retains checked old synthetic rows; receipt FK binds exact preparation/scope/server/epoch and admits captured-in-time evidence after the scope epoch advances. |

No production endpoint calls the new seam yet. Cryptographic grants, bounded clock provenance across process restarts, stale ownership admission, real clinical/cash application and deployment remain later gates. This review neither requests nor counts those as delivered Plan 3 behavior.

Next: fix F1, improve F2's regression isolation and rerun the focused checks; request Round 2 before dependent runtime work.

## Full-plan Round 2 (2026-10-21)

- Scope: F1 clock-after-lock fix, exact retry preservation, held-lock regression and F2 receipt-negative isolation; reviewed Part A/Parts B-C otherwise remain unchanged.
- Verdict: **pass for complete Plan 3 / AC03**. No remaining blocker, major or minor findings. The independent reviewer still changed only this artifact.

### Fix verification and checks

| Check | Independent result |
| --- | --- |
| Original real wall-clock F1 reproduction, using default clock | PASS: scope expiry 1.2 seconds ahead, scope row held 1.7 seconds in another transaction; admission rejected after acquiring the lock, domain callback never invoked, zero domain rows, zero journal rows and journal sequence 0. Fresh disposable local DB dropped in `finally`. |
| Clock implementation | The clock callback is evaluated only after scope lock and grant retrieval. The retained-identity recovery branch still precedes expiry checks and does not run a new domain mutation. |
| Receipt negative fixtures | Wrong epoch/protocol/capture/server/size variants have fresh operation identities and unoccupied sequence 2; the dedicated changed-content identity-reuse case remains separate. Uniqueness no longer masks those constraints. |
| `npm --prefix server run test:lan-journal` | PASS, 5/5 including held-lock expiry refusal, actual backend termination/reconnect, six concurrent dependent saves, receipt/canonical evidence and UTC instant preservation. |
| `npm run lint` | PASS. |
| `git diff --check` | PASS; existing Windows line-ending notice only. |

Both schema validations and the 3/3 cloud authority suite independently passed in the preceding round; this fix changed only the local JavaScript seam/test fixtures/report, with no schema/SQL changes. The implementer reports final build and separate cloud/LAN generation passing; this reviewer does not count those reported commands as an additional independently run Round 2 check.

AC03 is met for this foundation: durable local capture, scoped dependencies, acknowledgments, cloud receipt/work/review evidence and canonical mappings are represented separately, retain immutable capture, and preserve the tested legacy rows. T3.1/T3.2's new data, atomic mutation/journal, crash-before-commit, recovered retry, identity mismatch, concurrency and config-isolation checks now pass.

Rollback for this stage remains non-destructive retention: keep both schemas, stop new capture, preserve/seal/reconcile evidence and keep affected cloud authority fenced until a proven handover. No destructive local down migration is supplied or permitted; later runtime rollback/recovery must implement the reviewed protocol before real operation. This pass does not authorize deleting unresolved rows, bypassing their triggers or treating an expired grant as cloud release.

Plan 4 may proceed. Signed capabilities and permissions, trusted clock restart provenance, ownership/fencing and stale-epoch admission, domain-specific clinical/cash tables/workflows, synchronization transport/application, encryption/key custody, physical-device/hardware qualification and rollout remain assigned to subsequent plans. No current route exposes appendJournal, and no operational offline service or clinic release is enabled by this data gate. No configured clinic database, real records, production migration, commit, push or deployment was accessed by this reviewer. Shared task state remains with the parent implementer.
