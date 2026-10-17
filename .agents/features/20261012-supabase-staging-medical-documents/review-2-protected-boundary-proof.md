---
artifact: review
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 1
status: pass
risk: high-risk
---

# Review 2: Protected medical-document boundaries

- Plan: `plan-2-protected-boundary-proof.md`
- Spec: `spec.md`, revision 2
- Reviewer: fresh independent reviewer agent, 2026-10-12
- Independent from implementation: yes; I made no product, staging, or fixture changes
- Baseline: `90802bd57636eacdb611f77179f0b3571e139845`
- Diff scope: the new, untracked `.agents/features/20261012-supabase-staging-medical-documents/` artifacts and this feature's line in `.agents/state/tasks.md`. The two dirty Supabase documentation files predate this review and are outside this feature. No application source, schema, migration, configuration, or environment file is in the feature diff.

## Round 2 (2026-10-12)

- Scope reviewed: Plan 2 against the approved revision-2 spec, Plan 1 report and Review 1 findings, accepted ADR 0001, repository source, real working-tree diff, and this reviewer's local checks.
- Verdict: **pass**. The three previously missing protected responses are recorded with signed-in role identity and response shape; follow-up state and cleanup are recorded. This is a review of the implementer's staging observations, not an independent readback of Supabase or replay of the hosted requests.
- Decisions: D1-D8 and ADR 0001 are consistent with the reports and source. D7 deliberately leaves cross-assignment Secretary access unverified. No migration is needed because this trial changes no schema, role, permission, status definition, relationship, or persisted field.
- Expert skills: `sdd-review` workflow. The repository skill index and folder scan contain no matching non-workflow expert skill for this staging verification review; `document-module` concerns role/module documentation, which this plan did not edit.

### Checks run by this reviewer

