---
artifact: spec
schema: 1
feature: 20261016-hosted-app-update
revision: 1
status: spec-approved
risk: high-risk
---

# Bring the pushed application update to the hosted test site

The user requested that all application code changes in `uiFInalization`
commits `ea73956` and `b6745d6` reach the hosted test system, excluding
documentation. The observed mismatch is especially visible in patient
registration: the hosted `/signup` still opens the older Clerk form, while
the pushed code starts with patient type and information before account setup.

## Decisions

- Use `defense-render-preview` as the deployment base and
  `uiFInalization` as the source of application behavior. Their histories are
  unrelated, so a branch replacement or whole-file copy is not an integration.
- Account for every changed application path in those two source commits.
  Port its intended behavior or record why the deployed branch already has an
  equivalent. Documentation and `.agents` artifacts are excluded from the push.
- Preserve the hosted branch's application-managed MFA, session revocation,
  patient record-link protections, staging-only deployment guard, production
  isolation, and exact-origin CORS. The user's earlier instruction was to
  preserve all current security behavior.
- Keep fictional staging data, Clerk development keys, and PayMongo test keys.
  Do not migrate data or enable real-patient production access in this work.
- Move in reviewable slices, with checks and an independent review before each
  push or deployment. Deploy the client/API only after the corresponding slice
  passes its checks.

## Acceptance

1. Public patient sign-up presents the updated patient-type and information
   flow and completes account creation without exposing one patient's draft
   to another account or bypassing record-link review.
2. Staff walk-in, patient directory, appointments, queue, payments, reports,
   admin pages, and shared UI reflect the source commits' intended behavior
   where those paths changed.
3. Every changed non-documentation path in the source commits is marked
   integrated, already equivalent, or blocked with a specific reason; none is
   silently omitted.
4. MFA, authorization, patient ownership, production guards, and staging/test
   isolation continue to pass the relevant hosted-branch checks.
5. The short site `https://e-opd-bbhmc.onrender.com` remains usable; the
   updated hosted commit and healthy API are verified after deployment.
