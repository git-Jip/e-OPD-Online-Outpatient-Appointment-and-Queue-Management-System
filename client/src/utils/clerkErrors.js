import { minPasswordLength } from "../config/passwordPolicy.js";

/* Shared translation of Clerk error codes into patient-readable copy.
 *
 * `scope` decides where the message is shown: "field" messages attach to the
 * password input itself (red border + aria-invalid), "page" messages go to the
 * page-level alert box. Unknown codes fall through to Clerk's own text, so a
 * code we have not seen behaves exactly as it did before this module existed.
 */
const BREACHED_MESSAGE =
  "This password has appeared in a known data breach, so it is not safe to use. Choose a different one — a phrase made of three unrelated words you can remember is both easier to type and much harder to guess.";

const clerkErrorCopy = {
  form_password_pwned: { scope: "field", message: BREACHED_MESSAGE },

  /* The __sign_in variants fire for an EXISTING password that has since turned
     up in a breach, because the Dashboard sets enforce_hibp_on_sign_in.
     Handling only form_password_pwned would miss half the cases. */
  form_password_pwned__sign_in: {
    scope: "page",
    message: `${BREACHED_MESSAGE} Use "Forgot password?" to set a new one.`,
  },
  form_password_compromised__sign_in: {
    scope: "page",
    message: `${BREACHED_MESSAGE} Use "Forgot password?" to set a new one.`,
  },
  form_password_untrusted__sign_in: {
    scope: "page",
    message: `${BREACHED_MESSAGE} Use "Forgot password?" to set a new one.`,
  },

  form_password_length_too_short: {
    scope: "field",
    message: `Use at least ${minPasswordLength} characters.`,
  },
  form_password_not_strong_enough: {
    scope: "field",
    message: "That password is too easy to guess. Try a longer phrase of unrelated words.",
  },
  form_password_validation_failed: {
    scope: "field",
    message: "That password is too easy to guess. Try a longer phrase of unrelated words.",
  },
  form_password_size_in_bytes_exceeded: {
    scope: "field",
    message: "That password is too long. Try a shorter phrase.",
  },
  form_new_password_matches_current: {
    scope: "field",
    message: "Choose a password you haven't used on this account before.",
  },

  user_locked: {
    scope: "page",
    message:
      "Too many sign-in attempts. Try again in about 30 minutes, or reset your password.",
  },

  strategy_for_user_invalid: {
    scope: "page",
    message:
      "This account does not have a password yet. Sign in with an email verification code or Google, then create a password in Account Security.",
  },
};

/* One message for unknown accounts and wrong passwords, so the sign-in form
   does not reveal which usernames or emails have accounts. Clerk can return
   form_password_or_identifier_incorrect instead of the other two when
   enumeration_protection is set to "bulk", so it belongs in this set.

   The pwned codes are deliberately NOT here. form_password_pwned__sign_in only
   fires AFTER the password verifies correct, so surfacing it reveals nothing a
   successful sign-in would not, and it is the one message that tells the
   patient what to actually do. It looks collapsible; it is not. */
const credentialErrorCodes = new Set([
  "form_identifier_not_found",
  "form_password_incorrect",
  "form_password_or_identifier_incorrect",
]);

export function getClerkErrorCode(error) {
  return error?.errors?.[0]?.code;
}

/* Field-scoped entry for an error, or null when it belongs on the page. */
export function getClerkFieldError(error) {
  const entry = clerkErrorCopy[getClerkErrorCode(error)];

  return entry?.scope === "field" ? entry.message : null;
}

export function getClerkErrorMessage(error, { collapseCredentials = false } = {}) {
  const clerkError = error?.errors?.[0];
  const code = clerkError?.code;

  if (collapseCredentials && credentialErrorCodes.has(code)) {
    return "Incorrect username/email or password.";
  }

  const entry = clerkErrorCopy[code];

  if (entry) {
    return entry.message;
  }

  /* Clerk phrases this one differently across flows and does not always attach
     a code, so keep matching the text as well. */
  if (
    /verification strategy is not valid for this account/i.test(
      clerkError?.longMessage ?? clerkError?.message ?? error?.message ?? "",
    )
  ) {
    return clerkErrorCopy.strategy_for_user_invalid.message;
  }

  return (
    clerkError?.longMessage ??
    clerkError?.message ??
    error?.message ??
    "The request could not be completed. Please try again."
  );
}
