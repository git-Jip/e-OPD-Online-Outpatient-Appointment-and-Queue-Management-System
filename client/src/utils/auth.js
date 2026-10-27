export const roleDashboardPaths = {
  PATIENT: "/patient/dashboard",
  DOCTOR: "/doctor/dashboard",
  DOCTOR_SECRETARY: "/secretary/dashboard",
  OPD_STAFF: "/staff/dashboard",
  ADMIN: "/admin/dashboard",
};

export const personnelMfaEnrollmentPath = "/account/mfa-enrollment";
export const personnelPasswordSetupPath = "/personnel/setup-password";

/* A patient without a record is in one of two states, and they need different
   screens: still filling the form in, or waiting for the OPD counter to confirm
   which existing record is theirs. Both sit outside the rest of the portal. */
export const patientProfileSetupPath = "/patient/profile";
export const patientRecordLinkPath = "/patient/link-record";
export const patientSetupPaths = [
  patientProfileSetupPath,
  patientRecordLinkPath,
];

export function getPatientSetupPath(user) {
  return user?.pendingRecordClaim
    ? patientRecordLinkPath
    : patientProfileSetupPath;
}

export function getRoleDashboardPath(role) {
  return roleDashboardPaths[role] ?? "/login";
}

export function getUserHomePath(user) {
  if (user?.personnelPasswordSetupRequired && user.role !== "PATIENT") {
    return personnelPasswordSetupPath;
  }

  if (user?.mfa?.accessBlocked) {
    return personnelMfaEnrollmentPath;
  }

  if (user?.role === "PATIENT" && !user.profileComplete) {
    return getPatientSetupPath(user);
  }

  return getRoleDashboardPath(user?.role);
}

export function getSignupCompletionPath(user) {
  return getUserHomePath(user);
}
