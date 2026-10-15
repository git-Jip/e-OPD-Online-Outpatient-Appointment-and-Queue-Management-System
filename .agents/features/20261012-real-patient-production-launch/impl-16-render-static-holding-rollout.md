---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 16: closed Render holding site

- Plan: `plan-16-render-static-holding-rollout.md`; spec revision 6.
- Scope: push reviewed commit and publish only the holding site. No patient app activation, domain change, database write, or payment/SMS action.

## Result

Render Blueprint `exs-db7omfqvcj2c73ed0jp0` was linked to `patient-launch` and initially had Auto Sync **Yes**. It was changed and saved to **No**; Render displayed **Sync paused**. The Blueprint initially listed only paid API `srv-db8f4lgm7kps73e5i4q0`, live on `e7982de` with Maintenance Mode enabled. Git remote `patient-launch` was `e7982de`, exactly the parent of reviewed local commit `32d661c`; the focused build test passed and a targeted committed-diff secret scan found no env files or credential values. `git push origin 32d661c:refs/heads/patient-launch` completed without force; a subsequent remote read returned `32d661c`.

Render's manual sync preview for `32d661c` showed one operation: **Create static site e-opd-production-web**. It showed no paid API mutation or charge. After approval, the Blueprint resource list showed the new static site **Deployed** and the API in **Maintenance mode**. The site is `srv-db8hboqvcj2c73adhhig`; its first live deployment is `dep-db8hbpavcj2c73adhjcg` from `32d661c` at https://e-opd-production-web.onrender.com/.

## Verification

| Check | Result |
| --- | --- |
| Focused local build test before push | Pass, 1/1. |
| Remote branch after push | `32d661c61bed0e3de0025747e039bf91765c74a7`. |
| Hosted `/` and `/doctor/dashboard` | Both HTTPS GETs returned 200 with the same 417-character holding HTML. |
| Hosted HTML inspection | Holding heading present; no `<script>`, form, registration text, Clerk reference, or API path. |
| Render static service | Live on `32d661c`, deployment `dep-db8hbpavcj2c73adhjcg`; only `EOPD_STATIC_RELEASE` and `NODE_VERSION` are listed in its environment, without revealing values. |
| Render paid API after sync | Live deployment still `dep-db8gtvgu01pc7386hck0` from `e7982de`; Maintenance Mode Enabled. |
| Render Blueprint after sync | Sync paused; Auto Sync remains No. |

The static site is publicly reachable but contains no application functionality. Domain/TLS for `eopd-bbhmc.com`, Clerk production origins, live frontend variables, production five-role sessions, storage, backup/restore, payments, SMS, and public cutover remain unverified. Do not turn off API Maintenance Mode based on this step.
