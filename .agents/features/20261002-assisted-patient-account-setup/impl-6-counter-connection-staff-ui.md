---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 4
status: ready-for-review
risk: high-risk
---

# Implementation 6: Staff counter connection and duplicate follow-up

The original report below records the spec revision-4 implementation. The revision-5 / Plan 6 revision-2 delta and its fresh checks are recorded at the end.

- Plan: `plan-6-counter-connection-staff-ui.md`, revision 1, approved by the user's 2026-10-06 instruction "plan 6" after Plan 5's independent local review
- Part: Part A (counter connection and walk-in response), Part B (Patients duplicate view); request separate review verdicts because the combined change exceeds the plan's approximate 400-line target
- Date: 2026-10-06
- Spec revision: 4

## Summary

OPD staff can open account connection from the Walk-in Patient information card for an eligible selected counter record, including a record with an earlier pending request, without submitting a visit. After a new visit is registered, the queue confirmation retains the patient ID and offers the same action. Staff can issue a short-lived code, inspect the server's exact target and bound account, attest to the physical-ID check, complete with strict reverification, cancel, or refuse a pending request with a reason. OPD Patients has a separate read-only recent duplicate view.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/walkInService.js` | Return the committed Patient ID and server-derived account-connection eligibility only in the OPD staff walk-in response; preserve the secretary response. |
| `server/tests/integration/walk-in-invitation-flow.test.js` | Assert the OPD response identifies the new or selected Patient and excludes ineligible online records from connection. |
| `server/tests/integration/patient-record-claim-flow.test.js` | Assert revoked review permission also denies duplicate flags while ordinary Patients access remains. |
| `client/src/services/staffService.js` | Add wrappers for exact-patient pending requests and staff pairing issue/preview/cancel/complete/refusal. |
| `client/src/components/patient/StaffAccountConnection.jsx` | Keep code in component memory, show expiry, poll only the issued pairing, compare server target and receiving account, require physical-ID attestation, use reverification for completion/refusal, and handle cancellation/uncertain responses. |
| `client/src/pages/common/WalkInRegistrationPage.jsx`, `WalkInPatientInformation.jsx`, `WalkInRegistrationSuccess.jsx` | Place the OPD-only connection action in Patient information, preserve the queue success card and Patient ID, and extract the success card to keep the shared form below 500 lines. |
| `client/src/pages/opd-staff/StaffWalkInPage.jsx` | Enable the OPD-only connection capability; the secretary wrapper supplies neither invitation nor connection capability. |
| `client/src/pages/opd-staff/StaffPatientsPage.jsx`, `StaffPossibleDuplicates.jsx` | Add the independent read-only duplicate view, with the source feed's 90-day and 100-result limits stated, and keep the ordinary directory available after a permission error. |

## Deviations and scope

- The approved plan expressly allows separating the Patients duplicate view when the combined diff exceeds 400 lines. Part A and Part B are called out for independent review in this single Plan 6 implementation report; neither part changes the spec or the Plan 3–4 server transfer rules.
- The old Record links page and navigation remain until Plan 7. Its old request worklist is not used by the new counter UI. Existing request history remains in the database; the new selected-record view loads pending requests and shows the immediate refusal outcome and in-app notification result. It does not provide a persistent reviewed-history list because the approved Plan 6 endpoint is pending-only.
- The existing shared walk-in form and patient information component carried uncommitted Plan 2 work. Their existing invitation, patient search and duplicate-choice behavior was preserved.
- No Prisma model, role, permission, status, enum, relationship or persisted field changed in Plan 6. The backend change adds authorized OPD response fields only, so **no new migration is needed**.
- Expert skill applied: `sdd-implement`. The project skill index/folder scan lists no matching expert skill for this UI plan.

## Checks actually run

| Check | Result |
| --- | --- |
| `npm run lint` | Exit 0 after the final Plan 6 code and test edits. |
| `npm run build` | Exit 0 after the final edits; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 with a disposable localhost:5433 database URL. |
| `npm --prefix server run test:walk-in-invitation` | Exit 0; verifies new/selected Patient ID and eligibility in OPD response, with no invitation email copied into response. |
| `npm --prefix server run test:staff` | Exit 0. |
| `npm --prefix server run test:record-claim` | Exit 0 before the final added duplicate-feed permission assertion; the final full chain below includes that assertion. |
| `npm run test` | Exit 0 through `test:admin-utils` after all final edits, including the new duplicate-feed permission assertion and secretary walk-in suite. |
| `git diff --check` | Exit 0 for tracked changes; Windows line-ending notices only. New untracked components were linted and built. |
| `npm run test:e2e`, `npm run check` | Not run. They start the Clerk-backed development server, which prior automatic approval review rejected. No retry or workaround was attempted. |

