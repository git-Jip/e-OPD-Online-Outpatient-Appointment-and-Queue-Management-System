import { useEffect, useState } from "react";
import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import { getManagedConcerns } from "../../services/doctorConcernService.js";
import {
  getDoctorModuleProfile,
  registerSecretaryWalkIn,
  searchSecretaryWalkInPatients,
} from "../../services/doctorModuleService.js";

export function SecretaryWalkInPage() {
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
      registerWalkInVisit={registerSecretaryWalkIn}
      searchPatients={searchSecretaryWalkInPatients}
      doctorSelectable={false}
      fixedDoctorName={doctorLabel}
      fixedDoctorId={assignedDoctor?.id ?? ""}
      loadConcernChoices={getManagedConcerns}
      headerVariant="compact"
      headerTitle="Existing patient walk-in"
      headerDescription="Add an existing patient to today's clinic queue or book an appointment with your assigned doctor."
      liveSearch
      searchPlaceholder="Patient name or contact number"
      queueLinkTo="/secretary/queue"
      allowNewPatient={false}
      verifyPriorityOnRegistration
    />
  );
}
