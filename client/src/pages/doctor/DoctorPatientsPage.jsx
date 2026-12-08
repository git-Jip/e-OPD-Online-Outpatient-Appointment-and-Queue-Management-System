import { useCallback } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import { getDoctorPatients } from "../../services/doctorModuleService.js";

export function DoctorPatientsPage() {
  const loadCompletedPatients = useCallback(
    (filters, options) => getDoctorPatients({ ...filters, records: "COMPLETED" }, options),
    [],
  );

  return (
    <PatientDirectoryPage
      eyebrow="Patient records"
      title="Patient records"
      subtitle="Completed consultations under your care."
      mode="doctor"
      loadPatients={loadCompletedPatients}
      showVisitHistory
    />
  );
}
