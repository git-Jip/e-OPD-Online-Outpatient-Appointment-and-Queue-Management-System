---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 4
status: pass
risk: high-risk
---

# Review 5: Patient counter connection and profile-match choices

- Plan: `plan-5-counter-connection-patient-ui.md`, approved revision 2
- Spec: `spec.md`, approved revision 4; design revision 4
- Implementation: `impl-5-counter-connection-patient-ui.md`, revision 5
- Reviewer: independent agent `/root/plan5_revision2_review`; I did not implement the work or edit application code
- Baseline: `8b947baf2bfd5de597f6b2b20b70a3708cc89780` (HEAD). Plans 2–4 and unrelated work remain uncommitted in the same checkout, so a clean intermediate Plan 5 baseline is unavailable.
- Diff scope: the tracked changes in `client/src/components/patient/ExistingRecordMatchDialog.jsx`, `client/src/contexts/AuthContext.jsx`, `client/src/pages/patient/PatientProfilePage.jsx`, `client/src/pages/patient/PatientRecordLinkPage.jsx`, `client/src/services/patientService.js`, `server/src/common/validators/patientSchemas.js`, `server/src/services/patientService.js`, and the Plan 5 additions in `server/tests/integration/patient-record-claim-flow.test.js`; the complete new `client/src/components/patient/PatientCounterConnection.jsx` and relevant additions in the untracked `server/tests/integration/patient-account-connection-flow.test.js`. The latter test also contains previously reviewed Plan 4 work.
- Expert skills: `sdd-review` workflow. The indexed/folder-scanned `document-module` skill concerns module documentation and does not apply to this patient UI review. No additional project expert skill matched.

## Round 1 (2026-10-06)

- Scope reviewed: all Plan 5 phases, the real diff and new component, the approved decisions, earlier review artifacts, server pairing contract, and accepted ADR 0001.
- Verdict: **changes-requested**. One major user-visible status defect remains. The local security and ownership checks below passed; the live Clerk and signed-in browser gate is still open and is not counted as a pass.

### Checks run by this reviewer

| Command/check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 with the approved disposable local database URL. |
| `npm --prefix server run test:record-claim` | First invocation stopped before tests because my disposable `JWT_SECRET` was under the configured 32-character minimum. I corrected the test-only setup; rerun exited 0, including bound and post-transfer stale setup-save 409 assertions. |
| `npm --prefix server run test:account-connection` | Exit 0 on the same disposable local database; direct bound and post-transfer setup-save 409 assertions passed. |
| `npm run test` | Exit 0 through `test:admin-utils`, after the focused suites and all final Plan 5 code changes. |
| `git diff --check` for the tracked Plan 5 source paths | Exit 0; Git emitted Windows line-ending notices only. The untracked component and test were read directly. |
| `npm run test:e2e`, `npm run check`, live Clerk/session/MFA and signed-in manual matrix | Not run. They require starting the Clerk-backed development server; prior automatic approval review rejected that startup. No retry or workaround was attempted. |

For database checks, the URL came from the primary checkout's environment file and was restricted to `localhost:5433`, then changed to the previously approved disposable database `eopd_plan3_1791266593648_43637`. Credentials were not printed. Tests used a disposable JWT secret with Clerk and PayMongo keys removed. No non-local database, real invitation, provider call, commit, push, or deployment was used.

### Decisions and acceptance

