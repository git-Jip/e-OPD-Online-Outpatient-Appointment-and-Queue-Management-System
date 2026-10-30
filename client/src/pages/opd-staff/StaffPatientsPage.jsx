import { useState } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import { StaffAccountConnection } from "../../components/patient/StaffAccountConnection.jsx";
import { StaffPossibleDuplicates } from "./StaffPossibleDuplicates.jsx";
import {
  archiveStaffPatient,
  getStaffPatients,
  restoreStaffPatient,
} from "../../services/staffService.js";

export function StaffPatientsPage() {
  const [view, setView] = useState("directory");
  return (
    <section>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="OPD patient information view">
        {[{ id: "directory", label: "Patient directory" }, { id: "duplicates", label: "Record Links" }].map((item) => (
          <button key={item.id} type="button" aria-pressed={view === item.id} data-view-tab onClick={() => setView(item.id)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${view === item.id ? "bg-accent-cta text-white" : "border border-hairline bg-white text-ink"}`}>{item.label}</button>
        ))}
      </div>
      {view === "directory" ? (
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
          renderAccountConnection={(patient, patientView, onConnected) => patientView === "ACTIVE" && !patient.archive && patient.isInvitationEligible
            ? <StaffAccountConnection key={patient.id} patientId={patient.id} patientName={patient.name} onConnected={onConnected} />
            : null}
        />
      ) : <StaffPossibleDuplicates />}
    </section>
  );
}
