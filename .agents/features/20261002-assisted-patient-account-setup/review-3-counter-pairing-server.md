---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 5
status: pass
risk: high-risk
---

# Review 3: Durable counter account pairing

- Plan: `plan-3-counter-pairing-server.md`, revision 1, approved; Phases 1–2 only.
- Spec: `spec.md`, revision 4.
- Implementation: `impl-3-counter-pairing-server.md`, revision 2 (latest); Round 1 reviewed revision 1. Part A of 2.
- Reviewer: fresh independent reviewer agent `/root/plan3_part_a_review`, 2026-10-06.
- Independent from implementation: yes. No application, test, configuration, schema, plan, spec, or implementation-report edits.
- Baseline: `8b947baf2bfd5de597f6b2b20b70a3708cc89780`; working-tree diff against HEAD, including new untracked files.
- Tracked scope: `server/prisma/schema.prisma`, `server/.env.example`, `server/src/config/env.js`, and `server/src/services/authService.js`.
- Untracked scope: `server/prisma/migrations/20261006060341_add_patient_account_pairing/{migration.sql,rollback.sql}`, `server/src/security/patientAccountPairingCode.js`, `server/src/services/patientAccountPairingService.js`, and `server/tests/unit/patient-account-pairing-code.test.js`.
- Expert skills: `sdd-review` and `migration` (additive compatibility, old/new writers, restrictive relations, data preservation, and rollback boundary). The index and folder scan found the unindexed `document-module` skill; its module-documentation trigger does not apply. A second independent read-only agent also inspected the schema, migration, rollback, and deletion paths.

## Round 1 (2026-10-06)

- Scope reviewed: Part A, Phases 1–2. The service's implemented issue/bind primitives are included even where task T3.3 also covers later controllers.
- Verdict: **changes-requested**. Two major Phase 2 defects require fixes before Part A approval. No concrete Phase 1 schema defect found.
- Part B APIs, status/cancellation endpoints, rate limiters, script registrations, and durable integration tests are intentionally unbuilt and are not findings in this round. This review does not approve all of Plan 3, AC18, or ownership transfer.

### Checks run by the reviewer

| Command or check | Result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 with a placeholder local database URL; schema validation required no database connection. |
| `node tests/unit/patient-account-pairing-code.test.js` from `server/` | Exit 0. Alphabet, grouping/case, invalid inputs, key validation, purpose-separated hashing, and derived-status boundaries passed. Cryptographic uniformity was assessed from `randomInt(32)`, not a statistical sample. |
| `npm --prefix server run test:record-claim` | Exit 0 on approved disposable database `eopd_plan3_1791266593648_43637`, localhost:5433. Existing preconnection access denial, ownership transfer, withdrawal, and profile/claim race regression checks passed. |
| `npm --prefix server run test:walk-in-invitation` | Exit 0 on the same disposable database. Eligibility, care preservation, privacy, and invitation failure checks passed. The suite deliberately logs its injected audit failure; it is a passing failure-path assertion. |
| Ad hoc service checks through `node --import tsx --input-type=module` | Exit 0; the diagnostic assertions **confirmed F1 and F2**, rather than asserting acceptance. Used actual Prisma serializable transactions, a deterministic clock/target-lock seam, and an isolated Clerk provider seam. No real Clerk request or server startup with Clerk keys. |
| Service collision/replay checks | A duplicate hash retried successfully with a new code; repeated collision stopped after exactly three attempts. |
| Service provider/audit failure checks | Provider failure returned 503 without binding; bind-audit failure rolled the binding back. |
| Service concurrent binding check | Two different account/session attempts for one code produced exactly one success. |
| Database constraint inspection | Five planned CHECK constraints are present on the applied table. Reviewer inspected migration SQL and restrictive foreign keys. Invalid-state SQL execution and migration upgrade application were reported by the implementer but were not repeated in this review. |
| Disposable fixture cleanup and preservation snapshot | Passed. Removed only reviewer-created pairings, audits, claim, notifications, Patient, and Users. Existing Patient IDs/ownership, appointment IDs/Patient IDs, queue IDs/Patient IDs, and notification IDs/User IDs exactly matched the precheck snapshot. |
| `git diff --check -- server/.env.example server/prisma/schema.prisma server/src/config/env.js server/src/services/authService.js` | Exit 0; line-ending notices only. New files were read directly because they are untracked. |

