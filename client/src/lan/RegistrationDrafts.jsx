import { NewWalkInPatientFields } from "../components/patient/NewWalkInPatientFields.jsx";

const emptyPatient = () => ({ firstName: "", lastName: "", contactNumber: "", gender: "", dateOfBirth: "", addressLine: "", city: "", province: "" });
const clean = patient => Object.fromEntries(Object.entries(patient).map(([key, value]) => [key, value.trim()]));
const blank = () => ({ patient: emptyPatient(), version: "0", savedPatient: null });

export function RegistrationDrafts({ snapshot, locked, onCommand, draft, onDraftChange }) {
  const edit = draft.registration ?? blank(), records = snapshot.registrationDrafts ?? [];
  const head = records.find(row => row.id === edit.id);
  const changed = Boolean(edit.id && head && head.version !== edit.version);
  const dirty = JSON.stringify(clean(edit.patient)) !== JSON.stringify(edit.savedPatient);
  const update = registration => onDraftChange(current => ({ ...current, registration }));
  const valid = edit.patient.firstName.trim().length >= 2 && edit.patient.lastName.trim().length >= 2 &&
    /^\+?[0-9]{10,15}$/.test(edit.patient.contactNumber.trim()) && edit.patient.dateOfBirth &&
    edit.patient.dateOfBirth < snapshot.clinicDate && edit.patient.addressLine.trim().length >= 5;
  return <section className="space-y-4 rounded-2xl border border-hairline bg-white p-5" aria-label="Registration drafts">
    <h2 className="text-lg font-semibold">Draft registration</h2>
    <p className="text-sm">Awaiting cloud confirmation. Saving creates a patient-information draft only. It cannot join a queue, receive a diagnosis or be billed until cloud registration and duplicate checks finish.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={locked} className="quiet-action px-3 py-2 text-sm" onClick={() => update(blank())}>New registration draft</button>
      {records.map(row => <button key={row.id} type="button" className="quiet-action max-w-full break-words px-3 py-2 text-sm"
        disabled={locked} onClick={() => update({ id: row.id, version: row.version, patient: { ...row.patient }, savedPatient: clean(row.patient) })}>
        Open draft: {row.patient.firstName} {row.patient.lastName}</button>)}
    </div>
    <form onSubmit={event => {
      event.preventDefault();
      if (locked || changed || !valid || !dirty) return;
      const patient = clean(edit.patient);
      void onCommand({ action: "SAVE_REGISTRATION_DRAFT", ...(edit.id ? { draftId: edit.id } : {}), expectedDraftVersion: edit.version, patient },
        result => update({ id: result.draftId, version: result.draftVersion, patient, savedPatient: patient }));
    }}>
      <p className="text-sm" role="status">{dirty ? "Unsaved patient information." : `Draft registration saved on the clinic server · Revision ${edit.version}. Awaiting cloud confirmation.`}</p>
      {changed ? <p role="status" className="mt-2 text-sm">Another device corrected this draft. Your unsaved text is retained. Open the saved draft to review its latest revision.</p> : null}
      <fieldset disabled={locked || changed} className="min-w-0">
        <NewWalkInPatientFields newPatient={edit.patient} today={snapshot.clinicDate}
          updatePatient={event => update({ ...edit, patient: { ...edit.patient, [event.target.name]: event.target.value } })} />
      </fieldset>
      <button type="submit" disabled={locked || changed || !valid || !dirty} className="primary-action mt-4 px-4 py-2 text-sm disabled:opacity-50">Save registration draft</button>
    </form>
  </section>;
}
