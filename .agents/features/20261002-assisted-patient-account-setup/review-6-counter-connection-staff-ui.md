---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 4
status: pass
risk: high-risk
---

# Review 6: Staff counter connection and duplicate follow-up

- Plan: `plan-6-counter-connection-staff-ui.md`, approved revision 1
- Spec: `spec.md`, approved revision 4; design revision 4
- Implementation: `impl-6-counter-connection-staff-ui.md`, revision 2 (Round 1 reviewed revision 1)
- Reviewer: independent agent `/root/plan6_independent_review`; I did not implement this work or edit application code
- Baseline: `8b947baf2bfd5de597f6b2b20b70a3708cc89780` (HEAD). Plans 2–5 and unrelated work are uncommitted in the same checkout, so a clean intermediate Plan 6 baseline is unavailable.
- Diff scope: tracked Plan 6 additions in `server/src/services/walkInService.js`, `server/tests/integration/walk-in-invitation-flow.test.js`, `server/tests/integration/patient-record-claim-flow.test.js`, `client/src/pages/common/WalkInRegistrationPage.jsx`, `client/src/pages/opd-staff/StaffWalkInPage.jsx`, `client/src/pages/opd-staff/StaffPatientsPage.jsx`, `client/src/services/staffService.js`; complete untracked `client/src/components/patient/StaffAccountConnection.jsx`, `client/src/pages/common/WalkInPatientInformation.jsx`, `client/src/pages/common/WalkInRegistrationSuccess.jsx`, and `client/src/pages/opd-staff/StaffPossibleDuplicates.jsx`. Shared files include previously approved Plan 2–5 work; this review judges the Plan 6 behavior in the actual source, not the entire cumulative diff as new Plan 6 scope.
- Expert skills: `sdd-review` workflow. The indexed/folder-scanned `document-module` skill concerns module documentation and does not apply to this code review; no additional expert skill matched.

## Round 1 (2026-10-06)

- Scope reviewed: Part A counter UI and walk-in response, and Part B Patients duplicate view, as separately reviewable parts under the approved plan's 400-line split rule. The approved spec decisions, accepted ADR 0001, relevant project rules, server permission/pairing contracts, tests and actual tracked/untracked source were inspected.
- **Part A verdict: changes-requested.** A stale preview can display the wrong receiving account for the current pairing (F1).
- **Part B verdict: changes-requested.** An older successful duplicate-feed response can undo a newer permission denial (F2).
- **Overall Plan 6 verdict: changes-requested.** Local tests do not close these asynchronous UI races. The live Clerk and signed-in browser gate remains open.

### Checks run by this reviewer

| Command/check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 with the approved disposable local database URL. |
| `npm --prefix server run test:walk-in-invitation` | Exit 0; OPD response includes the committed Patient ID and eligibility, avoids invitation email, and reuses selected records. |
| `npm --prefix server run test:staff` | Exit 0; ordinary OPD and secretary walk-in/queue behavior. |
| `npm --prefix server run test:record-claim` | Exit 0; revoked review permission gets 403 for duplicate flags and pairing/claim endpoints while ordinary Patients stays accessible. |
| `npm run test` | Two independent attempts exited 1 in unrelated concurrent payment QR checkout at `secretary-payment-qr-flow.test.js:1169`, Prisma `P2034`/HTTP 500. They did not reach later suites. This same intermittent failure predates Plan 6 and is recorded in Plan 4's implementation/review and Plan 5's implementation; the coordinator reports its own full Plan 6 chain passed. I do not claim my full chain passed. |
| `npm --prefix server run test:payment-qr` | Exit 0 in isolation after the first full-chain failure. |
| `git diff --check` | Exit 0 for tracked changes; Windows line-ending notices only. New untracked components were read directly and linted/built. |
| `npm run test:e2e`, `npm run check`, live Clerk/session/MFA, signed-in browser matrix | Not run. They require starting the Clerk-backed development server, which prior automatic approval review rejected. No retry or workaround was attempted. |

The database URL came from the primary checkout's environment file and was restricted to `localhost:5433`, then changed to the approved disposable `eopd_plan3_1791266593648_43637` database. Credentials were not printed. Tests used a disposable JWT secret, with Clerk and PayMongo keys removed. No non-local database, provider call, real invitation, commit, push or deployment occurred.

