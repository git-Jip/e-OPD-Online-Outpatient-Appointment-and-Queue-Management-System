---
artifact: plan
schema: 1
feature: 20261016-hosted-app-update
revision: 1
status: planned
risk: high-risk
---

# Plan 3: Payments, administration, and reports

Port the changed payment workspace, patient/secretary payment views, price
rules, admin users/privileges/archive/audit, and staff report PDF behavior.
Preserve the hosted PayMongo test mode, webhook verification, zero-settlement
and reconciliation protections, admin MFA/step-up, and protected document
downloads. Avoid changing any production secret or data.

Map changed client calls against server validators and response fields, then
adapt both sides together. Check checkout/webhook retries, staff permissions,
PDF authorization, and reporting output. Run lint, build, schema validation,
and relevant payment/admin/report tests. Independent review before push or
deployment.

Acceptance: spec AC2-5 for these modules.