| Decision/criterion | Evidence and result |
| --- | --- |
| D2, D4–D5, D7, D9–D10 | The patient enters a code while signed in; the UI asks for no staff-known password, invitation email or ID upload. Binding does not claim ownership or navigate. The final transfer and staff proof remain Plan 4/6 responsibilities. `PatientCounterConnection.jsx:24-55`, `:152-160`; `PatientProfilePage.jsx:251-272`. No contrary decision was found in Plan 5's source diff. |
| AC20 / T5.2 | Locally supported: the match dialog retains masked candidates and an explicit not-mine action (`ExistingRecordMatchDialog.jsx:66-117`); choosing counter connection closes the dialog and mounts the code panel in the same profile component (`PatientProfilePage.jsx:182-201`, `:251-272`, `:425-430`). No call to `submitRecordClaim` remains in that page. The setup marker's server guard rejects a bound or post-transfer stale save before creating/updating a Patient (`patientService.js:158-195`); both focused suites assert 409 and unchanged ownership/details. Actual signed-in network and draft-retention observation remains unverified. |
| T5.1 | Code normalization matches the Plan 3 alphabet; code stays in component state, is cleared on confirmed binding/cancellation/unmount, and bind runs through patient reverification (`PatientCounterConnection.jsx:14-27`, `:82-143`). Current-state recovery does not auto-resubmit after a network-uncertain response (`:104-115`). Expired/cancelled status messaging fails F1. |
| T5.3 | The link page retains pending submission time, withdrawal, and refusal reason (`PatientRecordLinkPage.jsx:74-110`, `:149-209`). Withdrawal reloads actual ownership before navigation. The counter route itself creates no visit or new waiting request. Signed-in interaction remains unverified. |
| T5.4 | Polling/realtime and explicit refresh use server state; dashboard navigation requires refreshed `profileComplete`, not BOUND/CONSUMED or an old APPROVED claim (`PatientCounterConnection.jsx:40-80`; `PatientRecordLinkPage.jsx:59-75`). Auth refresh rejects a late result when the Clerk session or epoch changes (`AuthContext.jsx:283-308`). The setup-save guard and regressions above prevent a stale draft from overwriting the transferred record. Live session-switch, dropped-socket and dirty-form behavior remain unverified. |
| T5.5 | Not met as evidence: the approved signed-in browser/manual matrix and network proof of no claim POST/profile creation were not available under the Clerk startup block. Static source inspection and server tests are not substitutes for this operational check. |

### Findings

| # | Severity | Finding and effect | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | After a successful bind, the component stores “Your signed-in account is presented.” If polling or realtime later reads an externally cancelled or expired pairing, it replaces `pairing` but leaves that message. The page then simultaneously says the code is no longer active and the account is presented. This gives the patient conflicting instructions about whether the in-person connection can proceed. | `client/src/components/patient/PatientCounterConnection.jsx:51-55`, `:102`, `:166`, `:175` | Clear or derive the presented message when current server status is no longer BOUND; keep the explicit expired/cancelled next step. Verify the BOUND → EXPIRED and BOUND → CANCELLED display transitions without asserting ownership. |

No other blocker or major source defect was confirmed. The initial short test-secret error was reviewer setup, not an application failure. A narrow UI status regression can close F1; do not broaden the implementation to retire the old staff worklist or change the approved account flow in this fix round.

### Scope, schema and remaining gate

- Plan 5 uses Plan 3's additive pairing table. Its server changes only pass an existing setup marker through Zod and add transactional request checks; no Prisma model, role, permission, enum, relationship or persisted field changed in this slice. **No new Plan 5 migration is needed.**
- Inspected Plan 5 source changes stay within approved revision 2. The shared worktree has unrelated dirty files, which were excluded from this verdict. New/changed Plan 5 source files are below the project's 500-line hard limit; the shared record-claim test was already over that limit before this slice.
- Live Clerk patient reverification and session switching, signed-in draft retention, wrong/expired-code handling, refusal/withdrawal races in a browser, 390px layout, keyboard focus and screen-reader announcements remain unverified. The previous automatic approval rejection of development startup remains an operational acceptance gate, not evidence of a pass.
- `.agents/state/tasks.md` was already modified before this review. Under the repository rule to stop before editing a pre-dirty file, I wrote only this review artifact. The coordinator should update this feature's row to `changes-requested`, owner `implementer`, next `/sdd-implement` for F1, and retain the live Clerk gate.

### Next step

Apply `/sdd-implement` to F1 only, record actual checks, and request an independent Plan 5 fix-round review. Do not start Plan 6 or ship Plan 5 on this verdict.

## Round 2 (2026-10-06): F1 fix review

