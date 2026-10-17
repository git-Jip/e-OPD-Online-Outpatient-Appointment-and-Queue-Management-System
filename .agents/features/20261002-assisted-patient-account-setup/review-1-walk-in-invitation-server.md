---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: pass
risk: high-risk
---

# Review 1: Walk-in invitation server

- Plan: `plan-1-walk-in-invitation-server.md`
- Spec: `spec.md` revision 1; design: `design.md`
- Reviewer: independent fresh reviewer agent, 2026-10-16
- Independent from implementation: yes; I changed no application code or tests.
- Baseline: `48b0cc7301e8d5bd1ddc6dd9f4aba934c0c69cee` (`HEAD`). The feature is uncommitted; `staff-flow.test.js` also contained unrelated prior edits, so attribution within that file uses the implementation report and the real working-tree diff.
- Diff scope: `git diff` against `HEAD` for `server/src/common/validators/{walkInSchemas,doctorModuleSchemas}.js`, `server/src/controllers/staffController.js`, `server/src/services/{staffService,walkInService}.js`, and `server/tests/integration/staff-flow.test.js`; new `impl-1-walk-in-invitation-server.md`. Other dirty files in the worktree belong to concurrent features and were not reviewed as Plan 1 changes.
- Expert skills: none beyond `sdd-review`; the local skills index and folder scan contain only workflow skills.

## Round 1 (2026-10-16)

- Scope reviewed: all Plan 1 phases, approved decisions D1-D5, related client signup route, auth guard, staff and secretary routes, and the real diff.
- Verdict: **changes-requested**.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Passed (exit 0). |
| `npm run build` | Passed (exit 0); existing >500 kB chunk warning. |
| `npm run db:validate` | Passed (exit 0); Prisma schema valid. |
| `npm --prefix server run test:staff` | Passed (exit 0); the opt-in/unconfigured, synthetic-account, no-claim, and secretary-rejection assertions ran. |
| `npm --prefix server run test:secretary-walk-in` | Passed (exit 0) when rerun alone. Its first run concurrently with `test:staff` failed at `secretary-walk-in-flow.test.js:316` (`78 !== 77`) because the other suite created a user between global count assertions; this was a test-run collision, not proof of a feature defect. |
| `git diff --check` on the six Plan 1 paths | Passed (exit 0); Git emitted line-ending conversion warnings. |
| Direct `walkInRegistrationSchema.safeParse` probe | `invitePatient:false` with `inviteEmail:"bad"` fails on `inviteEmail`; the same request with a valid address passes. |
| `npm run test`; `npm run test:e2e` | Not run independently in this review. Focused integration coverage above passed; live Clerk delivery and activation also remain unverified. |

### Acceptance

| Criterion | Met? | Evidence / limit |
| --- | --- | --- |
| AC1 (server portion) | **No** | `walkInService.js:243-251,315-317` never checks whether a selected existing patient is unlinked before inviting. The UI offer is Plan 2. |
| AC2 | **Partial** | The no-invite path skips Clerk at `walkInService.js:315`, but `walkInSchemas.js:47` rejects a stale malformed email even with opt-in false. No direct opt-out/no-fields integration assertions were added. |
| AC3 | **Partial** | `walkInService.js:94-99` asks Clerk to invite without handling a password. Privacy defect F1 and failed-attempt audit defect F4 remain. |
| AC4 | **Unverified** | `/signup/*` renders Clerk `<SignUp />` in `client/src/pages/auth/SignUpPage.jsx:101-107`; configured-instance email, username, password, and legal-consent behavior need the plan's manual check. |
| AC5 | **Partial** | `walkInService.js:299,315-343` attempts invitation after transaction and catches Clerk errors, leaving the visit intact; duplicate/existing-address behavior and non-enumerating response are not proved and F1 remains. |
| AC6 | **Yes for this server slice** | `walkInService.js:123-132` preserves the synthetic counter account; `staff-flow.test.js:284-294` checks no Clerk identity and no record claim. Existing auth/claim guard was unchanged. |

