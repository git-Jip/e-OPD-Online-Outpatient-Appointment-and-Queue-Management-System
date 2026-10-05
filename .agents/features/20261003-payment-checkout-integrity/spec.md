---
artifact: spec
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 2
status: spec-approved
risk: high-risk
---

# Payment checkout integrity

- Feature id: 20261003-payment-checkout-integrity
- Revision: 2
- Status: spec-approved
- Risk lane: high-risk (money, gateway callbacks, and a database migration)
- Approved by: user, 2026-10-03 (revision 2 settlement method confirmed)
- Related decisions: `.agents/decisions/0001-payment-release-reverification-exceptions.md` (accepted; unchanged)

## Problem

A posted bill can show a discounted amount due while PayMongo checkout receives the undiscounted line-item total. The app keeps only the latest hosted checkout on the payment record, so a replaced session can remain payable and a late callback can be applied to a changed bill or a cash payment. Bill and payment review changes can also commit before their required audit entry is written. These are confirmed code paths; the resulting external charges have not been reproduced against a live PayMongo account.

Facts found in the code:

- `server/src/services/staffOperationsService.js:212-257` sets `amountDue` to subtotal less discount but stores line items totaling the undiscounted subtotal. `server/src/services/paymentService.js:104-115,990` sends those line items to PayMongo rather than the net amount due.
- `server/src/services/paymentService.js:926-1045` creates a new checkout without retiring any previous session, then replaces the one checkout ID on `PaymentRecord`; `server/prisma/schema.prisma:741-785` has no checkout history.
- `server/src/services/paymentService.js:1131-1155` clears the local checkout ID when cash is selected without expiring the remote session. `server/src/services/staffOperationsService.js:416-445,598-627` cancels an active QR before a bill change or clinic-received payment but clears a hosted checkout without expiring it.
- `server/src/services/paymentService.js:1208-1254` can associate a gateway event through `metadata.payment_record_id` after the current checkout ID changes. `server/src/services/paymentService.js:309-396` applies a paid event against the current bill using `paidAmount >= amountDue`; it does not require a matching historical checkout, amount snapshot, or currency.
- `server/src/services/staffOperationsService.js:428-535,610-720,746-791` commits bill or review changes, then writes the audit entry outside that transaction. In contrast, `server/src/services/paymentService.js:334-394` already keeps a gateway-paid state change and its audit entry in one transaction.
- `server/src/services/staffOperationsService.js:280-320` scopes the secretary payment list to the assigned doctor. `client/src/pages/common/PaymentWorkspacePage.jsx` renders the existing secretary payment workspace.
- `docs/proposed-project.md:146` currently says a gateway payment is verified when the amount *covers* the posted amount due. That wording must be updated to the exact checkout amount and currency rule approved for this fix before implementation.
- `server/prisma/schema.prisma:159-164,741-751` requires a payment method of
  `CASH`, `CARD`, `E_WALLET`, or `ONLINE`; none accurately describes a bill
  settled entirely by discount with no money received.

## Reproduction and expected behavior

- Environment: current code paths with a configured PayMongo test gateway or gateway stub. Live-gateway behavior is unverified in this spec.
- Discount case: post a PHP 750 bill with a PHP 50 discount and line items totaling PHP 750, then start hosted checkout. Code inspection shows a PHP 700 local amount due but a PHP 750 checkout payload. The checkout should request exactly PHP 700.
- Superseded-checkout case: start hosted checkout, then choose cash, edit the posted bill, record clinic-received payment, or start another checkout. The local record can forget the first session without expiring it; its paid event can later target the same payment record. The old session should first be confirmed expired or settled, and a late payment must not rewrite the current bill.
- Audit case: make a bill or secretary review change while audit creation fails. The present ordering can leave the change committed without an audit entry. The local state change should roll back.

## Root-cause evidence