### Part A acceptance and traceability

| Criterion/task | Local evidence and result |
| --- | --- |
| D1, D4–D5, D7, D10; AC9; T6.1 | Existing online Patient selection uses `existingPatientId` in `WalkInRegistrationPage.jsx:227-247`; the committed visit returns the same Patient ID in `walkInService.js:286-294`, `:319-337`. `walk-in-invitation-flow.test.js` asserts selected records and eligible/ineligible account outcomes. The server pairing/transfer, not typed email, determines ownership. No second visit is called by the connection component. Live UI selection remains unverified. |
| AC10; T6.2 | OPD wrapper supplies invitation and connection capabilities (`StaffWalkInPage.jsx:7-20`); secretary wrapper supplies neither. Selected eligible records mount the connection child within Patient information (`WalkInPatientInformation.jsx:413-419`); its buttons are `type="button"` and use the pairing/pending APIs (`StaffAccountConnection.jsx:242-299`). Protected routes require `PATIENT_RECORD_CLAIM_REVIEW`, with strict reverification for completion/refusal (`staffRoutes.js:64-98`). Earlier pending claims are loaded only for the selected target; refusal preserves the old row and notifies in the same server transaction (`patientRecordClaimService.js:363-374`, `:383-457`). F1 prevents a pass for the exact-account preview. |
| T6.4 | Queue success keeps `patientId` and `accountConnectionEligible` (`WalkInRegistrationPage.jsx:248-260`), and the same connection component sits below the queue confirmation (`WalkInRegistrationSuccess.jsx:1-47`). Dismissing it returns to a fresh visit form. The prior care transaction is separate from pairing; a failed/expired attempt does not roll it back. Live post-registration return remains unverified. |

### Part B acceptance and traceability

| Criterion/task | Local evidence and result |
| --- | --- |
| D6, D8; AC16; T6.3 | The OPD Patients page provides a separate possible-duplicates view (`StaffPatientsPage.jsx:10-32`). It calls the existing permission-protected audit-derived feed (`staffRoutes.js:127-131`, `patientMatchService.js:279-287`), labels the 90-day/100-result limits and lack of merge controls (`StaffPossibleDuplicates.jsx:45-74`), and leaves the ordinary directory as a separate view. A 403 is intended to show only a permission message while directory remains available; F2 shows that concurrent responses can defeat that UI state. No automatic history merge was found in this view. Active/Archived interaction remains a signed-in manual check. |

### Findings

| # | Part | Severity | Finding and effect | Where | Required fix |
| --- | --- | --- | --- | --- | --- |
| F1 | A | major | Preview requests are guarded by a global counter and target Patient ID, but not by the current pairing ID. Once old pairing X expires or is cancelled, staff can issue Y while X's polling callback is still active. An X request started after Y's issue response but before the old interval is cleaned up can become the latest request and replace Y's preview. If X was bound, the screen can display X's receiving account while the completion action posts Y's ID. This defeats the UI's exact-account comparison; a newly bound Y could be attested against X's displayed account. | `client/src/components/patient/StaffAccountConnection.jsx:65-106`, `:139-160`, `:193-203` | Tie each preview response and cancellation to the current pairing ID, including the render/effect-cleanup gap. Discard stale X results before they change preview, code, attestation or error state; ensure completion requires preview.pairing.id to equal the submitted pairing ID. Verify an X → Y delayed-response transition. |
| F2 | B | major | Duplicate-feed requests can overlap through initial load, manual refresh and realtime events. An older authorized 200 response can arrive after a newer 403 following permission revocation. The older result then calls `setFlags(next)` and `setPermitted(true)`, re-displaying protected patient demographics after the UI received a denial. | `client/src/pages/opd-staff/StaffPossibleDuplicates.jsx:23-43` | Use a latest-request/mounted guard so only the current fetch can change flags, permission and loading state; a 403 must clear flags and stay denied despite an earlier response arriving later. Verify a delayed 200 → newer 403 completion order and preserve directory access. |

### Scope, schema and remaining gate