AC7-AC16 and the UI portion of AC1 belong to other plans or unchanged existing paths under this plan. The existing record-claim code was not changed.

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T1.1 no invitation fields | Schema defaults at `walkInSchemas.js:46`; no new no-fields integration assertion | **Not proved by the planned test**. |
| T1.2 opt-out with email | `walkInService.js:315`; no new opt-out integration assertion; invalid stale email probe fails | **Not met for malformed stale input**. |
| T1.3 opt-in without email | `staff-flow.test.js:259-265` expects HTTP 400 | Met. |
| T1.4 secretary rejection | `doctorModuleSchemas.js:12-16`; `staff-flow.test.js:298-309` expects HTTP 400 when both fields are present | Met for tested payload; each field alone is untested. |
| T1.5 no staff-known password | `walkInService.js:94-99` sends only email and invitation options to Clerk | Met by code inspection. |
| T1.6 unconfigured failure preserves visit | `walkInService.js:89-90,299-343`; `staff-flow.test.js:267-285` | Met for test-mode skip; real Clerk rejection/timeout not exercised. |
| T1.7 synthetic counter email | `staff-flow.test.js:286-291` | Met. |
| T1.8 no claim or identity link | `staff-flow.test.js:291-297` | Met for test-mode skip. |
| T1.9 success audit row | `walkInService.js:318-333`; the only test path returns before Clerk, so no success audit assertion runs | **Not proved**. |
| T1.10 patient-owned activation | Real Clerk manual check not run | Unverified as planned. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **Blocker** | The generic error string does not prevent account enumeration. Clerk's documented default rejects addresses already in the application or already invited; a fresh address returns `invitationSent:true`, while an existing one returns `invitationSent:false` plus `invitationError`. An OPD staff caller can distinguish those cases by probing. This contradicts the design's privacy rule and the plan's explicit response requirement. | `server/src/services/walkInService.js:94-103,313-343`; [Clerk createInvitation reference](https://clerk.com/docs/reference/backend/invitations/create-invitation) | Make the staff-visible outcome indistinguishable for existing-address/duplicate and new-address cases, without falsely granting access or changing D5. Keep operational detail in a safe audit path; add a controlled Clerk success-versus-duplicate test. If the approved response contract must change, update the plan before implementation. |
| F2 | **Major** | Staff can request an invitation while registering a visit for an existing **already linked** patient, although D1/AC1 restrict assisted setup to a new or selected existing **unlinked** record. No linked-status check occurs before the send. | `server/src/services/walkInService.js:243-251,315-317` | Check the selected patient's account link state before invitation, and add a linked-existing-patient integration case. Keep ordinary visit registration available when invitation is disallowed. |
| F3 | **Major** | Opt-out still validates `inviteEmail`. A stale malformed value rejects the whole walk-in with HTTP 400 although the design says the email is read only when opted in and D3/AC2 protect care when help is declined. The direct schema probe reproduced this. | `server/src/common/validators/walkInSchemas.js:46-47,80-83` | Ignore/strip `inviteEmail` when `invitePatient` is false; validate it only for opt-in. Test declined help with malformed or stale input and show the visit/queue still succeed without invitation. |
| F4 | **Major** | Only successful invitations receive an audit row. Skipped/rejected Clerk attempts, including duplicate conflicts, have no durable initiation/outcome record; if the success audit insert fails, the code merely prints a generic console error and still reports success. This misses the spec's observability requirement to record initiation, available outcome, and failed conflicts. | `server/src/services/walkInService.js:313-337` | Record an attributable, safe invitation attempt/outcome without letting audit failure cancel care. Define and test behavior for Clerk rejection and audit-write failure; never log invitation tokens or full health identity. |
| F5 | **Major** | Plan 1's listed integration coverage is incomplete: no-fields and opt-out requests are not asserted, and test-mode Clerk suppression means the `PATIENT_INVITATION_SENT` path can never execute in the current integration suite. A passing suite therefore cannot establish T1.1, T1.2, or T1.9. | `server/tests/integration/staff-flow.test.js:259-309`; `server/src/services/walkInService.js:87-90` | Add the missing registration cases and a controlled fake/injected invitation client to exercise both success and failure safely under `NODE_ENV=test`, including audit assertions and the privacy outcome. |

### Scope and operational checks

- No schema, migration, auth guard, permission, record-claim service, or local patient-email persistence was introduced by the Plan 1 diff. `walkInService.js` is 345 lines, below the 500-line hard limit.
- The plan's sequencing precondition (`feat/patient-directory-archive` merged) is not met in current `tasks.md` (its Plan 6 is still pending). The user explicitly authorized preserving and integrating pre-existing edits in the shared test/task files. This review did not overwrite them; coordinate final sequencing with that feature before shipping.
- Manual checks still required: with a controlled Clerk instance and patient-owned mailbox, verify actual delivery, invitation-token consumption, username/password and legal consent, unlinked account with no counter history, separate counter record, and later approved claim. No live invitation was sent by this reviewer.
- Next step: `/sdd-implement` fix round for Plan 1, then an independent review. Do not mark Plan 1 approved or start dependent Plan 2 work on the assumption that this server contract is safe.

## Round 2 (2026-10-16)