- `server/src/services/paymentService.js:104-115`: checkout line items omit the stored discount.
- `server/prisma/schema.prisma:755-762`: checkout and callback identifiers live only on the mutable payment record.
- `server/src/services/paymentService.js:1023-1041,1139-1155` and `server/src/services/staffOperationsService.js:429-465`: checkout references are overwritten or cleared without retiring the remote session.
- `server/src/services/paymentService.js:1218-1233`: metadata can match the payment record even when a checkout is no longer current.
- `server/src/services/staffOperationsService.js:535,720,791`: required audit writes follow the committed state changes.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What amount should hosted checkout charge? | Charge the posted, discounted `amountDue` in PHP as a positive net checkout item. Keep the detailed subtotal, line items, and discount on the e-OPD bill and receipt. | The gateway must collect the price shown to the patient; PayMongo checkout does not provide a supported negative discount item for this flow. |
| D2 | What if the posted amount due is zero? | Do not create a PayMongo checkout or claim money was received. Automatically settle a posted bill with positive subtotal fully offset by discounts as verified with PHP 0 received, a distinct `FULL_DISCOUNT` payment method, and an audit entry, so an otherwise eligible medical request can be released. | A zero-value gateway checkout cannot collect money, and Cash or Online would falsely describe a full discount. |
| D3 | What happens before cash choice, bill edit, clinic-received payment, or replacement checkout? | Confirm every active hosted checkout has expired at PayMongo first. A checkout confirmed paid must be applied to the still-eligible unchanged bill or retained as an exception; a paid exception blocks the conflicting change until the assigned secretary marks it reviewed with a required note after outside-app handling. Payment in progress or an uncertain gateway state remains blocked. Existing eligibility rules still block edits to a verified bill. | Clearing a local ID does not stop a remote checkout from accepting money, and a paid exception must be acknowledged before another bill action. |
| D4 | How are superseded sessions tracked? | Add the user-approved small Prisma checkout-history table and migration, plus the separately approved `FULL_DISCOUNT` payment method. Retain each checkout's payment-record link, gateway identifiers, expected amount/currency, lifecycle, and paid or reconciliation evidence. Preserve currently stored sessions during migration; treat any unprovable old amount as uncertain. | A mutable single checkout ID cannot safely identify older payments or prevent duplicate handling; the discount settlement needs an honest method. |
| D5 | What happens to a late or mismatched paid checkout? | Preserve it as pending reconciliation without applying it to the current bill. Match gateway evidence to the specific historical checkout, and treat an unexpected amount or currency as a mismatch even if the amount is higher. | A changed bill, cash receipt, or mismatched charge must not be silently overwritten or verified. |
| D6 | Who sees payment exceptions? | Show pending hosted-checkout reconciliation in the assigned doctor's secretary Payments workspace, with enough bill, checkout, gateway amount/currency, time, and reason details for staff follow-up. Administrators can inspect the audit trail. | Secretaries manage payment exceptions; scope must remain tied to the assigned doctor. |
| D7 | What if a required payment audit write fails? | Roll back the corresponding local payment, checkout-history, bill, or review state change. If PayMongo has already changed external state, keep local handling fail-closed and reconcile it on retry. | A financial change without its required audit record is not acceptable, while a remote gateway action cannot be rolled back by a database transaction. |
| D8 | How should repeated gateway evidence behave? | Webhooks and status polling are idempotent for a checkout and gateway payment; concurrent checkout requests cannot leave two usable active sessions for the same bill. | Gateway retries and simultaneous requests must not produce duplicate credit, notices, or conflicting checkouts. |
| D9 | What existing behavior stays? | Keep signed gateway confirmation, posted-bill eligibility, patient ownership, secretary assignment, active-QR conflict rules, same-tab hosted checkout and return, the approved no-extra-reverification payment exception, and the existing secretary review policy for other exceptional payments. | This fixes checkout integrity without reopening the approved payment-release or QR workflow decisions. |
| D10 | How does staff close a reconciliation item? | The assigned doctor secretary may mark it reviewed only with a required note after handling the money outside e-OPD. Preserve the item and audit the closure; do not automatically refund, credit, or alter the current bill. A reviewed paid exception no longer blocks an otherwise eligible later bill change or payment choice. | Staff need a record of follow-up and a safe way to resume work without an unapproved financial adjustment. |