Both existing integration suites printed a `pg` concurrent-query deprecation warning without failing. No full test chain, E2E, `npm run check`, migration application, rollback SQL execution, or Prisma regeneration was performed by this reviewer. The implementation report's full-chain patient payment 503/409 failure is not a passing reviewer check. Earlier `review-1` documents a clean-baseline reproduction; this reviewer did not repeat that reproduction on the present baseline. Live Clerk evidence remains blocked by the earlier automatic approval review; no retry or bypass was attempted.

### Decision and acceptance review

| Decision or criterion | Part A result | Evidence |
| --- | --- | --- |
| D1: eligible counter target | Met for implemented primitive. Uses the existing ACTIVE, nondeleted, STAFF_REGISTERED PATIENT/no-Clerk predicate after locking the target. | `patientAccountPairingService.js:75`, `:79`, `:215`, `:219`; `patientMatchService.js:21`. |
| D4/D5: exact separate online account, no automatic ownership | Met for primitive boundary; live trusted identity/session extraction remains Part B. Binding checks SELF_SIGNUP, PATIENT, active/not-deleted, exact Clerk ID, verified primary provider email, consent, and no owned Patient. Neither primitive writes Patient ownership or creates a Patient. | `patientAccountPairingService.js:174`, `:179`, `:187`, `:192`, `:198`, `:240`; focused ownership snapshot. |
| D7: attributable safe audit | Met for these mutations. Audit uses actor/context and safe target/claimant IDs in the same transaction. Provider/audit failures abort binding. Route permission, recent patient reverification, final strict staff MFA, and physical ID remain later work. | `patientAccountPairingService.js:25`, `:120`, `:142`, `:255`; injected provider/audit failures. |
| D9: privacy and credential boundary | Met for storage/audit inspected. Only purpose-specific HMAC hash is stored; no invitation address, raw code, bearer token, or session identifier appears in audit arguments. Plain code is returned from issue only. | `patientAccountPairingCode.js:36`; `patientAccountPairingService.js:131`, `:142`, `:152`, `:255`; schema and audit review. |
| D10: legacy pending requests | Partial. Matching PENDING requests are attached at bind, but omitted-ID issuance loses the stale-request boundary after withdrawal/refusal (F2). Existing claim evidence is otherwise untouched by the primitives. | `patientAccountPairingService.js:85`, `:224`, `:235`, `:250`; actual withdrawal/refusal reproductions. |
| AC18: failed/unfinished/expired proof preserves care and grants no counter history | Partial; no complete AC18 approval. Ownership/care snapshots and existing access-denial regressions passed. F1 accepts proof after expiry; Part B still owes comprehensive recovery/failure and HTTP evidence. | Focused transaction checks; `patient-account-pairing-code.test.js`; record-claim regression suite; F1. |
| Absolute five-minute expiry after locks | Not met (F1). Code expiry is absolute, but the binding decision and conditional update use a clock captured before the target lock. | `patientAccountPairingService.js:193`, `:215`, `:240`. |
| One immutable recipient/session | Met for inspected issue/bind code and two-account race check. Conditional first binding cannot overwrite an existing bound row; active-context check occurs under the existing claimant ownership lock. Full two-context/tab and consumption races remain Part B. | `patientAccountPairingService.js:192`, `:206`, `:210`, `:240`; two-account race assertion. |
| Additive migration and compatibility | Met by schema/SQL inspection and existing-suite execution on the applied schema. Existing tables are not rewritten; production archive/claim code uses soft deletion. New restrictive references intentionally preserve provenance. | `schema.prisma:674`; `migration.sql:2`, `:19`; existing archive/claim paths; independent migration audit. |
| Rollback boundary | Met by inspection only. Revert application first and retain additive data; dropping the table is separately authorized and requires provenance preservation. | `rollback.sql:1`. |

D2, D3, D6, D8, other ACs, and accepted ADR 0001 are unchanged by Part A. Auth-service changes only export the existing email/consent helpers; their implementations are preserved.

### Task traceability

