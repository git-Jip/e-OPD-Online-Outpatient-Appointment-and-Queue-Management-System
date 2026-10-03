import { useEffect, useState } from "react";
import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import {
  getDoctorModuleProfile,
  registerSecretaryWalkIn,
  searchSecretaryWalkInPatients,
} from "../../services/doctorModuleService.js";

export function SecretaryWalkInPage() {
  const [assignedDoctor, setAssignedDoctor] = useState(null);

  // The doctor is forced server-side; this is only so the secretary can see
  // and read out who the patient is being queued for.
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
      headerVariant="compact"
      headerTitle="Existing patient walk-in"
      headerDescription="Add an existing registered patient to your assigned doctor's same-day queue."
      liveSearch
      searchPlaceholder="Patient name or contact number"
      queueLinkTo="/secretary/queue"
      allowNewPatient={false}
    />
  );
}