- Scope: the sole Round 1 finding in `client/src/components/patient/PatientCounterConnection.jsx`, against implementation report revision 6. I did not implement or change the component.
- Verdict: **pass for the local Plan 5 implementation**. F1 is closed. This does not verify live Clerk behavior or the signed-in browser matrix, and it does not approve deployment or Plan 6.
- Baseline remains `8b947baf2bfd5de597f6b2b20b70a3708cc89780`. The component is untracked in this shared worktree, so I compared its complete current contents with the Round 1 source and finding; `git diff` alone cannot show its fix.

### F1 resolution

The independent `message` state and its bind/cancel writes are gone. `refreshStatus()` replaces the pairing with the safe server response at `PatientCounterConnection.jsx:50-54`. The BOUND branch at `:153-157` alone says the account is presented; after a BOUND → EXPIRED response, the mutually exclusive EXPIRED branch at `:160-163` says the code expired and asks for a new one. The same branch gives a separate CANCELLED message and next step after BOUND → CANCELLED. The server's current-state endpoint returns a public pairing status (`patientAccountPairingService.js:376-390`), including expiry derived from current time. No branch now retains the old presented copy after a confirmed terminal status. This is source-level transition verification; no signed-in browser transition was run.

### Checks run independently in this fix round

| Command/check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 using the approved disposable local database URL. |
| `git diff --check` for tracked Plan 5 source paths | Exit 0; Windows line-ending notices only. The new component remains untracked and was read in full. |
| Source branch and string search | Confirmed no `message`/`setMessage` success state in the component; BOUND, EXPIRED and CANCELLED copy is mutually exclusive. |
| Full `npm run test` and focused ownership suites | Not rerun for this UI-only text/state removal. They passed independently in Round 1 after the server guard changes. The implementer reports another complete post-fix run, which I do not claim as my check. |
| E2E, live Clerk/session/MFA, signed-in manual matrix, `npm run check` | Not run. The prior automatic approval review blocked development server startup; I did not retry or bypass it. |

The database URL was again restricted to `localhost:5433` and pointed only at `eopd_plan3_1791266593648_43637`; no credentials were printed. No non-local database, Clerk call, invitation, commit, push or deployment occurred. The fix changes no Prisma model, role, permission, enum, relationship or persisted field. **No new Plan 5 migration is needed.**

The unverified signed-in matrix remains as listed in Round 1, including draft retention, network proof of no claim POST, Clerk patient reverification, account switching, terminal pairing transitions in a browser, keyboard/screen-reader use and 390px layout. A local pass is not evidence that those checks succeeded. `.agents/state/tasks.md` was already modified by the coordinator before this fix review, so I left that pre-dirty file untouched under the repository's pre-edit rule. The coordinator should record Plan 5 as locally approved with the live Clerk gate open and stop before Plan 6 until the user directs the next plan.

## Round 3 (2026-10-08): spec revision 5 / Plan 5 revision 3

- Reviewer: independent agent `/root/plan5_revision5_independent_review`. I did not implement this revision, change application code or edit the implementation report.
- Verdict: **pass for the local Plan 5 implementation**, with one minor status-copy follow-up below. This is not evidence of a successful live Clerk signup/redemption or signed-in browser run, and it does not clear the Plan 7 retirement or release gate.
- Approved basis: `spec.md` revision 5, `design.md` revision 5, and `plan-5-counter-connection-patient-ui.md` revision 3. Rounds 1–2 checked revision 4 and were treated as history, not as proof for revision 5.
- Baseline: `bc3456be441cc511d60070bcd91fbfe75de78639` (HEAD). A clean Plan 5 intermediate baseline is unavailable because Plans 2–6 and other feature work share this uncommitted checkout. I inspected `git status`, the tracked diff for all Plan 5 files, the complete untracked `PatientCounterConnection.jsx`, the relevant complete untracked `patient-account-connection-flow.test.js`, and the Plan 4 redemption/current-state contract. Other dirty and untracked files were outside this plan's verdict.
- Expert skills: `sdd-review` workflow. The indexed and folder-scanned `document-module` skill targets module documentation and did not apply. No other project expert skill matched this patient UI review. The accepted ADR 0001 concerns payment/release reverification exceptions and does not change patient code-entry reverification.