| Task | Evidence and remaining work | Result |
| --- | --- | --- |
| T3.1 | Additive schema/SQL, five constraints present, deletion-path audit, rollback inspection; independent migration apply/upgrade snapshot not repeated. | Met by inspection and compatibility regression evidence; operational limits recorded. |
| T3.2 | Code helper/unit checks, key validation, bounded collision checks, issue/bind service; F1 violates lock-time expiry. | Not met. |
| T3.3 | Implemented binding primitives, provider checks, one-code/two-account race; F2 violates exact legacy/fresh-code requirement. Controller, trusted HTTP extraction, permission gates, and other races remain Part B. | Implemented primitive needs fixes; later portion excluded. |
| T3.4 | Preview/current/cancellation APIs and rate limiters are absent by approved split. | Not reviewed; Part B. |
| T3.5 | Care/ownership/notification snapshot and two existing regression suites passed; full failure/retry/HTTP suite remains Part B. | Partial; AC18 not complete. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | Binding checks expiry before acquiring the target row lock, then reuses that old time in the conditional write and `boundAt`. A code valid at 4:59 can wait for the target lock until 5:01 and still commit/return BOUND. The reviewer reproduced this with actual SQL and a deterministic clock advance at the target-lock seam: `expiresAt <= currentTime()` after locking, yet binding succeeded. Issue also captures its creation/expiry origin before the target lock, contrary to the plan. | `server/src/services/patientAccountPairingService.js:193` (also `:65`, `:215`, `:243`, `:249`) | Compute time-sensitive decisions after all relevant blocking locks. Recheck absolute expiry immediately before the conditional bind using fresh time, use that time for `boundAt`, and return the generic unavailable-code failure after expiry. Establish issuance time after its target lock. Add a regression where lock acquisition crosses the expiry boundary. |
| F2 | major | With omitted `legacyClaimId`, binding reads only currently PENDING rows. If a request was PENDING when staff issued the code and is withdrawn or refused before binding, it disappears from this query; the old code then binds with both legacy fields null. The reviewer reproduced both through the real `dismissRecordClaim` and `rejectRecordClaim` paths. This violates the plan's explicit stale omitted-ID code test and fresh-code boundary; it loses the earlier request/version association. | `server/src/services/patientAccountPairingService.js:224` (also `:85`, `:235`, `:250`) | Ensure an unbound code issued before the relevant request's withdrawal/refusal cannot bind even when staff omitted the hint. Detect the relevant claim/version transition since issuance, or invalidate affected unbound contexts as part of that transition, while preserving submitted evidence and history. Require fresh issuance and add both withdrawal/refusal regressions; retain same-target PENDING auto-attachment and explicit-ID/version checks. |

No minor findings. These are implemented Phase 2 defects; they are not requests to build Part B during this fix round.

### Scope and remaining evidence

- All inspected production changes fall within Part A's planned schema, key, code, transaction, and minimal auth-helper export scope. The pairing service is 265 lines and the code helper 48 lines; neither exceeds the project's file limits.
- Restrictive relations intentionally affect hard-delete fixture cleanup. No conflicting production hard-delete path was found; personnel archive and shell retirement remain soft deletes. Old application code remains compatible with the added table. Future fixture cleanup must remove its own pairing rows first.
- The worktree's earlier UI/documentation changes and patient-question-submission folder were excluded and left untouched.
- No live Clerk session extraction or reverification, HTTP permission denial, status recovery, cancellation/consumption race, final transfer, or UI evidence is approved here. Full acceptance and retirement remain gated by later plans and the existing live-provider limitation.
- `.agents/state/tasks.md` was already modified before this review. To preserve the shared implementer's pending changes, the reviewer wrote only this new review artifact; the coordinating agent must update this feature's row to `changes-requested`, owner `implementer`, for the Part A fix round.

### Next step

Run `/sdd-implement` for F1–F2 in Plan 3 Part A, update the implementation report with actual checks, and request an independent fix review. Continue to Part B only after the Part A verdict passes. No commit, push, deployment, non-local database access, or destructive rollback was performed or authorized by this review.

## Round 2 (2026-10-06)

- Scope reviewed: Part A fix round 1, **F1 and F2 only**, against the current real untracked service/test files, unchanged tracked Part A diff, and implementation report revision 2. Baseline remains `8b947baf2bfd5de597f6b2b20b70a3708cc89780`.
- Reviewer independence: preserved. The implementer made the fixes; this reviewer edited only this review artifact. A separate read-only agent also inspected F2 and found no remaining concrete defect.
- Verdict: **pass for Plan 3 Part A**. F1 and F2 are resolved. No remaining blocker, major, or minor finding in this fix scope. This approves continuation to Part B; it does not approve all Plan 3 or complete AC18.

### Checks run by the reviewer in Round 2

