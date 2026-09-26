/* Single source of truth for the client's password rules.
 *
 * These values MIRROR the Clerk Dashboard policy in clerk.config.patch.json
 * ("auth_password": min_length / min_zxcvbn_strength). Clerk is the actual
 * enforcement point -- changing anything here without applying the matching
 * Dashboard patch only moves the rejection from a friendly local message to a
 * raw Clerk error at submit. See docs/CLERK_SECURITY_SETUP.md.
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
