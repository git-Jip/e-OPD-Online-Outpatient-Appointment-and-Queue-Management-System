---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 15: Offline bill and cash application integrity

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D12, D13, D14, D18, D19, D20, D21, D22
- Spec revision: 1
- Depends on: plans 13, 14 and 8; plan 1 reviewed design and reviewed pricing/schema ownership gate
- Status: planned
- Estimate: about 600-750 implementation diff lines in two required reviewed parts: 15A bill/cash staging and conflict checks, about 300-350; 15B atomic application/provenance and concurrency/fault tests, about 300-400. Split either part again if larger than 400.

## Goal

Durably preserve cash already collected, then apply one exact compatible bill/payment only after clinical and financial prerequisites pass. Conflicting amounts, changed rates or gateway states require attributable review; replay never contacts a payment provider or silently refunds money.

## Evidence (checked in the repository)

- `server/src/services/staffOperationsService.js:217`: bill arithmetic resolves additional items/discounts and saved base amounts; `:285` selects an active doctor-owned rule.
- `server/src/services/staffOperationsService.js:632`: ordinary consultation billing requires a completed visit; `:658` enforces onsite full payment.
- `server/src/services/staffOperationsService.js:669` and `:677`: the live recording service cancels/expires gateway activity, making it unsuitable for offline replay.
- `server/src/services/staffOperationsService.js:702`: paid/pending-verification state is protected; `:705-714` block gateway operation tokens, unresolved checkout reconciliation and active/unresolved gateway state.
- `server/prisma/schema.prisma:840`: payment appointment identity is unique; `:852` makes externalReference globally unique; `:861` records bill revision.
- `server/src/services/consultationBillingService.js:50`: official completion may automatically create an unposted base bill, which must be distinguished from a competing online/manual bill before applying a captured new bill.
- `.agents/state/tasks.md:9`: reviewed doctor-price work owns shared billing/schema files. Agree its precise reviewed baseline before any shared helper/provenance change; no unauthorized commit/push is required.

## Phases

### Part 15A: Durable observation and financial conflict detection

- T15.1 Add NEW `server/src/common/validators/offlineCashSchemas.js` and `server/src/services/offlineCashApplicationService.js`, with small helper files if needed. Integrate bill.draft and cash.capture adapters with plan 8 and plan 3's staging data.
- Accept an authorized Secretary's immutable captured bill/cash evidence even if its staged visit or diagnosis has not applied. Persist action/hash, exact visit identity, doctor/rate snapshot, original bill baseline, line items/discount, amount due/cash amount, collection time and mandatory paper-receipt reference. Missing clinical prerequisites produce WAITING_DEPENDENCY, never discarded cash or a false paid receipt.
- Register the cash/bill attempt with Plan 8's bounded related-work reevaluator. Receipt of its bill/history, successful clinical completion, a permitted resolution or an authenticated identical nonterminal retry must attempt eligible application again. Recheck the original cash author's current authority; do not need simultaneous live secretary/doctor sessions. A read-only GET cannot leave valid received cash waiting forever after its last dependency arrives.
- Verify CASH literal, positive amount due, locally finished consultation, no zero-total/full-discount/non-cash settlement, and existing full-payment/overpayment arithmetic. Represent decimal money exactly; server validates calculations and never trusts client totals alone. Rate changes do not authorize recalculation of what was actually collected.
- T15.2 After plan 13 supplies a valid officially completed visit/diagnosis, recheck current Secretary/doctor authority and lock canonical visit/payment identity plus action receipts. Require an unpaid compatible bill and no settled, pending-verification, reconciliation-pending, active checkout/QR or gateway-operation conflict. Reuse pure transaction-aware existing guard helpers where they fit; never invoke `recordSecretaryPayment`, gateway cancellation, expiration or status lookup.
- T15.3 Compare captured prepared rate ID/doctor/revision and amounts, line-item/discount arithmetic, existing bill identity/revision and current payment state. If no bill existed at preparation, allow creation only when still absent, or when the current row is the untouched unposted automatic base explicitly attributable to this same history finalization, matching the prepared rate and without manual/gateway changes. Another new/changed/posted bill requires review; do not replace it merely because it remains unpaid.
- A rate or amount mismatch, settled payment, uncertain gateway state or reused receipt reference becomes NEEDS_REVIEW with original captured values and a bounded current-state comparison. PENDING_VERIFICATION alone is not proof of double collection or a refund owed. Report a reconciliation reason; any refund assessment/action belongs to an authorized online human process in plan 16.

### Part 15B: One canonical effect and accurate times

