export function isApplicationMfaStepUpRequired(error) {
  return error?.response?.status === 403 &&
    error.response.data?.details?.code === "APPLICATION_MFA_STEP_UP_REQUIRED";
}

export async function retryAfterApplicationMfaStepUp({
  action, args, requestCode, verifyCode,
}) {
  try {
    return await action(...args);
  } catch (error) {
    if (!isApplicationMfaStepUpRequired(error)) throw error;
  }
  const code = requestCode();
  if (code === null) {
    const error = new Error("Verification was cancelled. The action was not completed.");
    error.code = "APPLICATION_MFA_CANCELLED";
    throw error;
  }
  if (!/^\d{6}$/.test(code.trim())) {
    throw new Error("Enter the six-digit code from your authenticator app.");
  }
  await verifyCode(code.trim());
  return action(...args);
}
