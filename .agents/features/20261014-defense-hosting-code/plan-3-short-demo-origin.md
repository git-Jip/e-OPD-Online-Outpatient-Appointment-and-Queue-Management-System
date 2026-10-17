---
artifact: plan
schema: 1
feature: 20261014-defense-hosting-code
revision: 1
status: plan-approved
risk: standard
---

# Plan 3: shorten the defense site's URL

Spec: [spec.md](spec.md), revision 2, D1-D5 and AC2-AC5. The user requested `e-opd-bbhmc.onrender.com` for the fictional-data site and authorized reuse of the current staging/test keys on 2026-10-16. Render kept the existing site's old hostname after a display-name change, so a separate Static Site is required for the short hostname. Its only copied key is the Clerk test publishable key; the existing test API retains the database, Clerk secret, and PayMongo test keys.

1. Change the exact allowed site origin in `server/scripts/assert-defense-preview.js` and its positive/negative unit cases. The old and interim demo origins must fail after `https://e-opd-bbhmc.onrender.com` is accepted. (D3, AC2, AC4)
2. Keep the original Blueprint web-service name in `render-defense.yaml`, but change its API `CLIENT_URL` to the short hostname. Keep staging Supabase, Clerk test, PayMongo test, and production Blueprint settings unchanged. (D1-D5, AC3, AC5)
3. Run the focused origin unit, lint, build, schema validation, and diff checks; obtain independent review before committing and pushing. Keep defense Blueprint Auto Sync paused. The new short Static Site uses the same Git branch, build command, test API URL, Clerk test publishable key, and SPA rewrite. Update the existing API `CLIENT_URL`, manually deploy the reviewed code, and verify health and sign-in. Do not manually sync the Blueprint if it proposes an added service. (AC2-AC5)

Evidence: `server/scripts/assert-defense-preview.js:5,68` pins the client host; `server/tests/unit/defense-preview-env.test.js:14,47` tests it; `render-defense.yaml:36,56` names the existing site and its API origin; `server/src/config/allowedOrigin.js:3-6` applies `CLIENT_URL` to CORS. Render Settings shows the existing Blueprint-managed Static Site and an editable name field.

Out of scope: new API services, credential rotation, secret-key copying to the frontend, live SMS, production Supabase access, real patient data, schema migrations, and production traffic. The unrelated `uiFInalization` application snapshot needs a separate integration review.
