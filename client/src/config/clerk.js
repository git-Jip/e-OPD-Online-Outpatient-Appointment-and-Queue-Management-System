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
  variables: {
    colorPrimary: "#1f7049",
    colorText: "#1b3329",
    colorTextSecondary: "#475569",
    colorBackground: "#ffffff",
    borderRadius: "0.75rem",
    fontFamily: "Manrope, Segoe UI, ui-sans-serif, system-ui, sans-serif",
  },
  elements: {
    rootBox: "!w-full min-w-0",
    cardBox: "!w-full !max-w-full shadow-none",
    card: "!w-full border-0 bg-transparent p-0 shadow-none",
    headerTitle: "font-extrabold text-ink",
    headerSubtitle: "text-slate-600",
    formButtonPrimary:
      "bg-gradient-to-r from-brand-600 to-brand-deep-700 font-bold shadow-sm shadow-brand-deep-700/20 hover:from-brand-700 hover:to-brand-deep-800 focus:ring-brand-deep-600",
    formFieldInput:
      "border-slate-300 bg-white shadow-sm focus:border-brand-500 focus:ring-brand-100",
    socialButtonsBlockButton:
      "border-slate-200 bg-white font-bold text-slate-700 shadow-sm hover:border-brand-300 hover:bg-brand-50",
    dividerLine: "bg-slate-200",
    dividerText: "text-slate-500",
    footerActionLink: "font-bold text-brand-700 hover:text-brand-900",
    footerPages: "!hidden",
  },
};
