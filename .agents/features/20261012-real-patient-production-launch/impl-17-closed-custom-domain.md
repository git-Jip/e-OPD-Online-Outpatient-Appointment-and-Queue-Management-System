---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 17: closed custom domain

Plan: `plan-17-closed-custom-domain.md`, approved spec revision 6. No application code, database, secrets, identity configuration, payment, or SMS changed.

## Changes

- Added `eopd-bbhmc.com` to Render Static Site `srv-db8hboqvcj2c73adhhig`. Render automatically added `www.eopd-bbhmc.com` as a redirect to the apex. Both show **Verified** and **Certificate Issued** in Render.
- In Spaceship, added apex `A @ -> 216.24.57.1` and `CNAME www -> e-opd-production-web.onrender.com`, both with 30-minute TTL. No existing DNS record was edited or removed.
- The five existing Clerk CNAME records remained: `accounts`, `clerk`, `clk._domainkey`, `clk2._domainkey`, and `clkmail`. Authoritative DNS queries returned their original targets.

## Verification run 2026-10-16

| Check | Actual result |
| --- | --- |
| Render domain dashboard | Apex and `www` both Verified; both certificates Issued. Initial apex verification error cleared on retry after public A record appeared. |
| Authoritative/public DNS | Apex A `216.24.57.1`; `www` CNAME `e-opd-production-web.onrender.com` at public resolver; five Clerk CNAMEs unchanged at Spaceship authoritative resolver. No AAAA record was returned. |
| HTTPS apex `/` and `/doctor/dashboard` | Both HTTP 200 with trusted TLS and identical 417-character holding HTML; SHA-256 `32f9161756df87aa48077d299eb9c698dfd08e1b90d50f976e5a80d29f0a60a2`. No script or form. |
| HTTPS `www` | HTTP 301 to `https://eopd-bbhmc.com/`. |
| Existing onrender.com URL | HTTP 200 with the same 417-character HTML and SHA-256. |
| Paid API | Render dashboard shows Maintenance Mode Enabled, live deployment still `e7982de`; public `/api/health` returned HTTP 503. |

The static site's last live deployment remains `32d661c`; this domain step did not trigger a build or activate React. Screenshots were saved outside the repository in the user's temp directory. No application tests ran because there is no application diff; HTTPS, DNS, Render state, and page-content checks are the relevant checks. Public patient use remains closed. Independent review is still required.