- T15.4 With all guards passed, create/update only the compatible authorized bill using the exact captured line items/discount/snapshot, apply one CASH settlement, set appropriate canonical posted/verified state, link captured evidence and commit APPLIED/canonical IDs plus redacted audit in the same transaction. Canonical bill/payment acknowledgement is separate from earlier durable observation acknowledgement.
- Use action identity and business dedup together: unique appointment/payment, captured bill identity/revision, exact already-applied capture link and receipt reference. Repeated same capture returns its outcome. A different action presenting the same paper receipt/cash event is linked only when the immutable evidence is provably identical and authorized; otherwise require review rather than posting a second payment or declaring a refund.
- Do not repurpose a paper reference to overwrite an unrelated globally unique externalReference. Keep immutable paper-receipt/provenance on the staged cash record and use a reviewed canonical relation/namespace; collision is a conflict, never an invitation to change the captured reference silently.
- T15.5 Keep `collectedAt` as the device-asserted actual occurrence time, distinct from server receivedAt, appliedAt and verifiedAt. Populate canonical paidAt consistently with the reviewed collection-time policy and retain an explicit provenance link; don't label local time trusted. Existing canonical received/verification reporting must not misstate synchronization time as collection time.
- Use plan 3 fields where adequate. If canonical payment provenance cannot be expressed with the staged relation, add only a narrowly justified nullable field/relation with additive migration/rollback proof, after schema ownership and user authorization for implementation are established. Do not change old payment amounts/statuses during migration.
- Add NEW `server/tests/integration/offline-cash-application-flow.test.js` and `server/tests/unit/offline-cash-validation.test.js`, including a provider stub that fails if any replay path attempts network/gateway I/O.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T15.1 | plans 8, 14 | NEW cash/bill validators, immutable staging adapters | AC49 | Capture received before diagnosis/history/bill application, no lost cash and no paid status |
| T15.2 | T15.1 + plan 13 | NEW cash application service eligibility/gateway-state guards | AC50 | Completed valid visit only; unsettled compatible bill; provider-call spy remains zero |
| T15.3 | T15.2 | Snapshot/version/amount comparison and review outcome | AC51 | Rate/bill/payment changes preserve both states, no adjustment/overwrite/refund |
| T15.4 | T15.3 | Canonical money/line-item transaction, business dedup and acknowledgement | AC52 | Same-key/different-key duplicate, concurrent online payment, response loss and atomic audit/ack fault proof |
| T15.5 | T15.4 | Capture/canonical provenance, distinct collection/receipt/application/verification times | AC53 | Delayed replay timestamps remain distinct, original collected values retained |

## Tests

- Cash stages before either clinical half; reverse order also converges to one compatible canonical settlement. A blocked completion must not consume or expire the capture.
- Existing prepared unpaid bill and newly created offline bill both work. An untouched attributable automatic unposted base is compatible only under the reviewed rule; a new unrelated online bill or manual revision is not.
- Rate edit/removal, changed bill, amount mismatch, full discount, partial payment and non-CASH methods fail safely without changing original evidence or canonical totals.
- Gateway lock, active QR/checkout, pending reconciliation, PENDING_VERIFICATION or VERIFIED all block automatic application; no provider call is made even in these cases.
- Duplicate same action, duplicate receipt under different actions, concurrent webhook/onsite settlement and crash after each write never create a second canonical effect. Failure of audit/APPLIED acknowledgement rolls back money writes.
- Delivery beyond seven days retains the original collection time/amount and distinct server verification/application times; unresolved cash remains retained. A review state does not claim an automatic refund.

## Out of scope

- O1: Native app packaging, LAN/cross-device networking and closed-app sync guarantees.
- O2: Patient/Administrator operational offline work.
- O3: Secretary first-time record creation or electronic queueing of unsynced first-time drafts.
- O4: All provider calls in replay; non-cash/refund/full-discount settlement, account linking/invitations, MFA changes, documents, SMS, reports/backups, scheduling and price editing offline.
- O5: Directory/history dumps, generic API caching and stored Clerk credentials as offline identity.
- O6: Automatic patient merges/refunds, silent amount correction and weakened authority/MFA.
- O7: Global queue freshness, immediate disconnected revocation and broad online freezes.
- O8: Hardware/time attestation, security against a compromised unlocked app and recovery from storage destruction.
- O9: Doctor discovery of new visits on a separate disconnected device; exact post-sync note entry remains plan 12.
- Local capture/provisional receipt UI belongs to plan 14; review and permitted online resolution belong to plan 16. Physical cash custody, a hospital receipt-numbering system and executing refunds are not added here.

## Acceptance

- Spec: AC49, AC50, AC51, AC52, AC53.
- Technical: zero provider I/O; no false paid state while dependencies wait; exact snapshots, business dedup and atomic payment/ack/audit; provenance and truthful distinct times. Reuse plan 3 schema unless a narrowly justified additive canonical relation is necessary and reviewed.

## Verification

- Existing root commands: `npm run lint`, `npm run db:validate`, `git diff --check`; `npm run db:generate` if schema changes are approved and made.
- NEW tests to add/run from `server/`: `npm exec -- tsx tests/unit/offline-cash-validation.test.js`; `npm exec -- tsx tests/run-integration-test.js tests/integration/offline-cash-application-flow.test.js --mock-paymongo`, only on a verified dedicated disposable local database. A real gateway credential/connection is not needed or permitted for replay proof.
- Existing safe-database regressions: `npm --prefix server run test:payment-foundation`, `npm --prefix server run test:payment-qr`, and `npm --prefix server run test:operations`; classify known baseline failures rather than editing unrelated behavior.
- Manual: reconcile a synthetic cash drawer total, captured paper references and canonical payments after an outage with one pending diagnosis and one competing online payment. These are planned checks, not results from this task.

## Expert skills to apply

- `migration`: additive provenance, historical payment preservation, older pending replay compatibility and rollback refusal for unresolved money.
- `lean-build`: a narrow cash observation/application path, reusing pure guards without generalized payment replay or gateway orchestration.

## Risks and stop points

- Missing reviewed rules for automatic base-bill provenance, exact decimal arithmetic or external-reference namespace: resolve the design gate before writing money.
- Current or staged payment uncertainty: preserve capture and require review; do not silently cancel gateway activity, mark paid or infer a refund.
- Missing pricing/schema ownership or non-disposable database target prevents unsafe edits/tests. This plan authorizes no commit, push, production migration or funds movement.
