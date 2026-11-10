export function requiresPersonnelMfa(role) {
  return role !== "PATIENT";
}

export function hasVerifiedSecondFactor(auth) {
  const secondFactorAge = auth?.factorVerificationAge?.[1];
  return Number.isFinite(secondFactorAge) && secondFactorAge >= 0;
}

export function getRoleMfaState({ auth, role, totpEnabled = false }) {
  const required = requiresPersonnelMfa(role);
  const sessionVerified = hasVerifiedSecondFactor(auth);
  const enrolled = Boolean(totpEnabled);

  return {
    required,
    enrolled,
    sessionVerified,
    accessBlocked: required && (!enrolled || !sessionVerified),
  };
}

export function getApplicationRoleMfaState(role, status) {
  const required = requiresPersonnelMfa(role);
  if (!required) {
    return {
      required: false,
      enrolled: false,
      sessionVerified: false,
      sessionExpired: false,
      accessBlocked: false,
    };
  }
  const enrolled = Boolean(status.enrolled);
  const sessionVerified = Boolean(status.sessionVerified);
  return {
    required,
    enrolled,
    sessionVerified,
    sessionExpired: Boolean(status.sessionExpired),
    accessBlocked: !sessionVerified,
  };
}
