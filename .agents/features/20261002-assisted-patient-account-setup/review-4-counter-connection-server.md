---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: pass
risk: high-risk
---

# Review 4: Counter account connection server

- Plan: `plan-4-counter-connection-server.md`, revision 1, approved
- Spec: `spec.md`, revision 4; design: `design.md`, revision 4
- Reviewer: independent agent `/root/plan4_independent_review`; I did not implement this work
- Baseline: `8b947baf2bfd5de597f6b2b20b70a3708cc89780`
- Diff scope: Plan 4 portions of the unstaged changes to `server/src/services/patientRecordClaimService.js`, `server/src/controllers/staffController.js`, `server/src/common/validators/staffSchemas.js`, `server/src/routes/staffRoutes.js`, `server/tests/integration/patient-record-claim-flow.test.js`, and both package scripts; complete untracked `server/src/services/patientAccountConnectionService.js` and `server/tests/integration/patient-account-connection-flow.test.js`. The shared worktree also contains earlier Plan 2/3 and unrelated work, so there is no clean intermediate Plan 4 commit. I read the actual source and test files as well as the tracked diff.
- Expert skills: `sdd-review`. The index/folder scan found `document-module`, whose module-documentation trigger does not apply. No additional expert skill was applicable.

## Round 1 (2026-10-06)

- Scope reviewed: all three implemented Plan 4 phases. The plan anticipated a split near the legacy-pending test phase, but the implementation arrived together. I reviewed the completion service, both ownership routes, pending retrieval/refusal/withdrawal, the modified record-claim regression, and the new connection suite by phase. This is enough for a complete **local source review**; it does not supply the missing tests or the blocked live-provider check.
- Verdict: **changes-requested**. One major audit defect and one major required-evidence gap remain. No confirmed ownership bypass or partial-transfer defect was found in the inspected local paths.

### Checks run by this reviewer

| Check | Actual result |
| --- | --- |
| `npm --prefix server run test:record-claim` | Exit 0 on the approved disposable `localhost:5433/eopd_plan3_1791266593648_43637` database. |
| `npm --prefix server run test:account-connection` | Exit 0 on the same database. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing large-chunk warning. |
| `npm run db:validate` | Exit 0. |
| `npm run test` | First run reached `test:payment-qr` and failed on concurrent checkout with PostgreSQL `P2034` / SQLSTATE `40001`, returning HTTP 500 in `secretary-payment-qr-flow.test.js:1169`. Isolated `test:payment-qr` then exited 0. An independent full rerun exited 0 through `test:admin-utils`. The payment path is outside Plan 4; this intermittent first failure was not assigned to Plan 4 or edited. |
| `git diff --check` | Exit 0; Windows line-ending notices only. Untracked source/tests were read directly. |
| `npm run test:e2e`, `npm run check`, live Clerk session/MFA | Not run. E2E/check start the development Clerk-backed server. A prior automatic approval review blocked that action, and I did not retry or bypass it. Local test-token requests and the installed Clerk type declarations do not prove actual `sessions.getSession` behavior or strict MFA. |

The database URL was derived from the primary checkout's `server/.env`, changed only to the approved disposable database name, checked for `localhost:5433`, and never printed. Tests used a disposable JWT secret with Clerk and PayMongo environment keys removed. No non-local database, live Clerk server, commit, push, deployment, worktree cleanup, or junction operation was used.

### Acceptance and task traceability

