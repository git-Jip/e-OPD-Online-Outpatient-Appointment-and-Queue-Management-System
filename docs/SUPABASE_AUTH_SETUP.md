# Supabase Auth setup for e-OPD

e-OPD uses the **e-OPD-ORMS** Supabase project (`hfrwxakipwfvicwwqnit`) for password, Google, invitation, and session authentication. The older `e-opd-production` project remains the configured database and private file-storage project. Keep their keys separate.

## Required settings

In the e-OPD-ORMS Supabase Dashboard, open Authentication > URL Configuration. Set the Site URL to the deployed client origin. Add redirect URLs for each client origin that will be used:

- `https://eopd-bbhmc.com/auth/complete*`
- `https://eopd-bbhmc.com/reset-password`
- `http://localhost:4173/auth/complete*`
- `http://localhost:4173/reset-password`
- `http://localhost:5173/auth/complete*`
- `http://localhost:5173/reset-password`

Add the defense-preview origin only if that environment is intentionally connected to this Auth project. Supabase silently falls back to the Site URL when an invitation redirect is not allow-listed, so test an invitation link before launch.

Enable Google under Authentication > Providers and keep the Google Cloud OAuth redirect URI set to the Supabase callback shown in that provider screen. Keep Confirm Email enabled for password sign-up. Google users must have a verified email. Configure production SMTP and review email OTP expiration so confirmation, invitation, and reset links can be delivered reliably. Supabase invitation links use the Email OTP expiration setting; e-OPD does not set a seven-day invite lifetime.

## Keys

From Project Settings > API Keys in **e-OPD-ORMS**, copy the publishable key (`sb_publishable_...`) and the server-only secret key (`sb_secret_...`). Set:

| Environment | Variable | Value |
| --- | --- | --- |
| Client | `VITE_SUPABASE_URL` | `https://hfrwxakipwfvicwwqnit.supabase.co` |
| Client | `VITE_SUPABASE_PUBLISHABLE_KEY` | e-OPD-ORMS publishable key |
| Server | `SUPABASE_AUTH_URL` | `https://hfrwxakipwfvicwwqnit.supabase.co` |
| Server | `SUPABASE_AUTH_PUBLISHABLE_KEY` | same publishable key |
| Server | `SUPABASE_AUTH_SECRET_KEY` | e-OPD-ORMS secret key; server only |

Never put `sb_secret_...` in a `VITE_` variable or client file. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are separate existing settings for the old storage project. Keep them unchanged until storage and database migration is separately planned.

## Application behavior and launch checks

The client uses password or Google sign-in. It does not offer email-code sign-in. Patient sign-up requires express terms acceptance, a verified email, a first/middle/last name without numbers, and an 11-digit contact number on first profile creation. Personnel accounts are created by an administrator and invited through Supabase; all personnel must enroll and verify the e-OPD authenticator before protected access. Patients may enroll that authenticator optionally.

The API verifies each Supabase access token and links it to an active local user by the exact Supabase user ID. A matching email alone never links a counter-created patient record or staff account. The app records Supabase session IDs locally so its own sign-out and administrator MFA recovery can reject those sessions immediately. A sign-out initiated only in Supabase can leave an already-issued access token valid until its JWT expiry; choose a short JWT expiry and check the production setting before launch.

Apply the append-only `20261023000000_supabase_auth_sessions` Prisma migration before deploying the new server. Do not reset an existing database to resolve migration drift. Then test password sign-up, Google sign-in, password reset, staff invitation, patient invitation, MFA enrollment/recovery, sign-out, and blocked access with an unlinked account against the actual deployed origins.