## Out of scope

- Automated refund, credit, write-off, or transfer of an unmatched gateway payment: the user has not chosen a financial resolution policy. Staff may document handling and close the reconciliation item without moving money in e-OPD.
- Letting the existing secretary Verify action apply a stale or mismatched hosted payment to the current bill: that would defeat D5.
- Changes to QR Ph lifecycle beyond preserving its existing conflict and cancellation rules: this history table is for hosted checkout sessions.
- Changes to the doctor, secretary, or OPD staff consultation-diagnosis rules: the user chose to keep the current OPD staff exception.
- Changes to medical-request document release eligibility or the accepted Clerk reverification exception.
- Production payment, refund, or database operations during implementation and review.

## Acceptance criteria

- AC1: WHEN a patient starts hosted checkout for a posted bill with a positive discounted amount due, THE SYSTEM SHALL request exactly that amount in PHP from PayMongo and show the same amount to the patient while retaining the local bill breakdown.
- AC2: WHEN a posted bill has zero amount due, THE SYSTEM SHALL create no hosted checkout, request no gateway charge, and present no payment as received.
- AC3: WHEN a hosted checkout is created, THE SYSTEM SHALL durably retain its bill link, expected amount and currency, gateway session ID, and lifecycle even if a later checkout replaces it.
- AC4: WHEN the checkout-history migration is applied, THE SYSTEM SHALL preserve existing locally stored hosted checkout references and route paid events with an unprovable original amount or currency to reconciliation rather than automatic bill verification.
- AC5: WHEN cash selection, bill editing, clinic-received payment recording, or replacement checkout is requested for a bill with an active session, THE SYSTEM SHALL confirm that session's gateway expiry before changing the bill or payment choice.
- AC6: IF the gateway reports payment in progress, paid, or an uncertain expiry outcome during a conflicting request, THEN THE SYSTEM SHALL reject that request with a clear pending-payment message until the specific session is resolved under D3.
- AC7: WHEN a confirmed paid event matches the current eligible checkout's immutable bill amount and PHP currency, THE SYSTEM SHALL apply it once to the corresponding bill and record the gateway identifiers and audit evidence.
- AC8: IF a confirmed paid event belongs to a superseded checkout, an already changed or clinic-paid bill, or a checkout whose paid amount or currency does not match its expected values, THEN THE SYSTEM SHALL retain that event as pending reconciliation without changing the current bill's amount paid, method, status, or verification.
- AC9: WHEN a signed webhook or authenticated status check repeats the same gateway event or payment, THE SYSTEM SHALL leave the bill and reconciliation record with one economic result and no duplicate patient notification.
- AC10: WHEN simultaneous checkout or bill-change requests race, THE SYSTEM SHALL preserve at most one usable active hosted checkout for the bill.
- AC11: WHEN an assigned doctor secretary opens Payments, THE SYSTEM SHALL show that doctor's pending checkout reconciliation items with patient and bill context, gateway amount and currency, session or payment reference, event time, and reason.
- AC12: IF a user is outside the assigned secretary scope, THEN THE SYSTEM SHALL withhold other doctors' reconciliation items and all gateway secrets.
- AC13: IF a required audit entry cannot be written, THEN THE SYSTEM SHALL roll back the related local payment, bill, checkout-history, or secretary-review change and report failure.
- AC14: IF PayMongo creates or expires a session but local history cannot be updated, THEN THE SYSTEM SHALL withhold any new payment URL or conflicting bill action until the external outcome can be traced and reconciled.
- AC15: THE SYSTEM SHALL continue enforcing posted-bill, patient ownership, secretary assignment, signed gateway confirmation, active QR conflict, same-tab checkout return, and approved payment reverification-exception rules.
- AC16: THE SYSTEM SHALL update the project requirements and affected patient and secretary payment documentation with the net charge, zero-balance settlement, checkout expiry, and reconciliation rules before implementation.
- AC17: WHEN a bill with a positive subtotal is posted with a full discount and PHP 0 due, THE SYSTEM SHALL mark that bill verified with PHP 0 received, method `FULL_DISCOUNT`, and an audit entry, without presenting it as money received from the patient.
- AC18: WHEN the assigned doctor secretary closes a pending checkout reconciliation item after handling the money outside e-OPD, THE SYSTEM SHALL require a note, retain the item as reviewed, and audit the closure without changing the current bill.
- AC19: IF a reconciliation closure has no note, is repeated, or is attempted outside the assigned secretary scope, THEN THE SYSTEM SHALL reject it without changing the item or bill.
- AC20: WHEN the assigned secretary marks a paid checkout exception reviewed
  with a required note, THE SYSTEM SHALL allow a later otherwise eligible bill
  change or payment choice while still enforcing verified-bill and other
  existing eligibility rules.