| Command or check | Result |
| --- | --- |
| `npx tsx tests/run-integration-test.js tests/integration/patient-account-pairing-flow.test.js` from `server/` | Exit 0 on approved disposable database `eopd_plan3_1791266593648_43637`, localhost:5433. Printed “Pairing expiry after lock, withdrawn/refused request and fresh-code checks passed.” The new regression asserts expiry refusal leaves `boundAt` null, performs real withdrawal and refusal, preserves both terminal statuses, permits fresh reissue, and confirms Patient ownership remains with the shell. Its `finally` removes only its disposable fixtures. |
| `node tests/unit/patient-account-pairing-code.test.js` from `server/` | Exit 0. |
| `npm run lint` | Exit 0. |
| `git diff --check -- server/.env.example server/prisma/schema.prisma server/src/config/env.js server/src/services/authService.js` | Exit 0; line-ending notices only. New untracked service and regression were read directly. |
| Fix source and scope inspection | Passed. Service is 292 lines. Schema, migration, environment and auth-helper changes remain the same Part A diff reviewed in Round 1. No additional production API or ownership-transfer scope was added. |

Build/schema validation and the existing record-claim/invitation suites passed in this reviewer's Round 1 and were not repeated in this narrowly scoped fix review; the implementer's revision 2 records reruns, which are not claimed as new reviewer checks. No full chain, E2E, migration apply/rollback, or live Clerk check was run in Round 2. The implementation report still records the payment 503/409 full-chain failure; the Round 1 limitations and later live gate remain visible. No real provider request or server startup with Clerk keys occurred.

### Findings resolution and traceability

| Finding or task | Evidence | Round 2 result |
| --- | --- | --- |
| F1 / T3.2, implemented T3.3 expiry primitive | Issuance obtains the target lock before `currentTime()` at `patientAccountPairingService.js:74`, `:78`. Binding obtains target and pairing locks at `:207`, `:211`, then checks expiry at `:215`. After a possible legacy-claim lock at `:257`, it refreshes time again at `:265`; the final expiry check, conditional query and `boundAt` all use that fresh time at `:266`, `:270`, `:276`. Durable regression `patient-account-pairing-flow.test.js:90`–`:109` crosses expiry at target-lock completion and observes rejection with no binding. | Resolved. |
| F2 / implemented T3.3 legacy primitive | The terminal-transition guard at `patientAccountPairingService.js:229`–`:240` rejects a DISMISSED/REJECTED request updated since issuance for either the selected target or receiving claimant, including an omitted legacy hint. PENDING discovery, different-target denial, explicit ID/version checks, and exact attachment remain at `:242`, `:250`, `:253`, `:277`. Regression `patient-account-pairing-flow.test.js:111`–`:135` exercises actual withdrawal/refusal and successful fresh issuance while preserving terminal evidence and shell ownership. | Resolved. |
| T3.1 | Schema/migration unchanged by this fix; Round 1 result and operational limits retained. | No new migration needed for F1/F2. The additive Plan 3 migration remains part of the feature. |
| T3.4/T3.5 and AC18 | Status/cancellation APIs, permission/reverification boundaries, broader races, preservation/recovery tests and full AC18 proof remain Part B or later accepted gates. | Excluded from this Part A fix verdict; incomplete feature acceptance. |

The target-or-claimant guard deliberately requires a fresh code after a relevant terminal transition; older terminal history does not permanently prevent connection because the comparison is bounded by issuance time. Final mutation checks, bound-context cancellation and atomic ownership transfer remain Plan 4 responsibilities. No spec decision or permission/MFA policy changed.

### Next step after Round 2

Continue `/sdd-implement` with Plan 3 Part B, then obtain its independent review. The coordinating implementer should update only this feature's already-dirty `tasks.md` row to record **Part A approved; Part B in progress**, rather than treating the entire plan as ready to ship. This reviewer again changed only the review artifact. No commit or release approval is implied by this partial pass.

## Part B review (2026-10-06)

- Scope: Plan 3 Phase 3, implementation report revision 3, against spec revision 4 and approved plan revision 1. Part A remains approved by Round 2 above.
- Reviewer: independent agent `/root/plan3_part_b_review`; did not implement Part B or edit application, tests, spec, plan, implementation report, or `tasks.md`.
- Baseline: commit `8b947baf2bfd5de597f6b2b20b70a3708cc89780`. Reviewed the tracked router/package/script diff and the complete untracked controller, validator, service additions, and API test. The unrelated UI, documentation, payment, admin, and patient-question changes in this shared checkout are outside this verdict.
- Expert skills: `sdd-review`. The skill index and folder scan found `document-module`, whose documentation trigger does not apply. The plan's `migration` review was completed in Part A; Part B makes no schema or migration change.
- Verdict: **changes-requested, verification gate only**. I found no confirmed Part B product-code defect. The required full test chain fails in an unchanged appointment flow, and one clean-HEAD run passed, so this review cannot establish a passing or proven-pre-existing full-suite result. Do not infer that Part B caused the failure; attribution is unresolved.

