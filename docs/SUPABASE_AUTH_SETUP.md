# Supabase Auth setup for e-OPD

e-OPD uses the **e-opd-production** Supabase project (`khqovdlsgzjyfzmuckyy`) for password, Google, invitation, and session authentication, the hosted database, and private file storage. This single-project selection was approved on 24 October 2026. Local development may continue using its local PostgreSQL database. Changing Auth configuration does not transfer accounts or hospital records from another project.

## Required settings

In the e-opd-production Supabase Dashboard, open Authentication > URL Configuration. Set the Site URL to the deployed client origin. Add redirect URLs for each client origin that will be used:

- `https://e-opd-online-outpatient-appointment-and.onrender.com/auth/complete**`
- `https://e-opd-online-outpatient-appointment-and.onrender.com/reset-password`
- `https://eopd-bbhmc.com/auth/complete*`
- `https://eopd-bbhmc.com/reset-password`
- `http://localhost:4173/auth/complete*`
- `http://localhost:4173/reset-password`
- `http://localhost:5173/auth/complete*`
- `http://localhost:5173/reset-password`

Add the defense-preview origin only if that environment is intentionally connected to this Auth project. Supabase silently falls back to the Site URL when an invitation redirect is not allow-listed, so test an invitation link before launch.

The active Render client uses `https://e-opd-online-outpatient-appointment-and.onrender.com` as its Site URL. Its reset-password destination must be listed explicitly; allowing only `/auth/complete` does not allow `/reset-password`. After correcting a wrong destination, request a fresh reset email because older emails keep their original links.

Forgot password opens a choice of an email recovery code or Continue with password. Email recovery keeps verification and new-password entry in the original e-OPD tab, using `verifyOtp` with `type: "recovery"`. Continue with password returns to the login form. Google sign-in and the editable email field are removed from this choice screen. The email option reuses the address entered on sign-in; only a missing or invalid address opens a separate email-entry step. These choices do not enable ordinary email-code sign-in, SMS authentication, or WhatsApp recovery. Previously issued reset links remain accepted by `/reset-password`.

Deploy the client containing code entry before changing the hosted Reset password email template. Then replace Authentication > Emails > Reset password with the contents of `supabase/templates/reset-password.html`. This template displays `{{ .Token }}` and contains no reset link. Saving the repository file alone does not update Supabase's hosted template. Request a fresh recovery email after the template is saved; older emails retain their original content. Do not apply this template to signup or invitation emails.

Enable Google under Authentication > Providers and keep the Google Cloud OAuth redirect URI set to the Supabase callback shown in that provider screen. Keep Confirm Email enabled for password sign-up. Google users must have a verified email. Configure production SMTP and review email OTP expiration so confirmation, invitation, and reset links can be delivered reliably. Supabase invitation links use the Email OTP expiration setting; e-OPD does not set a seven-day invite lifetime.

For patient signup, open Authentication > Email Templates > Confirm sign up and include the code in the email body using the template variable shown below. Keep any secondary confirmation link for older clients. Do not replace the invitation or password-reset templates with the signup content.

    <p>Your e-OPD verification code is:</p>
    <h2>{{ .Token }}</h2>

After a successful signup request, the application always opens code entry in the original tab, with a 60-second resend countdown. No client feature flag is needed. The email must contain the token for this screen to be usable; changing the application alone cannot change a hosted email template. Supabase validates the 6–10 digit code. Existing confirmed accounts reported by the provider show "This account is already in use." and a sign-in link; pending invitations remain eligible for verification.

Acknowledging the combined legal reader does not accept the documents or check the checkbox. Patients must tick the checkbox explicitly after reading, both in signup and invitation password setup.

## Password requirements

In Authentication > Sign In / Providers > Email, set the minimum password length to **8** and select the requirement for **lowercase letters, uppercase letters, digits, and symbols**. Save the configuration for each Supabase Auth project used by the application.

Signup, patient and personnel invitation setup, and password reset use the shared application policy and show a live requirements checklist. The personnel invitation API also validates the password before changing the linked identity. Browser validation does not replace the Supabase setting: signup and patient password updates call Supabase directly, so its own policy must reject weaker passwords.

This policy applies to newly created or reset passwords. Do not apply composition checks to ordinary sign-in or force existing users to reset their passwords as part of this change. Configuring the Auth policy does not require a Prisma migration.

## Keys

From Project Settings > API Keys in **e-opd-production**, copy the publishable key (`sb_publishable_...`) and the server-only secret key (`sb_secret_...`). Set:

| Environment | Variable | Value |
| --- | --- | --- |
| Client | `VITE_SUPABASE_URL` | `https://khqovdlsgzjyfzmuckyy.supabase.co` |
| Client | `VITE_SUPABASE_PUBLISHABLE_KEY` | e-opd-production publishable key |
| Server | `SUPABASE_AUTH_URL` | `https://khqovdlsgzjyfzmuckyy.supabase.co` |
| Server | `SUPABASE_AUTH_PUBLISHABLE_KEY` | same publishable key |
| Server | `SUPABASE_AUTH_SECRET_KEY` | e-opd-production secret key; server only |

Never put `sb_secret_...` in a `VITE_` variable or client file. Keep Auth and storage settings separate by purpose even though their URLs identify the same hosted project. Selecting Auth does not change `DATABASE_URL`, the local storage driver, or stored files.

The local files are named `.env` inside the `client` and `server` folders; there is no file named `server.env`. Add the server secret privately to `server/.env` as `SUPABASE_AUTH_SECRET_KEY=...`, then save. Environment files are ignored by Git. Vite reloads when its environment file changes; restart the API after changing its environment file. The login form requires the client URL and publishable key, while server identity lookups and invitations also require the server secret.

## Application behavior and launch checks

The client uses password or Google sign-in. It does not offer email-code sign-in. Patient sign-up requires express terms acceptance, a verified email, a first/middle/last name without numbers, and an 11-digit contact number on first profile creation. Personnel accounts are created by an administrator and invited through Supabase; all personnel must enroll and verify the e-OPD authenticator before protected access. Patients may enroll that authenticator optionally.

The API verifies each Supabase access token and links it to an active local user by the exact Supabase user ID. A matching email alone never links a counter-created patient record or staff account. The app records Supabase session IDs locally so its own sign-out and administrator MFA recovery can reject those sessions immediately. A sign-out initiated only in Supabase can leave an already-issued access token valid until its JWT expiry; choose a short JWT expiry and check the production setting before launch.

Apply the append-only `20261023000000_supabase_auth_sessions` Prisma migration before deploying the new server. Do not reset an existing database to resolve migration drift. Then test password sign-up, Google sign-in, password reset, staff invitation, patient invitation, MFA enrollment/recovery, sign-out, and blocked access with an unlinked account against the actual deployed origins.
