---
artifact: spec
schema: 1
feature: 20261012-secretary-next-up-staging-sms
revision: 1
status: spec-approved
risk: high-risk
---

# Secretary next-up correction and controlled staging queue SMS

- Feature id: 20261012-secretary-next-up-staging-sms
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-12, through the scope and test-flow confirmations
- Related decisions: none

## Problem

In the Supabase staging clinic trial, the Secretary dashboard named queue number 2 as “Next up” while the Secretary board correctly named number 1. The dashboard selects the first waiting appointment from a list sorted by appointment creation time, not by the queue board position. The same trial created a failed third-place SMS for a non-deliverable staging contact; changing that contact cannot create a fresh event because each queue entry has a unique SMS key. A separate, controlled staging event is needed to prove provider and handset delivery.

Facts found in the code and project:

- `.agents/features/20261012-supabase-staging-clinic-flow/review-1-clinic-flow.md` records the observed dashboard mismatch, three retained fictional walk-ins, one failed third-place SMS, and zero pending SMS.
- `server/src/services/doctorModuleService.js` returns today's appointments by newest creation time and adds `queue.boardPosition` from the canonical board order.
- `client/src/pages/doctor-secretary/SecretaryQueuePage.jsx` sorts by board position and queue number before choosing the first waiting entry. `SecretaryDashboard.jsx` currently finds the first waiting entry without sorting.
- `server/src/services/smsService.js` creates one `sms:queue-near:<queue-id>` event when the third active board entry is waiting; duplicate keys are skipped, and dispatch requires PhilSMS configuration.
- `server/src/services/doctorModuleService.js` allows the assigned Secretary to skip a waiting entry and reevaluates the third-place SMS candidate afterward.
- `docs/proposed-project.md` limits SMS to third-place queue alerts and doctor cancellations, and requires an approved sender, credits, and a valid Philippine mobile number for delivery.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What should “Next up” mean? | The Secretary dashboard shall select the same first waiting entry in `queue.boardPosition` order as the Secretary queue board, retaining “Now serving” precedence. | The dashboard and board must identify the same patient even when appointment response order differs. |
| D2 | Which live SMS check follows the fix? | Run one new third-place queue alert in isolated Supabase staging. Do not repeat the already verified local SMS test or test doctor cancellation in this slice. | This exercises the unverified staging path with one bounded external message. |
| D3 | How is a fresh event made? | Create one clearly fictional fourth walk-in with the user's controlled Globe number, then skip fictional `Demo QueueOne` (#1) so the new entry becomes third in active board order. Retain the existing failed SMS record unchanged. | A new queue ID yields a fresh unique key without resetting or resending the old event. |
| D4 | What safety checks precede sending? | Verify the exact staging target and TLS, the four queue entries and order, only the intended deliverable contact, zero pending/processing SMS, correct sender approval and credits, and the exact controlled recipient before enabling PhilSMS. Stop on any mismatch. | An old pending item or a different recipient could produce an unintended external message. |
| D5 | What counts as delivery proof? | Verify one new outbox event and no duplicate, one PhilSMS delivery record, and the user's private confirmation that one text arrived on their Globe handset. Report each layer separately if one fails. | Provider acceptance alone does not establish handset delivery. |
| D6 | What remains afterward? | Replace the Globe number on the new fictional staging record with a non-deliverable test number, stop the SMS-enabled staging app, retain the fictional visit and delivery record, and verify zero pending/processing SMS. | Prevents later staged queue actions from texting the user's phone. |
| D7 | Which environment and services? | Use only the local branch app connected to isolated Supabase staging and the intended PhilSMS account. Keep production, local source data, SMTP, payments, and remote documents out of the trial. | Contains the blast radius. |
| D8 | May the delivery records retain the controlled number? | Keep the staging SMS delivery record and PhilSMS report as restricted test evidence, even though they retain the Globe number. Omit the number from project reports and chat. | Preserves delivery proof while making the retention explicit. |

## Out of scope

- Doctor-cancellation SMS, additional recipients, repeated sends, or load testing: one queue event is the agreed staging check.
- Changes to canonical queue ordering, queue status rules, SMS deduplication or retry rules, schema, roles, or permissions: the dashboard must consume existing board position.
- Production migration, deployment, local clinical-data copying, and production credentials.
- Committing or pushing the branch.

## Acceptance criteria

- AC1: WHEN today's appointments arrive in a different order from their queue board positions, THE SYSTEM SHALL show the first waiting board entry as the Secretary dashboard's “Next up” patient.
- AC2: WHEN a patient is serving, THE SYSTEM SHALL continue to show “Now serving” ahead of a waiting patient's “Next up” label.
- AC3: WHEN the staged delivery trial begins, THE SYSTEM SHALL verify the staging project, certificate/hostname, actual queue order, outbox state, intended recipient, sender approval, and credits before any live SMS-enabled queue action.
- AC4: IF the preflight finds a different recipient, an unreviewed pending/processing SMS, an unapproved sender, insufficient credits, or an unexpected queue state, THEN THE SYSTEM SHALL stop without enabling delivery or advancing the queue.
- AC5: WHEN one fictional fourth walk-in is registered, THE SYSTEM SHALL show four distinct active queue entries with the new entry fourth and no new live SMS to it yet.
- AC6: WHEN fictional queue number 1 is skipped once, THE SYSTEM SHALL place the new fictional entry third and create exactly one new unique third-place SMS event for that entry.
- AC7: WHEN the new event is dispatched, THE SYSTEM SHALL record its actual outbox/provider result without resetting, retrying, or changing the earlier failed event.
- AC8: WHEN the provider reports delivery, THE TRIAL SHALL also obtain the user's private yes/no handset confirmation before claiming end-to-end success.
- AC9: WHEN the trial ends, THE SYSTEM SHALL replace the controlled number on the new fictional record with a non-deliverable value, stop SMS-enabled local processes, and show zero pending/processing staging SMS.
- AC10: THE TRIAL SHALL record non-secret aggregate staging/local before-and-after evidence and leave unrelated production and local source records unchanged within the checked scope.
- AC11: IF any write or send has an uncertain result, THEN THE TRIAL SHALL inspect exact persisted state before any retry and shall not blindly repeat a queue action or message.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Fixed staging target, strict TLS, verified staff session, server-only PhilSMS token, sender approval and credit preflight. | Non-secret preflight and protected UI checks. |
| Privacy | Only one user-controlled Globe number is temporarily deliverable; its staging SMS and PhilSMS delivery records remain. Never put it or credentials in project artifacts or chat. | Recipient classification before send and masked/no-number report. |
| Accessibility | Dashboard label remains readable; no interaction or status semantics change. | Targeted UI check. |
| Performance | One new visit and one expected SMS event; no throughput claim. | Count deltas. |
| Observability | Compare board/dashboard, queue/outbox uniqueness, provider status, and handset result separately. | Focused regression proof and trial report. |
| Rollback | Stop the launcher on mismatch; do not delete or reset provider/outbox evidence. Replace the number and record partial state after an interrupted trial. | Cleanup and final state check. |

## Follow-ups

- Doctor-cancellation staging SMS may be tested separately if needed; it was already delivered in the earlier local test.
- A production SMS readiness decision still needs deployment configuration and production sender/account verification.

## Change log

- 2026-10-12: user approved the dashboard fix, one fresh fictional staging queue SMS, handset check, post-test Patient profile number replacement, and retention of restricted delivery records.
