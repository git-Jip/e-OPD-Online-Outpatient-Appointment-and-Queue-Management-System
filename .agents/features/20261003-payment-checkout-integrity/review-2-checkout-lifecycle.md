---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: pass
risk: high-risk
---

# Review 2: Exact checkout charge and lifecycle

- Plan: `plan-2-checkout-lifecycle.md`, approved for spec revision 2
- Spec: `spec.md` revision 2; accepted reverification decision 0001
- Reviewer: independent payment reviewer agent; did not implement the code
- Baseline: `dd8a0f5`; reviewed uncommitted changes and new untracked payment migration/test files
- Diff scope: checkout and cash paths of `server/src/services/paymentService.js`, bill writers in `server/src/services/staffOperationsService.js`, cancellation guard in `server/src/services/medicalRequestService.js`, history schema/migrations, patient checkout route and UI, and `server/tests/integration/secretary-payment-qr-flow.test.js`

## Round 1 (2026-10-05)

- Scope reviewed: all Plan 2 paths, including concurrent retry and uncertain external outcomes
- Verdict: **pass** for local gateway-stub behavior; live PayMongo test mode remains unverified
- Expert skills: `sdd-review`, `migration` (mixed old/new history state, durable operation recovery, data retention).

### Checks

| Command/evidence | Result |
| --- | --- |
| `npm run lint` | Reviewer ran; exit 0 before the latest focused test additions. |
| `npm run build` | Reviewer ran; exit 0, with known chunk-size warning. |
| `npm run db:validate` | Reviewer ran; exit 0. |
| `git -c core.safecrlf=false diff --check -- <payment paths>` | Reviewer ran; exit 0. |
| `npm --prefix server run test:payment-qr` | Coordinating implementer reports exit 0 after timeout/processing and concurrency cases were added. Reviewer inspected assertions; no rerun during shared DB use. |
| `npm run test` | Coordinating agent reports an earlier exit 0; final combined run is separate. |

### Acceptance and traceability

| Criterion/task | Result and evidence |
| --- | --- |
| AC1 / T2.1 | Gateway payload has one PHP line item in centavos equal to the posted discounted `amountDue` (`server/src/services/paymentService.js:106-112`); test sends a discounted bill and asserts the outgoing amount (`server/tests/integration/secretary-payment-qr-flow.test.js:746-759`). |
| AC3 / T2.1 | A history row stores payment link, expected centavos/currency/revision, idempotency key and exact request body before the remote POST; session ID/URL and lifecycle are retained after creation (`server/src/services/paymentService.js:1603-1725,1850-1887`; both payment migrations). Replacement preserves the earlier history row in the focused flow. |
| AC5-AC6 / T2.2 | Cash, posted bill edit and clinic receipt call the expiry helper; it confirms remote expiry, checks paid evidence, or blocks uncertain/processing outcomes (`server/src/services/paymentService.js:281-550`; `server/src/services/staffOperationsService.js:551-610,777-836`). Focused tests cover expired replacement, cash/edit, expiry timeout, later recovery, processing and paid during expiry (`server/tests/integration/secretary-payment-qr-flow.test.js:760-825,1279-1384`). |
| AC10 / T2.2 | Payment revision and durable operation token serialize checkout attempts. Remote create uses saved idempotency key/body; attach uses a serializable transaction, recognizes an already attached active session, and leaves an exhausted serialization conflict retryable without expiring a winner's session (`server/src/services/paymentService.js:1603-1725,1889-2009`). Parallel replay test asserts both responses have one active session (`server/tests/integration/secretary-payment-qr-flow.test.js:1128-1167`). |
| AC14 / T2.3 | A lost create response retains PREPARING history and replays the same body/key within the supported window. Past that window, it blocks and opens a pending uncertain item. The secretary must supply the exact gateway session ID; authenticated metadata and confirmed expiry are required before an audited unblock (`server/src/services/paymentService.js:325-430,1603-1658`; focused test around lines 1400-1480). If the gateway created no session and no ID can be obtained, the bill remains blocked. |
| AC15 / T2.3 | Checkout/cash API still verifies patient ownership and posted eligibility; QR conflicts and patient same-tab return are retained (`server/src/services/paymentService.js:1481-1510,1603-1670`; existing patient/QR flow). Authenticated protected-page browser check remains separate. |

### Findings and limits

- No blocker or major finding in the reviewed local paths. Earlier review findings about payload crash, concurrent attach/expiry, expiry-token retry and stale QR status writes were fixed and independently rechecked.
- The focused gateway stub cannot prove PayMongo's live expiry status vocabulary, eventual consistency, 24-hour idempotency behavior or return navigation. Run a test-mode checkout/expiry/paid-race exercise before production use.
- A gateway session that never existed cannot provide an exact recovery ID; the code intentionally remains blocked rather than allowing a note-only override. This needs staff support guidance, not a silent payment-state change.