| Criterion / task | Local evidence | Result |
| --- | --- | --- |
| AC7 / T4.1: physical ID, exact bound account/session, staff authority, strict MFA | `patientAccountConnectionService.js:27-42`, `:55-101`; `staffRoutes.js:82-86`, `:115-120`; `patient-account-connection-flow.test.js:128-164`. Active/revoked/wrong/unavailable synthetic sessions and missing attestation are exercised. Both routes require the separate permission and `requireReverification`; `auth-flow.test.js` checks the `strict_mfa` helper. Actual Clerk session fetch and live strict MFA remain unverified. | Locally supported; operational gate open. |
| AC8 / T4.2: no matching-data transfer | The only transfer call is inside `completeAccountPairing` after bound pairing/session checks (`patientAccountConnectionService.js:31-75`, `:135-150`). `patient-record-claim-flow.test.js:246-325` denies counter data before connection despite demographic match; `:353-390` proves note-only old approval cannot transfer. No email, phone or invitation is accepted by the completion schema. | Met locally. |
| AC11 / T4.3: old PENDING request and withdrawal | Exact ID/target/`updatedAt` is checked at `patientAccountConnectionService.js:103-124`; original row is approved at `:154-163`. Target withdrawal cancels unconsumed pairings in `patientRecordClaimService.js:253-342`; local suite covers sequential withdrawal and no new visit through the record-claim regression. The required withdrawal-versus-finalization race test is absent (F2). | Partial evidence. |
| AC12 / T4.4: refusal reason, notification, audit and patient visibility | `patientRecordClaimService.js:383-447` requires a PENDING row, stores the reason and notification in one transaction; `:26-37`, `:121-127` expose `reviewNote` on the patient’s own claim. HTTP test checks blank reason and stored note (`patient-account-connection-flow.test.js:209-220`). The refusal audit omits the former shell account required by the project scope (F1); patient GET, notification, audit fields and rollback are not asserted (F2). | Not met in full. |
| AC13 / T4.5: single-owner transfer, provenance and recovery | Serializable transaction locks claimant, target and pairing (`patientAccountConnectionService.js:44-75`), consumes once, moves `Patient.userId` and notifications, retires shell/session, resolves competing PENDING rows and persists winner notification/audit (`:135-209`). Tests cover already-owned, stale, parallel, competing, refused and audit-failure paths (`patient-account-connection-flow.test.js:164-310`). The saved walk-in test proves same Patient ID, moved notification and appointment access (`patient-record-claim-flow.test.js:390-450`). Required post-transfer queue/payment/document access and withdrawal race assertions are absent (F2). | Partial evidence. |
| AC14 / T4.6: separate permission without losing ordinary care operations | `staffRoutes.js:42-50`, `:63-98`, `:110-125` keep ordinary walk-in/directory outside `PATIENT_RECORD_CLAIM_REVIEW`; `patientAccountConnectionService.js:80-86` rechecks the permission inside the decision transaction. Completion HTTP and service permission denials are asserted (`patient-account-connection-flow.test.js:152-163`). Preview/refusal permission denial and ordinary walk-in/directory after revocation are not directly asserted (F2). | Source-supported; test gap. |

The old `POST /staff/record-claims/:id/approve` now parses a strict body requiring `pairingId` and `physicalIdChecked: true`, then delegates to the same service with `expectedLegacyClaimId` (`staffSchemas.js:133-137`, `staffController.js:180-191`). A note alone returns 400, and an unrelated claim ID cannot satisfy `patientAccountConnectionService.js:77-79`. There is no remaining direct approval function in the claim service.

### Findings

| # | Severity | Finding and effect | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | A refusal audit records actor, IP/user agent, claim ID, target ID and reason, but not the former counter-shell User ID. The project scope explicitly requires the former shell and receiving online account on **every connection or refusal decision** (`docs/proposed-project.md:308`). The claim row identifies the online account, but a refused row has no `previousPatientUserId`; once the Patient is connected later, its current `userId` no longer identifies the shell that was present at refusal. The audit therefore cannot reconstruct that required identity from its durable decision record. | `server/src/services/patientRecordClaimService.js:435-442` | Under the same locked refusal transaction, read the target owner and persist safe `claimantUserId` and former shell `userId` alongside `targetPatientId` in the refusal audit. Add a regression asserting the exact stored audit IDs and actor/IP/user agent without storing contact details or an ID image/number. |
| F2 | major verification gap | The approved plan explicitly requires post-commit queue, payment and document access, refusal reason/notification/audit visibility, withdrawal racing finalization, and revoked-permission coverage across preview/decision while ordinary walk-in/directory still work. Current transfer regression asserts only appointments after commit, and the connection suite races refusal but performs withdrawal sequentially. These checks are important because they protect the pending-request and health-data boundaries, even though code inspection suggests the common `Patient.id` is preserved. | `server/tests/integration/patient-record-claim-flow.test.js:420-450`; `server/tests/integration/patient-account-connection-flow.test.js:205-232`, `:263-279`, `:152-163` | Add focused assertions using the existing disposable fixtures: queue/payment/request-document access before and after the same transfer; patient GET of refusal note plus notification/audit; a withdrawal-versus-completion race with exactly one terminal result; permission denial for pending preview/refusal and ordinary walk-in/directory success after review permission removal. Keep tests local and avoid live Clerk keys. |

