// Both switches stay off until the client flow and production-equivalent checks pass.
export const isApplicationMfaClientEnabled =
  import.meta.env.VITE_APPLICATION_MFA_RELEASE === "enabled";
