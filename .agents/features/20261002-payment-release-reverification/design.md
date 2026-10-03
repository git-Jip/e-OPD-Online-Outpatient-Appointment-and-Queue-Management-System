# Design: release and payment reverification exceptions

- Feature: `20261002-payment-release-reverification`
- Spec revision: 1
- Risk: high (authentication and money)

## Trust boundaries

The browser calls the existing API with a Clerk session token. The route groups authenticate the user, check the local role and permission, and enforce personnel MFA for the active session. The named endpoints currently add a second `requireReverification` middleware. Remove only that endpoint-level middleware and its matching `useReverifiedAction` client wrapper. Do not alter `authenticate`, `authorizeRoles`, `authorizePermission`, `requireCompletePatientProfile`, or the Clerk sign-in and MFA setup.

## Affected endpoints

| Actor | Endpoint | Action |
| --- | --- | --- |
| Doctor | `PATCH /api/doctor/medical-requests/:id/release` | Release a prepared, paid document. |
| Patient | `POST /api/patient/payments/:id/paymongo-checkout` | Start hosted checkout. |
| Patient | `PATCH /api/patient/payments/:id/pay` | Choose cash onsite or clear that choice for online payment. |
| Doctor Secretary | `POST /api/doctor/appointments/:id/payment` | Post/edit consultation bill or record money received. |
| Doctor Secretary | `POST /api/doctor/medical-requests/:id/payment` | Post/edit request bill or record money received. |
| Doctor Secretary | `PATCH /api/doctor/payments/:id/verify` | Review an exceptional payment. |
| Doctor Secretary | `POST /api/doctor/payments/:id/qr` | Generate or reuse payment QR. |

`/api` is the client proxy prefix; route modules register the paths below it. Existing payment services still enforce patient ownership, assigned-doctor scope, posted-bill state, amount rules, active QR conflicts, and gateway confirmation. `releasePreparedMedicalRequest` still requires verified payment. The webhook and sync endpoints are not changed.

## Client behavior

Call the existing API service functions directly for these actions. Keep existing loading, success, error, refresh, and double-submit guards. Doctor upload and delete retain the reverification hook. OPD staff's shared payment workspace is read-only and is unaffected.

## Failure modes and rollback

If a Clerk session or role is invalid, the route group continues to reject access before the action. If payment or release state is invalid, the service continues to reject it without side effects. Rollback restores the seven route middleware entries and matching client wrappers, and reverts the approved requirement exception. No data or schema migration is involved.

## Revision 2: same-tab hosted checkout

The patient Payments page creates the PayMongo session through the existing authenticated API, then navigates the current tab to the returned hosted checkout URL. The existing PayMongo success/cancel URLs lead to the public `/payment-return` route. That page exposes no patient data and links back to `/patient/payments` with the payment ID and outcome in the query. After Clerk restores the session, the Payments page calls the existing online-payment sync endpoint for that bill. If the gateway has not confirmed it yet, the page reports pending confirmation and continues the existing ten-second reconciliation while open. A return URL alone never marks the bill paid. Checkout-creation errors leave the patient on the Payments page.