- The two findings are within approved Plan 6 scope. The old Record links page/navigation and asynchronous-request retirement remain Plan 7; Plan 6 did not remove them. No unrelated source change is assigned to this review in the shared dirty worktree.
- Plan 6 changes only authorized OPD response fields and client presentation. It adds no Prisma model, role, permission, status, enum, relationship or persisted field. **No Plan 6 migration is needed.** The approved Plan 3 pairing migration remains separate.
- Changed/new Plan 6 components stay within the project's 500-line hard limit: `StaffAccountConnection.jsx` 300 lines, `WalkInRegistrationPage.jsx` 455, `WalkInPatientInformation.jsx` 422 and `StaffPossibleDuplicates.jsx` 75.
- Still unverified: signed-in OPD/secretary DOM, Clerk patient binding and staff MFA, physical-ID workflow, selected/pending connection without a visit, refused-request presentation, timeout/lost response in browser, keyboard/screen reader, 390px layout, and duplicate view with Active/Archived filters. The previous automatic approval rejection of development startup blocks these checks; local source/API tests are not a substitute.
- `.agents/state/tasks.md` was already modified by the coordinator before this review. Under the repository pre-edit rule, I left that file untouched. The coordinator should update this feature's row to `changes-requested`, owner `implementer`, next `/sdd-implement` for F1 and F2, while retaining the live Clerk gate.

### Next step

Apply `/sdd-implement` to F1 and F2, record actual checks, then request an independent Plan 6 fix-round review of Part A and Part B. Do not start Plan 7 on this verdict.

## Round 2 (2026-10-06): F1 and F2 fix review

- Scope: the two Round 1 findings in the complete untracked `StaffAccountConnection.jsx` and `StaffPossibleDuplicates.jsx`. I did not implement or edit either component. The spec, design, approved plan, ownership contract and Part A/Part B acceptance mapping above remain the review basis.
- **Part A verdict: pass locally.** F1 is closed at the source-level async boundary.
- **Part B verdict: pass locally.** F2 is closed at the source-level async boundary.
- **Overall Plan 6 verdict: pass for local implementation review.** This is not a live Clerk, signed-in browser, physical-ID or strict-MFA verification, and it does not approve Plan 7 or deployment.

### F1 resolution — Part A

`StaffAccountConnection.jsx:23` adds a synchronous current-pairing-ID ref. Issuing Y writes that ref before publishing Y to React state (`:156-162`). An old X polling callback must match its captured ID before starting and again after the response (`:66-72`), so an X callback in the render/effect-cleanup gap cannot overwrite Y's preview, code, attestation or error. The mismatch cancellation result also checks the same ID (`:78-89`), as do ordinary error results (`:96-105`). The rendered pairing is withheld unless the preview ID equals the current state ID (`:132`), and completion requires the ref, displayed pairing ID and target Patient ID to match (`:195-202`). Thus a delayed X result cannot provide the receiving-account preview for a completion request using Y. The server still rechecks the pairing, account, target, session, permission and strict MFA at decision time; this UI guard supplements those checks.

The X → Y order is verified by reading these branches, not by a signed-in browser timing test. No new test harness for deferred React network responses was added in this fix round.

### F2 resolution — Part B

`StaffPossibleDuplicates.jsx:18-19` adds mounted and monotonically increasing request refs. Each fetch claims a new version (`:25-28`); success and failure results can change flags or permission only while mounted and still latest (`:29-45`). A current 403 clears flags and marks the view denied (`:35-40`). An older authorized 200 that arrives afterward fails its version check at `:31` and cannot restore demographics. Unmount invalidates pending results (`:49-56`). `StaffPatientsPage.jsx:19-32` still keeps the ordinary directory as a separate available view.

The delayed 200 → newer 403 order is verified by reading these branches, not by a signed-in browser timing test. No new test harness for deferred React network responses was added in this fix round.

### Checks run independently in this round