No minor findings are required for this round. `patientAccountConnectionService.js` is 211 lines and the claim service is 450 lines, below the project’s 500-line hard limit. The expected Plan 6 UI remains temporarily unable to approve via the old worklist after backend hardening; the approved plan explicitly allows this integration-only state and forbids releasing Plans 4-5 separately.

### Scope, migration and remaining gates

- Plan 4 changed no Prisma model, enum, role, permission definition, relationship or persisted field. It uses the Plan 3 additive pairing table and existing claim/audit/notification fields. **No new Plan 4 migration is needed.** The Plan 3 migration remains a separate, previously reviewed dependency.
- No source change outside the approved Plan 4 server ownership, routes, validators and tests was attributed to this implementation. The shared worktree’s unrelated UI, documentation, payment, admin and patient-question edits are outside this verdict and were not edited.
- The installed Clerk declaration exposes `sessions.getSession(sessionId)` and a numeric Unix-second `expireAt`; this is type-level evidence only. The plan requires a configured development call before final acceptance. Automatic approval review blocked starting the Clerk-backed development server, so actual session response shape, revocation timing and strict staff MFA remain unverified. This review cannot certify release behavior on that boundary.
- Next step: `/sdd-implement` for F1 and F2, followed by an independent fix-round review. The coordinator owns the already-dirty `tasks.md` row and should record `changes-requested`; I changed only this review artifact. No release or ship approval is implied.

## Round 2 (2026-10-06): F1/F2 fix review

- Scope: F1 and F2 only. The coordinator implemented the fixes; this reviewer did not edit source, tests, plan, spec, implementation report, or `tasks.md`.
- Verdict: **pass for the Plan 4 local server implementation**. The two Round 1 major findings are closed by source inspection and independent focused checks. Live Clerk session and strict MFA behavior remain an unverified operational gate before release, because the prior automatic approval review blocked starting the development Clerk-backed server. This pass does not approve a deployment or the unfinished Plans 5-7 UI/retirement work.
- Diff boundary: the refusal-audit hunk in `patientRecordClaimService.js` and added assertions/fixtures in the two Plan 4 integration suites. The checkout still has the same shared Plan 2/3 and unrelated changes; there is no separate fix commit. I compared the current files with the Round 1 evidence and read the relevant tracked diff plus the full untracked connection test.

### Fix verification

| Finding | Independent evidence | Result |
| --- | --- | --- |
| F1: refusal audit missing the former shell | `patientRecordClaimService.js:392-400` locks the target and rechecks the active claimable shell before refusal; `:440-452` writes claimant, target and former shell IDs with actor/IP/user agent through `writeAuditTrail`. `patient-account-connection-flow.test.js:230-240` asserts those exact IDs, reason and safe fields. The shell ID is captured before any later ownership transfer. | Closed. |
| F2: transfer, refusal, race and permission evidence | `patient-record-claim-flow.test.js:190-231` revokes review permission, observes 403 for pairing preview and pending preview/refusal, then observes ordinary Patients retrieval and walk-in registration working. `:479-501` verifies the same counter appointment, queue, posted payment, released medical request, document bytes and notification through the claimant's account after transfer; the existing `assertCounterDataHidden` still proves denial before it. `patient-account-connection-flow.test.js:220-240` checks patient-visible refusal reason, inbox notification, attributable audit and no contact number in audit values. `:255-283` races withdrawal against completion and requires exactly one terminal outcome with matching Patient owner and consumed/cancelled pairing. | Closed. |

