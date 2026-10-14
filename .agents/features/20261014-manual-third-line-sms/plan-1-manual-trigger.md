---
artifact: plan
schema: 1
feature: 20261014-manual-third-line-sms
revision: 1
status: plan-approved
risk: standard
---

# Plan 1: make the third-place SMS staff-triggered

- Spec: [spec.md](spec.md), D1-D3, AC1-AC5
- Status: plan-approved by user, 2026-10-14
- Scope: server trigger paths, secretary button and copy, focused tests, and matching source-of-truth documentation.

## Code steps

1. Update `docs/proposed-project.md` to record the approved staff-triggered decision before code changes. Then update the affected module/SMS setup copy and FAQ.
2. Remove automatic `enqueueThirdInLineSms` calls from `queueService.js`, `doctorModuleService.js`, `staffService.js`, and `appointmentExpiryService.js`, preserving doctor-cancellation SMS and unrelated dispatch behavior.
3. Keep the `notifySecretaryQueueEntry(..., "NEAR")` endpoint as the sole third-place trigger. Check current position on the server, enqueue before the in-app notice, and reject duplicate or stale attempts atomically. Return an accurate queued/failed result; do not promise handset delivery.
4. Make the secretary button say that it sends the third-place alert, and show an accurate result. Update `sms-notifications-flow.test.js` for no automatic event, successful manual event, duplicate and stale-position refusals, and unchanged doctor-cancellation behavior. Run focused SMS tests, lint, build, schema validation, and diff checks.

## Evidence and boundaries

- `server/src/services/smsService.js:107-180` finds third place in canonical order and creates a unique SMS event.
- `server/src/services/doctorModuleService.js:1770-1835` owns the assigned secretary's near-turn action.
- `client/src/pages/doctor-secretary/SecretaryQueuePage.jsx:310-350` already shows the button only for position 3.
- `server/tests/integration/sms-notifications-flow.test.js:120-181` currently expects automatic enqueue, then a manual near notice.
- `docs/proposed-project.md:41,95,194` currently describes automatic third-place delivery and must reflect the new decision before code changes.
- Do not alter `queueOrderService.js`, Prisma schema, roles, permissions, payment behavior, or hosted data. Use a disposable local test database for integration tests.

## Review

- A separate reviewer must check the diff and test evidence against AC1-AC5 before shipping.