| Command/check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0 after both fixes. |
| `npm run build` | Exit 0 after both fixes; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 with the approved disposable localhost:5433 database URL. |
| `git diff --check` | Exit 0 for tracked changes; Windows line-ending notices only. The two fixed components remain untracked and were read in full. |
| Focused server suites and `npm run test` | Not rerun in Round 2 because both fixes are client-only async guards. My Round 1 `test:walk-in-invitation`, `test:staff`, `test:record-claim` and isolated `test:payment-qr` passed. My two Round 1 full chains stopped in the documented unrelated intermittent payment QR conflict. The implementer reports a post-fix full-chain exit 0 through `test:admin-utils`; I do not claim that as my command. |
| `npm run test:e2e`, `npm run check`, live Clerk/session/MFA and signed-in manual matrix | Not run. They require the Clerk-backed development server; the prior automatic approval review rejected starting it. No retry or workaround was attempted. |

The database URL was again restricted to `localhost:5433` and pointed only at `eopd_plan3_1791266593648_43637`; credentials were not printed. No non-local data, provider call, real invitation, commit, push or deployment was used. The fix modifies no Prisma model, role, permission, status, enum, relationship or persisted field, so **no new Plan 6 migration is needed**.

### Remaining gate and handoff

The live checks listed in Round 1 remain unverified, particularly exact-account comparison in a signed-in OPD screen, patient bind and staff strict MFA, pending-request completion without another visit, permission revocation timing, keyboard/screen-reader use, 390px layout, and Active/Archived directory interaction. The old Record links page/navigation and stop-new-request change remain Plan 7 scope; this verdict does not retire them.

`.agents/state/tasks.md` was already modified by the coordinator before this round. I left that pre-dirty file unchanged under the repository's pre-edit rule. The coordinator should record Plan 6 as locally approved with the live Clerk gate open, owner implementer, and stop before Plan 7 until the user directs the next plan. No Round 2 blocker or major source finding remains.

## Round 3 (2026-10-08): spec revision 5, Plan 6 revision 2

- **Verdict: changes-requested.** The new-registration success handoff has a locally sound signed NEW-only server contract and guarded client state, but the older-record Patients surface has two asynchronous UI defects. The Round 2 pass applies only to spec revision 4.
- Reviewer: independent agent `/root/plan6_revision5_independent_review`. I did not implement this delta or edit application code, tests, spec, plan, implementation report or the pre-dirty `.agents/state/tasks.md`.
- Baseline: `bc3456be441cc511d60070bcd91fbfe75de78639` (HEAD). Plans 2–5 and other feature work are uncommitted in this checkout, so no clean intermediate Plan 6 baseline exists. I checked `git status`, the tracked diff, and complete untracked Plan 6 components. Unrelated patient-question changes were not judged as Plan 6 work.
- Sources checked: complete spec revision 5, design revision 5, Plan 6 revision 2, implementation revision 3, both earlier review rounds, `docs/proposed-project.md` assisted-account sections, constitution and relevant project/workflow/communication rules, server routes/services/tests, and accepted ADR 0001 (payment/release exception; it adds no exception here). Expert skills: `sdd-review`; the index/folder scan found only `document-module` outside workflow skills, which does not apply to this code review.

### Acceptance and scope evidence

| Criterion/task | Result and evidence |
| --- | --- |
| D4–D5, D7, D11; AC7–AC8, AC10, AC25; T6.2 | `walkInService.js:322-350` returns a signed proof only for an OPD NEW result; `patientRegistrationScope.js:11-36` checks staff, appointment, patient, timestamp and single visit. `WalkInRegistrationPage.jsx:246-253` keeps it in transient success state, hides the form at `:411-459`, and clears it on close at `:338-340`. `WalkInRegistrationSuccess.jsx:53-82` mounts the no-ID component only for NEW and the older component only for selected existing records. `NewRegistrationAccountHandoff.jsx:149-177` has no ID checkbox or staff Complete action; `staffRoutes.js:64-87` enforces permission and strict reverification at issue and older completion. Signed-in behavior remains unverified. |
| D11; AC18, AC22–AC24; T6.4 | `NewRegistrationAccountHandoff.jsx:37-62`, `:76-112` and `:163-170` use same-pairing status, keep the raw code only in component memory and state connection only on server `CONSUMED`. `:114-145` requests cancellation; `WalkInRegistrationSuccess.jsx:26-38`, `:83-92` cancel before its two exit actions and require deliberate continuation when confirmation fails. The queue remains visible at `:40-51`. The server's five- and fifteen-minute guards and care preservation passed the full integration chain. Browser closure/other navigation cannot be confirmed here. |
| D4, D10; AC9, AC11–AC14; T6.1–T6.2 | Existing online Patient selection reuses `existingPatientId` in `WalkInRegistrationPage.jsx:237-245`; `walkInService.js:236-297` does not create a second Patient for that branch. `StaffPatientsPage.jsx:14-35` mounts the older connection on a selected eligible target; `PatientDirectoryPage.jsx:426-434` places it in the patient modal without submitting a visit. `StaffAccountConnection.jsx:282-303` requires physical-ID attestation before issue and exact bound-account comparison before completion. `patientAccountConnectionService.js:50-151` independently checks live Clerk session/email, permissions, ownership, pending claims and ID attestation; refusal with reason/notification is in `patientRecordClaimService.js:383-457`. F1 and F2 prevent full UI acceptance. |
| D6, D8; AC16; T6.3 | `StaffPossibleDuplicates.jsx:25-57`, `:59-87` keeps the protected feed read-only, version-guards 200/403 races, and states 90-day/100-result limits. `staffRoutes.js:128-132` gates the feed; no merge control is present. |

