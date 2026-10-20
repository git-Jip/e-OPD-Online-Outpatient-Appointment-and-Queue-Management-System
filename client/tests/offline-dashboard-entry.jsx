import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { OfflineDashboardNotice } from "../src/offline/OfflineDashboardContent.jsx";
import { SecretaryPatientPreparation } from "../src/offline/OfflinePreparationPage.jsx";
import { shouldUseOfflineDashboard, useOfflineSyncReachability } from "../src/offline/useOfflineSync.js";
import { OpenDashboardOfflineContext } from "../src/offline/openDashboardOfflineContext.js";
import { StaffWalkInPage } from "../src/pages/opd-staff/StaffWalkInPage.jsx";
import { DoctorAppointmentsPage } from "../src/pages/doctor/DoctorAppointmentsPage.jsx";
import { SecretaryWalkInPage } from "../src/pages/doctor-secretary/SecretaryWalkInPage.jsx";
import { FormDialog } from "../src/components/common/FormDialog.jsx";
import { api, setClinicConnectionUnavailable } from "../src/services/api.js";

export function mount(root, props) {
  createRoot(root).render(<MemoryRouter>
    <OfflineDashboardNotice {...props} />
  </MemoryRouter>);
}

export function mountRolePage(root, { pathname, session, snapshot }) {
  createRoot(root).render(<MemoryRouter initialEntries={[pathname]}>
    <OpenDashboardOfflineContext.Provider value={{ offlineNow: true,
      offline: { status: "ready", session, snapshot } }}>
      <Routes>
        <Route element={<Outlet context={{ onCaptureSaved: () => {}, syncStatus: null }} />}>
          <Route path="/staff/walk-ins" element={<StaffWalkInPage />} />
          <Route path="/doctor/appointments" element={<DoctorAppointmentsPage />} />
        </Route>
      </Routes>
    </OpenDashboardOfflineContext.Provider>
  </MemoryRouter>);
}

function OutagePageHarness({ pathname, session, snapshot }) {
  const [offlineNow, setOfflineNow] = useState(false);
  const offline = { status: session ? "ready" : "unavailable", session, snapshot,
    detail: "This dashboard was not prepared before the connection dropped." };

  return <>
    <button type="button" onClick={() => setOfflineNow(true)}>Simulate clinic outage</button>
    <button type="button" onClick={() => setOfflineNow(false)}>Restore clinic connection</button>
    <OpenDashboardOfflineContext.Provider value={{ offlineNow, offline }}>
      <MemoryRouter initialEntries={[pathname]}>
        <Routes>
          <Route element={<Outlet context={{ onCaptureSaved: () => {}, syncStatus: null }} />}>
            <Route path="/staff/walk-ins" element={<StaffWalkInPage />} />
            <Route path="/secretary/walk-ins" element={<SecretaryWalkInPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </OpenDashboardOfflineContext.Provider>
  </>;
}

export function mountOutagePage(root, props) {
  createRoot(root).render(<OutagePageHarness {...props} />);
}

export function mountSecretaryPreparation(root, { status = "selection-required", connected = true } = {}) {
  globalThis.secretaryPreparationCalls = [];
  createRoot(root).render(<SecretaryPatientPreparation
    offline={{ status, prepareSelected: (patientIds) => {
      globalThis.secretaryPreparationCalls.push(patientIds);
      return Promise.resolve();
    } }} connected={connected} />);
}

function ReachabilityProbe() {
  const reachability = useOfflineSyncReachability();
  return <div data-testid="reachability" data-reachable={String(reachability.reachable)}
    data-failures={reachability.consecutiveFailures} data-offline={String(shouldUseOfflineDashboard(reachability))}>
    <button type="button" onClick={reachability.retry} disabled={reachability.checking}>Check clinic connection now</button>
  </div>;
}

export function mountReachability(root) {
  createRoot(root).render(<ReachabilityProbe />);
}

export async function probeClinicWriteGuard() {
  const attempted = [];
  const adapter = async (config) => {
    attempted.push(config.url);
    return { data: {}, status: 200, statusText: "OK", headers: {}, config };
  };
  setClinicConnectionUnavailable(true);
  try {
    const blocked = await api.post("/staff/walk-ins", {}, { adapter })
      .then(() => null, (error) => error.code);
    await api.post("/offline/captures", {}, { adapter });
    setClinicConnectionUnavailable(false);
    await api.post("/staff/walk-ins", {}, { adapter });
    return { blocked, attempted };
  } finally {
    setClinicConnectionUnavailable(false);
  }
}

function DialogOutageHarness() {
  const [offlineNow, setOfflineNow] = useState(false);
  const [draft, setDraft] = useState("");
  return <OpenDashboardOfflineContext.Provider value={{ offlineNow }}>
    <button type="button" onClick={() => setOfflineNow(true)}>Drop clinic connection</button>
    <button type="button" onClick={() => setOfflineNow(false)}>Restore clinic connection</button>
    <FormDialog open onClose={() => {}} title="Online edit">
      <input aria-label="Unfinished online note" value={draft} onChange={(event) => setDraft(event.target.value)} />
    </FormDialog>
  </OpenDashboardOfflineContext.Provider>;
}

export function mountDialogOutage(root) {
  createRoot(root).render(<DialogOutageHarness />);
}
