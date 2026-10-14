---
artifact: spec
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: spec-approved
risk: standard
---

# Hosted defense preview

Approved scope: the user's 2026-10-14 choices of Vercel client, Render API, fictional Supabase staging data, Clerk development identities, PayMongo test mode, and a manual third-in-line SMS action. This is a defense preview, not the separate real-patient production launch.

## Decisions

| ID | Decision |
| --- | --- |
| D1 | The hosted preview uses Supabase staging project `cvztirltawmexeaymcht`; it must reject production project `khqovdlsgzjyfzmuckyy` and unknown database targets. |
| D2 | Hosted sign-in uses Clerk test keys, and online payment uses PayMongo test keys. |
| D3 | The client runs on Vercel and the long-running API runs on Render with the client origin explicitly allowed. |
| D4 | No secrets enter tracked files or `VITE_` variables. SMS stays staff-triggered; provider setup and actual sending are separate. |

## Acceptance

- AC1: IF the Vercel build lacks an HTTPS API URL or Clerk test publishable key, THEN the build SHALL fail with a useful non-secret error.
- AC2: IF the Render preview points at a non-staging database or storage project, uses live Clerk/PayMongo keys, or lacks its required configuration, THEN startup SHALL fail before application startup can mutate data.
- AC3: THE repository SHALL provide reviewable Vercel/Render configuration without credential values.
- AC4: THE server SHALL retain exact-origin CORS and the existing manual third-in-line SMS behavior.

Out of scope: deployment, billing-plan selection, live SMS, production Supabase access, real patient data, schema migrations, and changing payment behavior.
