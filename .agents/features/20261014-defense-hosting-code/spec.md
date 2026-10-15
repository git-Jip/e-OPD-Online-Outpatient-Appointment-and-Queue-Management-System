---
artifact: spec
schema: 1
feature: 20261014-defense-hosting-code
revision: 2
status: spec-approved
risk: standard
---

# Hosted defense preview

Approved scope: a separate Render-hosted defense deployment with fictional Supabase staging data, Clerk development identities, PayMongo test mode, and a manual third-in-line SMS action. The user confirmed this separate test deployment on 2026-10-16. The real-patient production services stay closed and unchanged.

## Decisions

| ID | Decision |
| --- | --- |
| D1 | The hosted preview uses Supabase staging project `cvztirltawmexeaymcht`; it must reject production project `khqovdlsgzjyfzmuckyy` and unknown database targets. |
| D2 | Hosted sign-in uses Clerk test keys, and online payment uses PayMongo test keys. |
| D3 | The client runs on a separate Render Static Site and the API on a separate Render web service. The API allows only the exact defense client origin. |
| D4 | No secrets enter tracked files or `VITE_` variables. SMS stays staff-triggered; provider setup and actual sending are separate. |
| D5 | Defense services use distinct names and the staging project only. The existing production Blueprint, services, database, domain, and release guards remain unchanged. |

## Acceptance

- AC1: IF the Render defense client build lacks the exact HTTPS defense API URL or Clerk test publishable key, THEN the build SHALL fail with a useful non-secret error.
- AC2: IF the Render defense API points at a non-staging database or storage project, an unexpected client origin, uses live Clerk/PayMongo keys, or lacks its required configuration, THEN startup SHALL fail before application startup can mutate data.
- AC3: THE repository SHALL provide a separate reviewable Render defense Blueprint without credential values or production service definitions.
- AC4: THE server SHALL retain exact-origin CORS and the existing manual third-in-line SMS behavior.
- AC5: THE production Blueprint and its live-key guards SHALL remain unchanged.

Out of scope for Plan 2's local code: deployment, live SMS, production Supabase access, real patient data, schema migrations, and changing payment behavior. Hosted setup and test transactions require a separate rollout check.

The defense build uses Clerk development-instance MFA. It does not prove the separate production application-managed MFA release path; that path retains its own five-role security checks.

## Change log

- 2026-10-16, revision 2: D3 changes Vercel to a separate Render Static Site; D5 and AC5 require production isolation. AC1-AC3 are updated for the new host. Plan 1 remains historical; the Render-specific work is Plan 2.
