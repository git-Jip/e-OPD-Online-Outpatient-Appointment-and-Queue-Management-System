---
artifact: plan
schema: 1
feature: 20261016-hosted-app-update
revision: 1
status: planned
risk: high-risk
---

# Plan 4: Remaining platform changes and hosted release

Account for remaining changed non-documentation paths: shared components,
PWA/install behavior, auth reliability changes, server tracing/error handling,
appointment interval logic, assets, packages, scripts, and tests. Do not
replace current MFA, patient linking, schema, or deployment guards with older
versions. Maintain a per-path integration ledger using the two source commits'
changed-path list and close every entry as integrated, equivalent, or blocked.

Run the complete repository check set where the required local services are
available, plus focused Clerk session/MFA, patient-link, authorization,
PayMongo, and deployment-guard checks. Obtain an independent final review of
the combined diff. Push application code only after it passes. Deploy the
existing short Render test site and API in compatible order; verify hosted
login, patient registration, API health, exact-origin CORS, and five-role smoke
checks with fictional accounts. Keep the production services closed.

Acceptance: spec AC3-5. If any path remains blocked, report it rather than
claiming the hosted update is complete.