### Checks run in this fix round

| Check | Actual result |
| --- | --- |
| `npm --prefix server run test:record-claim` | Exit 0 on the approved disposable `localhost:5433/eopd_plan3_1791266593648_43637` database. The new pre/post-transfer API checks and permission revocation assertions ran. |
| `npm --prefix server run test:account-connection` | Exit 0 on the same database. The new refusal audit and withdrawal race assertions ran. |
| `npm run lint` | Exit 0. |
| `git diff --check` for the three fix files | Exit 0; Windows line-ending notices only. |
| Build/schema validation | Not rerun independently for this narrow fix. They passed in Round 1; the coordinator reports exit 0 after the fix. No schema or client source changed in the fix. |
| Full `npm run test` | Not rerun independently in Round 2. The coordinator reports two post-fix runs stopped at the unrelated payment-QR concurrent checkout `P2034`/HTTP 500, while isolated `test:payment-qr` passed. My Round 1 run had the same intermittent payment-QR failure before these fixes, then an isolated pass and an independent complete chain pass. This establishes the payment failure as pre-existing to F1/F2, not a Plan 4 fix regression; no payment code was changed in this round. |
| Live Clerk/MFA, E2E, `npm run check` | Not run. The prior automatic approval review rejected starting the development Clerk-backed server; no retry or workaround was attempted. Synthetic local sessions do not prove live provider behavior. |

The database URL was again derived from the primary checkout's `server/.env`, restricted to localhost:5433, and changed only to the approved disposable database name without printing credentials. A disposable JWT secret was used; Clerk and PayMongo environment keys were removed. No non-local database, commit, push, deployment, worktree cleanup or junction operation occurred. F1/F2 add no model, enum, relationship, role, permission or persisted field; **no Plan 4 migration is needed**. The coordinator owns the already-dirty `tasks.md` row and should record the Plan 4 local review pass while retaining the live Clerk/MFA and later UI release gates.

## Round 3 (2026-10-08): spec revision 5 / Plan 4 revision 2

- **Verdict: pass for the local Plan 4 server slice.** This is a fresh review of the automatic same-registration transfer; the revision-4 Round 2 pass above was not used as approval of that new behavior. I did not implement this revision or edit source, tests, spec, plan or implementation report.
- Baseline: `bc3456be441cc511d60070bcd91fbfe75de78639`. The shared uncommitted diff has no isolated Plan 4 commit. I inspected the tracked server/routes/controller/package/test changes and the complete untracked `patientAccountRedemptionService.js`, `patientAccountTransferService.js` and `patient-account-automatic-flow.test.js`, then compared the current source with Plan 4 revision 2, spec revision 5, Plan 3 provenance and the historical review. Other dirty UI, invitation, payment and patient-question paths are outside this verdict.
- Expert skills: `sdd-review` and `migration` (older null-provenance pairings and pending claims retain their path). The repository index and folder scan found no other matching expert skill; `document-module` does not apply to this server review.

### Checks run independently

| Command | Actual result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; the existing >500 kB chunk warning remained. |
| `npm run db:validate` | Exit 0. |
| `npm --prefix server run test:account-automatic` | Exit 0 against the existing disposable `localhost:5433/eopd_plan4_r5_20261008` database. No live provider key was used. |
| `npm run test` | First run stopped in `test:patient` because my temporary, invalid PayMongo placeholder was truthy to that test yet rejected by the service (503). I removed it and reran. The second run passed the Plan 4 pairing, API, connection and automatic suites, then failed in the unrelated `test:payment-qr` concurrent checkout with HTTP 500 at `secretary-payment-qr-flow.test.js:1169`. Earlier rounds recorded the same intermittent checkout failure with Prisma `P2034`; the console excerpt retained here did not expose the code on this run. The implementer reports a complete post-implementation chain pass; that is separate evidence, not my independent result. |
| `npm --prefix server run test:payment-qr` | Exit 0 in isolation after the full-chain failure. |
| `git diff --check` | Exit 0; Windows line-ending notices only. New untracked source/tests were inspected directly. |
| `npm run test:e2e`, `npm run check`, live Clerk session/strict MFA | Not run under this review assignment's no-live-Clerk/E2E limit. `check` includes E2E. Synthetic provider replies do not verify actual Clerk response shape or strict MFA. |

