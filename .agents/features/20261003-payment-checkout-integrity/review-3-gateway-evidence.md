---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: pass
risk: high-risk
---

# Review 3: Gateway evidence and checkout attribution

- Plan: `plan-3-gateway-evidence.md`, approved for spec revision 2
- Spec: `spec.md` revision 2; accepted reverification decision 0001
- Reviewer: independent payment reviewer agent; did not implement the code
- Baseline: `dd8a0f5`; reviewed uncommitted payment paths, untracked migration and focused test file
- Diff scope: paid event parsing, webhook verification, authenticated status sync and history matching in `server/src/services/paymentService.js`; checkout history schema/migration; webhook/patient route/controller wiring; `server/tests/integration/secretary-payment-qr-flow.test.js`; relevant patient payment flow

## Round 1 (2026-10-05)

- Scope reviewed: all of Plan 3, including signature rejection and webhook/poll concurrency added after initial review
- Verdict: **pass** for local signed-webhook and gateway-stub evidence; live PayMongo payloads remain unverified
- Expert skills: `sdd-review`, `migration` (legacy unknown values and unique gateway identity preservation).

### Checks

| Command/evidence | Result |
| --- | --- |
| `npm run lint` | Reviewer ran; exit 0 before the latest focused test additions. |
| `npm run build` | Reviewer ran; exit 0, with known chunk-size warning. |
| `npm run db:validate` | Reviewer ran; exit 0. |
| `git -c core.safecrlf=false diff --check -- <payment paths>` | Reviewer ran; exit 0. |
| `npm --prefix server run test:payment-qr` | Coordinating implementer reports exit 0 after invalid-signature, concurrent webhook/poll, lower-amount and foreign-currency cases. Reviewer inspected the assertions; did not rerun amid shared DB use. |
| `npm run test` | Coordinating agent reports an earlier exit 0; final combined run is separate. |

### Acceptance and traceability

| Criterion/task | Result and evidence |
| --- | --- |
| AC7 / T3.1 | Hosted paid events require a retained checkout row and exact PHP centavos/current bill revision/status under a Payment row lock; payment, history, notification and audit are one serializable transaction (`server/src/services/paymentService.js:650-862`). Exact payment test checks verified bill and one notification (`server/tests/integration/secretary-payment-qr-flow.test.js:959-1032`). |
| AC8 / T3.2 | Legacy unknown amount, superseded session, changed/cash bill and mismatched amount/currency persist `PAID_EXCEPTION` with pending reconciliation and leave the current bill alone (`server/src/services/paymentService.js:715-789`; `server/tests/integration/secretary-payment-qr-flow.test.js:700-741,820-874,1070-1138`). Lower PHP 80 versus expected PHP 100 and USD 100 versus expected PHP 100 are both retained as exceptions with their amount/currency intact and the bill unpaid. |
| AC9 / T3.3 | History IDs and unique gateway payment/event keys deduplicate repeated evidence; transaction-time checks serialize webhook/poll races. Focused test repeats a signed event and runs signed webhook plus authenticated status sync concurrently, asserting one verified result and one notification (`server/tests/integration/secretary-payment-qr-flow.test.js:1014-1075`). |
| AC13 recheck / T3.1-T3.2 | Local payment/history/audit writes share the transaction. Failure of a required audit aborts the local financial mutation; gateway-side changes remain subject to the fail-closed operation state. |
| AC15 / T3.1 | Webhook signature is validated before event processing; a deliberately invalid signature yields 401 and leaves payment/history unchanged (`server/src/services/paymentService.js:124-155,2200-2260`; `server/tests/integration/secretary-payment-qr-flow.test.js:1000-1015`). Patient sync uses authenticated gateway GET and retains ownership checks. |

### Findings and limits

- No blocker or major finding after the additional negative/concurrency tests. Signed webhook or authenticated gateway GET is required for settlement; `payment_record_id` metadata alone cannot credit a hosted bill.
- The gateway stub has a narrow PayMongo response shape. Live test-mode webhook delivery, late paid event, exact amount/currency and payment-in-progress status still need operational verification before production.
- Manual patient same-tab return and protected Clerk UI were not performed by this reviewer; browser smoke results do not prove this flow.
