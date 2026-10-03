import { useCallback } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import {
  archiveDoctorPatient,
  getDoctorPatients,
  restoreDoctorPatient,
} from "../../services/doctorModuleService.js";

export function SecretaryPatientsPage() {
  const loadCompletedPatients = useCallback(
    (filters) => getDoctorPatients({ ...filters, records: "COMPLETED" }),
    [],
  );

  return (
    <PatientDirectoryPage
      headerClassName="secretary-hero-card"
      title="Doctor's patients"
      subtitle="Patients with completed consultations under your assigned doctor are shown here."
      mode="secretary"
      loadPatients={loadCompletedPatients}
      archivePatient={archiveDoctorPatient}
      restorePatient={restoreDoctorPatient}
      showVisitHistory
    />
  );
}
