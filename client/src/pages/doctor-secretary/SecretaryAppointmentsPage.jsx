import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";
import { useState } from "react";
import { SecretaryPatientConcerns } from "./SecretaryPatientConcerns.jsx";

export function SecretaryAppointmentsPage() {
  const [concernsOpen, setConcernsOpen] = useState(false);
  return (
    <>
      <DoctorAppointmentsPage
        headerEyebrow="Secretary"
        headerTitle="Appointments"
        headerDescription="Manage booked visits, cancel appointments when needed, and find past appointments."
        showSecretaryViews
        headerActions={(
          <button type="button" aria-haspopup="dialog" onClick={() => setConcernsOpen(true)} className="quiet-action min-h-11 text-sm">
            Patient concerns
          </button>
        )}
      />
      <SecretaryPatientConcerns open={concernsOpen} onClose={() => setConcernsOpen(false)} />
    </>
  );
}
