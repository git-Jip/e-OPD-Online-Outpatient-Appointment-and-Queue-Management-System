---
artifact: spec
schema: 1
feature: 20261012-staging-access-reliability
revision: 4
status: spec-approved
risk: high-risk
---

# Staging medical-request isolation and reliability follow-up

- Feature id: 20261012-staging-access-reliability
- Revision: 4
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-12 (item 1, bounded two-part scope, and one controlled Doctor invitation)
- Related decisions: none

## Problem

The reviewed Supabase medical-document trial proved Patient ownership and unpaid-release boundaries, but did not directly test a Secretary against a request for another Doctor. During that trial, some Clerk-to-app sign-ins showed a generic error before succeeding on retry, and one document upload reported an error even though the request and private object were saved. The failed HTTP outcomes and server causes were not captured, so neither intermittent symptom has a proven root cause.

Facts found in the code and review:

- `server/src/services/medicalRequestService.js` scopes Secretary lists and review updates by `secretary.assignedDoctorId`; the local integration suite contains an other-Doctor request and a denied Secretary update in `server/tests/integration/secretary-medical-requests-flow.test.js`. That suite has not run in this session and does not prove the hosted staging configuration.
- `server/src/services/adminService.js` links a newly created personnel record to an existing matching verified Clerk identity; if no such identity exists, the normal path sends an invitation. The first proposed extra identity was already a staging Patient. The newly designated address has no development Clerk user or pending invitation, so the user authorized one exact Doctor invitation instead.
- `client/src/contexts/AuthContext.jsx` synchronizes a completed Clerk session with the backend and offers a retry. `server/src/controllers/authController.js` and `server/src/services/authService.js` read Clerk identity and update the local account. The earlier generic error does not distinguish Clerk, database, network, or timing failure.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx` catches upload errors and shows a toast. `server/src/services/medicalRequestService.js` writes the document and bill state, then returns a response. The prior trial recorded saved state after an error toast but did not capture the upload's HTTP status or server error.
- `review-2-protected-boundary-proof.md` in the preceding medical-document feature records the outstanding cross-assignment proof, sign-in symptom, and misleading upload toast.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | How will another Doctor's request be checked? | Use one extra disposable Doctor account, one clearly fictional staging appointment/request, and the existing assigned Secretary. Require both a filtered list and a direct denied update for that foreign request. | The current Secretary can prove the boundary without creating a second Secretary. |
| D2 | How will the extra Doctor identity be created safely? | Send at most one seven-day Clerk Doctor invitation to the exact user-designated address after confirming it has no conflicting development Clerk user, staging role, or pending invitation. The recipient sets the password, verifies the email, accepts the current legal terms, and enrolls authenticator MFA privately. Verify consent from Clerk's legal acceptance timestamp, not only the staging personnel row. Do not relink or convert the existing Patient account. Stop if the address or target does not match. | The user explicitly chose this address and password ownership after the previous candidate proved to be a Patient. |
| D3 | How will intermittent sign-in be handled? | During bounded disposable-role switches, capture sanitized request status and server-side failure category, without credentials or tokens. Fix only an evidenced mechanism; if it does not recur, report it unresolved. | A retry succeeding does not identify the cause. |
| D4 | How will the misleading upload be handled? | Make at most one DEMO replacement upload to an existing unreleased fictional request, inspect request and private-object state before any retry, and capture the HTTP outcome. Fix only an evidenced mechanism; otherwise leave the symptom unresolved. | Prevents duplicate or orphaned documents after an uncertain response. |
| D5 | What staging state remains? | Keep clearly labeled fictional records and restricted delivery evidence; end with the temporary DEMO price rule inactive, private Storage, and zero pending/processing SMS. Keep PhilSMS, application SMTP, and PayMongo disabled; the single authorized Clerk invitation is the only outbound message for this access trial. | Preserves reviewability without real clinical content or money movement. |
| D6 | How should implementation be split? | Complete the independently reviewed bounded sign-in/upload diagnosis first, then run the hosted access trial using the one authorized Doctor invitation. Review the two plans independently. A product fix needs a cause-specific approved plan and regression proof before editing code. | Keeps the evidence-only diagnosis separate from the new identity and access proof. |
| D7 | May the locally reproduced Prisma sign-in transaction timeout be fixed before another hosted preflight? | Yes. Replace only the Clerk account-sync interactive transaction with an atomic batch transaction, and prove the timeout difference and rollback locally before another staging preflight. The earlier hosted 500 remains unattributed until a correlated failure or successful hosted verification is recorded. | The local runtime reproduced `P2028` at about 5.5 seconds; the same delay succeeded in a batch transaction. The user directed a code-first repair on 2026-10-13. |

## Out of scope

- Real patient or clinical content, production data, deployment, payment, live SMS, application SMTP, and any Clerk invitation beyond the one authorized Doctor invitation.
- Changing role, permission, MFA, storage, or database schema policy merely to make a test pass.
- A generic retry loop or message change presented as a root-cause fix without a reproduced failure.
- Committing or pushing: not requested for this follow-up.

## Acceptance criteria

- AC1: BEFORE a hosted write, THE TRIAL SHALL verify the exact staging project, TLS and hostname, designated address and absence of conflicting identities or pending invitations, existing fixtures, private bucket, disabled application providers, and pending SMS state. Before protected Doctor access, it shall verify the invited identity's email, current consent, and authenticator MFA.
- AC2: WHEN the fictional second-Doctor request exists, THE SYSTEM SHALL show the existing Secretary's own assigned-Doctor requests while excluding that request from the Secretary list.
- AC3: WHEN the existing Secretary directly attempts to review the second-Doctor request, THE SYSTEM SHALL deny it without changing the foreign request or creating a notification.
- AC4: IF the designated address matches an existing staging role, conflicting Clerk identity or invitation, or the wrong target, THEN THE TRIAL SHALL stop before personnel creation or invitation. If the invited identity lacks verified email, current Clerk legal acceptance, or MFA, the trial shall stop before protected Doctor access.
- AC5: WHEN disposable accounts sign in during the diagnostic trial, THE TRIAL SHALL record success or a sanitized failure classification and SHALL never attribute an account to the wrong role; an unreproduced intermittent error remains explicitly unresolved.
- AC6: WHEN the Doctor makes the one DEMO upload, THE TRIAL SHALL record its HTTP outcome and read back the exact request/object state before a retry decision; no duplicate or orphaned private object may be accepted as a passing result.
- AC7: IF a sign-in or upload failure is reproduced with a credible mechanism, THEN a cause-specific approved plan SHALL supply a fix and regression check while preserving Clerk MFA, role checks, and document ownership; otherwise no product change is claimed.
- AC8: WHEN the trial ends, THE SYSTEM SHALL retain only labeled fictional staging records, leave the DEMO price rule inactive and Storage private, have zero pending/processing SMS, remove any local diagnostic probe, and stop the trial processes.
- AC9: WHEN the Administrator creates the fictional extra Doctor, THE TRIAL SHALL send at most one Clerk invitation to the exact user-designated address, confirm its outcome by readback before any retry, and let the recipient set the password privately.
- AC10: IF the invited Doctor cannot complete onboarding in this trial, THEN THE TRIAL SHALL stop before creating an appointment or request, disable the fictional staging Doctor access and revoke any pending invitation after exact-state readback, preserve the audit record, and send no replacement invitation without a new decision.
- AC11: WHEN the account-sync transaction is changed, THE SYSTEM SHALL preserve atomic token/session invalidation and user update, pass an isolated Doctor sign-in regression, and avoid the reproduced five-second interactive transaction timeout; the historical hosted 500 SHALL NOT be claimed fixed without hosted evidence.

Acceptance IDs are stable. AC7 is conditional: a diagnostic report can pass its evidence task while the product symptom remains open if no cause is established.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Preserve exact Clerk identity, personnel MFA, Secretary assignment, and protected API checks. | Signed-in roles, direct 404 or equivalent scoped denial, unchanged foreign request. |
| Privacy | Use DEMO-only records and PDF; omit email, tokens, phone, passwords, and document bytes from reports. | Sanitized report and diff inspection. |
| Accessibility | Existing UI and sign-in controls remain usable; no new UI is assumed. | Role walkthrough if a product fix later changes UI. |
| Performance | Observe upload elapsed time and response category without claiming a timeout cause from state alone. | Bounded request trace. |
| Observability | Distinguish HTTP failure from a client refresh/toast failure after success. | Sanitized network/server classification and state readback. |
| Rollback | Stop on wrong target, identity mismatch, unexpected invitation, or unauthorized success; inspect state before retrying. | Preflight, exact IDs, audit and final state. |

## Follow-ups

- If the extra Doctor invitation cannot be safely issued or accepted, keep hosted proof pending; disable the incomplete fictional personnel access and revoke any pending invitation after exact-state readback. Do not convert an existing Patient or send another invitation without fresh evidence and authorization.
- If either intermittent error does not recur, retain it as an open defect and specify a later reproduction strategy instead of declaring it fixed.
- Production migration and deployment have their own readiness gates.

## Change log

- 2026-10-12: Scope approved by the user for a bounded second-Doctor staging check and evidence-led sign-in/upload diagnosis.
- 2026-10-12: Revision 2 changes D6 only. The user directed Plan 2 to proceed now; the hosted Secretary access proof remains open. Plan 1 and Plan 2 were revalidated against this order without changing their test boundaries or acceptance criteria.
- 2026-10-12: Revision 3 changes D1, D2, D5, D6, AC1, and AC4 and adds AC9. After the proposed extra identity proved to be a staging Patient, the user designated a different address and explicitly authorized one Doctor invitation so they can set the password privately. All other invitations remain out of scope.
- 2026-10-12: Reviewer follow-up on revision 3 adds AC10 and clarifies that Clerk's legal timestamp, rather than the prepopulated staging personnel field, proves consent before protected Doctor access.
- 2026-10-13: Revision 4 adds D7 and AC11. The user approved a locally reproduced timeout repair before another staging preflight; this does not attribute the historical hosted 500.
