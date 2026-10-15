---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 16: publish the closed Render holding site

- Feature: `spec.md`, approved revision 6; D7, AC13–AC15.
- Depends on: Plan 15 independent pass and local commit `32d661c`; production API remains behind Maintenance Mode.
- Status: plan-approved by the user on 2026-10-16 for the guarded push and closed holding-site rollout only.
- Scope: initial holding site only, not the React application or public patient launch.

## Goal and evidence

Publish only the reviewed inert holding page on a Render Static Site. The onrender.com URL may be publicly reachable, but it must have no registration, Clerk, API request, or app assets. Keep the paid API closed in Maintenance Mode and leave the owned domain, live frontend variables, and patient cutover for later checks.

- `render.yaml:1-62`: the paid API retains Maintenance Mode and service auto-deploy off.
- `render.yaml:63-78`: the new static service defaults to `EOPD_STATIC_RELEASE=disabled` and service auto-deploy off.
- `client/scripts/render-build.mjs:7-42`: the disabled build clears `dist` and writes only `index.html`.
- `review-15-render-static-preparation.md`: independent local verdict passed; no hosted site was created.
- [Render Blueprint documentation](https://render.com/docs/infrastructure-as-code): Blueprint Auto Sync can apply added services on a branch push even when service auto-deploy is off; its Settings page can disable Auto Sync.
- `git ls-remote` on 2026-10-16: remote `patient-launch` was `e7982de`, the parent of local reviewed commit `32d661c`.

## Steps

1. Inspect the existing Render Blueprint (expected `exs-db7omfqvcj2c73ed0jp0`) for this repository and `patient-launch`. Confirm its API service is `srv-db8f4lgm7kps73e5i4q0`, that its status is healthy behind Maintenance Mode, and that no `e-opd-production-web` service already exists. Disable Blueprint Auto Sync if it is on; verify the saved setting before a push. Stop if the Blueprint or workspace does not match.
2. Recheck the remote branch tip and that local commit `32d661c` is a clean descendant. Recheck the reviewed build, committed diff/secret scan, and Render Blueprint syntax. Push the exact reviewed commit to `origin/patient-launch` without force only after Auto Sync is confirmed off. Stop on remote divergence.
3. Preview the Blueprint diff in Render. It must add only `e-opd-production-web` and leave the existing paid API configuration intact. Manually sync only after this diff is confirmed. If Render indicates a charge or a different service mutation, stop. Keep `EOPD_STATIC_RELEASE=disabled`; enter no Clerk, API, database, payment, or SMS secret for the static site.
4. Verify the new site's rendered root and a nested route return the same holding HTML; inspect the deployed artifact/network for zero app JavaScript, registration form, Clerk script, and API calls. Verify HTTPS and that the API still has Maintenance Mode enabled and a healthy current deployment. Record the site URL and deployment ID. If any check fails, leave the API closed, disable the static service or restore the holding build, and investigate before proceeding.

## Traceability and acceptance

| Task | Criterion | Evidence |
| --- | --- | --- |
| T16.1 guarded push | AC14–AC15 | Blueprint Auto Sync off, exact remote parent, clean reviewed commit, no secrets |
| T16.2 manual static sync | D7, AC13 prerequisite | Blueprint diff and new Render Static Site ID |
| T16.3 hosted holding proof | AC14–AC15 | HTTPS response, no app assets/calls, API Maintenance Mode still enabled |

No local or staging data, identities, or files move to production. This plan does not enable the React app, attach the hospital domain, change Clerk origins, accept patients, run payments or SMS, or remove API Maintenance Mode. Those require later cutover checks. A static holding page is not evidence that the real-patient system is ready.

## Verification and review

- Capture Render settings and Blueprint preview before push/sync; verify Git remote hash again after push.
- Check the hosted site through HTTPS and inspect the page/network. Confirm the API's Maintenance Mode after sync.
- Record actual results without secret values or patient details in `impl-16-render-static-holding-rollout.md`; obtain independent operational review in `review-16-render-static-holding-rollout.md`.
- Expert skill: `migration` for the reversible local-to-hosted configuration transition and stop/rollback points.
