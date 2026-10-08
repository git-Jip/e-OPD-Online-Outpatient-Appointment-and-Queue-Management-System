# Clerk Authentication And MFA Setup

e-OPD uses Clerk as its only runtime identity provider. Local email/password endpoints and application-issued browser JWTs are disabled outside the integration-test environment.

## Required Clerk Policy

Configure both the development and production Clerk instances with these controls before launch:

- Keep username-or-email/password as the primary first-factor sign-in method, with email-code and Google shown as separate alternatives. New patient registration requires a unique username. Existing patients created before this setting may continue signing in with their verified email and can add a username from Account Security.
- Keep Clerk's instance-wide **Require MFA** options disabled. Those options apply to every account and cannot express e-OPD's role-based policy.
- Enable authenticator-app TOTP and one-time backup codes. e-OPD allows patients to enroll optionally and requires enrollment for Doctor, Doctor Secretary, OPD Staff, and Administrator accounts before personnel workspace or protected API access.
- During authenticator enrollment, the six-digit setup code comes from the authenticator app after scanning Clerk's QR code. Clerk does not send this MFA setup code by email.
- Disable passkeys so the supported second-factor flow is limited to authenticator-app codes and one-time backup codes.
- Do not use PhilSMS as the primary second factor. PhilSMS remains an operational notification channel.
- Keep Clerk reverification enabled for protected actions that still require it. e-OPD requests the `strict` preset for those patient actions so Clerk can use an available verification factor, and the `strict_mfa` preset for those personnel actions. Doctor medical-request release, patient or doctor-secretary payment actions, OPD staff patient account-connection actions, and patient counter-code redemption use the signed-in session without an extra reverification prompt. Personnel authenticator sign-in remains required; normal role, permission, record ownership, payment, and release checks still apply.
- Require express legal consent during sign-up and configure the public Terms and Privacy URLs. Clerk must record the acceptance before it creates a patient identity.
- Set the application URLs and allowed origins for local development and `https://e-opd-bbhmc.com` before production deployment.
- Use separate development and production keys. Never place a Clerk secret key in the client environment.
- Password policy: minimum 8 characters (the NIST SP 800-63B floor for memorized secrets), minimum zxcvbn strength 2, and breached-password checking enabled both when a password is set and at sign-in. Because the length and strength gates are deliberately patient-friendly, the breach check is the control carrying the remaining weight — do not set `disable_hibp` to `true` without replacing it with something equivalent. The client mirrors the minimum length in `client/src/config/passwordPolicy.js`; the two must be changed together or the app will show a friendly rule that Clerk then rejects.