### Independent checks

| Check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate`; `npm run db:generate` | Exit 0 using the approved disposable localhost:5433 database URL, derived from the primary checkout without printing credentials. |
| `git diff --check` | Exit 0; line-ending notices only. New untracked files were read directly. |
| `npm run test` | First attempt stopped at `test:sms-unit` because this worktree lacks `JWT_SECRET`; no app assertion ran. Rerun with a disposable local JWT secret, `NODE_ENV=test`, no Clerk/PayMongo keys, and the approved database passed the three pairing suites and earlier suites, then failed at `test:appointment-slots`: concurrent booking returned HTTP 500 instead of expected 409 at `appointment-slot-integrity-flow.test.js:195`, with PostgreSQL `TransactionWriteConflict` / SQLSTATE `40001`. Later suites did not run. |
| `npm --prefix server run test:appointment-slots` | Same 500/409 failure in isolation on the current checkout. Appointment service, slot test, and transaction helper have no tracked diff; the new pairing routes were not called in this test. This makes a direct Part B cause unlikely but does not prove a pre-existing failure. |
| Clean-HEAD appointment-slot run | One run passed on the same disposable database using a temporary detached worktree at the baseline commit. The test is concurrency-sensitive; a single pass does not establish causality either way. The temporary checkout was removed. |
| Focused pairing API suite after local dependency restoration | `npm --prefix server run test:account-pairing-api` exit 0. The earlier full chain also passed `test:account-pairing-code` and `test:account-pairing`. |
| `npm run test:e2e`; `npm run check`; live Clerk | Not run. E2E would start a server with development Clerk keys; an earlier automatic approval review blocked that action. `check` includes E2E. Test-token HTTP 401 does not prove real Clerk session extraction or recent reverification. |

The temporary clean-HEAD test required local dependency junctions. Removing that temporary worktree followed the junctions and emptied this checkout's ignored `server/node_modules` and generated Prisma client. I restored dependencies from the primary checkout, regenerated Prisma, reran the focused API suite successfully, and verified `git status` showed no new tracked-file changes. This cleanup error did not alter application source or the disposable database fixtures. No further recursive cleanup was attempted.

### Spec, task, and safety review

| Item | Part B evidence and result |
| --- | --- |
| D4/D5/D7, T3.3: exact account/session and authority | `patientAccountPairingController.js:53-68` accepts only Clerk `session_token` auth matching the middleware's Clerk user ID and requiring a session ID; body schema permits only `code`. Patient bind route carries patient role/permission and `requireReverification` before the complete-profile gate (`patientRoutes.js:55-91`). Staff issue/preview/cancel carry OPD staff operations plus separate record-claim permission (`staffRoutes.js:39-78`). Production service rechecks provider identity, verified primary email, consent, local account and target (`patientAccountPairingService.js:179-228`). No body/header identity override was added. Local tests cover role/permission negatives; live Clerk remains unverified. |
| D9, T3.4: privacy, preview and recovery | Staff preview is scoped by `initiatedByUserId` and returns target, receiving account/email and permitted legacy evidence without code/hash/session (`patientAccountPairingService.js:340-374`). Patient `current` is keyed only to authenticated local User and returns id/status/expiry (`:376-390`). Stale target/legacy state is downgraded for staff preview (`:303-338`, `:357-358`); terminal status derives from consumed/cancelled/expiry precedence. API test asserts staff isolation, reload recovery, safe payload, and no code/session in audit (`patient-account-pairing-api-flow.test.js:170-186`, `:243-256`, `:439-444`). |
| T3.4: cancellation, race and limits | Staff cancellation locks its own context; patient cancellation locks the claimant before selecting the sole active bound context; both use conditional unconsumed/unexpired update and transactional audit (`patientAccountPairingService.js:393-464`). Reissue cancellation remains in the same serializable issue transaction (`:106-152`). Controller limiters are 10 per actor for staff issue, 10 per account for patient bind, and a shared 60 per IP for mutations with `ipKeyGenerator` (`patientAccountPairingController.js:20-42`). API test exercises repeat cancellation, account/IP limits and staff-cancel-versus-consume race (`patient-account-pairing-api-flow.test.js:259-329`, `:422-438`). Limiter storage is process-local and resets on restart. |
| AC18, T3.5: care and access preservation | New service issue/bind/status/cancel code does not write Patient ownership, appointment, queue, claim status/evidence, or notifications. API fixture snapshots Patient owner, appointment/queue IDs and notification owner across failures/reissue/races and confirms pretransfer appointment access remains 403 (`patient-account-pairing-api-flow.test.js:91-102`, `:246-257`, `:407-407`, `:438-444`). Part A regression covers expiry after lock and withdrawn/refused legacy request with fresh reissue. Local AC18 paths are supported; actual Clerk activation/proof and the eventual transfer remain outside this review. |
| T3.1/T3.2 | Part A passed independently above. No Part B schema, migration, key, role, permission or dependency change. The additive migration still belongs to Plan 3. |

No blocker or major Part B code finding was confirmed. One test-coverage limit remains: the API race exercises staff cancellation against a direct consumption update, not patient cancellation against consumption; both call the shared conditional cancellation helper, but the patient-specific lock path is not independently raced. Final Plan 4 transfer must recheck this boundary. The service is 465 lines: below the project's hard 500-line limit, above its 300-line aim. No scope expansion is requested for either observation.

### Gate finding and next step

| # | Severity | Finding | Required fix |
| --- | --- | --- | --- |
| G1 | major verification gate | `npm run test` and isolated `test:appointment-slots` failed at `server/tests/integration/appointment-slot-integrity-flow.test.js:195` with 500 versus 409 after SQLSTATE `40001`; a clean-HEAD run passed once. The appointment path has no Part B diff, so causal attribution is open. | Investigate the concurrency-dependent 500/409 in the appointment-slot gate without changing pairing behavior speculatively. Produce a clean passing full test run or reproducible clean-baseline evidence that establishes the failure as pre-existing, then request a narrow review of this gate. Keep unrelated appointment fixes in their own scope. |

No `tasks.md` edit was made because the coordinator explicitly reserved that shared, already-dirty file. The coordinating agent should record `changes-requested` for the unresolved gate; Part B is not approved to ship. No commit, push, deployment, non-local DB access, or live Clerk server start occurred.

## Part B fix-round review (2026-10-06)

- Scope: G1 only, against implementation report revision 4 and the current one-line diff in `server/src/common/utils/transaction.js`. The Part B source review and limitations above remain in force.
- Reviewer independence: preserved. The coordinating implementer made the gate repair; this reviewer changed only this review artifact. No application, test, spec, plan, implementation-report or `tasks.md` edit was made.
- Verdict: **pass for Plan 3 Part B**. G1 is resolved by a narrow shared transaction-helper correction. No blocker, major or minor finding remains in this fix scope. This does not approve ownership transfer, UI retirement or live Clerk behavior, which belong to later plans and operational checks.

### G1 resolution and checks

The observed PostgreSQL adapter error was a direct `DriverAdapterError` with `cause.originalCode: "40001"`. Before the fix, `isSerializationConflict` recognized `P2034` and the wrapped `P2010` shape but missed this direct shape, so the appointment booking conflict escaped as HTTP 500. The added check at `transaction.js:6` recognizes direct `40001` and `40P01`; unrelated `23505` remains false. The existing appointment service uses this predicate to retry and then map exhausted serialization conflicts to HTTP 409 (`appointmentService.js:401-427`). The same shared helper already controls serializable retries for pairing, so the correction also preserves that retry boundary. No endpoint, permission, session, pairing status or database schema changed in this fix.

| Independent check | Result |
| --- | --- |
| Source and diff inspection | One added condition in `isSerializationConflict`; no appointment, pairing, router, validator, test or schema edit in the G1 fix. |
| Direct predicate probe | Exit 0: direct `40001` and `40P01` recognized; unrelated `23505` rejected; existing `P2034` recognized. |
| `npm --prefix server run test:appointment-slots` | Exit 0 on the approved disposable localhost:5433 database. Concurrent booking produced 201 and 409; the suite printed “Appointment slot integrity flow passed.” |
| `npm run test` | Exit 0 across the complete server chain on the same disposable database, with a disposable JWT secret and no Clerk or PayMongo keys. This reviewer ran the full chain independently; its final admin suite printed “Administrator privileges, price rules, audit trail, backups, and archive restoration are correct.” |
| `npm run lint` | Exit 0. |
| `git diff --check -- server/src/common/utils/transaction.js` | Exit 0; line-ending notice only. |
| Build, schema validation, E2E and live Clerk | Build and schema validation passed in the earlier Part B review and were not repeated for this one-line helper fix. E2E/live Clerk remain unverified because the earlier automatic approval review blocked server startup with development Clerk keys. |

G1 is closed. AC18's local care-preservation and pretransfer access-denial evidence from the Part B review remains valid; the transaction helper fix adds no migration. The coordinator owns the already-dirty `tasks.md` row and should mark Plan 3 approved for the next authorized step. No commit, push, deployment, non-local DB access or live Clerk server start occurred in this fix review.

## Revision 5 review (2026-10-08)

- Scope: Plan 3 revision 2, spec revision 5, design revision 5 and implementation report revision 5. Historical revision-4 rounds above remain context, not this verdict.
- Reviewer: independent agent `/root/plan3_r5_independent_review`; no implementation, test, schema, plan, spec or implementation-report edits. Baseline is `8b947baf2bfd5de597f6b2b20b70a3708cc89780`; reviewed the actual tracked diff and untracked pairing service, proof/scope helpers, validator, migration and tests. Other assisted-feature parts and patient-question-submission changes are excluded.
- Verdict: **pass for the Plan 3 revision-5 server slice**. No blocker or major finding. One minor expiry-presentation race is below. This does not approve release of the partial flow, automatic ownership transfer, client success-state behavior or live Clerk MFA.
- Expert skills: `sdd-review` and `migration` (additive old/new reader compatibility, rollback and preservation boundary). The repository's `document-module` skill does not apply to this server review.

### Checks run independently

| Check | Actual result |
| --- | --- |
| Database target | Parsed `server/.env` without printing credentials; source host was `localhost:5433`. All database commands then used only `eopd_plan3_r5_20261008` on that host, with a disposable JWT and pairing secret and disabled Clerk, PayMongo and PhilSMS credentials. |
| `npx prisma migrate status` | Exit 0: 42 migrations found; schema up to date on the named disposable database. No migration was applied by this reviewer. |
| `npm run db:validate`; `npm run db:generate` | Exit 0. Generated Prisma output is ignored. |
| `npm run lint`; `npm run build` | Exit 0. Build emitted the existing >500 kB chunk warning. |
| `npm --prefix server run test:account-pairing-code`; `test:account-pairing`; `test:account-pairing-api`; `test:walk-in-invitation` | All exit 0 on the disposable database. The first integration attempt failed before assertions because empty Clerk/PayMongo environment strings violate schema validation; rerunning with non-real disabled placeholders passed. |
| `git diff --check` on relevant tracked schema, route, service and test files | Exit 0; line-ending notices only. Untracked files were read directly. |
| Full server chain, E2E, live Clerk | The implementer's report records a full-chain pass before its final two focused assertions, and those affected focused suites passed again here. Per the coordinating agent's focused-check instruction, this reviewer did not rerun `npm run test`. Browser E2E was not run against occupied ports 4000/5173. Real Clerk strict MFA remains unverified. |

### Acceptance and task traceability

| Criterion / task | Evidence | Result |
| --- | --- | --- |
| AC7, AC14 / T3.2 | OPD route applies authentication, OPD role and operations permission globally, then review permission and `requireReverification` before issue (`staffRoutes.js:42-70`). Personnel reverification selects `strict_mfa` (`auth.js:134-163`). The service rechecks active OPD staff (`patientAccountPairingService.js:70-78`). Old mode requires the physical-ID attestation; new proof mode excludes it (`patientAccountPairingSchemas.js:6-14`). API suite covers missing role/review permission; live Clerk MFA is an operational gate. | Met locally; live MFA pending. |
| AC25 / T3.1 | The OPD NEW registration response signs committed appointment/patient/staff/time; secretary and selected-record responses receive no proof (`walkInService.js:288-297,322-350`). Signature has a separate purpose and strict payload checks (`patientRegistrationHandoff.js:5-64`). Issue re-reads the exact appointment, actor, source, timestamp and one-visit count (`patientRegistrationScope.js:11-40`), then requires active unlinked shell and no active archive (`patientAccountPairingService.js:80-97`). Invitation integration rejects tampering, wrong target, selected/later visits and the deadline. | Met for issuance. Success-view memory lifetime belongs to Plan 6. |
| AC22 / T3.3 | The code is clipped to the earlier of five minutes and `automaticUntil`, while reissue cancels earlier contexts transactionally (`patientAccountPairingService.js:119-159`). Binding rejects unavailable, cancelled, expired or bound codes (`:228-240,288-304`); tests exercise cancellation, replay, expiry after lock, conflicts and care preservation. | Met for Plan 3's presentation step; transfer belongs to Plan 4. |
| AC23 / T3.3 | Only keyed `codeHash` is persisted; the raw code is returned once (`patientAccountPairingService.js:145-178`). Safe audit values contain IDs and attestation mode, not code/proof (`:160-172`). Integration tests inspect stored rows and audit; route shape puts proof in request body, not URL. | Met on inspected server paths. Plan 6 must keep the proof/code out of browser persistence. |
| Additive migration / T3.1 | The new migration adds nullable `registrationAppointmentId` and `automaticUntil`, matching-null constraint, FK and index; it does not update old rows. Old application inserts that omit both remain valid, and the old-mode API test asserts null/null (`patient-account-pairing-api-flow.test.js:173-182`). Rollback instructions retain columns during application rollback and mark destructive dropping as separately authorized. | Met for reviewed compatibility. Populated pre-migration upgrade and destructive rollback were not rerun. |

No Patient owner, appointment, queue or claim row is rewritten by the new migration or Plan 3 issue/bind path. The focused API suite confirms care and pretransfer access remain unchanged after failures and races. The prior pairing migration is unchanged. `patientAccountPairingService.js` is 487 lines, below the 500-line limit.

### Finding

| # | Severity | Finding and required fix | Where |
| --- | --- | --- | --- |
| R5-1 | minor | Issuance captures `now` immediately after the target lock, then performs scope checks, cleanup, cancellation and audit before insertion. If that work crosses the 15-minute deadline (or five-minute issue duration), the endpoint can return an already-expired raw code with a success response. The stored expiry still prevents redemption, so the hard access boundary holds. Refresh the clock and reject after the deadline immediately before insertion; add a lock/delay boundary regression when this slice is next edited. | `server/src/services/patientAccountPairingService.js:84,95-97,119-159` |

The already-dirty shared `tasks.md` was not edited by this reviewer. The coordinator should set this feature's Plan 3 row to `approved` for the next authorized step while retaining the live MFA and UI release gates. No commit, push, deployment, non-local database access or external message occurred.

## Revision 5 fix-round review 1 (2026-10-08)

- Scope: R5-1 only, against the implementation report's “Revision 5 fix round 1” section and the current pairing service and walk-in invitation regression. Reviewer independence is preserved; this reviewer did not edit implementation or tests.
- Verdict: **pass; R5-1 closed**. The Plan 3 revision-5 server-slice pass above remains in force. No new blocker, major or minor finding was identified in this narrow fix.

`issueAccountPairing` now reads `issuedAt` immediately before insertion and rejects a registration-scoped issue at or after `automaticUntil` (`patientAccountPairingService.js:145-162`). That same fresh time starts the five-minute code lifetime. The rejection occurs inside the serializable transaction after earlier-code cancellation, so the cancellation and its audit roll back together. The regression advances the clock between the first and second reads, expects 409, and verifies the prior code's `cancelledAt` remains null (`walk-in-invitation-flow.test.js:244-254`).

| Independent check | Result |
| --- | --- |
| Disposable database boundary | Parsed `server/.env` without exposing credentials and required `localhost:5433`; the focused suite used only `eopd_plan3_r5_20261008`, a disposable pairing/JWT secret, and non-real disabled Clerk/PayMongo/PhilSMS settings. |
| `npm --prefix server run test:walk-in-invitation` | Exit 0, including the new deadline-crossing and rollback assertions. |
| Source/test inspection | The clock refresh and test are limited to R5-1. The service is 491 lines, below the 500-line limit. No schema, migration, permission or external-provider behavior changed in this fix. |

The implementer reports passing lint, build, schema validation and a full server chain after this fix; this reviewer did not rerun those broad checks for a one-boundary repair. Browser E2E and live Clerk MFA remain unverified release gates. `tasks.md` remains owned by the coordinator. No commit, push, deployment or non-local database access occurred.
