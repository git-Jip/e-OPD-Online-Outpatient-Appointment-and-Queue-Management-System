---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: Walk-in invitation UI

- Plan: `plan-2-walk-in-invitation-ui.md`
- Part: all phases
- Date: 2026-10-16
- Spec revision: 1

## Summary

The OPD staff walk-in form offers an optional online-account invitation for a new patient or a selected existing unlinked patient. The patient email textbox appears when staff check the offer. The form sends invitation fields only when opted in. The doctor-secretary page does not render the control.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/common/WalkInRegistrationPage.jsx` | Owns invitation state, eligibility, payload, and neutral confirmation; extracts presentation sections to keep the page below 500 lines. |
| `client/src/pages/common/WalkInPatientInformation.jsx` | Renders patient search/intake and the conditional labelled checkbox and required email textbox. |
| `client/src/pages/common/WalkInVisitDetails.jsx` | Preserves the existing visit-details form after extraction. |
| `client/src/pages/opd-staff/StaffWalkInPage.jsx` | Passes the invitation capability to the shared page. |

## Deviation from original wording

The original Plan 2 confirmation text reported whether Clerk sent the email. Clerk can reject addresses already registered or invited, making that result an account-existence leak. The corrected design and plan show a neutral request message instead. The user still gets a queue number even when delivery fails.

## Checks actually run

| Command | Result |
| --- | --- |
| `npm run lint` | Passed after UI edits. |
| `npm run build` | Passed after UI edits; existing large-chunk warning. |
| `npm run test:e2e` | Passed: 33 browser tests after UI edits; none cover an authenticated walk-in form. |
| Line count | `WalkInRegistrationPage.jsx`: 497 lines; extracted files: 319 and 74 lines. |
| `git diff --check` | Passed on edited tracked UI and server files. |

## Manual checks

- Source checked: the checkbox and email input have associated labels; email is `type="email"` and required only when shown. OPD staff pass the capability; doctor secretary does not.
- A browser interaction check was attempted, but no local application server was running (`ERR_CONNECTION_REFUSED`). Keyboard operation and a live Clerk email remain unverified.
- A real patient-owned mailbox and configured Clerk flow are still required before shipping to verify delivery, activation, consent, and unlinked history.

## Notes for review

- `showInvitation` requires either new-patient mode or a selected record marked `hasOnlineAccount === false`. Server code independently skips invitations for already linked records.
- Independent review caught stale duplicate-candidate data after switching to another radio result. `selectedRecord` now matches the current `selectedPatientId` before using a candidate, and the confirmation name uses that same selected record. Lint and build passed again after this fix.
- Invitation input is cleared when eligibility disappears and after successful registration.
- The confirmation intentionally does not echo the email or disclose delivery status.
- Expert skills: none beyond the SDD implementation workflow; the local expert-skill index has no applicable entry.
