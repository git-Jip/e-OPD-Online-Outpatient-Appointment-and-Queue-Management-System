import { Link, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { HospitalLogo } from "../components/common/HospitalLogo.jsx";
import { LineIcon } from "../components/navigation/LineIcon.jsx";
import { getPageTitle, matchesNavigationItem, roleNavigation } from "../components/navigation/dashboardNavigation.js";
import { StaffWalkInPage } from "../pages/opd-staff/StaffWalkInPage.jsx";
import { SecretaryWalkInPage } from "../pages/doctor-secretary/SecretaryWalkInPage.jsx";
import { SecretaryQueuePage } from "../pages/doctor-secretary/SecretaryQueuePage.jsx";
import { SecretaryPaymentsPage } from "../pages/doctor-secretary/SecretaryPaymentsPage.jsx";
import { DoctorAppointmentsPage } from "../pages/doctor/DoctorAppointmentsPage.jsx";
import { OpenDashboardOfflineContext } from "./openDashboardOfflineContext.js";

const roleHome = { OPD_STAFF: "/staff/walk-ins", DOCTOR_SECRETARY: "/secretary/queue", DOCTOR: "/doctor/appointments" };
const roleName = { OPD_STAFF: "OPD staff", DOCTOR_SECRETARY: "Secretary", DOCTOR: "Doctor" };

function UnavailablePage() {
  return <section className="rounded-xl border border-hairline bg-white p-5">
    <h1 className="text-xl font-semibold">This page needs the clinic connection</h1>
    <p className="mt-2 text-sm text-ink-soft">The supported actions remain available in their role modules while this device is offline.</p>
  </section>;
}

function Shell({ role, syncUi, onCaptureSaved, syncStatus }) {
  const { pathname } = useLocation();
  const navigation = roleNavigation[role] ?? [];
  return <div className="min-h-screen bg-canvas-muted text-ink">
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="hidden border-hairline bg-white lg:sticky lg:top-0 lg:block lg:h-screen lg:w-80 lg:shrink-0 lg:border-r">
        <div className="px-5 py-6"><Link to={roleHome[role]} aria-label="e-OPD home" className="flex items-center gap-3">
          <HospitalLogo plated={false} className="h-12" /><span className="text-xl font-semibold tracking-tight">e-OPD</span>
        </Link></div>
        <nav aria-label="Primary navigation" className="space-y-1 px-4">
          {navigation.map((item) => <Link key={item.to} to={item.to}
            aria-current={matchesNavigationItem(pathname, item) ? "page" : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${matchesNavigationItem(pathname, item)
              ? "bg-accent-cta font-semibold text-white" : "text-ink-soft hover:bg-brand-50"}`}>
            <span className="grid h-9 w-9 place-items-center rounded-lg border border-current/20"><LineIcon name={item.icon} className="h-4 w-4" /></span>
            {item.label}
          </Link>)}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="dashboard-topbar sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-hairline bg-white/95 px-4 py-3 sm:px-6">
          <p className="min-w-0 truncate text-base font-semibold tracking-tight lg:text-lg">{getPageTitle(pathname, navigation)}</p>
          <span className="rounded-lg border border-hairline px-3 py-2 text-sm">Offline · {roleName[role]}</span>
        </header>
        <nav aria-label="Mobile navigation" className="flex gap-2 overflow-x-auto border-b border-hairline bg-white px-4 py-2 lg:hidden">
          {navigation.map((item) => <Link key={item.to} to={item.to}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm ${matchesNavigationItem(pathname, item)
              ? "bg-accent-cta font-semibold text-white" : "text-ink-soft"}`}>{item.tabLabel ?? item.label}</Link>)}
        </nav>
        <main className="workspace-main dashboard-main-offset flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl space-y-5">
            {syncUi}
            <Routes><Route element={<Outlet context={{ onCaptureSaved, syncStatus }} />}>
              <Route path="/staff/walk-ins" element={role === "OPD_STAFF" ? <StaffWalkInPage /> : <UnavailablePage />} />
              <Route path="/secretary/walk-ins" element={role === "DOCTOR_SECRETARY" ? <SecretaryWalkInPage /> : <UnavailablePage />} />
              <Route path="/secretary/queue" element={role === "DOCTOR_SECRETARY" ? <SecretaryQueuePage /> : <UnavailablePage />} />
              <Route path="/secretary/payments" element={role === "DOCTOR_SECRETARY" ? <SecretaryPaymentsPage /> : <UnavailablePage />} />
              <Route path="/doctor/appointments" element={role === "DOCTOR" ? <DoctorAppointmentsPage /> : <UnavailablePage />} />
              <Route path="*" element={<UnavailablePage />} />
            </Route></Routes>
          </div>
        </main>
      </div>
    </div>
  </div>;
}

export function OfflineRoleDashboard({ session, snapshot, syncUi, onCaptureSaved, syncStatus }) {
  const role = snapshot.manifest.identity.role;
  return <>
    <OpenDashboardOfflineContext.Provider value={{ offlineNow: true, restoredOffline: true,
      offline: { status: "ready", session, snapshot }, apiReachability: { reachable: false } }}>
      <Shell role={role} syncUi={syncUi} onCaptureSaved={onCaptureSaved} syncStatus={syncStatus} />
    </OpenDashboardOfflineContext.Provider>
  </>;
}
