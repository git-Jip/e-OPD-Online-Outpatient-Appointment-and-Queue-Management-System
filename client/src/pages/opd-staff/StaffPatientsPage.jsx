import { useState } from "react";
import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import { StaffAccountConnection } from "../../components/patient/StaffAccountConnection.jsx";
import { StaffPatientInvitation } from "../../components/patient/StaffPatientInvitation.jsx";
import { StaffPatientAttendance } from "../../components/patient/StaffPatientAttendance.jsx";
import { StaffRecordLinks } from "./StaffRecordLinks.jsx";
import {
  archiveStaffPatient,
  getStaffDoctors,
  getStaffPatients,
  restoreStaffPatient,
} from "../../services/staffService.js";

export function StaffPatientsPage() {
  const [view, setView] = useState("directory");
  return (
    <section>
      <div className="mb-6 flex w-fit flex-wrap gap-1 rounded-xl bg-canvas-soft p-1" role="group" aria-label="OPD patient information view">
        {[{ id: "directory", label: "Patient directory" }, { id: "links", label: "Record Links" }].map((item) => (
          <button key={item.id} type="button" aria-pressed={view === item.id} data-view-tab onClick={() => setView(item.id)} className={`rounded-lg px-4 py-2.5 text-sm font-medium ${view === item.id ? "bg-white text-brand-900 shadow-sm" : "text-ink-soft hover:text-ink"}`}>{item.label}</button>
        ))}
      </div>
      {view === "directory" ? (
        <PatientDirectoryPage
          title="All OPD patients"
          subtitle="View every patient record registered or seen in the outpatient department."
          mode="staff"
          layout="rows"
          loadPatients={getStaffPatients}
          loadDoctors={getStaffDoctors}
          archivePatient={archiveStaffPatient}
          restorePatient={restoreStaffPatient}
          showVisitHistory
          renderAttendance={(patient) => patient.hasOnlineAccount
            ? <StaffPatientAttendance key={patient.id} patientId={patient.id} />
            : null}
          renderAccountConnection={(patient, patientView, onConnected) => patientView === "ACTIVE" && !patient.archive && patient.isInvitationEligible
            ? patient.hasEmailInvitation
              ? <StaffPatientInvitation key={patient.id} patientId={patient.id} canResend={patient.canResendInvitation} canRestoreEmail={patient.canRestoreInvitationEmail} />
              : <StaffAccountConnection key={patient.id} patientId={patient.id} patientName={patient.name} onConnected={onConnected} />
            : null}
        />
      ) : <StaffRecordLinks />}
    </section>
  );
}
