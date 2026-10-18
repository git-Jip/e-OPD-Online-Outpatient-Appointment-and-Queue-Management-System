---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: pass
risk: high-risk
---

# Review 2: Walk-in invitation UI

- Plan: `plan-2-walk-in-invitation-ui.md`
- Spec: `spec.md` revision 1; design: `design.md`
- Reviewer: independent fresh reviewer agent, 2026-10-16
- Independent from implementation: yes; I changed no application code or tests.
- Baseline: `48b0cc7301e8d5bd1ddc6dd9f4aba934c0c69cee` (`HEAD`). The feature is uncommitted; unrelated concurrent edits are present in the worktree.
- Diff scope: tracked diff for `client/src/pages/common/WalkInRegistrationPage.jsx` and `client/src/pages/opd-staff/StaffWalkInPage.jsx`; full contents of the new `client/src/pages/common/WalkInPatientInformation.jsx` and `WalkInVisitDetails.jsx`; unchanged `SecretaryWalkInPage.jsx` and staff search response checked for integration.
- Expert skills: none beyond `sdd-review`; the local skills index and folder scan contain only workflow skills.

## Round 1 (2026-10-16)

- Scope reviewed: all Plan 2 phases, corrected confirmation contract, approved D1-D3, the real diff, and the linked/unlinked selection transition after the implementer's fix.
- Verdict: **pass for the code and automated Plan 2 gates**. The required live browser, keyboard, and patient-owned mailbox checks have **not** run and remain gates before shipping. This is not a claim that invitation delivery or accessibility was manually verified.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `npm run lint` | Passed (exit 0) after the selected-record fix. |
| `npm run build` | Passed (exit 0) after the fix; Vite reported its existing >500 kB chunk warning. |
| `git diff --check -- client/src/pages/common/WalkInRegistrationPage.jsx client/src/pages/opd-staff/StaffWalkInPage.jsx` | Passed (exit 0); Git emitted a line-ending conversion warning. The two new files are untracked and therefore are not covered by this command. |
| Source/line-count inspection | `WalkInRegistrationPage.jsx` is 497 lines, below the 500-line hard limit; extracted files are 319 and 74 lines. Checkbox, required email input, capability gating, and neutral confirmation were inspected. |
| Browser/manual checks | Not completed. The implementer attempted browser interaction, but the local app returned `ERR_CONNECTION_REFUSED`; this reviewer did not establish an authenticated OPD staff/secretary browser session or send a live Clerk invitation. |

The full `npm run test` chain is a Plan 1/server gate, not a Plan 2 UI gate. My Plan 1 review records a failing unrelated payment-QR parallel-checkout test and its passing isolated rerun; the implementer independently saw the full-chain failure recur. No client test runner exists in this repository.

### Acceptance

| Criterion | Result | Evidence and limit |
| --- | --- | --- |
| AC1, Plan 2 UI slice | Code met; manual pending | `StaffWalkInPage.jsx:10-17` grants the capability; `WalkInRegistrationPage.jsx:114-121` offers it for new or selected unlinked records; `WalkInPatientInformation.jsx:281-315` renders the optional checkbox and conditional email input. An actual walk-in registration through the browser was not run. |
| AC2 and D3, UI preservation | Code met; manual pending | `WalkInRegistrationPage.jsx:298-306` omits both invitation fields when unticked, and `:307-321` keeps the normal queue confirmation/reset path. The server flow is covered in Plan 1; a real unticked UI submission was not run. |
| AC3 and D2, UI slice | Code met; manual pending | `WalkInPatientInformation.jsx:287-315` asks for an email only, with the exact patient-owned credential guidance; no password field is added. Live Clerk activation remains a separate operational check. |
| AC5 and privacy, UI slice | Code met; manual pending | `WalkInRegistrationPage.jsx:307-310,391-396` uses only `invitationRequested` to display the neutral text. No actual send outcome or address is echoed. The server owns failure handling. |

AC4 and AC6 depend on configured Clerk/auth and record-claim behavior; AC7-AC16 belong to later plans or unchanged existing flows. This Plan 2 review does not claim them.

### Traceability

| Task | Evidence | Result |
| --- | --- | --- |
| T2.1 optional offer | `WalkInPatientInformation.jsx:281-315`; checkbox starts false in `WalkInRegistrationPage.jsx:34-40` | Code met; manual unticked visit pending. |
| T2.2 no staff credentials | `WalkInPatientInformation.jsx:287-315`; no credential field in payload at `WalkInRegistrationPage.jsx:298-306` | Met by source inspection; patient-owned activation pending. |
| T2.3 keyboard/labels | Checkbox and email input are nested in their text labels at `WalkInPatientInformation.jsx:283-309`; both are native focusable inputs | Association met by source inspection; keyboard tab/toggle behavior not manually verified. |
| T2.4 no invitation when unticked | Conditional payload at `WalkInRegistrationPage.jsx:298-306`; clearing on uncheck at `:280-286` | Code met; browser request observation pending. |
| T2.5 unconfigured Clerk | Neutral confirmation at `WalkInRegistrationPage.jsx:391-396`; Plan 1 server test covers visit success on skip | Code met; browser confirmation pending. |
| T2.6 secretary DOM exclusion | `allowPatientInvitation` defaults false at `WalkInRegistrationPage.jsx:56`, only `StaffWalkInPage.jsx:16` supplies it, and `SecretaryWalkInPage.jsx:27-39` does not | Met by render-path inspection; secretary DOM inspection pending. |

### Findings

No remaining blocker, major, or minor code finding in this Plan 2 diff. The first review pass found that a duplicate-candidate selection could leave stale `selectedPatient` data when a different radio search result was chosen. The implementer fixed `WalkInRegistrationPage.jsx:114-117` to use the candidate only while its ID matches `selectedPatientId`, and reused that selected record for the confirmation name at `:294-297`. The current source resolves the linked/unlinked transition correctly; the live interaction remains to be checked.

### Scope and operational gates

- The UI diff stays within Plan 2: the shared page was extracted, the OPD staff page grants the capability, and the secretary page is unchanged. No client test dependency, raw Tailwind color family, password control, resend/revoke control, or server auth change was introduced by this plan.
- The new email field is intentionally revealed only after the staff member checks **Offer this patient an online account**. For an existing record, it is offered only when the selected record is unlinked. This follows D1 and the approved Plan 2; the original screenshot's missing always-visible field is therefore resolved through an explicit patient opt-in control.
- Before shipping, complete the plan's manual OPD staff unticked and ticked registration, real patient-owned inbox and Clerk activation, neutral confirmation, secretary DOM absence, and keyboard-only checkbox/email path. Plan 1 also requires legal-consent, unlinked-history, and later approved-claim verification. These checks have not been observed by this reviewer.
- The recurring full-chain payment-QR failure and the unrelated dirty worktree should be resolved or isolated before treating the feature as fully release-ready. No payment or unrelated files were edited in this review.