The client needs `VITE_CLERK_PUBLISHABLE_KEY`. The server needs the matching `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. Production startup rejects missing or malformed Clerk keys.

## Claim, Link, And Configure The Clerk Application

The repository is linked to the `e-OPD` Clerk application. On a new workstation, or when starting from an unclaimed application, authenticate and link it before changing policy:

```powershell
npx -y clerk@latest auth login
npx -y clerk@latest apps list --json
npx -y clerk@latest link --app <application_id>
npx -y clerk@latest config pull --output clerk-config.before.json
npx -y clerk@latest config schema
```

The repository includes `clerk.config.patch.json` with the required MFA, password, legal-consent, attack-protection, phone-factor, and session policy. Review and apply it with:

```powershell
npx -y clerk@latest config patch --file clerk.config.patch.json --dry-run
npx -y clerk@latest config patch --file clerk.config.patch.json --yes
```

Do not use `clerk config put`; it replaces the entire instance configuration.

After configuration, verify the effective policy from fresh browser sessions. A newly registered patient must be able to enter the patient flow without authenticator enrollment. An invited Doctor, Doctor Secretary, OPD Staff, or Administrator account must be directed to authenticator enrollment and remain blocked from personnel workspaces and protected APIs until a second factor is verified in the current session.

When applying the personnel requirement to an instance that already has users, revoke existing personnel sessions after applying the policy. This forces personnel to establish a session with a verified second factor. Patient sessions do not need revocation solely because authenticator enrollment is optional for that role.

## Existing Account Migration

The migration script imports existing bcrypt password digests into Clerk without exposing plaintext passwords. It skips demo users, archived users, and addresses under `example.com`, `*.test`, or `*.local` by default. It clears each local password hash only after the Clerk identity is created or matched and the local link succeeds.

Review the planned counts first:

```powershell
npm --prefix server run auth:migrate-clerk
```

Apply the migration during a maintenance window:

```powershell
npm --prefix server run auth:migrate-clerk -- --apply
```

Add `--include-demo` only when a development instance intentionally needs demo identities. Add `--include-test-identities` only when test-domain accounts are intentionally required in a development Clerk instance. Do not use either flag for production.

## Personnel Onboarding

Administrators create personnel records from User Management. Clerk sends a seven-day invitation to the supplied email address. The recipient chooses their username and password, enrolls an authenticator app, saves the generated backup codes, and then signs in with the second factor before entering the personnel workspace. The administrator never chooses or sees a temporary password.

## Email-Verified Password Changes

Signed-in users change their password from Account Security. The application uses Clerk's email-code first-factor verification to send a six-digit code to the verified primary email address before it accepts the current and replacement passwords. Successful changes revoke the user's other sessions. The default password row in Clerk's profile widget is hidden so the application does not expose a second password-change path that skips this email-code step. Clerk email verification codes are available on the Hobby plan and do not require Resend or PhilSMS.

The first administrator is created through the same invitation model:

```powershell
npm --prefix server run admin:create
```

## Recovery

Users with authenticator MFA should first recover access with a backup code or another enrolled Clerk method. If those methods are unavailable, hospital staff must verify the person's identity using the approved offline process. A different administrator then uses **Reset MFA** in User Management and records how identity was verified.

The recovery action requires the administrator's recent strict MFA proof, removes the target user's MFA methods, revokes all target Clerk sessions, and writes an audit entry. Self-reset, unlinked accounts, inactive accounts, and archived accounts are blocked. A patient may sign in after recovery without reenrolling an authenticator and may add it again from Account Security. A Doctor, Doctor Secretary, OPD Staff member, or Administrator must enroll an authenticator again before personnel workspace or protected API access is restored.

## Launch Verification

Complete all of these checks against the production Clerk instance:

1. Register a patient with a username, password, and verified email; confirm the patient can later sign in with either the username or email and that authenticator enrollment remains optional.
2. Register as a patient with Google, choose the required username when prompted, and confirm no authenticator or emailed MFA code is required solely because Google was used.
3. Optionally enroll an authenticator from the patient Account Security page and verify that sign-in and backup-code recovery work.
4. Accept each personnel-role invitation and confirm the local role is preserved, authenticator enrollment is required, and workspace and protected API access stay blocked until the second factor is verified.
5. Use an authenticator code and a backup code in separate personnel test sessions.
6. Confirm that patient profile updates and released-document downloads request fresh verification through an available Clerk factor, and doctor document upload/delete and other non-exempt protected personnel actions request fresh strict MFA proof.
7. Cancel each type of remaining reverification dialog and confirm the protected action produces no side effect. Confirm doctor medical-request release, patient and secretary payment actions, OPD staff patient account-connection actions, and patient counter-code redemption do not open a second verification dialog while their normal access and record ownership or payment checks still apply.
8. Run administrator-assisted MFA recovery for a patient and a personnel account, confirm all target sessions are revoked and the audit trail records the reason, and confirm only the personnel account is forced to reenroll before workspace access.
9. Confirm suspended, inactive, archived, unknown, and unlinked accounts cannot enter the application.

Development keys, an unclaimed Clerk application, disabled authenticator or backup-code support, a bypassable personnel MFA gate, or an untested recovery path are launch blockers.