## Manual and external checks

- Source inspection: the selected-record panel uses only `type="button"` actions inside the walk-in form, so account connection does not submit visit details; the secretary wrapper omits the capability; the post-registration success card keeps the queue number while the account action runs; only a bound, same-target, server-derived account can enable the attested completion button; the old worklist/navigation remain; the duplicate view contains no merge or decision action.
- Still unverified: signed-in OPD and secretary DOM, live patient sign-in/bind, strict staff MFA, actual physical-ID workflow, pending request completion/refusal without visit, timeout and lost-response behavior in a browser, keyboard/screen-reader announcements, 390px layout, Active/Archived directory interaction and duplicate view, and live Clerk session checks. The prior automatic approval rejection of development startup blocks these checks; local source and API tests are not a substitute.
- No live invitation, provider call, non-local database action, commit, push or deployment occurred.

## Fix round 1 after independent review

- F1 (Part A): `StaffAccountConnection` now keeps the current pairing ID in a ref when an issue response arrives. Polling callbacks check that ID before starting and before applying a preview, error, or cancellation result. The rendered pairing and completion action also require the preview's pairing ID to equal the current pairing ID, so a delayed result for pairing X cannot supply the account preview for newly issued pairing Y. This closes the render/effect-cleanup gap identified in review round 1.
- F2 (Part B): `StaffPossibleDuplicates` now applies only the latest mounted fetch. A current 403 clears both the flags and permission; a delayed older 200 cannot restore protected demographics after that denial.
- The X-to-Y and older-200-to-newer-403 orders were checked against the guards in source. Signed-in browser timing and Clerk session behavior remain unverified because the prior automatic approval review rejected development-server startup.
- After these fixes, `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`, and the full `npm run test` chain each exited 0. The build retained its existing chunk-size warning; `git diff --check` emitted Windows line-ending notices only. Tests used a disposable localhost:5433 database, a test-only JWT secret, and no Clerk or PayMongo keys.

## Notes for independent review

- Review Part A against AC9/AC10 and T6.1/T6.2/T6.4. Verify the staff-only response fields, exact-target preview, selected pending claimant check, no second visit, code lifetime and local clearing, permission failure handling, and strict MFA wrapper. Inspect the new component in full because it is untracked and absent from `git diff`.
- Review Part B against AC16 and T6.3 separately. The duplicate view calls the protected existing feed only when opened, states the 90-day/100-result bounds and no-merge rule, and leaves the directory accessible on 403. Inspect the new untracked view in full.
- The shared worktree contains earlier Plans 2–5 and unrelated patient-question changes. Their files and data were not reset or staged. A clean intermediate Plan 6 commit baseline is unavailable; distinguish this plan's edits from earlier work by the file list and real source.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1 completed with two findings; fixes submitted for round 2.
- Automated acceptance coverage: OPD response and permission boundaries locally; signed-in UI acceptance remains open.
- Escaped defects: unknown.

## Revision-5 follow-up — distinct new-record handoff (2026-10-08)

- Approved basis: spec revision 5, design revision 5, Plan 6 revision 2. The user approved the revised plan on 2026-10-08. The revision-4 review above is historical and does not approve this delta.
- `WalkInRegistrationPage.jsx` carries the server-signed `registrationHandoff` only for a successful NEW registration in transient success-view state. The form is hidden while that success is open so another registration cannot replace the active handoff. Closing the handoff clears its proof from state. Queue number and invitation feedback remain visible.
- `NewRegistrationAccountHandoff.jsx` is the dedicated new-record control. It issues with the signed proof through the existing strict-reverification route, shows the raw five-minute code only in component memory, polls the safe pairing status, and states a connection only after the server returns `CONSUMED`. It offers cancellation when the patient leaves, permits reissue only before the server's 15-minute deadline, and has no physical-ID checkbox or staff Complete action. The server enforces the true deadline; the displayed clock is only guidance.
- `WalkInRegistrationSuccess.jsx` asks the handoff to cancel an unused code before Open the queue or Register another walk-in. If cancellation cannot be confirmed, it warns that the code may remain active until server expiry and requires a deliberate Continue anyway. It does not infer cancellation from the client clock. The prior older-record component remains only for a selected existing record.
- `StaffAccountConnection.jsx` now requires staff's physical-ID attestation before older-record code issuance and sends `physicalIdChecked: true`; it resets that issuance attestation for reissue. The distinct bound-account comparison and final ID/account attestation remain. `staffService.js` passes only the chosen proof or ID attestation to the existing issue API.
- `StaffPatientsPage.jsx` adds the older-record connection panel only for a selected active eligible counter record, inside the existing `PatientDirectoryPage.jsx`/`PatientRecordModal.jsx` selection. This gives pending requests a path without creating a visit. Online and archived records receive no issue control. The existing read-only Possible duplicates view and its permission guard are unchanged.
- No Prisma model, migration, role, permission, enum, relationship, status or persisted field changed in this Plan 6 UI delta. **No new migration is needed.** The signed proof and pairing schema belong to the separately reviewed Plans 3–4.

