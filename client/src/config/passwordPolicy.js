// Configure the matching policy in Supabase Auth as well.
export {
  getPasswordValidationError, minPasswordLength, passwordHelperText, passwordRules,
} from "../../../shared/passwordPolicy.js";

/* Build-time switch for the live breach check. Vite inlines import.meta.env at
   BUILD time, so flipping this in a deployed environment requires a rebuild --
   it is not a runtime toggle. Defaults on; set to "false" to disable. */
export const isBreachCheckEnabled =
  import.meta.env.VITE_ENABLE_PASSWORD_BREACH_CHECK !== "false";