- Scope reviewed: all Round 1 fixes, corrected design and Plan 1 response contract, the updated real working-tree diff, and unchanged auth/claim boundary.
- Verdict: **pass for Plan 1 implementation and automated evidence**. A controlled live Clerk delivery, activation, consent, no-history, and claim check remains **unverified and required before shipping**. This verdict does not assert that the operational check occurred.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Passed (exit 0) after the final conflict classifier edit. |
| `npm run db:validate` | Passed (exit 0); Prisma schema valid. |
| `npm run build` | Passed (exit 0); existing >500 kB chunk warning. Build ran before the final server-only classifier edit. |
| `npm --prefix server run test:staff` | Passed (exit 0) after the final classifier edit; the expected injected audit-write failure printed one generic console message. |
| `npm run test` | **Failed (exit 1)** in the unrelated `test:payment-qr` suite: one parallel checkout request at `secretary-payment-qr-flow.test.js:1546` returned 500 with a Prisma error. The Plan 1 staff suite was not reached in that chain. No Plan 1 code or test touched payment paths. |
| `npm --prefix server run test:payment-qr` | Passed (exit 0) in isolation immediately after the full-chain failure, supporting a transient payment-suite failure. Another independent full-chain pass was not obtained in this round. |
| `git diff --check` on Plan 1 code/test paths | Passed (exit 0); Git emitted line-ending conversion warnings. |
| Direct `walkInRegistrationSchema.safeParse` probe | Opt-out with a malformed stale email succeeds and strips it; opt-in with a valid email succeeds and retains it; opt-in with malformed email fails. |
| `npm run test:e2e`; live Clerk flow | Not run; no patient-owned test mailbox or configured live verification was supplied. |

### Acceptance and traceability

| Criterion/task | Round 2 evidence | Result |
| --- | --- | --- |
| AC1 server eligibility | `walkInService.js:286-294,341-342` checks the selected account's Clerk link; `staff-flow.test.js:941-990` registers a linked visit and checks the invitation is skipped. The offer itself is Plan 2. | Met for server slice. |
| AC2; T1.1, T1.2, T1.7 | `walkInSchemas.js:82-95` ignores an opted-out email; `staff-flow.test.js:890-934` covers no-fields and stale-email walk-ins without invitation audits; `:328-339` verifies synthetic counter email. | Met. |
| AC3; T1.5 | `walkInService.js:104-115` calls Clerk invitation with email and redirect only; no staff-known password or patient role metadata is supplied. | Met for server slice. |
| AC4; T1.10 | Existing `/signup/*` uses Clerk `<SignUp />`; real configured-instance delivery, mailbox control, username/password, consent, no-history account, and later claim are untested. | Operational verification pending. |
| AC5; T1.6 | `walkInService.js:129-157,358-372` keeps the visit result independent of Clerk send and audit-write failure; `staff-flow.test.js:63-101` exercises accepted/rejected/failed-audit outcomes with identical public values; `:318-335` checks test-mode skip. | Met in automated paths; live Clerk pending. |
| AC6; T1.8 | `staff-flow.test.js:328-345` checks synthetic email, absent `firebaseUid`, and absent record claim; auth guard is unchanged. | Met for invitation action. |
| T1.3 | `staff-flow.test.js:296-303` rejects opt-in without email before registration. | Met. |
| T1.4 | `doctorModuleSchemas.js:12-16` rejects invitation fields; `staff-flow.test.js:343-356` checks secretary HTTP 400. | Met. |
| T1.9 and observability | `walkInService.js:87-95,140-155` classifies known Clerk duplicate/account-exists codes for restricted audit, records sent/failed/skipped outcome with actor and appointment, and never returns that detail; `staff-flow.test.js:63-101` checks classifier, outcome actions, and audit-write failure. | Met in controlled tests. |

### Round 1 findings disposition

| Finding | Disposition |
| --- | --- |
| F1 account-existence response leak | Resolved: only `invitationRequested` is public (`walkInService.js:157,368-372`); accepted and conflict results compare equal in `staff-flow.test.js:76-91`. Restricted audit retains the classified conflict. |
| F2 linked existing patient invitation | Resolved: `invitationEligible` is false for linked existing records, and the linked-patient HTTP case records a skip. |
| F3 declined help blocked by stale email | Resolved: conditional validator strips the address when opted out; HTTP and direct schema checks pass. |
| F4 missing failure/conflict audit | Resolved for a functioning audit store: sent, failed conflict, and skip outcomes have distinct audit actions/reasons; write failure is caught so care remains registered. If the audit store itself fails, no durable row can be created; the generic error log is the documented fallback. |
| F5 missing planned tests | Resolved: no-fields, opt-out, linked skip, test-mode skip, and fake sender/audit outcomes are covered. Live Clerk remains the explicit manual gate. |

### Scope, residual limitations, and next step

- The corrected design and Plan 1 now use `invitationRequested` without disclosing delivery outcome; this brings the plan into line with spec privacy. No spec decision, schema, migration, role/permission, or record-claim service changed. `walkInService.js` remains under 500 lines.
- Minor documentation wording: `design.md:36-38` and `plan-1-walk-in-invitation-server.md:28` say the real email is never written to **any** local row, while both documents explicitly allow it in an audit row. Change those sentences to say “no patient/account row; restricted audit only” before final documentation sign-off.
- The full-chain payment-suite failure is outside Plan 1 and passed in isolation; it is recorded above rather than counted as a passing full suite. Plan 2 UI review may proceed. Before `/sdd-ship`, use an authorized patient-owned mailbox and controlled Clerk instance for the manual activation/consent/no-history/claim check, and resolve the unrelated full-chain payment flake if it recurs.
