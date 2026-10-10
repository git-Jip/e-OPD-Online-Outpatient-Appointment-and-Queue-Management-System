---
artifact: spec
schema: 1
feature: 20261010-staff-payment-history-date
revision: 1
status: spec-approved
risk: standard
---

# Date context in personnel payment history

- Feature id: 20261010-staff-payment-history-date
- Revision: 1
- Status: spec-approved
- Risk lane: standard
- Approved by: user, 2026-10-10
- Related decisions: none

## Problem

The Doctor Secretary and OPD Staff payment workspaces share compact History rows that omit the payment date. The selected receipt shows more detail, but staff must open a row to see its time. A local uncommitted edit adds a generic transaction-date line; it does not distinguish a payment timestamp from a verification-only timestamp.

Facts found in the repository:

- `client/src/pages/common/PaymentWorkspacePage.jsx` renders rows shared by `SecretaryPaymentsPage.jsx` and `StaffPaymentsPage.jsx`; History is limited to verified records by default.
- The same workspace already formats payment timestamps for receipts with `paidAt ?? verifiedAt` and shows `Not recorded` for a missing or invalid date.
- `docs/proposed-project.md` requires compact verified History rows and payment dates in receipts, but does not currently require a date on those personnel History rows.
- The Patient payment history is a separate page and is not rendered by this shared row.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Where should a date appear? | In verified History rows for Doctor Secretary and OPD Staff. | Both roles use the same history row; Current payments and Patient history are separate surfaces. |
| D2 | Which date and label should the row use? | Show `Paid` with the paid date and time when available; otherwise show `Verified` with verification date and time; otherwise show `Date not recorded`. | A verification time must not be represented as the payment time. |
| D3 | What other payment behavior changes? | None: row selection, receipts, filters, amounts, payment actions, and Current rows retain their behavior. | This is read-only context for History. |

## Out of scope

- Adding a date line to the Patient payment history or Current worklist: not requested.
- Changing payment timestamps or gateway reconciliation: persisted truth remains unchanged.
- Changing receipt content, billing states, or payment permissions: the row only displays existing data.

## Acceptance criteria

- AC1: WHEN a verified personnel History row has a paid timestamp, THE SYSTEM SHALL display its local date and time with a `Paid` label.
- AC2: WHEN a verified personnel History row lacks a paid timestamp but has a verification timestamp, THE SYSTEM SHALL display its local date and time with a `Verified` label.
- AC3: WHEN neither timestamp is usable, THE SYSTEM SHALL display `Date not recorded` without inventing a payment date.
- AC4: WHILE viewing Current payments or the separate Patient payment history, THE SYSTEM SHALL keep the existing row presentation.
- AC5: THE SYSTEM SHALL preserve History row selection, receipt details, filters, amounts, and payment actions.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | No payment or authorization action changes. | Read-only row rendering; existing role routes remain. |
| Privacy | No new data category is exposed beyond timestamp already available in the receipt to these roles. | Compare row and receipt data. |
| Accessibility | Date meaning is text, not colour alone, and remains readable at narrow widths. | Signed-in or component-level UI check. |
| Performance | Formatting runs only for visible History rows. | Inspect rendering and build. |
| Observability | Not applicable; no mutation or new event. | Read-only display change. |
| Rollback | Remove the History-only date line without touching receipts or payment data. | Explicit diff. |
| Database | No schema, roles, permissions, statuses, enums, relationships, or persisted-field change. | No migration required. |

## Follow-ups

- None for this row display decision.

## Change log

- 2026-10-10: Spec approved for Doctor Secretary and OPD Staff History rows.