### Fresh checks

| Check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0 after the final UI edits. |
| `npm run build` | Exit 0 after the final UI edits; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 on the approved disposable localhost:5433 database. |
| `npm --prefix server run test:staff` | Exit 0. |
| `npm --prefix server run test:account-pairing-api` | Exit 0; role, issue, cancellation and rate-limit API cases passed. |
| `npm --prefix server run test:account-connection` | Exit 0; older transfer/refusal/rollback cases passed. |
| `npm run test` | Exit 0 through `test:admin-utils`, including walk-in invitation, automatic transfer and secretary walk-in suites. This run began before the final client-only exit-clock/defensive-display edits; lint and build were rerun afterward. |
| `git diff --check` on tracked Plan 6 client paths | Exit 0; Windows line-ending notices. New untracked components were read directly and linted/built. |

Checks used only the approved disposable local database `eopd_plan4_r5_20261008` on localhost:5433 and a test-only JWT secret; Clerk and PayMongo keys were not used. No database suites ran in parallel. `npm run test:e2e`, `npm run check` and signed-in browser checks were not run because the earlier automatic approval review rejected starting the Clerk-backed development server; no workaround or retry was attempted. Live OPD/secretary role rendering, strict MFA, patient redemption, cancellation during navigation, pending request handling, Active/Archived selection, keyboard and narrow-screen behavior remain unverified. No invitation, external provider call, non-local database change, commit, push or deployment occurred. Fresh independent revision-5 review is required.

### Revision-5 review fix round 1 — permission and directory response ordering

Independent Round 3 requested two UI race fixes. For F1, `StaffAccountConnection.jsx` now versions pending-request reads and invalidates them when a claims or pairing-preview request gets 403. The shared denial path immediately clears pending claimant details, account preview, raw code and ID attestation. A synchronous denied ref stops an old preview or action during React's render/effect gap; a later authorized claims response may restore access only if it is the latest request. Source-level event ordering checked older 200 → newer 403 and preview 403 → delayed claims 200.

For F2, `PatientDirectoryPage.jsx` now versions directory reads, discards stale responses after a search/view change or unmount, and clears selected rows at the filter boundary. `StaffPatientsPage.jsx` additionally requires an active view and a record without an archive marker before mounting the older-record action. Source-level event ordering checked an ARCHIVED response arriving after switching to ACTIVE; it cannot populate the Active list or open the issue panel. These fixes change no server authority, schema or permission policy.

After both fixes, `npm run lint`, `npm run build`, `npm run db:validate`, the complete `npm run test` chain through `test:admin-utils`, and `git diff --check` exited 0. The build retained its existing >500 kB warning. Tests used the same disposable localhost:5433 database sequentially. Signed-in race timing and live Clerk/MFA remain unverified under the earlier startup block. Independent fix review is required; no commit or push occurred.

### Post-Plan-7 minor display fix (2026-10-09)

Plan 7 final review Round 2 found that an open OPD Patients record could retain **Not yet linked** after successful older-record connection until staff manually refreshed. `StaffAccountConnection.jsx` now notifies the owning directory after server-confirmed completion and local pairing/request refresh. `PatientDirectoryPage.jsx` reloads its current directory query and replaces the selected record from that response; `StaffPatientsPage.jsx` passes the callback only to its eligible selected-record panel. The updated record email and eligibility determine the modal contents. Other Walk-ins uses of the optional component callback are unchanged. Expert skills: `sdd-implement`; no matching additional project expert skill was listed for this Plan 6 UI fix.

Checks in this fix round: `npm.cmd run lint`, `npm.cmd run build`, `npm.cmd run db:validate`, and `git diff --check` exited 0. The build retained the existing large-chunk warning, and Git printed line-ending notices only. A fresh disposable local `localhost:5433/eopd_assisted_followup_20261009_1791482590` received all 42 migrations; `npm.cmd run test` then exited 0 through the final server suite. The server tests do not exercise this React refresh callback. Signed-in completion was not repeated in this round; the earlier Plan 7 live check had observed the stale label. `npm.cmd run test:e2e` was not run because its server startup would collide with the running development server on port 4000. No schema, migration, role, permission, status, enum, relationship or persisted field changed, so no new migration is needed. No commit or push occurred. Independent review of this follow-up is requested.
