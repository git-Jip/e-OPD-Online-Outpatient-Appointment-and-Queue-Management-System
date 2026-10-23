---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 14: New offline bills and onsite cash capture

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D6, D11, D12, D13, D14, D19, D21.
- Spec revision: 1
- Depends on: plans 11, 5 and 9, the encrypted vault from plan 6, and Phase 1 pricing ownership/design gates. Plan 5 owns reviewed rate snapshots.
- Status: planned
- Estimate: about 650-750 changed lines including tests, split into Part A (calculator/capture contracts, about 300-350) and Part B (capture UI/provisional evidence, about 350-400). Mandatory independent review at the Phase 2 boundary; split further if a part exceeds 400 lines.

## Goal

The secretary creates a new consultation bill on the nominated offline device after finishing that local turn, then records physical cash against its exact snapshot. Cash evidence has a mandatory paper-receipt reference and remains pending until clinical and financial checks permit official application. This plan captures money already held; plan 15 decides whether it can be credited. A prepared pre-existing bill is not a prerequisite for the new-bill path.

## Evidence (checked in the repository)

- `server/src/common/validators/operationsSchemas.js:10` owns charge fields; `:19` bounds additional line items; `:30` checks discount against subtotal; `:39` requires positive onsite amounts to cover the full amount due. Reuse these rules rather than inventing offline arithmetic.
- `server/src/common/validators/operationsSchemas.js:50` forbids a cash provider. Offline input narrows the method to CASH and adds a mandatory paper reference.
- `server/src/services/staffOperationsService.js:197` fetches doctor-scoped rules; `:217` resolves billing; `:249` preserves an existing bill's price identity. Prepared bill/rate snapshots must not rewrite historical bill amounts.
- `server/src/services/staffOperationsService.js:632` requires an officially completed appointment; `:669` and `:677` cancel/expire gateway state. Never call or generically queue `recordSecretaryPayment` for offline capture.
- `client/src/pages/common/PaymentWorkspacePage.jsx:623` renders the official receipt; `:1353` computes the due amount; `:1474` edits additional services. Reuse field semantics and small pure arithmetic seams, while keeping provisional offline evidence separate from this official receipt.
- `.agents/state/tasks.md:9` records the independently reviewed secretary pricing feature. Plan 1 must establish its stable file ownership/baseline before extracting pricing helpers or touching shared charge UI.

## Phases

### Phase 1: bill arithmetic and versioned local capture

- Add proposed `client/src/offline/secretary/offlineBilling.js` and focused tests. Use the reviewed Phase 1 currency/rounding and shared-validation seam; do not hand-copy arithmetic into a second growing billing implementation.
- Build a NEW local bill from the prepared assigned-doctor rate identity, immutable snapshot amount, booking path, permitted additional services and current allowed discount rules. Preserve exact line labels/amounts, subtotal, discount, due amount, rate version, snapshot time and local bill revision.
- Preserve existing permitted manual/line-item charge behavior where the reviewed current rules allow it. Do not invent new overrides, discount permissions or price-rule editing. Reject missing/ineligible rate snapshots rather than falling back to a different doctor's or global rule.
- For an existing prepared bill, retain its canonical ID/revision and exact prior amounts. For a new local bill, use a stable local bill ID and the local/existing visit reference; do not require a canonical bill ID.
- Set up independent versioned action intents `bill.draft` and `cash.capture` through the plan 9 outbox. The cash reference points to its immutable bill snapshot/action, so reconnection order cannot detach the money from the bill shown at collection.

### Phase 2: immutable onsite cash observation

- Require an eligible locally FINISHED consultation from plan 11, matching device/actor/grant, positive amount due, literal CASH, collection time and a nonempty bounded paper-receipt reference. Apply the existing full-payment rule; partial positive payment, zero-total and full-discount settlement are unavailable offline.
- Record actual money collected under the existing full-payment semantics; retain an overpayment distinctly if current rules permit one. Never silently replace a captured amount with the amount due or silently turn the difference into a refund.
- Persist immutable amount/time/reference plus bill snapshot, local visit ID, existing canonical IDs where known, author/device/grant and action IDs in one encrypted transaction. A failed transaction must not acknowledge that collection evidence was saved.
- Allow draft bill editing only before cash binds that snapshot. Corrections after capture create a visible permitted review/resolution path in plan 16; they must not mutate or discard the original cash evidence.
- Part A ends here. Independent review proves calculator parity, immutability and failure semantics before enabling cash capture controls.

### Phase 3: cash UI and provisional receipt

