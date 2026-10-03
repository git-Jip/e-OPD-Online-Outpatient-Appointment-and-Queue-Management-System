function isRealPublishableKey(value) {
  return /^pk_(test|live)_/.test(value ?? "");
}

export const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
export const isClerkConfigured = isRealPublishableKey(clerkPublishableKey);

export const clerkPaths = {
  signIn: "/login",
  signUp: "/signup",
  signInComplete: "/auth/complete?mode=sign-in",
  signUpComplete: "/auth/complete?mode=sign-up",
  setupMfa: "/tasks/setup-mfa",
  resetPassword: "/tasks/reset-password",
  personnelMfaEnrollment: "/account/mfa-enrollment",
  accountSecurity: "/account/security/security",
};

export const clerkAuthModeStorageKey = "eopd_clerk_auth_mode";

// Match the consent checkbox link text to the e-OPD document titles.
export const clerkLocalization = {
  signUp: {
    legalConsent: {
      checkbox: {
        label__termsOfServiceAndPrivacyPolicy:
          'I agree to the {{ termsOfServiceLink || link("Terms and Conditions") }} and {{ privacyPolicyLink || link("Privacy Notice") }}',
      },
    },
  },
};

export const clerkAppearance = {
  options: {
    elevation: "flush",
    logoLinkUrl: "/",
    privacyPageUrl: "/privacy",
    socialButtonsPlacement: "bottom",
    termsPageUrl: "/terms",
  },
  /* Clerk renders its own DOM, so it is the one surface a Tailwind-class sweep
     cannot reach: this block is where the design system has to be restated by
     hand. Keep it in step with `.primary-action` and `.landing-cta` -- three
     places describing one button is already one too many, and the signup form
     is the screen where a drift shows first.

     `colorPrimary` and the `formButtonPrimary` class are set to the same value
     on purpose. The class wins, but the variable also colours things Clerk
     draws without a class hook (spinners, active borders), and a green one
     behind an orange button is exactly the mismatch this is fixing. */
  variables: {
    colorPrimary: "#c25400", // Matches --color-accent-cta. White on it is 4.6:1.
    colorText: "#1d1d1f",
    colorTextSecondary: "#6e6e73",
    colorBackground: "#ffffff",
    borderRadius: "0.75rem", // Inputs. Buttons are pilled by class below.
    fontFamily: "Manrope, Segoe UI, ui-sans-serif, system-ui, sans-serif",
  },
  elements: {
    rootBox: "!w-full min-w-0",
    cardBox: "!w-full !max-w-full shadow-none",
    card: "!w-full border-0 bg-transparent p-0 shadow-none",
    headerTitle: "font-semibold tracking-tight text-ink",
    headerSubtitle: "text-ink-soft",
    formButtonPrimary:
      "!rounded-full !bg-accent-cta font-semibold !shadow-none hover:!bg-accent-700 focus:ring-accent-600",
    formFieldLabel: "font-medium text-ink",
    /* `!border` (the width) is load-bearing, not redundant with the colour.
       Clerk draws an input's edge as a box-shadow ring rather than a border, so
       `!shadow-none` removes that edge, and a border-COLOUR alone leaves
       `border-width: 0` -- the field renders with no visible outline at all. */
    formFieldInput:
      "!border !border-solid !border-hairline bg-white !shadow-none focus:!border-accent-500 focus:!ring-2 focus:!ring-accent-100",
    /* Same trap as formFieldInput: Clerk's edge here is a shadow ring, so
       `!shadow-none` without an explicit `!border` width leaves the button with
       no visible outline on a white card. */
    socialButtonsBlockButton:
      "!rounded-full !border !border-solid !border-hairline bg-white font-semibold text-ink !shadow-none hover:!bg-canvas-muted",
    dividerLine: "bg-hairline",
    dividerText: "text-ink-soft",
    footerActionLink: "font-semibold text-accent-700 hover:text-accent-800",
    footerPages: "!hidden",
  },
};