### Independent checks

| Check | Result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0; Prisma schema valid. |
| `npm --prefix server run test:account-connection` | Exit 0; stale profile save, older-record ID/account check, pending/refusal/withdrawal and rollback cases passed. |
| `npm --prefix server run test:record-claim` | Exit 0; pre-transfer access denial, pending claim, stale setup save and historical request cases passed. |
| `npm --prefix server run test:account-automatic` | Exit 0; same-registration transfer, access boundary, replay, deadline, conflict and rollback cases passed. |
| `npm run test` | Exit 0 through `test:admin-utils`, including the focused suites in sequence. |
| `git diff --check` on tracked Plan 5 source paths | Exit 0; Windows line-ending notices only. The untracked component and shared integration test were read directly. |
| `npm run test:e2e`, `npm run check`, live Clerk and signed-in browser matrix | Not run. The earlier automatic approval review rejected starting the Clerk-backed development server, and I did not retry or work around that block. `npm run check` includes E2E. |

The database URL was checked for `localhost:5433` and directed only to the approved disposable `eopd_plan4_r5_20261008` database. Database suites ran sequentially; credentials were not printed. No non-local database, live invitation, external account call, commit, push or deployment was used.

### Decisions, acceptance and scope

| Criterion / task | Independent evidence and result |
| --- | --- |
| D2, D4–D5, D10–D11 | Code entry is patient-side and private; no patient password, invitation email or target Patient ID is submitted by this UI (`PatientCounterConnection.jsx:14-27`, `:83-105`). The Plan 4 bind contract returns `CONSUMED` plus a committed `connection` only for same-registration transfer and `BOUND` alone for the older path (`patientAccountRedemptionService.js:207-217`). Current pairing is scoped to the authenticated claimant (`patientAccountPairingService.js:266-280`). The initial guidance separates the new and older paths (`PatientCounterConnection.jsx:154-168`). No contrary Plan 5 behavior was found. |
| AC8 / T5.2 (supporting) | `bindPatientAccountPairing` preserves the full server response (`patientService.js:120-123`). The panel recognizes new-record success only when both response statuses are `CONSUMED`, while older `BOUND` says to wait for staff's ID and exact-account check (`PatientCounterConnection.jsx:97-105`, `:159-169`). Redirect follows a fresh `/auth/me` result with `profileComplete` (`:40-56`), not a formatted code, invitation or BOUND status. Server automatic-transfer tests passed. Actual signed-in rendering remains unverified. |
| AC20 / T5.1 | The masked match dialog offers counter connection or not-mine (`ExistingRecordMatchDialog.jsx:66-120`). Counter choice closes the dialog and opens the code panel in the still-mounted profile form, with no `submitRecordClaim` call (`PatientProfilePage.jsx:163-200`, `:249-269`, `:424-430`; a client search found only the unused compatibility service export). The server rejects an active bound setup save and a post-transfer stale setup save before another Patient can be created or the transferred one overwritten (`server/src/services/patientService.js:159-195`); focused tests passed. Earlier pending status, submission time, refusal reason and claimant withdrawal remain in `PatientRecordLinkPage.jsx:74-109`, `:149-209`. Draft retention and no network POST were source-checked only. |
| AC24 / T5.2 (supporting) | Account-id keys remount the profile and link pages (`PatientProfilePage.jsx:33-39`; `PatientRecordLinkPage.jsx:23-29`); `AuthContext.refreshUser()` checks the Clerk session and refresh epoch before applying or returning an account result (`AuthContext.jsx:283-308`). The component ignores older status results with its version and mounted-state guards (`PatientCounterConnection.jsx:28-81`), clears entered code on submit/cancel (`:91-95`, `:125-139`), and never automatically replays after an uncertain response (`:106-118`). The live account-switch race remains unverified. |
| Error and status paths | Wrong/expired/cancelled code copy supplies a safe next step; BOUND, CONSUMED and terminal copy are mutually exclusive (`PatientCounterConnection.jsx:159-183`). Current-state lookup follows bind; when a network response is uncertain it reads status before allowing another entry (`:97-118`). Minor finding F2 covers a failed *later* refresh while a last-known BOUND status is still rendered. |

