/* Client guidance; configure the matching minimum in Supabase Auth.
 *
 * Minimum length follows NIST SP 800-63B section 5.1.1.2, which sets the floor
 * for memorized secrets at 8 characters.
 */
export const minPasswordLength = 8;

export const passwordHelperText = `Use at least ${minPasswordLength} characters.`;

/* Build-time switch for the live breach check. Vite inlines import.meta.env at
   BUILD time, so flipping this in a deployed environment requires a rebuild --
   it is not a runtime toggle. Defaults on; set to "false" to disable. */
export const isBreachCheckEnabled =
  import.meta.env.VITE_ENABLE_PASSWORD_BREACH_CHECK !== "false";
