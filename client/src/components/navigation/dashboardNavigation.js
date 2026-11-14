/* Navigation data and route selectors for the authenticated dashboard shell.
   Kept in a plain .js module with no component exports so the sidebar and the
   mobile tab bar can share it without either file losing its fast-refresh
   boundary (allowConstantExport does not cover functions or array literals). */

/* `tabLabel` is the short form used by the mobile tab bar. Every role
   destination appears there; the row scrolls horizontally when needed.
   Items without a short form use `label`. */
export const roleNavigation = {
  PATIENT: [
    { label: "Dashboard", tabLabel: "Home", to: "/patient/dashboard", icon: "dashboard" },
    { label: "Doctors", to: "/patient/doctors", icon: "users" },
    { label: "My visits", tabLabel: "Visits", to: "/patient/appointments", icon: "calendar" },
    { label: "Certificates & Requests", tabLabel: "Docs", to: "/patient/medical-requests", icon: "document" },
    { label: "Payments", tabLabel: "Pay", to: "/patient/payments", icon: "payment" },
  ],
  DOCTOR: [
    { label: "Dashboard", tabLabel: "Home", to: "/doctor/dashboard", icon: "dashboard" },
    { label: "Schedules", tabLabel: "Schedule", to: "/doctor/schedules", icon: "calendar" },
    { label: "Appointments", tabLabel: "Visits", to: "/doctor/appointments", icon: "clipboard" },
    { label: "Queue", to: "/doctor/queue", icon: "queue" },
    { label: "Patients", to: "/doctor/patients", icon: "users" },
    { label: "Certificates & Requests", tabLabel: "Docs", to: "/doctor/medical-requests", icon: "document" },
  ],
  DOCTOR_SECRETARY: [
    { label: "Dashboard", tabLabel: "Home", to: "/secretary/dashboard", icon: "dashboard" },
    { label: "Schedules", tabLabel: "Schedule", to: "/secretary/schedules", icon: "calendar" },
    { label: "Appointments", tabLabel: "Visits", to: "/secretary/appointments", icon: "clipboard" },
    { label: "Queue", to: "/secretary/queue", icon: "queue" },
    { label: "Priority", to: "/secretary/priorities", icon: "shield" },
    { label: "Patients", to: "/secretary/patients", icon: "users" },
    { label: "Certificates & Requests", to: "/secretary/medical-requests", icon: "document" },
    { label: "Payments", to: "/secretary/payments", icon: "payment" },
    { label: "Price rules", tabLabel: "Prices", to: "/secretary/price-rules", icon: "payment" },
    { label: "Walk-ins", to: "/secretary/walk-ins", icon: "userPlus" },
  ],
  OPD_STAFF: [
    { label: "Dashboard", tabLabel: "Home", to: "/staff/dashboard", icon: "dashboard" },
    { label: "Patients", to: "/staff/patients", icon: "users" },
    { label: "Walk-ins", to: "/staff/walk-ins", icon: "userPlus" },
    { label: "Visits & Queue", tabLabel: "Visits", to: "/staff/appointments", icon: "calendar" },
    { label: "Schedules", tabLabel: "Schedules", to: "/staff/schedules", icon: "calendar" },
    { label: "Payments", to: "/staff/payments", icon: "payment" },
    { label: "Reports", to: "/staff/reports", icon: "chart" },
  ],
  ADMIN: [
    { label: "Dashboard", tabLabel: "Home", to: "/admin/dashboard", icon: "dashboard" },
    { label: "Patient feedback", tabLabel: "Feedback", to: "/admin/feedback", icon: "clipboard" },
    { label: "Users", to: "/admin/users", icon: "users" },
    { label: "Privileges", tabLabel: "Access", to: "/admin/privileges", icon: "shield" },
    { label: "Audit trail", to: "/admin/audit-trail", icon: "clipboard" },
    { label: "Backups", to: "/admin/backups", icon: "archive" },
    { label: "Archives", to: "/admin/archives", icon: "folder" },
  ],
};

export function matchesNavigationItem(pathname, item) {
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function getActiveNavigationItem(pathname, navigation) {
  return navigation
    .filter((item) => matchesNavigationItem(pathname, item))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

export function getPageTitle(pathname, navigation) {
  const activeItem = getActiveNavigationItem(pathname, navigation);

  if (pathname === "/notifications") {
    return "Notifications";
  }

  if (pathname.startsWith("/account/security")) {
    return "Password and Security";
  }

  if (pathname.endsWith("/profile")) {
    return "Profile";
  }

  return activeItem?.label ?? "Dashboard";
}
