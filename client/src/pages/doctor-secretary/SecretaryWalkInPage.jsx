import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { SecretaryQueueWorkspace } from "../../offline/SecretaryQueueWorkspace.jsx";
import { useOpenDashboardOfflineContext } from "../../offline/openDashboardOfflineContext.js";
import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import {
  getDoctorModuleProfile,
  registerSecretaryWalkIn,
  searchSecretaryWalkInPatients,
} from "../../services/doctorModuleService.js";

function SecretaryWalkInOnlinePage() {
  const [assignedDoctor, setAssignedDoctor] = useState(null);

  // The doctor is forced server-side; the profile also lets the form show
  // that doctor's available appointment times.
  useEffect(() => {
    getDoctorModuleProfile()
      .then((profile) => setAssignedDoctor(profile?.assignedDoctor ?? null))
      .catch(() => setAssignedDoctor(null));
  }, []);

  const doctorLabel = assignedDoctor
    ? [assignedDoctor.name, assignedDoctor.specialization, assignedDoctor.roomNumber]
        .filter(Boolean)
        .join(" · ")
    : "Your assigned doctor";

  return (
    <WalkInRegistrationPage
      headerClassName="secretary-hero-card"
      registerWalkInVisit={registerSecretaryWalkIn}
      searchPatients={searchSecretaryWalkInPatients}
      doctorSelectable={false}
      fixedDoctorName={doctorLabel}
      fixedDoctorId={assignedDoctor?.id ?? ""}
      headerVariant="compact"
      headerTitle="Existing patient walk-in"
      headerDescription="Add an existing patient to today's clinic queue or submit an appointment request for your assigned doctor."
      liveSearch
      searchPlaceholder="Patient name or contact number"
      queueLinkTo="/secretary/queue"
      allowNewPatient={false}
    />
  );
}

export function SecretaryWalkInPage() {
  const { offlineNow, offline, restoredOffline } = useOpenDashboardOfflineContext();
  const { onCaptureSaved, syncStatus } = useOutletContext() ?? {};
  const showPreparedOffline = Boolean(offlineNow && offline.session && offline.snapshot);
  return <>
    {showPreparedOffline && <section>
      <PageHeader title="Existing patient walk-in"
        description="Add a prepared existing patient to today's local queue for your assigned doctor." />
      <div className="mt-5"><SecretaryQueueWorkspace mode="walk-ins" session={offline.session}
        snapshot={offline.snapshot} syncRefreshKey={syncStatus} onCaptureSaved={onCaptureSaved} /></div>
    </section>}
    {!restoredOffline && <div inert={offlineNow}>
      <SecretaryWalkInOnlinePage />
    </div>}
  </>;
}