### Acceptance and task traceability

| Criterion / task | Evidence in current source and tests | Result |
| --- | --- | --- |
| AC6 / T4.1 | `patientAccountRedemptionService.js:123-145,172-215` checks an unowned shell and commits ownership only after scope checks; `patient-account-automatic-flow.test.js:123-155` observes denied appointment access before redemption and access to the same visit after commit. | Met locally. |
| AC8 / T4.1 | `patientRegistrationScope.js:11-36` verifies signed registration proof, exact appointment and one visit; `patientAccountRedemptionService.js:18-49,172-217` transfers only a provenance-bearing code. Null-provenance codes return `BOUND`; `patientAccountConnectionService.js:30-53,79-113` requires physical ID, exact bound session and staff authority for those codes. | Met locally. |
| AC11–AC12 / T4.2 | `patientAccountConnectionService.js:116-149` rechecks the existing claim version; `patientAccountTransferService.js:40-67` preserves and approves the same pending row. `patientRecordClaimService.js:383-457` requires a refusal reason, stores the decision, audits it and notifies the claimant; `patient-account-connection-flow.test.js` covers refusal and withdrawal. | Met locally. |
| AC13 / T4.3 | `patientAccountTransferService.js:8-95` consumes the code, moves the same Patient ID and notifications, retires the shell and writes the connection audit inside one serializable transaction. `patient-account-automatic-flow.test.js:135-155,184-195,221-234` checks ownership, replay/race and audit rollback; `patient-record-claim-flow.test.js` checks the prior queue, payment, document and notification through the new owner. | Met locally. |
| AC21 / T4.4 | `patientAccountRedemptionService.js:44-48,154-164` and `patientAccountTransferService.js:8-17` stop competing pending claims; `patientAccountConnectionService.js:116-146` stops stale or different-target claims. `staffRoutes.js:89-99` limits target claim detail and refusal to the separate permission. The automatic suite preserves a competing PENDING row. | Met locally; see minor F3. |
| AC24 / T4.3 | `patientAccountRedemptionService.js:80-94,111-128,178-215` checks the live Clerk session and consumes the same code in the ownership transaction; `patient-account-automatic-flow.test.js:146-156,169-195` checks status refresh, changed session, deadline, replay and two-account race. | Met locally; live Clerk behavior unverified. |

### Finding

| # | Severity | Finding and effect | Where | Required fix |
| --- | --- | --- | --- | --- |
| F3 | minor | Target-specific pending-claim retrieval has no page or result cap. A large number of competing requests for one record could make the authorized staff response and Patients view unbounded. This does not create a cross-record disclosure or defeat the connection guard. | `server/src/services/patientRecordClaimService.js:363-373` | Before substantial use, add a bounded cursor/page plus total or continuation signal so staff can still resolve every request, and cover a result set beyond one page. |

No blocker or major defect was found in the reviewed local paths. Plan 4 adds no new model, enum, role, permission or persisted field; it uses the separately reviewed Plan 3 additive provenance migration, so **no Plan 4 migration is needed**. The old note-only approval remains proof-gated at `staffController.js:180-192`. Plans 5–7, actual Clerk session and strict-MFA behavior, signed-in UI and release checks remain unverified gates. No non-local database, live Clerk or PayMongo call, commit, push or deployment occurred. The coordinator owns the already-dirty `tasks.md` row and should record this Plan 4 local pass; the next work is the independent Plan 5/6 UI and Plan 7 retirement gates, then `/sdd-ship` only if the user requests a commit.