### Findings

| # | Severity | Finding and effect | Required fix |
| --- | --- | --- | --- |
| F1 | major | `StaffAccountConnection.jsx:45-65` accepts every pending-claims response while mounted. React StrictMode (`client/src/main.jsx:13-25`) starts two initial loads; an older authorized 200 can arrive after a newer 403 and call `setPermitted(true)` with protected claimant details. A pending load can also undo a newer preview 403 (`StaffAccountConnection.jsx:98-104`). This repeats the permission-revocation race closed for the duplicate feed in Round 2. | Version or cancel pending-claims requests and unify permission-denial handling across claims and preview; only the latest authorized response may restore claimant details and controls. Verify delayed 200 → newer 403 ordering. |
| F2 | major | `PatientDirectoryPage.jsx:59-80` applies a search response without checking the current view or request order. An ARCHIVED request can finish after switching to ACTIVE, leaving archived rows under the Active filter; selecting one makes `StaffPatientsPage.jsx:30-34` render the ID/code issue control because it trusts the current view and `isInvitationEligible`. The server rejects archived issuance (`patientAccountPairingService.js:83-87`), but the Plan 6 requirement that archived records receive no issue control fails and staff see a misleading available action. | Ignore responses for a superseded search/view or cancel them, and base the connection action on confirmed active record state rather than only the current tab. Verify ARCHIVED response arriving after a newer ACTIVE response. |

### Independent checks and remaining gates

| Check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0. |
| `npm run test` | Exit 0 through `test:admin-utils`. This sequential chain included `test:record-claim`, `test:account-pairing-api`, `test:account-connection`, `test:account-automatic`, `test:staff`, `test:walk-in-invitation`, and secretary walk-in coverage. |
| `git diff --check` | Exit 0 for tracked files, with Windows line-ending notices. Untracked components were read in full and linted/built. |
| `npm run test:e2e`, `npm run check`, signed-in browser/Clerk/MFA checks | Not run: the earlier automatic approval review rejected starting the Clerk-backed development server. No retry or workaround was attempted. |

Database checks used only the approved disposable `eopd_plan4_r5_20261008` database on localhost:5433, with a test-only JWT secret and no Clerk or PayMongo keys. No database suite ran concurrently. No live invitation, external provider call, non-local database action, commit, push or deployment occurred. This Plan 6 UI delta changes no Prisma model, migration, role, permission, status, enum, relationship or persisted field, so **no new Plan 6 migration is needed**; provenance schema/migration are Plan 3 dependency work. All Plan 6 client files remain below the 500-line limit (largest checked: `WalkInRegistrationPage.jsx`, 461 lines).

Still unverified: signed-in OPD/secretary DOM, live new-code redemption and strict staff MFA, exact-account/physical-ID staff workflow, pending request completion/refusal without a visit, cancellation on navigation, permission revocation timing, Active/Archived switching, keyboard/screen reader and narrow-screen behavior. The two source findings should be fixed and independently reviewed before treating Plan 6 as locally approved; live Clerk checks remain a gate before Plan 7 retirement. `.agents/state/tasks.md` was pre-dirty and intentionally left untouched; the coordinator should mark this feature `changes-requested` for the Plan 6 fix round.

