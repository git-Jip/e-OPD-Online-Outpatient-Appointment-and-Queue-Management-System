# Trial design: staging assignment boundary and reliability diagnosis

- Feature: `.agents/features/20261012-staging-access-reliability/spec.md`
- Spec revision: 4
- Risk lane: high-risk

## Context and constraints

The app runs locally against the fixed Supabase staging project `cvztirltawmexeaymcht`. Hosted writes use only fictional records. Clerk remains the identity provider; no local password or role-policy shortcut is allowed. The already approved medical-document trial and its two requests remain intact. Unrelated dirty Supabase documentation files remain untouched.

The reviewed sign-in/upload diagnosis used the existing staging Doctor A. The separate Secretary isolation proof now uses one user-authorized invitation to a distinct disposable Doctor identity. Neither result substitutes for the other.

## Ownership and data flow

Administrator creates one fictional Doctor personnel record through the normal app path after confirming the exact user-designated address is absent from the development Clerk users, pending invitations, and staging roles. The normal path sends one seven-day Clerk invitation to a verified local staging-app origin. The recipient opens it on the same computer, sets a private password, verifies email, accepts current terms, and enrolls authenticator MFA. The new Doctor establishes a future schedule; the existing staging Patient books one fictional appointment and submits one labeled medical request tied to it. The existing Secretary stays assigned to the original Doctor. The Secretary's list and direct review endpoint must scope to that original Doctor, while the foreign request remains unchanged.

During bounded sign-in switches and one existing Doctor's DEMO PDF replacement, the local client, API, and read-only database/Storage inspection provide evidence. The helper may classify response status, stage, and request ID, but must not retain headers, session tokens, passwords, email addresses, phone numbers, PDF bytes, or full connection strings. A generic error without its failing boundary is inconclusive.

## Contracts

- Secretary list: `GET /api/doctor/medical-requests` omits requests whose appointment belongs to another Doctor.
- Secretary direct review: `PATCH /api/doctor/medical-requests/:id` refuses a foreign request without a status or notification change. A signed-in 404 is the expected scoped result.
- Personnel creation: one exact-address Clerk invitation is permitted after fixed-target, duplicate, redirect, and action-time access checks. Inspect the new staging row and Clerk invitation before retrying an uncertain response. The invited identity must satisfy email verification, Clerk `legalAcceptedAt` on or after the current Terms effective date, and personnel MFA before protected access. Admin prepopulates the staging row's consent field, so that field alone is insufficient.
- Doctor upload: one `POST /api/doctor/medical-requests/:id/document` replacement through current-session auth and normal reverification; compare HTTP outcome with request metadata and exact private-object inventory.

## Failure, security, and rollback

- Wrong target, failed TLS/hostname, unexpected real data, conflicting Clerk/staging identity or pending invitation, wrong redirect, public bucket, inherited application message/payment credentials, or pending SMS: stop before hosted write. Missing invited-user email verification, current Terms acceptance, or MFA: stop before protected Doctor access.
- Uncertain invitation outcome: inspect the exact staging user and Clerk invitation before any retry. Do not send a second invitation by assumption.
- Unclaimed invitation: stop before adding an appointment/request, disable the incomplete staging Doctor account, revoke a still-pending Clerk invitation, and preserve audit evidence. An intermediate signup existing-account response is not proof of failure; verify the final Clerk link and Doctor role first.
- Unauthorized Secretary success: stop, preserve sanitized evidence, do not create further fixtures or attempt a product fix without a new approved plan.
- Uncertain upload result: inspect request and object state first. Never blindly retry a POST. Restore the exact DEMO price rule to inactive through the UI and read it back. Keep the prepared fictional request and its current valid private object for review.
- Any observed sign-in failure must be separated into Clerk session, client request, API response, backend dependency, or local server availability before changing code. A later successful retry is not root-cause proof.

## Non-functional evidence

- Performance: record upload elapsed time and response category, without inferring a timeout from a saved object alone.
- Accessibility: no new UI is introduced by the diagnostic plans.
- Observability: sanitized request outcome and state comparison in implementation reports; no secret-bearing logs in Git.

## Alternatives rejected

- Create a second Secretary or bypass normal personnel creation: unnecessary for an existing Secretary's foreign-request denial and increases account risk.
- Reassign the existing Secretary temporarily: could alter live assignment semantics and audit state during the trial.
- Convert the previously checked Patient into a Doctor: that would change an existing account's access and does not provide a distinct test identity.
- Retry a failed-looking upload without readback: could duplicate or orphan private files.
- Change auth or upload code without a reproduced failure mechanism: may hide an infrastructure problem or weaken a security check. The local Prisma `P2028` interactive-transaction timeout is now reproduced and approved for a narrow code-first repair; it does not identify the historical hosted 500.
