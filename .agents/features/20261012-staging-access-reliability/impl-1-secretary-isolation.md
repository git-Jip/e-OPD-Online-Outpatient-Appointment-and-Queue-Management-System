---
artifact: implementation
schema: 1
feature: 20261012-staging-access-reliability
revision: 2
status: ready-for-review
risk: high-risk
---

# Implementation 1: Secretary assignment isolation

- Plan: `plan-1-secretary-isolation.md`, revision 3
- Date: 2026-10-12
- Spec revision: 3
- Scope: hosted staging access proof; no permanent product code change

## Summary

The hosted Secretary access boundary passed in the isolated Supabase staging project. The existing Doctor Secretary's assigned-Doctor list contained two earlier DEMO requests and excluded the new Doctor's pending DEMO request. A direct signed-in review attempt for that foreign request returned `HTTP 404: Medical request not found.` Readback showed the foreign request remained `PENDING` with the same update time and no new notification or audit row. The two Doctor assignments were different in staging. The temporary local probe was removed after the single attempt.

The trial did **not** follow the approved exact-address invitation safeguard. Administrator UI entry first created an unintended near-match Doctor row and Clerk invitation. That invitation was revoked and the row made inactive after readback. The intended disposable Doctor then received a separate invitation. Two invitations were created in total; delivery of the near-match invitation was not established. This is a procedural failure of AC1, AC4, and AC9 even though the later access boundary behaved correctly.

The app displayed an intermittent account-sync error during the trial. `Try again` opened the expected role workspace, but the cause was not established. This access proof does not claim that sign-in reliability is fixed.

## User disposition after independent review

On 2026-10-12, after the independent reviewer marked Plan 1 blocked for the wrong-address invitation, the user chose: “Record access proof with documented exception.” The functional AC2/AC3 observations remain usable staging evidence. AC1/AC4/AC9 remain failed; the user decision does not convert them to passing criteria or authorize another invitation. Plan 1 is not eligible for an unqualified SDD pass or ship. The fictional staging evidence is retained, and the review must record this disposition separately from its original verdict.

## Hosted evidence and traceability

| Criterion | Observation |
| --- | --- |
| AC1, AC4 | Target, migration, bucket, provider, and outbox preflight passed. Before the intended Doctor's protected access, Clerk readback showed verified email, current legal acceptance, and authenticator MFA. **Failed exact-address stop safeguard:** the first Administrator UI submission created a near-match Doctor row and invitation instead of stopping before the wrong-target write. It was later revoked and deactivated. |
| AC9 | One invitation to the intended disposable Doctor was accepted, and the recipient privately set the password. **Failed bounded invitation procedure:** an earlier near-match invitation was also created, making two total. No replacement invitation was sent after the intended invitation. |
| AC2 | The invited Doctor created one October 19, 2026, 09:00–10:00 appointment schedule. The original disposable Patient created one appointment and one fictional medical certificate request for that Doctor. In the assigned Secretary's `Processed` list, two older own-Doctor DEMO requests were visible. In `Needs review`, there were zero own requests. The new Doctor's pending `DEMOTest` request was absent in both views. The Secretary's assigned Doctor and the new Doctor were confirmed different by staging readback. |
| AC3 | A temporary, locally gated UI probe used the signed-in Secretary's normal API client to submit one otherwise valid review update for the exact foreign request. The user reported `HTTP 404: Medical request not found.` Subsequent staging readback showed status `PENDING`, unchanged `updatedAt` (`2026-10-12 12:33:02.774`), and zero related notifications and audit rows. This was an assignment-scoped refusal, rather than a 401 or MFA failure. |
| AC10 | Conditional rollback was not needed for the intended Doctor, who completed onboarding. The unintended near-match row was made `INACTIVE`, and its pending invitation was revoked after exact readback; that cleanup does not erase the AC4/AC9 failure. |

The staging fixture is fictional and has no clinical document, charge, or payment. The earlier two own-Doctor requests were not changed. All fictional staging records remain for review.

## Cleanup and final state

- The one-time `isolationProbe` control was removed from `client/src/pages/doctor-secretary/SecretaryMedicalRequestsPage.jsx`. `git diff --exit-code --` for that file returned 0, and a search found no probe identifiers. There is no lasting product code or configuration diff for Plan 1.
- The Secretary signed out of the staging app. The final staging readback found zero queued SMS, zero active DEMO price rules, and a private document bucket.
- The staging app and API were started only for this trial on loopback ports 5175 and 4001. They are stopped at the end of this implementation step.
- No application SMS, application email, PayMongo charge, production write, or local-data copy was made. Clerk created two invitations: one unintended near-match invitation later revoked, then one intended invitation later accepted. Whether the first invitation email was delivered is unknown.

## Checks actually run

| Check | Result |
| --- | --- |
| Isolated `secretary-medical-requests-flow.test.js` against a disposable local database with 42 migrations, earlier Plan 1 attempt | Exit 0; includes foreign list exclusion and direct 404. The disposable database was removed. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; Vite emitted a large-chunk advisory. |
| `npm run db:validate` with a nonconnecting dummy URL | Exit 0; Prisma schema valid. |
| `scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate` | Exit 0; 0 failures, 0 warnings. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; 11 skills indexed. |
| `git diff --check` | Exit 0; only line-ending warnings for previously dirty tracked docs/task index. |

The full integration and end-to-end suites were not rerun; they could use a shared development database. The hosted test and targeted isolated suite cover this plan's access boundary. No product change requires a new regression suite here.

## Deviations and limits

- The first proposed extra identity was already linked as a staging Patient, so the trial stopped before conversion. The user revised and approved the spec and plan for one distinct Doctor invitation. A later Administrator form entry used a near-match address in error; the ensuing invitation violated that bounded approval. It was revoked and its staging row disabled before creating the intended Doctor.
- The recipient initially saw a Clerk sign-up refusal through a local browser route, then found the emailed invitation and completed onboarding in Edge. No Clerk protection was relaxed. The first app sync showed `Unable to connect to the server`; one retry opened the Doctor dashboard.
- The Secretary list briefly showed an account-sync error after refresh. One `Try again` returned the correct Secretary dashboard and the two own requests. The user's separate response said “No own requests or an error” during that transient state; the subsequent live page and earlier screenshot both showed the two own requests. Root cause of the intermittent sync error remains unresolved under Plan 2.
- The direct denial was observed through a temporary signed-in UI probe and confirmed by hosted state readback. The probe was removed. No permanent test-only route was introduced.

## Files changed

| File | Change |
| --- | --- |
| `impl-1-secretary-isolation.md` | Records the hosted trial, checks, cleanup, and limitations. |
| `.agents/state/tasks.md` | Advances Plan 1 to ready for independent review. |

Other dirty migration documents and feature artifacts predated this continuation and were left untouched. Temporary loopback setup files are ignored and outside this implementation diff.

## Reviewer notes

- Verify the actual product diff and Secretary service guards; this report is evidence, not a substitute for the diff.
- Do not repeat the Clerk invitation, hosted write, or protected review probe. The single direct denial and unchanged-state readback are already recorded.
- Plan 2's sign-in/upload diagnosis was independently reviewed earlier. The sign-in symptom remains open; Plan 1 is an access isolation result, not a reliability fix.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: one user-approved revision for the distinct Doctor invitation.
- Review rounds for this implementation: pending.
- Hosted acceptance coverage: AC2 and AC3 passed; AC1, AC4, and AC9 failed on the wrong-address invitation; AC10 did not trigger for the intended Doctor.
- Escaped defects: intermittent sign-in sync remains unclassified.
