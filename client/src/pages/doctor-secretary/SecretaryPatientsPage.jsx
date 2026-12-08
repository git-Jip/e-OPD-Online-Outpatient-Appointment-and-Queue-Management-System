import { useCallback } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import {
  archiveDoctorPatient,
  getDoctorPatients,
  restoreDoctorPatient,
} from "../../services/doctorModuleService.js";

export function SecretaryPatientsPage() {
  const loadCompletedPatients = useCallback(
    (filters, options) => getDoctorPatients({ ...filters, records: "COMPLETED" }, options),
    [],
  );

  return (
    <PatientDirectoryPage
      title="Patient records"
      subtitle="Completed consultations with your assigned doctor."
      mode="secretary"
      loadPatients={loadCompletedPatients}
      archivePatient={archiveDoctorPatient}
      restorePatient={restoreDoctorPatient}
      showVisitHistory
    />
  );
}
