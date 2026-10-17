---
artifact: implementation
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 3: Gateway evidence attribution

- Plan: `plan-3-gateway-evidence.md`; approved spec revision 2.
- Date: 2026-10-14.
- Scope: Review 1 fixes. The original Plan 3 implementation was already in HEAD.

## Changes

Signed hosted events now locate their bill through retained checkout history, including superseded sessions without payment-record metadata. Conflicting session/history identifiers are rejected. A paid checkout without a gateway payment ID becomes a pending exception rather than a verified bill; later complete evidence can resolve that exception atomically. New checkout return URLs carry the history ID; the authenticated sync checks that it belongs to the patient's bill, fetches that exact session, and reports pending reconciliation to the patient.

The focused integration suite now covers invalid signatures, exact and repeated payments, lower and higher amounts, non-PHP currency, old-session webhooks and status polling, mismatched identifiers, missing gateway payment IDs followed by complete status or webhook evidence, webhook/poll concurrency, and audit-failure rollback. It uses a local gateway stub and isolated local database.

## Checks run

| Check | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed after the complete-evidence retry fix. Attribution, identifier conflict, missing payment ID, old-session sync, and retry cases failed before their fixes. |
| `npm run lint` | Passed. |
| `npm run build` | Passed; existing >500 kB chunk warning. |
| `npm run db:validate` | Passed. |
| `npm run test` | Passed, 25-suite chain after the retry fix. |
| `npm run test:e2e` | Passed, 33 tests; development Clerk fetch warnings appeared. |
| `git diff --check` | Passed with line-ending warnings only. |

No live PayMongo, non-local database, or production payment was used. Plan 4 remains unreviewed, and the feature stays on no-ship hold.
