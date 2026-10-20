import React from "react";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, Outlet, Route, Routes, useOutletContext } from "react-router-dom";
import { OpenDashboardOfflineContext } from "../src/offline/openDashboardOfflineContext.js";
import { SecretaryQueueWorkspace } from "../src/offline/SecretaryQueueWorkspace.jsx";

function OfflineSecretaryModule({ mode, title }) {
  const { offline } = React.useContext(OpenDashboardOfflineContext);
  const { onCaptureSaved, syncStatus } = useOutletContext();
  return <section>
    <h1>{title}</h1>
    <SecretaryQueueWorkspace key={mode} mode={mode} session={offline.session} snapshot={offline.snapshot}
      onCaptureSaved={onCaptureSaved} syncRefreshKey={syncStatus} />
  </section>;
}

function SecretaryModuleShell() {
  return <>
    <nav aria-label="Secretary module test navigation">
      <Link to="/secretary/walk-ins">Walk-ins</Link>
      <Link to="/secretary/queue">Queue</Link>
      <Link to="/secretary/payments">Payments</Link>
    </nav>
    <Outlet context={{ onCaptureSaved: () => {}, syncStatus: null }} />
  </>;
}

export function mount(root, session, snapshot) {
  globalThis.secretaryModuleSession = session;
  const offline = { status: "ready", session, snapshot };
  createRoot(root).render(<OpenDashboardOfflineContext.Provider value={{ offlineNow: true, offline }}>
    <MemoryRouter initialEntries={["/secretary/walk-ins"]}>
      <Routes>
        <Route element={<SecretaryModuleShell />}>
          <Route path="/secretary/walk-ins" element={<OfflineSecretaryModule mode="walk-ins" title="Existing patient walk-in" />} />
          <Route path="/secretary/queue" element={<OfflineSecretaryModule mode="queue" title="Queue" />} />
          <Route path="/secretary/payments" element={<OfflineSecretaryModule mode="payments" title="Payments" />} />
        </Route>
      </Routes>
    </MemoryRouter>
  </OpenDashboardOfflineContext.Provider>);
}
