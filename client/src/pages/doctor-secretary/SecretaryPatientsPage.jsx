import { useCallback } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import { getDoctorPatients } from "../../services/doctorModuleService.js";

export function SecretaryPatientsPage() {
  const loadCompletedPatients = useCallback(
    (filters) => getDoctorPatients({ ...filters, records: "COMPLETED" }),
    [],
  );

  return (
    <PatientDirectoryPage
      title="Doctor's patients"
      subtitle="Patients with completed consultations under your assigned doctor are shown here."
      mode="secretary"
      loadPatients={loadCompletedPatients}
      showVisitHistory
    />
  );
}
