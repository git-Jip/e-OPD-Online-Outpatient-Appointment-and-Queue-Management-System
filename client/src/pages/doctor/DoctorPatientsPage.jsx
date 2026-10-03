import { useCallback } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import { getDoctorPatients } from "../../services/doctorModuleService.js";

export function DoctorPatientsPage() {
  const loadCompletedPatients = useCallback(
    (filters) => getDoctorPatients({ ...filters, records: "COMPLETED" }),
    [],
  );

  return (
    <PatientDirectoryPage
      headerClassName="doctor-hero-card"
      eyebrow="Patient records"
      title="Patient records"
      subtitle="Completed consultations under your care are shown here with the patient's checkup concern and recorded diagnosis."
      mode="doctor"
      loadPatients={loadCompletedPatients}
      showVisitHistory
    />
  );
}