Each AC maps to exactly one plan, one or more tasks, and test or manual evidence.

## Regression and preserved behavior

- Regression coverage: a gateway-stub integration flow shall check discounted payload amount, fully discounted zero-balance settlement, expiry failure and paid race, bill edit and cash conflicts, multiple or concurrent checkouts, late and mismatched paid events, duplicate webhook/status sync, historical-session migration, secretary access scoping, reviewed-with-note closure, and forced audit-write failure. The planner assigns exact tests and review evidence to ACs.
- Must remain unchanged: legitimate full-payment verification, patient same-tab return and pending-confirmation display, signed webhook validation, QR Ph amount and cancellation flow, secretary exceptional-payment review for other cases, medical-request verified-bill-before-release, and approved authentication exceptions.
- Live PayMongo test-mode expiry, payment-in-progress, late webhook, and return behavior remains a manual integration check because no gateway call was made while specifying.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Accept paid gateway evidence only after signature validation or an authenticated gateway lookup; bind checkout identity to persisted history and preserve existing role checks. | Focused negative integration tests and route review. |
| Privacy | Limit reconciliation details to the assigned secretary and administrator audit access; never expose gateway secrets or raw sensitive callback payloads. | API authorization and response-shape tests. |
| Accessibility | Reconciliation and blocking states use visible text, keyboard-reachable controls, and a status glyph in addition to color. | Manual secretary and patient page review. |
| Performance | Keep reconciliation queries bounded and indexed for assigned-doctor lookup; avoid repeated gateway calls during ordinary worklist reads. | Query and index review, targeted integration checks. |
| Observability | Persist checkout lifecycle and exception reason with stable gateway references; keep required financial audit entries atomic with local state. | Database assertions and audit-failure injection. |
| Rollback | Provide a migration and rollback sequence that preserves pre-existing checkout references, newly captured gateway evidence, and any `FULL_DISCOUNT` rows without silently relabelling them as money received; external PayMongo expiry is reconciled after local failure. | Migration dry run, down-path review, and failure tests against a local database. |

## Follow-ups

- Decide a separate, authorized refund, credit, or write-off policy for exceptional gateway payments if staff later need e-OPD to move or allocate that money. This spec records an outside-app resolution note only.
- A zero-subtotal bill without a discount is not specified for automatic settlement; decide its treatment if the system begins posting such bills.
- Verify the gateway expiry and paid-race behavior in PayMongo test mode before production use. No live-gateway result is claimed here.

## Change log

- 2026-10-03: Revision 2. The user approved a distinct `FULL_DISCOUNT`
  payment method. D2 and D4, AC17, and rollback were updated. D3/D10 and
  AC5/AC6/AC20 clarify that a paid exception blocks a conflicting change
  until the assigned secretary marks it reviewed after outside-app handling.
  No plan existed for revision 1.
- 2026-10-03: Revision 1 approved by the user after the payment scope summary and checkout-history migration were confirmed.