- Add proposed `client/src/offline/OfflineBillingWorkspace.jsx` and a small provisional local evidence view. Use existing field labels, validation and common status components; avoid spreading offline branches through the large live payment workspace.
- Show locally finished visits including visits whose official completion waits for diagnosis. Explain that the money can be saved locally while the clinical record remains pending; do not bypass live diagnosis/completion guards.
- Display the selected bill's exact amount, rate/snapshot version and line items before confirming. Require a paper receipt reference beside the field error. Disable other methods, QR, gateway refresh, verification, refund and zero-total settlement paths.
- Render `Cash captured offline - provisional, pending sync/checks` with visit/reference/time and captured amounts. Do not reuse the official receipt heading, verified badge, official payment ID or gateway confirmation before plan 15 applies it.
- Show pending cash count and total separately from official collections. Include durably received but waiting/review actions until terminal application/resolution is confirmed. Never offer automatic clear/discard for these entries.
- Support keyboard focus, 320px forms and glyph/text status; prevent double confirmation. Only show saved success after the encrypted transaction commits.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T14.1 | plans 5, 6, 9, 11 | Proposed offline bill calculator and versioned snapshot | AC45 | New local bill with no canonical bill; exact rate/line/discount parity; stale or other-doctor prerequisites refused. |
| T14.2 | T14.1 | Proposed cash validation and commit | AC46 | Locally finished visit + positive CASH/full payment/paper reference required; partial, zero-total and other methods refused. |
| T14.3 | T14.2 | Immutable cash record and pending totals selector | AC47 | Amount/time/reference survives restart and grant expiry; receipt loss/retries do not alter totals; no discard control. |
| T14.4 | T14.3 | Proposed capture UI and provisional evidence view | AC48 | Pending clinical/financial/received-only states never show official paid receipt or gateway-confirmed badge. |

## Tests

- Proposed `tests/offline-unit/offline-billing.test.js`: documented currency boundaries, rate ownership/version, line-item bounds, discount limits and parity with existing permitted billing fixtures.
- Proposed `tests/offline-unit/offline-cash-capture.test.js`: new local bill, prepared bill, full-payment negatives, receipt reference, immutability, repeated clicks, quota/transaction failure and pending totals.
- Proposed `tests/e2e/offline-cash.spec.js`: finish a local turn without server diagnosis; create a NEW bill; capture cash; cold reopen; verify original evidence/total and provisional wording.
- Mixed arrival order, existing paid bill, live QR/checkout and exactly-one canonical credit are plan 15 tests, then repeated through plan 17 qualification.

## Out of scope

- O1: Native packaging, LAN sharing and guaranteed closed-app background sync.
- O2: Patient and Administrator operational offline work.
- O3: Secretary first-time registration or queueing unsynced staff drafts.
- O4: Non-cash/gateway/refund/full-discount settlement, account linking/invitations, MFA changes, document uploads/releases, SMS, reports, backups, scheduling and price editing.
- O5: Full directories/history dumps, generic API caches and stored Clerk credentials.
- O6: Automatic merges, silent amount corrections/refunds and permission weakening.
- O7: Globally live queue facts, immediate remote revocation and online clinic freezes.
- O8: Hardware/time attestation, compromised unlocked app protection and storage-destruction recovery.
- O9: Doctor offline discovery of remotely created visits; manual notes/post-sync documentation remain necessary.
- Plan 15 owns server staging/credit guards and canonical money writes; plan 16 owns authorized conflict resolution; plan 17 owns physical cash-reconciliation qualification.

## Acceptance

- Spec: AC45, AC46, AC47, AC48.
- New bills are supported explicitly; the implementation does not accidentally reduce scope to already prepared bills.
- No gateway request or official paid status is produced by this capture UI.
- No migration in this client phase: persistence contracts are migrated by plan 3 and official payment provenance by plan 15. Any unplanned database field returns to the owning reviewed migration plan.
- Pending cash remains preserved and immutable until a durable terminal outcome permits cleanup; access expiry only seals it.

## Verification

- Existing checks, with database suites isolated to synthetic localhost fixtures: `npm run lint`, `npm run build`, `npm run db:validate`, `npm --prefix server run test:payment-foundation`, `npm --prefix server run test:payment-qr`, `npm --prefix server run test:operations`, `npm run test:e2e`.
- New direct commands after files exist: `node --test tests/offline-unit/offline-billing.test.js tests/offline-unit/offline-cash-capture.test.js`.
- New qualification command using plan 7's built-preview config: `npx playwright test --config playwright.offline.config.js tests/e2e/offline-cash.spec.js`.
- Manual: prepare assigned-doctor rates; disconnect and reopen; finish a turn; create a new charge with one line/discount; capture cash with a paper reference; restart; confirm unchanged values, pending total and provisional receipt. Reconnect while diagnosis is absent and confirm received staging is not described as officially paid.

## Expert skills to apply

- `lean-build`: reuse charge semantics through reviewed pure seams; keep offline capture separate from provider/official receipt behavior.
- `migration`: preserve immutable versioned bill/cash payloads across app updates and action-format compatibility windows.
- `verify-and-stop`: prove the mapped capture conditions without adding a second cash-ledger/refund product.

## Risks and stop points

- Price ownership is being revised by another reviewed feature. Stop if its stable baseline or the prepared rate revision contract is not settled; do not revert to old global-rate assumptions.
- Cash can physically exist while the official visit waits for doctor documentation. Explain that dependency and preserve evidence; do not fabricate completion to force payment through.
- An unreadable vault, quota failure or unsupported rounding contract blocks new collection entry; report the operational handoff instead of pretending the record was saved.
- No commits, pushes, production migrations, public tunnels or live payment-provider tests are authorized by this plan.
