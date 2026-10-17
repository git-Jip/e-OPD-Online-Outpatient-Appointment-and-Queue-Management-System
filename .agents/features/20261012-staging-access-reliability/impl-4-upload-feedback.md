---
artifact: implementation
schema: 1
feature: 20261012-staging-access-reliability
plan: 4
status: ready-for-review
---

# Doctor upload feedback

Changed `DoctorMedicalRequestsPage.jsx` and added `tests/unit/doctor-medical-upload-feedback.test.js`. An acknowledged upload now remains successful if the list refresh fails. A timed-out or disconnected POST is labeled unknown; the page reads the exact request without sending another POST and retains the selected file. Matching newer document metadata prompts inspection but is not treated as proof of the lost response. A persistent warning offers another read-only list check.

Before the change, the controlled handler test failed 3 of 4 cases: POST success plus GET failure showed success and generic error together, and both timeout cases offered retry without a readback. After the review fixes, all 9 cases pass, including unchanged metadata and a definite POST rejection. No staging upload or sign-in was made. The earlier staging toast's original cause remains unproven.

Checks: `node --test tests/unit/doctor-medical-upload-feedback.test.js` 9/9 pass; `npm run lint` pass after fixing one test regex lint error; `npm run build` pass with the existing large-chunk warning; `npm run db:validate` pass with a nonconnecting dummy URL; `git diff --check` pass; skill sync `-CheckOnly` pass; SDD doctor 0 failures, 0 warnings. Browser E2E and Doctor/Secretary integration tests were not run because this isolated worktree has no local test database configuration. The focused tests use controlled service responses and make no hosted request.

Fix round 1: An unresolved upload now blocks a second POST at the action handler and disables its button until the Doctor completes a read-only check and explicitly confirms inspection. A successful POST keeps a green success state beside a separate refresh warning; later polling clears that warning after a good GET. The stacked notices keep unrelated later errors visible. Added focused regressions for duplicate POST, stale warning, and later validation error.

Fix round 2: A readback must contain the exact request before it can enable the inspection acknowledgement; a missing request or failed GET keeps the upload unresolved. After an acknowledged POST, the native file input is cleared even when the list refresh fails; unknown outcomes retain the selected file. Added both regressions. The planner owns any acceptance wording change in Plan 4.

No migration is needed: only client feedback/control flow and a test changed; the schema, roles, permissions, statuses, relationships, and persisted fields are unchanged. Expert skills: `investigate-first`, `verify-and-stop`. Ready for independent review; no commit or push.
