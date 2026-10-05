/* Navigation data and route selectors for the authenticated dashboard shell.
   Kept in a plain .js module with no component exports so the sidebar and the
   mobile tab bar can share it without either file losing its fast-refresh
   boundary (allowConstantExport does not cover functions or array literals). */

/* `tabLabel` is the short form used by the mobile tab bar, where a slot is only
   ~58px wide at 320px. It is populated on the items that can become tabs -- the
   first five of each role -- and falls back to `label` when a full label
   already fits. Items that only ever appear in the More sheet do not need one. */
export const roleNavigation = {
  PATIENT: [
    { label: "Dashboard", tabLabel: "Home", to: "/patient/dashboard", icon: "dashboard" },
    { label: "Doctors", to: "/patient/doctors", icon: "users" },
    { label: "Appointments", tabLabel: "Visits", to: "/patient/appointments", icon: "calendar" },
    { label: "Medical requests", tabLabel: "Docs", to: "/patient/medical-requests", icon: "document" },
    { label: "Payments", tabLabel: "Pay", to: "/patient/payments", icon: "payment" },
  ],
  DOCTOR: [
    { label: "Dashboard", tabLabel: "Home", to: "/doctor/dashboard", icon: "dashboard" },
    { label: "Schedules", tabLabel: "Schedule", to: "/doctor/schedules", icon: "calendar" },
    { label: "Appointments", tabLabel: "Visits", to: "/doctor/appointments", icon: "clipboard" },
    { label: "Patients", to: "/doctor/patients", icon: "users" },
    { label: "Medical requests", tabLabel: "Docs", to: "/doctor/medical-requests", icon: "document" },
  ],
  DOCTOR_SECRETARY: [
    { label: "Dashboard", tabLabel: "Home", to: "/secretary/dashboard", icon: "dashboard" },
    { label: "Schedules", tabLabel: "Schedule", to: "/secretary/schedules", icon: "calendar" },
    { label: "Appointments", tabLabel: "Visits", to: "/secretary/appointments", icon: "clipboard" },
    { label: "Queue", to: "/secretary/queue", icon: "queue" },
    { label: "Priority", to: "/secretary/priorities", icon: "shield" },
    { label: "Patients", to: "/secretary/patients", icon: "users" },
    { label: "Medical requests", to: "/secretary/medical-requests", icon: "document" },
    { label: "Payments", to: "/secretary/payments", icon: "payment" },
    { label: "Walk-ins", to: "/secretary/walk-ins", icon: "userPlus" },
  ],
  OPD_STAFF: [
    { label: "Dashboard", tabLabel: "Home", to: "/staff/dashboard", icon: "dashboard" },
    { label: "Patients", to: "/staff/patients", icon: "users" },
    { label: "Walk-ins", to: "/staff/walk-ins", icon: "userPlus" },
    { label: "Appointments", tabLabel: "Visits", to: "/staff/appointments", icon: "calendar" },
    { label: "Payments", to: "/staff/payments", icon: "payment" },
    { label: "Reports", to: "/staff/reports", icon: "chart" },
    {
      label: "Record links",
      tabLabel: "Links",
      to: "/staff/record-claims",
      icon: "userPlus",
    },
  ],
  ADMIN: [
    { label: "Dashboard", tabLabel: "Home", to: "/admin/dashboard", icon: "dashboard" },
    { label: "Users", to: "/admin/users", icon: "users" },
    { label: "Privileges", tabLabel: "Access", to: "/admin/privileges", icon: "shield" },
    { label: "Price rules", tabLabel: "Prices", to: "/admin/price-rules", icon: "payment" },
    { label: "Audit trail", to: "/admin/audit-trail", icon: "clipboard" },
    { label: "Backups", to: "/admin/backups", icon: "archive" },
    { label: "Archives", to: "/admin/archives", icon: "folder" },
  ],
};

export const MAX_PRIMARY_TABS = 4;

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
    return "Account security";
  }

  if (pathname.endsWith("/profile")) {
    return "Profile";
  }

  return activeItem?.label ?? "Dashboard";
}

/* Tab priority follows the existing sidebar order rather than a second list, so
   mobile and desktop stay in the same order and there is one thing to edit. A
   role with exactly five items shows all five: burying a single item behind
   More would cost a tap and save nothing. */
export function getTabLayout(navigation) {
  if (navigation.length <= MAX_PRIMARY_TABS + 1) {
    return { primary: navigation, overflow: [] };
  }

  return {
    primary: navigation.slice(0, MAX_PRIMARY_TABS),
    overflow: navigation.slice(MAX_PRIMARY_TABS),
  };
}
