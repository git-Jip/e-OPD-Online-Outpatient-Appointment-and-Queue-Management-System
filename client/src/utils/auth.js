import { getPatientInvitationSetup } from "./patientInvitationSetup.js";

export const roleDashboardPaths = {
  PATIENT: "/patient/dashboard",
  DOCTOR: "/doctor/dashboard",
  DOCTOR_SECRETARY: "/secretary/dashboard",
  OPD_STAFF: "/staff/dashboard",
  ADMIN: "/admin/dashboard",
};

export const personnelMfaEnrollmentPath = "/account/mfa-enrollment";
export const personnelPasswordSetupPath = "/personnel/setup-password";

/* Only patients without a current profile need setup. A pending connection to
   previous records does not limit a complete account's portal access. */
export const patientProfileSetupPath = "/patient/profile";
export const patientRecordLinkPath = "/patient/link-record";
export const patientSetupPaths = [
  patientProfileSetupPath,
  patientRecordLinkPath,
];

export function getPatientSetupPath(user) {
  if (user?.id && getPatientInvitationSetup()?.localUserId === user.id) {
    return "/patient/setup-password";
  }
  return user?.pendingRecordClaim ? patientRecordLinkPath : patientProfileSetupPath;
}

export function getRoleDashboardPath(role) {
  return roleDashboardPaths[role] ?? "/login";
}

export function getUserHomePath(user) {
  if (user?.personnelPasswordSetupRequired && user.role !== "PATIENT") {
    return personnelPasswordSetupPath;
  }

  if (user?.role !== "PATIENT" && user?.mfa?.accessBlocked) {
    return personnelMfaEnrollmentPath;
  }

  if (user?.role === "PATIENT" && getPatientInvitationSetup()?.localUserId === user.id) {
    return "/patient/setup-password";
  }

  if (user?.role === "PATIENT" && !user.profileComplete) {
    return getPatientSetupPath(user);
  }

  return getRoleDashboardPath(user?.role);
}

export function getSignupCompletionPath(user) {
  return getUserHomePath(user);
}
