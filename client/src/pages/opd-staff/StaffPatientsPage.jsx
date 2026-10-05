import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import {
  archiveStaffPatient,
  getStaffPatients,
  restoreStaffPatient,
} from "../../services/staffService.js";

export function StaffPatientsPage() {
  return (
    <PatientDirectoryPage
      headerClassName="staff-hero-card"
      title="All OPD patients"
      subtitle="View every patient record registered or seen in the outpatient department."
      mode="staff"
      layout="rows"
      loadPatients={getStaffPatients}
      archivePatient={archiveStaffPatient}
      restorePatient={restoreStaffPatient}
      showVisitHistory
    />
  );
}
