function isRealPublishableKey(value) {
  return /^pk_(test|live)_/.test(value ?? "");
}

export const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
export const isClerkConfigured = isRealPublishableKey(clerkPublishableKey);
