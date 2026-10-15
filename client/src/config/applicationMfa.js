// Production builds require this switch; previews keep the application flow closed.
export const isApplicationMfaClientEnabled =
  import.meta.env.VITE_APPLICATION_MFA_RELEASE === "enabled";
