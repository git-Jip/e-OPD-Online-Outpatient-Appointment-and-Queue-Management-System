import { useEffect, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { PatientRecordDetails } from "./PatientRecordModal.jsx";
import { PatientPrintActions } from "./PatientPrintActions.jsx";
import { getApiError } from "../../services/api.js";
import { getAppointmentPatient } from "../../services/doctorModuleService.js";

export function AppointmentPatientButton({ appointment, onOpen }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => onOpen(appointment)}
      className="max-w-full cursor-pointer break-words rounded-sm text-left font-semibold text-brand-800 underline decoration-brand-300 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
    >
      {appointment.patient.name}
    </button>
  );
}

export function AppointmentPatientDialog({ appointment, onClose }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const appointmentId = appointment.id;

  useEffect(() => {
    const controller = new AbortController();
    getAppointmentPatient(appointmentId, { signal: controller.signal }).then(
      (patient) => {
        if (!controller.signal.aborted) setResult({ patient });
      },
      (error) => {
        if (!controller.signal.aborted) setResult({ error: getApiError(error) });
      },
    );
    return () => controller.abort();
  }, [appointmentId, attempt]);

  return (
    <FormDialog
      open
      onClose={onClose}
      title={result?.patient?.name ?? appointment.patient.name}
      description="Patient information"
      scrollBody
      maxWidthClassName="max-w-5xl"
      footer={result?.patient ? <div className="flex justify-end"><PatientPrintActions key={result.patient.id} patient={result.patient} /></div> : null}
    >
      {result?.patient ? (
        <PatientRecordDetails patient={result.patient} showVisitHistory />
      ) : result?.error ? (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-danger-700">{result.error}</p>
          <button
            type="button"
            className="quiet-action px-3 py-2 text-sm"
            onClick={() => { setResult(null); setAttempt(attempt + 1); }}
          >
            Try again
          </button>
        </div>
      ) : (
        <p role="status" className="text-sm text-ink-soft">Loading patient information…</p>
      )}
    </FormDialog>
  );
}
