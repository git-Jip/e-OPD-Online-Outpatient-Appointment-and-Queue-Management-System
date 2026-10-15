---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 17: connect the domain to the closed holding site

- Feature: `spec.md`, approved revision 6; D7 and AC13–AC15.
- Depends on: independently reviewed Plan 16 holding site.
- Approval: the user asked to proceed on 2026-10-16 immediately after the domain-first step was described.
- Scope: Render Static Site and Spaceship DNS only. No application build, API activation, identity, database, payment, or SMS change.

## Goal and evidence

`eopd-bbhmc.com` resolves over HTTPS to exactly the inert holding page already served by `e-opd-production-web.onrender.com`. Render's Custom Domains section currently has no domain. Spaceship is authoritative and contains five Clerk CNAME records that must be preserved. `render.yaml:64-78` keeps the static build disabled and auto-deploy off; `render.yaml:8-14` keeps the API in Maintenance Mode. Render's documentation says the apex and `www` are paired and require DNS verification and TLS issuance.

## Tasks

| Task | Action | Evidence |
| --- | --- | --- |
| T17.1 | Capture current Render/Spaceship state and API closure. Add only `eopd-bbhmc.com` to the existing static site; record Render's exact required DNS values. | Domain appears pending in Render; no change to static release or API. |
| T17.2 | Add or change only the apex and `www` DNS records Render requests. Preserve the five existing Clerk records and any unrelated records; stop on a conflicting record or unexpected charge. | Spaceship record list and public DNS answers. |
| T17.3 | Verify Render's domain and HTTPS certificate. Compare apex, `www`, and existing Render URL with the inert holding HTML. Recheck API Maintenance Mode. | HTTP/TLS responses, Render verified status, no scripts/forms/API calls. |

## Boundaries and rollback

Do not enable `EOPD_STATIC_RELEASE`, deploy React, change Clerk origins or keys, remove API Maintenance Mode, or accept patient traffic. If DNS or TLS cannot be verified, leave the holding site and API closed; remove only the new domain records and custom-domain attachment if they cause a conflict. Record any propagation wait or failure rather than claiming verification.

## Review

An independent reviewer checks the final domain, HTML equivalence, preserved Clerk DNS, and API closure. No code tests are required because this plan changes no repository application code. Expert skill: `migration` for reversible DNS cutover and preserved-record proof.
