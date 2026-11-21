// Configure the matching policy in Supabase Auth as well.
export {
  getPasswordValidationError, minPasswordLength, passwordHelperText, passwordRules,
} from "../../../shared/passwordPolicy.js";

/* Build-time switch for the live breach check. Vite inlines import.meta.env at
   BUILD time, so flipping this in a deployed environment requires a rebuild --
   it is not a runtime toggle. Defaults on; set to "false" to disable. */
export const isBreachCheckEnabled =
  import.meta.env.VITE_ENABLE_PASSWORD_BREACH_CHECK !== "false";

export function passwordPolicyErrorMessage(error) {
  const message = error?.message ?? error?.response?.data?.message ?? "";
  if (error?.code !== "weak_password" && error?.name !== "AuthWeakPasswordError"
      && !/^password (?:should|must) (?:contain|be at least)/i.test(message)) return "";
  if (error?.reasons?.includes("pwned") || /breach|compromised|too common/i.test(message)) {
    return "This password is too common. Choose a different password.";
  }
  if (error?.reasons?.includes("length")) return "Choose a longer password and follow the requirements above.";
  return "This password wasn't accepted. Try a different password.";
}
