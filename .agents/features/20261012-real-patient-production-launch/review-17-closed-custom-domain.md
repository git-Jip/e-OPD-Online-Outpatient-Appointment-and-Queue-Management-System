---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: pass
risk: high-risk
---

# Review 17: closed custom domain

- Plan: `plan-17-closed-custom-domain.md`; approved spec revision 6, D7 and the domain/TLS slice of AC13–AC15.
- Reviewer: independent `domain17_review` agent; did not implement this rollout or change Render, Spaceship, application code, or secrets.
- Baseline: local HEAD `a006696` (Plan 16 rollout record). Plan 17 has no application-code diff.
- Diff scope: uncommitted Plan 17 plan/report, its `prompts.md` entry, and the feature line in `tasks.md`; hosted changes are the custom-domain attachment and two DNS records.

## Round 1 (2026-10-16)

- Scope reviewed: apex and `www` DNS/TLS, hosted holding content, preserved Clerk DNS, and continued API closure.
- Verdict: **pass** for the closed custom-domain rollout only. This is not approval to activate React or open patient traffic.

### Checks run by reviewer

| Check | Actual result |
| --- | --- |
| Render Static Site settings | `eopd-bbhmc.com` and `www.eopd-bbhmc.com` each showed **Verified** and **Certificate Issued**; `www` showed redirect to the apex. The site remained Live on commit `32d661c`. |
| Spaceship authoritative DNS (`launch1.spaceship.net`) | Apex A is `216.24.57.1`; `www` CNAME is `e-opd-production-web.onrender.com`; no apex AAAA answer. Five Clerk CNAMEs are present: `accounts` → `accounts.clerk.services`, `clerk` → `frontend-api.clerk.services`, `clk._domainkey` → `dkim1.272mro460pmp.clerk.services`, `clk2._domainkey` → `dkim2.272mro460pmp.clerk.services`, `clkmail` → `mail.272mro460pmp.clerk.services`. Public resolver returned the apex A and `www` CNAME. |
| `curl.exe` HTTPS, certificate validation enabled | Apex `/` and `/doctor/dashboard`: HTTP 200, TLS verify result 0. `www/`: HTTP 301 to `https://eopd-bbhmc.com/`, TLS verify result 0. Existing Render URL: HTTP 200, TLS verify result 0. |
| Hosted body comparison | Apex root, apex nested route, and existing Render root each returned the same 417-character/419-byte HTML, SHA-256 `32f9161756df87aa48077d299eb9c698dfd08e1b90d50f976e5a80d29f0a60a2`. It says the portal has not opened and contains no script, form, image, stylesheet, Clerk, or API reference. |
| Render API dashboard and `curl.exe` | API service remained Live on `e7982de`, dashboard displayed **Maintenance Mode Enabled**, and public `/api/health` returned HTTP 503 with TLS verify result 0. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; known >500 kB chunk warning. Then `EOPD_STATIC_RELEASE=disabled; npm --prefix client run build:render` passed and restored local `dist` to only `index.html`. |
| `npm run db:validate` with fictional loopback URL | Passed, exit 0; Prisma schema valid without connecting to production. |
| `pwsh -NoProfile -File scripts/sync-skills.ps1 -CheckOnly`; `git diff --check` | Both passed, exit 0. |

Full server integration and Playwright suites were not run because Plan 17 changes no application code and those suites require mutable local database state or Clerk sessions. No production database access was made.

### Acceptance and traceability

| Criterion/task | Result | Evidence |
| --- | --- | --- |
| D7, T17.1 | Met for closed domain | Render Static Site has the owned domain attached; the paid API is separate and remains in Maintenance Mode. |
| T17.2 | Met | Authoritative DNS shows only the requested apex A and `www` CNAME alongside the five extant Clerk CNAMEs. No unrelated DNS edit appears in the implementation report. |
| AC13 domain/TLS slice, T17.3 | Met for this slice; full AC13 remains pending | Render shows both certificates issued; public HTTPS certificate verification succeeded for apex and `www`. Production Clerk origins, secrets, privacy notice/DPO, monitoring, and webhook URLs are outside Plan 17 and remain unverified. |
| AC14, T17.3 | Met for this rollout | Both domains lead only to the inert holding page, and the API remains behind Maintenance Mode (503 publicly). |
| AC15, T17.3 | Met for this rollout | Hosted HTML contains no app scripts, forms, API calls, client secret, or patient data; no secret was inspected during review. |

### Findings

No blocker or major finding. The pre-change values of all five Clerk CNAMEs were not independently archived in this review, so unchanged history cannot be proven from the current DNS response alone; their current authoritative targets match the implementation report and they remain present. This is a minor evidence limit, not a reason to open traffic or change DNS again.

### Scope and safety

- The working-tree diff contains only Plan 17 process artifacts; application code and `render.yaml` did not change. No schema, role, permission, enum, relationship, or persisted field changed, so no migration is needed.
- Expert skills applied: `sdd-review` and `migration` (forward/rollback boundary and preserved-record proof). The repository's `document-module` skill does not apply to this hosted rollout.
- Next step: `/sdd-ship` the reviewed Plan 17 artifacts when authorized. Keep the holding page and API Maintenance Mode while production Clerk and remaining launch checks are completed under separate approved plans.
