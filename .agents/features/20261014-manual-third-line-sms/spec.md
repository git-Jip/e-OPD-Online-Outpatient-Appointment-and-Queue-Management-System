---
artifact: spec
schema: 1
feature: 20261014-manual-third-line-sms
revision: 1
status: spec-approved
risk: standard
---

# Manual third-in-line SMS

- Approved by: user, 2026-10-14 (permanent manual workflow)

## Problem

The secretary queue board already has a near-turn notification button, but queue mutations also enqueue a third-in-line SMS automatically. This can text a patient without a staff action. The desired permanent workflow is for the assigned doctor secretary to choose when to send that alert.

## Decisions

| ID | Decision | Reason |
| --- | --- | --- |
| D1 | Only the assigned doctor secretary's explicit near-turn button may enqueue a third-in-line SMS. | The user chose a permanent manual workflow. |
| D2 | The server must recheck that the selected queue entry is currently waiting in third place before enqueueing. | The line can move between rendering and clicking. |
| D3 | Retain one SMS event per queue entry, existing outbox delivery behavior, and doctor-cancellation SMS. | A repeated click must not produce a duplicate text; cancellation remains a separate event. |

## Out of scope

- Changing queue order, patient ranking, roles, permissions, or doctor-cancellation delivery.
- Sending a real SMS as part of code verification.
- Production deployment or database writes.

## Acceptance criteria

- AC1: WHEN assignment, cancellation, expiry, priority review, queue status, or session status changes the line, THE SYSTEM SHALL NOT enqueue a third-in-line SMS by itself.
- AC2: WHEN the assigned doctor secretary clicks the near-turn action for a waiting entry that is currently third, THE SYSTEM SHALL create one SMS outbox event and the associated in-app notice and audit record.
- AC3: IF the selected entry is no longer third or has already received its queue alert, THEN THE SYSTEM SHALL reject another send without a duplicate SMS or in-app notice.
- AC4: THE SYSTEM SHALL retain doctor-cancellation SMS and the existing canonical queue-order check.
- AC5: THE UI and patient-facing copy SHALL describe manual sending accurately and avoid claiming provider delivery before confirmation.

## Checks

- Test no automatic outbox insertion after queue assignment and movement; test one click, repeated click, stale position, and doctor cancellation.
- No schema or migration is expected because the existing SMS outbox, unique event key, and audit record are reused.