The revision-5 client delta is confined to the bind response and new-versus-old outcome display. The revision-4 profile, claim-history, auth-refresh and setup-save safeguards were re-read and their focused server regressions rerun. No Plan 5 schema model, role, permission, enum, relationship or persisted field changed, so **no new Plan 5 migration is needed**. The shared checkout contains the separate Plan 3/4 pairing migrations. New/changed Plan 5 client source files are below the 500-line limit. The shared record-claim test is 801 lines now and was already 611 lines at HEAD; its pre-existing over-limit size is not presented as newly compliant.

### Finding

| # | Severity | Finding and effect | Where | Required fix |
| --- | --- | --- | --- | --- |
| F2 | minor | When a later account/current-pairing refresh fails, `statusKnown` becomes false but the BOUND branch still renders the last-known “Your account is presented” instruction. The error alert is also visible, so access remains protected, but the patient may wait on a pairing that was cancelled or expired while offline. | `client/src/components/patient/PatientCounterConnection.jsx:58-65`, `:159-163` | Gate the BOUND instruction on a confirmed current status, or label it explicitly as last known and direct the patient to refresh with staff before relying on it. Exercise a BOUND → failed-refresh display transition when a signed-in browser fixture is available. |

### Unverified gate and next step

The signed-in browser matrix remains open: actual Clerk invitation/password or verified Google signup with consent, patient reverification, new-code immediate navigation, older-code waiting state, wrong/expired/cancelled/conflict display, account switching during requests, draft retention, pending withdrawal/refusal, keyboard/screen-reader behavior and 390px layout. Source inspection and the local test harness do not substitute for those checks. The previous automatic approval block on Clerk-backed startup was respected.

`.agents/state/tasks.md` was pre-dirty before this review, so I left it untouched as instructed. The coordinator should record Plan 5 as locally approved with this operational gate open. Apply F2 during the next authorized UI touch; complete the live gate before Plan 7 retirement or release. No commit or push was made.

## Round 4 (2026-10-08): F2 fix review

- Reviewer: independent agent `/root/plan5_revision5_independent_review`. I did not implement or edit the patient component. Scope was the single-condition fix reported in implementation report revision 8, against Round 3 F2.
- Verdict: **pass for the local Plan 5 implementation**. F2 is closed at source level; the live Clerk and signed-in browser gate remains open.
- `refreshStatus()` sets `statusKnown` false after a failed current-state check (`PatientCounterConnection.jsx:58-65`). The BOUND instruction and cancel action now require both `pairing.status === "BOUND"` and `statusKnown` (`:159-163`). With the old BOUND value retained but status unknown, the mutually exclusive branches reach the unavailable-status message (`:170-180`); the error alert remains visible (`:182`). A successful later refresh sets `statusKnown` true and replaces the pairing from the server (`:51-56`), so the current BOUND guidance can return only after confirmation. No ownership, code submission, navigation or server branch changed in this fix.

### Independent checks in this round

| Check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0 after the fix. |
| `npm run build` | Exit 0 after the fix; existing >500 kB chunk warning. |
| Source branch search and inspection | Confirmed BOUND copy has one guarded render site; failed-refresh state reaches unavailable-status text. |
| Full `npm run test`, focused database suites and `npm run db:validate` | Not rerun for this one-condition JSX change. They passed independently in Round 3 before this fix; I do not count them as post-fix checks. |
| Signed-in BOUND → failed-refresh browser transition, live Clerk, `npm run test:e2e`, `npm run check` | Not run. The earlier automatic approval review blocked Clerk-backed server startup, and I did not retry or bypass it. |

No Prisma model, role, permission, enum, relationship or persisted field changed in this fix; **no new migration is needed**. The component is still untracked in this shared checkout and was inspected directly. `.agents/state/tasks.md` was pre-dirty and remains untouched by me. The coordinator can retain Plan 5's local pass while keeping the signed-in operational gate open before Plan 7 retirement or release. No commit or push was made.
