---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 16: closed Render holding-site rollout

- Plan: `plan-16-render-static-holding-rollout.md`; approved spec revision 6, D7 and AC13–AC15.
- Reviewer: independent `plan16_review` agent; did not implement, push, or deploy this change.
- Baseline: `e7982de6d9d53655326be94eb3594b9265ad8939`, parent of the reviewed Plan 15 commit.
- Diff scope: hosted rollout of commit `32d661c61bed0e3de0025747e039bf91765c74a7`. No new application-code diff in Plan 16. Uncommitted Plan 16 plan/report and the Plan 16 prompt/task-state lines are process artifacts, not application code.

## Round 1 (2026-10-16)

- Scope reviewed: guarded remote push, manual Blueprint sync, closed static-site artifact, and continued API closure.
- Verdict: **pass** for the holding-site rollout only. This does not approve React activation, hospital-domain cutover, patient registration, live payments, or SMS.

### Checks run by reviewer

| Check | Actual result |
| --- | --- |
| `git ls-remote --heads origin patient-launch` | Pass: remote tip is exactly `32d661c61bed0e3de0025747e039bf91765c74a7`. Local HEAD is the same commit and its parent is `e7982de6d9d53655326be94eb3594b9265ad8939`. |
| Render Blueprint dashboard | Pass: Blueprint `exs-db7omfqvcj2c73ed0jp0` shows **Sync paused**; Settings shows **Auto Sync: No** and branch `patient-launch`. Resource list contains the deployed static site and the API in **Maintenance mode**. |
| Render static-service dashboard | Pass: site `srv-db8hboqvcj2c73adhhig` is **Live** at deployment `dep-db8hbpavcj2c73adhjcg`, last successfully deployed commit `32d661c61bed0e3de0025747e039bf91765c74a7`. |
| HTTPS GET `/` and `/doctor/dashboard` | Pass: both returned HTTP 200, the same 417-character HTML and SHA-256 `32f9161756df87aa48077d299eb9c698dfd08e1b90d50f976e5a80d29f0a60a2`. The HTML contains the holding heading and no `<script>`, form, Clerk reference, `/api/` path, or asset reference. |
| `EOPD_STATIC_RELEASE=disabled; npm --prefix client run build:render` | Pass: generated only `client/dist/index.html`; its 417-character content has the same SHA-256 as both hosted routes. |
| Render API dashboard and HTTPS health endpoint | Pass for closure: service `srv-db8f4lgm7kps73e5i4q0` shows **Maintenance Mode Enabled** and live deployment `dep-db8gtvgu01pc7386hck0` from `e7982de6d9d53655326be94eb3594b9265ad8939`. Public `/api/health` returned HTTP 503 while maintenance was enabled. This check does not probe the private app's health behind maintenance. |
| `node --test tests/unit/render-static-build.test.js` | Pass, 1/1, covering closed and guarded build modes. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0, with the previously known >500 kB chunk warning. The reviewer then restored the closed `dist` with `build:render`. |
| `npm run db:validate` with fictional loopback URL | Pass: Prisma schema valid; no database connection or production data access. |
| `git diff --check` | Pass, exit 0. |

Full server integration tests and Playwright were not run: Plan 16 changes no application behavior and those suites require a mutable local database or Clerk sessions. The reviewer made no hosted mutation and did not inspect secrets. The web retrieval tool could not access the Render URL, so the HTTPS verification above used independent direct requests from the review host.

### Acceptance and traceability

| Criterion/task | Result | Evidence |
| --- | --- | --- |
| D7, T16.2 | Met for initial holding host | Render dashboard lists the static site `srv-db8hboqvcj2c73adhhig` and the separate paid API `srv-db8f4lgm7kps73e5i4q0`. |
| AC13, T16.2–T16.3 | Holding-site prerequisite met; full criterion pending | `onrender.com` site serves HTTPS. The owned `eopd-bbhmc.com` domain, production Clerk origins, frontend variables, privacy notice/DPO, monitoring, and integration checks are future cutover work. |
| AC14, T16.1–T16.3 | Met for this rollout | Blueprint Auto Sync remains No; hosted routes serve only the holding page; API dashboard shows Maintenance Mode Enabled and public health returns 503. |
| AC15, T16.1–T16.3 | Met for this rollout | Hosted HTML contains no scripts or API references and exactly matches the closed build. `render.yaml:74-78` configures only Node version and the disabled release switch for the static site. No credential value was exposed during review. |

### Findings

No blocker or major finding within Plan 16. The static site is publicly reachable by its Render URL, as the approved plan anticipated, but contains no patient application. The API's internal health, production domain/TLS, Clerk, payment, SMS, storage, backup, and five-role behavior remain unverified for public cutover; this pass must not be treated as launch approval.

### Scope and safety

- No database schema, role, permission, status, or persisted field changed in Plan 16; no migration is needed.
- The reviewer did not alter Render settings, deploy, push, or touch patient data. Only this review and the feature's task-state line were written.
- Expert skills applied: `sdd-review` and `migration` (reversibility and closed-cutover proof). Repository `document-module` does not apply to this hosted configuration review.
- Next step: `/sdd-ship` for the reviewed Plan 16 artifacts when authorized, then a separately approved plan for production domain, live frontend configuration, Clerk/MFA validation, and the remaining cutover checks. Keep the API in Maintenance Mode.
