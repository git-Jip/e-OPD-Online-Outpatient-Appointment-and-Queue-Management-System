import { ClerkProvider } from "@clerk/react";
import { clerkPublishableKey, isClerkConfigured } from "../../config/clerk.js";

export function OptionalClerkProvider({ children }) {
  if (!isClerkConfigured) {
    return children;
  }

  return (
    <ClerkProvider publishableKey={clerkPublishableKey}>
      {children}
    </ClerkProvider>
  );
}
