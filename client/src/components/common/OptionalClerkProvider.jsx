import { ClerkProvider } from "@clerk/react";
import { useNavigate } from "react-router-dom";
import {
  clerkAppearance,
  clerkLocalization,
  clerkPaths,
  clerkPublishableKey,
  isClerkConfigured,
} from "../../config/clerk.js";

export function OptionalClerkProvider({ children }) {
  const navigate = useNavigate();

  if (!isClerkConfigured) {
    return children;
  }

  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      signInUrl={clerkPaths.signIn}
      signUpUrl={clerkPaths.signUp}
      signInFallbackRedirectUrl={clerkPaths.signInComplete}
      signUpFallbackRedirectUrl={clerkPaths.signUpComplete}
      afterSignOutUrl={clerkPaths.signIn}
      taskUrls={{
        "setup-mfa": clerkPaths.setupMfa,
        "reset-password": clerkPaths.resetPassword,
      }}
      appearance={clerkAppearance}
      localization={clerkLocalization}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
    >
      {children}
    </ClerkProvider>
  );
}
