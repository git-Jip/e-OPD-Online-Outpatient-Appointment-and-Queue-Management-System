---
artifact: plan
schema: 1
feature: 20261012-staging-access-reliability
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: Keep Doctor upload feedback tied to the upload outcome

- Feature: `.agents/features/20261012-staging-access-reliability/spec.md`
- Implements decisions: D4 and D6; continues the unresolved upload branch of conditional AC7.
- Spec revision: 3.
- Depends on: reviewed Plan 2 diagnosis. It is independent of Plan 3's sign-in trace.
- Status: plan-approved
- Approved by: user direction to focus on fixing the problem, 2026-10-12.
- Estimate: about 140 lines of UI and focused regression work. Split before any server change; a server failure would need its own cause-specific plan.

## Goal

An acknowledged successful Doctor upload stays labeled successful if the subsequent request-list refresh fails. If the upload response is lost, the page reports an unknown outcome and instructs the Doctor to verify the request before any retry. This fixes demonstrable feedback paths without claiming the earlier untraced staging toast's cause is known.

## Evidence (checked in the repository)

- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:94-104`: `loadRequests` catches a GET failure and writes the page's shared error state.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:184-255`: the upload awaits the POST, sets success, then calls `loadRequests` in the same action; the timeout branch currently offers a retry while the POST outcome may be unknown.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:335-336`: success and error banners can render together.
- `client/src/services/doctorModuleService.js:98-139`: the multipart POST has a 120-second client timeout.
- `server/src/services/medicalRequestService.js:580-717`: the server stores the new object and updates request/payment/notification state before returning a response; staging object paths are unique in `server/src/services/documentStorageService.js:96-128`.
- `.agents/features/20261012-staging-access-reliability/impl-2-error-diagnosis.md:35-36`: the later bounded upload returned POST 201 and GET 200. The earlier misleading feedback was not reproduced and its HTTP result was not saved.

## Phases

### Phase 1: prove the feedback fault locally

- Use a controlled browser against a disposable local fixture with the document POST and list GET intercepted, or an equivalent dependency-free harness that cannot reach staging. Do not sign into the staging app for this test. Simulate a successful document POST followed by a failed request-list GET. Confirm the current page shows a generic error alongside upload success, without sending a real document to staging.
- Separately simulate an upload timeout after an unknown server outcome. Confirm the current prompt encourages an unverified retry. Record these source-level reproductions in the implementation report; do not attribute the earlier staging event to either path.
- If either path cannot be reproduced, stop that part and report the reason instead of implementing its proposed change.

### Phase 2: separate the outcomes

- Keep the upload result separate from the list refresh result. After an acknowledged POST success, show an unambiguous upload success and, if necessary, a specific warning that the list could not refresh. Do not display a generic upload-failure message for that sequence.
- On a timed-out or disconnected POST with no definitive response, keep the selected file and report that the outcome is unknown. Do not tell the Doctor simply to retry. Offer a read-only refresh/inspection path for the exact request. Compare its document metadata to the before-attempt snapshot: a newer `uploadedAt` plus matching selected filename and size can indicate a changed document, but cannot prove object identity or turn the lost response into definitive success. Prompt the Doctor to inspect it before deciding to retry. If readback fails or is ambiguous, keep the outcome unknown.
- Preserve filename/date validation, Clerk reverification, Doctor ownership checks, payment gating, and the existing server upload contract. Do not add automatic POST retry, new storage objects, a dependency, or a database field.

### Phase 3: focused verification and independent review

- Replay controlled POST 201 plus GET failure, POST timeout with both readable and unreadable follow-up state, and ordinary POST failure. Check that each message matches the actual certainty level and that the browser issues no second POST automatically.
- Run lint, build, relevant local medical-request tests, and schema validation with a nonconnecting dummy URL. Keep all fixture-writing tests on a disposable local database. An independent reviewer checks the real diff and replays the local outcome matrix.
- Do not perform another hosted upload: the spec's one bounded DEMO replacement was already used in Plan 2. A later real failure still requires its own captured HTTP/server cause before a server fix or a claim that the historic staging symptom is closed.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance | Test/evidence |
| --- | --- | --- | --- | --- |
| T4.1 | Plan 2 review | controlled Doctor page test | D4, conditional AC7 continuation | POST-201/GET-failure and unknown-timeout reproductions, no hosted write. |
| T4.2 | T4.1 proof | Doctor page and minimal support code | AC6 safety regression | Upload result and refresh result distinguished; no blind retry. |
| T4.3 | T4.2 | focused tests/review | AC7 regression proof | Outcome matrix, exactly one POST, preserved ownership and payment rules. |

Plan 2 remains the original owner of AC6 and AC7's staging diagnosis. These tasks guard the source-level feedback paths that remained open after it.

## Tests

- Acknowledged POST 201 plus failed GET yields upload success with a refresh-specific warning, never an upload-failure claim.
- Failed POST yields failure only; no success claim.
- Timeout/disconnect after unknown POST yields an unknown-outcome message, selected file retained, and no automatic retry.
- A readback with a changed timestamp and matching filename/size prompts inspection, without falsely declaring the lost POST successful; a failed or ambiguous readback leaves the outcome unknown.
- Existing Doctor, Patient, Secretary, and payment/document access boundaries stay unchanged.

## Out of scope

- Real patient or clinical content, production data, deployment, payment, live SMS, application SMTP, new Clerk invitations, role/permission/MFA/storage/schema changes, another hosted DEMO upload, automatic retries, or a speculative server-side fix.
- Claiming the historical staging toast's root cause has been identified from the later successful upload.
- Commit or push.

## Acceptance

- Conditional spec AC7: a reproduced feedback sequence receives a focused fix and regression proof; unobserved server behavior remains open.
- Technical: no uninspected second POST after an uncertain outcome, unchanged server contract, no secret or medical-document content in test reports.
- Database migration: none, because this plan changes only presentation/control flow and no persisted schema, role, permission, status, enum, or relationship.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with a dummy URL, focused local medical-request tests, `scripts/sync-skills.ps1 -CheckOnly`, and `scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate`.
- Manual: controlled browser response matrix against a disposable local fixture or fully intercepted equivalent, with no staging authentication or document write; review exact message text and network POST count.

## Expert skills to apply

- `investigate-first`: retain the distinction between a reproduced UI path and the unknown historical server outcome.
- `verify-and-stop`: keep the test to controlled responses and prevent a second upload.

## Risks and stop points

- The historical error might have been a post-commit server failure: this UI change must not be described as a server root-cause repair.
- A readback may be unavailable or ambiguous: retain the unknown-outcome state and never infer failure or success from the timeout alone.
- Any controlled test attempts a real staging POST: stop it before sending; use local interception or a disposable local fixture only.