## Round 4 (2026-10-08): revision-5 F1 and F2 fix review

- **Verdict: pass for local implementation review.** Both Round 3 major findings are closed in the current source. This is not a live Clerk, strict-MFA, signed-in browser or physical-ID workflow pass; those gates remain open before Plan 7 retirement.
- Reviewer: independent agent `/root/plan6_revision5_independent_review`. I wrote Round 3 but did not implement or edit the fixes. The Round 3 spec/plan/AC mapping and shared-worktree baseline remain the basis. I inspected the complete untracked `StaffAccountConnection.jsx` and the tracked diff/current source of `PatientDirectoryPage.jsx` and `StaffPatientsPage.jsx`. Expert skills: `sdd-review`; no additional project expert skill applies.

### Finding resolutions

| Prior finding | Independent source check | Result |
| --- | --- | --- |
| F1 — stale pending-claims 200 restores protected details after 403 | `StaffAccountConnection.jsx:47-58` centralizes denial and synchronously invalidates both claims and preview requests while clearing claimant details, preview, raw code and ID attestation. Every claims response checks the current request number and mount state at `:60-82`; a current 403 takes the denial path. Preview entry and responses check the synchronous denied ref at `:84-123`. Unmount invalidates both counters at `:125-133`, covering React StrictMode's repeated mount effect. Issue, completion and refusal actions also check the denied ref at `:157-158`, `:216-219` and `:240-242`. Thus delayed authorized claims 200 after a newer claims or preview 403 cannot restore the panel; an old preview cannot apply after denial. | **Closed at the source-level async boundary.** The delayed network order was reasoned from the guards; no signed-in timing harness was available. |
| F2 — stale ARCHIVED response enables control under ACTIVE | `PatientDirectoryPage.jsx:59-106` versions reads, rejects unmounted/superseded results and invalidates StrictMode's first effect. Search and view changes synchronously invalidate old reads, clear rows and selection, and start loading at `:115-125`, `:147-158` and `:218-232`. An ARCHIVED response after switching to ACTIVE therefore cannot populate the Active list or selected modal. `StaffPatientsPage.jsx:30-34` also withholds the action if the record carries an archive marker. Server-side archive refusal remains at `patientAccountPairingService.js:83-87`. | **Closed at the source-level async boundary.** The delayed ARCHIVED → ACTIVE order was reasoned from the guards; no signed-in timing harness was available. |

### Independent checks

| Check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0 after both client fixes. |
| `npm run build` | Exit 0 after both client fixes; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 against the approved disposable localhost:5433 database environment. |
| `git diff --check -- client/src/pages/common/PatientDirectoryPage.jsx client/src/pages/opd-staff/StaffPatientsPage.jsx` | Exit 0; Windows line-ending notices. The untracked staff component was read in full and linted/built. |
| `npm run test` | Not rerun in Round 4 because the fixes are client-only; this reviewer ran the full sequential chain in Round 3, exit 0 through `test:admin-utils`. The implementer reports a post-fix full-chain exit 0, which is not claimed as this reviewer's command. |
| `npm run test:e2e`, `npm run check`, signed-in browser/Clerk/MFA checks | Not run. The prior automatic approval review rejected Clerk-backed development-server startup; no retry or workaround was attempted. |

No server, schema, role, permission, status, enum, relationship or persisted-field change occurred in this fix round, so **no new migration is needed**. The changed staff component has 331 lines and the shared directory 468 lines, both below the 500-line limit. No database suites ran concurrently in this round; no external provider, non-local database, commit, push or deployment was used.

The live gates listed in Round 3 remain unverified, especially the new-record code handoff and cancellation in a signed-in OPD session, strict staff MFA, exact older-record account/ID comparison, pending request completion without a visit, secretary exclusion, Active/Archived selection, keyboard access and narrow-screen layout. `.agents/state/tasks.md` was pre-dirty before this review and remains untouched. The coordinator may mark Plan 6 locally approved, but should retain the live Clerk/MFA gate before Plan 7 or any release decision.
