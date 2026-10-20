import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import { useContext } from "react";
import { useOutletContext } from "react-router-dom";
import { StaffRegistrationWorkspace } from "../../offline/StaffRegistrationWorkspace.jsx";
import { OpenDashboardOfflineContext } from "../../offline/openDashboardOfflineContext.js";
import {
  getStaffDoctors,
  registerWalkIn,
  searchStaffPatients,
} from "../../services/staffService.js";

export function StaffWalkInPage() {
  const { offlineNow, offline, restoredOffline } = useContext(OpenDashboardOfflineContext) ?? {};
  const { syncStatus } = useOutletContext() ?? {};
  const preparedOffline = Boolean(offlineNow && offline?.session && offline?.snapshot);

  return (
    <>
      {preparedOffline && <section className="mb-6" aria-label="Offline registration drafts">
        <StaffRegistrationWorkspace session={offline.session}
          snapshot={offline.snapshot} syncRefreshKey={syncStatus} />
      </section>}
      {!restoredOffline && <div inert={Boolean(offlineNow)}>
        <WalkInRegistrationPage
          headerClassName="staff-hero-card"
          registerWalkInVisit={registerWalkIn}
          searchPatients={searchStaffPatients}
          loadDoctors={getStaffDoctors}
          queueLinkTo="/staff/appointments"
          allowPatientInvitation
          allowPatientConnection
        />
      </div>}
    </>
  );
}
