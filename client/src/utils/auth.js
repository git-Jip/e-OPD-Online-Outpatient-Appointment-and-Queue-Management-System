export const roleDashboardPaths = {
  PATIENT: "/patient/dashboard",
  DOCTOR: "/doctor/dashboard",
  DOCTOR_SECRETARY: "/secretary/dashboard",
  OPD_STAFF: "/staff/dashboard",
  ADMIN: "/admin/dashboard",
};

export function getRoleDashboardPath(role) {
  return roleDashboardPaths[role] ?? "/login";
}

export function getUserHomePath(user) {
  if (user?.role === "PATIENT" && !user.profileComplete) {
    return "/patient/profile";
  }

  return getRoleDashboardPath(user?.role);
}
