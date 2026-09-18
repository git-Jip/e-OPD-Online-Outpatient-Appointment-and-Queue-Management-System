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

export const clerkAppearance = {
  options: {
    elevation: "flush",
    logoLinkUrl: "/",
    privacyPageUrl: "/privacy",
    socialButtonsPlacement: "bottom",
    termsPageUrl: "/terms",
  },
  variables: {
    colorPrimary: "#1d4ed8",
    colorText: "#16324f",
    colorTextSecondary: "#475569",
    colorBackground: "#ffffff",
    borderRadius: "0.75rem",
    fontFamily: "Manrope, Segoe UI, ui-sans-serif, system-ui, sans-serif",
  },
  elements: {
    rootBox: "!w-full min-w-0",
    cardBox: "!w-full !max-w-full shadow-none",
    card: "!w-full border-0 bg-transparent p-0 shadow-none",
    headerTitle: "font-extrabold text-slate-950",
    headerSubtitle: "text-slate-600",
    formButtonPrimary:
      "bg-gradient-to-r from-cyan-600 to-blue-700 font-bold shadow-sm shadow-blue-700/20 hover:from-cyan-700 hover:to-blue-800 focus:ring-blue-600",
    formFieldInput:
      "border-slate-300 bg-white shadow-sm focus:border-cyan-500 focus:ring-cyan-100",
    socialButtonsBlockButton:
      "border-slate-200 bg-white font-bold text-slate-700 shadow-sm hover:border-cyan-300 hover:bg-cyan-50",
    dividerLine: "bg-slate-200",
    dividerText: "text-slate-500",
    footerActionLink: "font-bold text-cyan-700 hover:text-cyan-900",
    footerPages: "!hidden",
  },
};