| Command | Result |
| --- | --- |
| `git status --short --branch`, `git diff --stat`, `git diff -- .agents/state/tasks.md`, untracked feature inventory, and `git rev-parse HEAD` | Exit 0; branch `SupabaseMigration`, baseline above. Only the feature artifacts and task entry belong to this review. The two unrelated dirty Supabase docs were preserved. |
| `git diff --exit-code -- client/src/layouts/DashboardLayout.jsx` | Exit 0; temporary probe is absent from this product file. `git diff --name-only` lists no product source. |
| `git diff --check` | Exit 0; Git reported only CRLF conversion warnings for the already edited task and unrelated documentation files. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` with a nonconnecting dummy `DATABASE_URL` | Exit 0; Prisma schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; 11 skills indexed. |
| `scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-medical-documents -AllowProjectTemplate` | Exit 0; zero failures and zero warnings before this review file was written. |
| Medical-document integration and browser suites | Not run. The relevant integration file writes fixtures; a separate disposable local test database was not available, and the suites must not target hosted staging. Source assertions in an unrun test are not counted as a passing test. |

### Acceptance

| Criterion | Result | Evidence and limit |
| --- | --- | --- |
| AC1 | Reported met | Fresh fixed-target/TLS/identity/private-bucket/provider/outbox preflight before writes in `impl-2-protected-boundary-proof.md:38`. No independent hosted readback. |
| AC2 | Reported met | Original Patient's one labeled follow-up request and authenticated pre-release GET returned HTTP 404, JSON, and no document/redirect/attachment (`impl-2-protected-boundary-proof.md:34`). The assigned-role worklist path was observed in Plan 1 (`impl-1-document-trial.md:35-36`). The source lookup requires `RELEASED` (`server/src/services/medicalRequestService.js:886-907`). |
| AC3 | Reported met | Assigned Secretary approval, Doctor MFA, and upload reverification in `impl-1-document-trial.md:36` and follow-up Doctor upload in `impl-2-protected-boundary-proof.md:35`; protected Doctor route in `server/src/routes/doctorModuleRoutes.js:104-113`. |
| AC4 | Reported met | Plan 1 A/B/removal/C object and metadata readbacks in `impl-1-document-trial.md:37`; Plan 2 retained one exact object per request (`impl-2-protected-boundary-proof.md:38-39`). The reviewer did not inspect private Storage directly. |
| AC5 | Reported met | One signed-in Doctor release attempt returned HTTP 409 while the follow-up bill was `UNPAID`; UI reload and final query kept `READY_FOR_RELEASE`/`UNPAID` (`impl-2-protected-boundary-proof.md:35`). The service checks verified payment before the update (`server/src/services/medicalRequestService.js:824-856`). |
| AC6 | Reported met | Plan 1 bill readback recorded PHP 1 subtotal/discount, PHP 0 due/received, `FULL_DISCOUNT`, `VERIFIED`, and no gateway reference (`impl-1-document-trial.md:39`). No follow-up payment was posted. |
| AC7 | Reported met | Plan 1 owner mailbox and 626-byte, SHA-256-matched API download (`impl-1-document-trial.md:40`); Plan 2 retained the first request as `RELEASED` with one matching private object (`impl-2-protected-boundary-proof.md:38-39`). |
| AC8 | Reported met | Distinct signed-in second Patient's direct protected GET for the existing released request returned HTTP 404, JSON, and no document/redirect/attachment (`impl-2-protected-boundary-proof.md:36`). The source query includes owning `patientId` (`server/src/services/medicalRequestService.js:886-907`). No 401 or reverification-only 403 was used as proof. |
| AC9 | Reported met | Disabled provider credentials, private bucket and exact objects, no live delivery, and zero pending/processing SMS in `impl-2-protected-boundary-proof.md:38`; local source count comparison at `:40`. No tracked key or client-side service-key change is present. |
| AC10 | Reported met | Two labeled requests/two exact private objects retained, price rule inactive, UI audit events for Plan 2, temporary probe gone, and listeners stopped (`impl-2-protected-boundary-proof.md:37-40`). The Plan 1 direct SQL deactivation has no app audit event, explicitly recorded at `:37`. |

### Traceability

| Task | Result | Evidence |
| --- | --- | --- |
| T2.1 | Reported met | Fixed-target read-only preflight and preserved Plan 1 state: `impl-2-protected-boundary-proof.md:38-39`. |
| T2.2 | Reported met | Second Patient direct 404 and no document response: `impl-2-protected-boundary-proof.md:36`. |
| T2.3 | Reported met | Follow-up request owner 404, Secretary approval, Doctor upload, unpaid release 409 and unchanged state: `impl-2-protected-boundary-proof.md:34-35`. |
| T2.4 | Reported met | UI deactivation/audit, private object/outbox/local-count readbacks, temporary source removal and listener shutdown: `impl-2-protected-boundary-proof.md:28,37-40`. |

### Review 1 findings

| Finding | Disposition |
| --- | --- |
| F1 | Closed by the recorded direct authenticated owner pre-release 404 with no document response. |
| F2 | Closed by the recorded one-time Doctor unpaid-release 409 and unchanged `READY_FOR_RELEASE`/`UNPAID` readback. |
| F3 | Closed by the recorded distinct second Patient direct 404 for the first Patient's released request. |
| F4 | Evidence gap closed: Plan 2's UI rule changes have two audit entries, while Plan 1's SQL deactivation correctly remains documented as unaudited by the app. The past event cannot be reconstructed. |
| F5 | Open as a separate product defect: the earlier false upload-error toast did not recur, but its cause has not been fixed or verified. It does not block this verification-only plan. |

### Findings and limits

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F5 carry-forward | minor | A successful Plan 1 upload displayed an error toast. The cause remains unknown; a later upload succeeding does not prove it fixed. | `impl-1-document-trial.md:47`; `impl-2-protected-boundary-proof.md:44` | Track and investigate the upload response/refresh path in a separately approved product fix, then verify the corrected feedback with a disposable fixture. |
| Sign-in reliability | minor | The second Patient and Administrator initially saw a generic account-connection error, and wrong cached role sessions had to be signed out before continuing. Correct role identity was confirmed before each protected check, so this does not invalidate the recorded outcomes. | `impl-2-protected-boundary-proof.md:45` | Investigate the intermittent Clerk-to-app sync and session-switching behavior in a separate focused task before relying on unattended staging runs. |

### Scope and safety

- No product-code diff, schema migration, auth-policy change, Storage-policy change, tracked secret, commit, or push belongs to this plan. The final source status was checked after the build.
- I did not use credentials, open the hosted project, write to staging, launch the local trial app, or resend any document, payment, email, or SMS. Hosted checks and the PDF content/bytes are accepted only as the implementer's recorded observations; no raw response capture is retained here.
- Cross-assignment Secretary denial remains pending by approved D7. The follow-up request remains intentionally unpaid and unreleased, with its DEMO PDF retained. The false upload-error toast and intermittent sign-in remain separate product issues.
- Next step: `/sdd-ship` only if the user asks to commit. No push, deployment, or production migration is authorized by this review.
