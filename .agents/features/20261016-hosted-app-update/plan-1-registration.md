---
artifact: plan
schema: 1
feature: 20261016-hosted-app-update
revision: 1
status: planned
risk: high-risk
---

# Plan 1: Patient sign-up and profile

Port the public patient-type choice, pre-account patient form, short-lived
tab-scoped draft, and profile completion from `uiFInalization` into the
hosted branch. Adapt `SignUpPage`, `PatientProfilePage`, and the minimum
`AuthContext` hooks; do not replace the hosted auth context, MFA gate, logout,
or session-epoch protections. Keep invitation continuation outside the public
pre-account step. Reconcile the draft only to the Clerk user that actually
completed this signup, and clear it on mismatch, logout, expiry, or failure.

Check the current server signup/sync response contract before connecting the
draft. Add targeted tests for new/existing patient choices, interrupted signup,
wrong-user reuse, invitation continuation, and patient-record ownership.
Run client lint/build and relevant auth/profile integration tests. Review this
slice independently before pushing or deploying.

Acceptance: spec AC1, AC3-5 where relevant. No schema or remote-data change.
