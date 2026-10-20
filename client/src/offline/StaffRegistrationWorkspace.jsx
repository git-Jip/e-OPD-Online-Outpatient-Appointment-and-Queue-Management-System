import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { enqueueOfflineAction } from "./actionQueue.js";

const emptyPatient = Object.freeze({ firstName: "", middleName: "", lastName: "", suffix: "", contactNumber: "",
  gender: "", addressLine: "", city: "", province: "", postalCode: "", dateOfBirth: "" });
const fieldDefinitions = [
  { name: "firstName", label: "First name", required: true, maxLength: 100 },
  { name: "middleName", label: "Middle name", maxLength: 100 },
  { name: "lastName", label: "Last name", required: true, maxLength: 100 },
  { name: "suffix", label: "Suffix", maxLength: 20 },
  { name: "contactNumber", label: "Contact number", required: true, maxLength: 16, type: "tel" },
  { name: "gender", label: "Gender", maxLength: 30 },
  { name: "addressLine", label: "Street address", required: true, maxLength: 255 },
  { name: "city", label: "City or municipality", maxLength: 100 },
  { name: "province", label: "Province", maxLength: 100 },
  { name: "postalCode", label: "Postal code", maxLength: 20 },
  { name: "dateOfBirth", label: "Date of birth", required: true, type: "date" },
];

function preparedRegistration(snapshot) {
  const [registration] = snapshot.sections.registration ?? [];
  return registration?.schemaVersion === 1 && registration.officialRegistrationRequiresOnlineReview === true
    && registration.createsAppointment === false && registration.createsQueueEntry === false
    && Array.isArray(registration.fields)
    && registration.fields.length === Object.keys(emptyPatient).length
    && Object.keys(emptyPatient).every((field, index) => registration.fields[index] === field);
}

function validatePatient(patient, clinicDate) {
  const errors = {};
  const value = Object.fromEntries(Object.entries(patient).map(([key, text]) => [key, text.trim()]));
  for (const field of ["firstName", "lastName"]) {
    if (value[field].length < 2) errors[field] = "Enter at least 2 characters.";
    else if (value[field].length > 100) errors[field] = "Use no more than 100 characters.";
  }
  for (const [field, maximum] of Object.entries({ middleName: 100, suffix: 20, gender: 30, city: 100, province: 100, postalCode: 20 })) {
    if (value[field].length > maximum) errors[field] = `Use no more than ${maximum} characters.`;
  }
  if (!/^\+?[0-9]{10,15}$/.test(value.contactNumber)) errors.contactNumber = "Enter a valid contact number.";
  if (value.addressLine.length < 5) errors.addressLine = "Enter at least 5 characters.";
  else if (value.addressLine.length > 255) errors.addressLine = "Use no more than 255 characters.";
  const birthDate = value.dateOfBirth;
  const parsedBirthDate = new Date(`${birthDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(parsedBirthDate.valueOf())
      || parsedBirthDate.toISOString().slice(0, 10) !== birthDate) errors.dateOfBirth = "Enter a valid date of birth.";
  else if (birthDate >= clinicDate) errors.dateOfBirth = "Date of birth must be before the prepared clinic date.";
  return { errors, value };
}

function registrationStatus(row) {
  switch (row.acknowledgement?.state) {
    case "APPLIED": return "✓ Registered online";
    case "RESOLVED": return "✓ Registration review completed";
    case "NEEDS_REVIEW": return "⚠ Needs duplicate review";
    case "WAITING_DEPENDENCY": return "◷ Waiting to sync";
    case "RECEIVED": return "◷ Received by server · registration pending";
    default: return "◷ Pending registration";
  }
}

function mergeDraftRows(current, incoming) {
  const merged = new Map(current.map((row) => [row.action.actionId, row]));
  for (const row of incoming) merged.set(row.action.actionId, row);
  return [...merged.values()].sort((a, b) => b.action.capturedAt.localeCompare(a.action.capturedAt));
}

export function StaffRegistrationWorkspace({ session, snapshot, syncRefreshKey }) {
  const [patient, setPatient] = useState({ ...emptyPatient });
  const [drafts, setDrafts] = useState([]);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [draftLoadError, setDraftLoadError] = useState("");
  const [validationErrors, setValidationErrors] = useState({});
  const [saveError, setSaveError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRefs = useRef({});
  const saveErrorRef = useRef(null);
  const clinicDate = snapshot.manifest.identity.clinicDate;
  const canRegister = useMemo(() => session.role === "OPD_STAFF"
    && session.actionKinds.includes("patient.registration") && preparedRegistration(snapshot), [session, snapshot]);
  const maximumBirthDate = useMemo(() => new Date(Date.parse(`${clinicDate}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10), [clinicDate]);

  useEffect(() => {
    if (saveError) saveErrorRef.current?.focus();
  }, [saveError]);

  const refreshDrafts = useCallback(async () => {
    const rows = await session.syncRecords();
    setDrafts((current) => mergeDraftRows(current, rows.filter((row) => row.action.kind === "patient.registration")));
    setDraftLoadError("");
  }, [session]);

  useEffect(() => {
    let active = true;
    setLoadingDrafts(true);
    session.syncRecords().then((rows) => {
      if (!active) return;
      setDrafts((current) => mergeDraftRows(current, rows.filter((row) => row.action.kind === "patient.registration")));
      setDraftLoadError("");
    }).catch(() => {
      if (active) setDraftLoadError("Saved registration drafts could not be loaded. Your encrypted work remains on this device.");
    }).finally(() => { if (active) setLoadingDrafts(false); });
    return () => { active = false; };
  }, [session, syncRefreshKey]);

  function updatePatient(event) {
    const { name, value } = event.target;
    setPatient((current) => ({ ...current, [name]: value }));
    setValidationErrors((current) => ({ ...current, [name]: undefined }));
    setSaveError("");
    setSaveNotice("");
  }

  async function saveRegistration(event) {
    event.preventDefault();
    setSaveError("");
    setSaveNotice("");
    if (!canRegister) {
      setSaveError("This prepared workspace does not include staff registration. The entered details have not been saved.");
      return;
    }
    const { errors, value } = validatePatient(patient, clinicDate);
    setValidationErrors(errors);
    if (Object.keys(errors).length) {
      inputRefs.current[Object.keys(errors)[0]]?.focus();
      return;
    }
    setSaving(true);
    try {
      const result = await enqueueOfflineAction(session, { kind: "patient.registration", payload: { patient: value } });
      const action = { actionId: result.actionId, capturedAt: result.capturedAt, kind: result.kind, payload: { patient: value } };
      setDrafts((current) => mergeDraftRows(current, [{ action, acknowledgement: null }]));
      setPatient({ ...emptyPatient });
      setValidationErrors({});
      setSaveNotice("Pending registration saved on this device. No hospital number, visit or queue place has been issued.");
      refreshDrafts().catch(() => {});
    } catch {
      setSaveError("Could not save this registration draft. The details are still in the form; check device storage and try again.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="space-y-5 rounded-xl border border-hairline bg-white p-5" aria-labelledby="offline-registration-title">
    <div>
      <h2 id="offline-registration-title" className="text-lg font-semibold">Patient registration drafts</h2>
      <p className="mt-2 text-sm text-ink-soft">Save first-time patient details securely on this device. Registration is not official until it syncs and passes duplicate review.</p>
      <p className="mt-2 rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">The Secretary cannot add this patient to the electronic queue until registration is reviewed online. Use the clinic’s manual handoff while disconnected.</p>
    </div>

    {canRegister ? <form onSubmit={saveRegistration} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {fieldDefinitions.map(({ name, label, required = false, maxLength, type = "text" }) => <label key={name} htmlFor={`offline-registration-${name}`} className="block text-sm font-medium text-ink">
          {label}{required ? " *" : " (optional)"}
          <input id={`offline-registration-${name}`} ref={(node) => { inputRefs.current[name] = node; }}
            name={name} type={type} value={patient[name]} onChange={updatePatient} required={required}
            maxLength={maxLength} minLength={name === "firstName" || name === "lastName" ? 2 : undefined}
            max={name === "dateOfBirth" ? maximumBirthDate : undefined}
            inputMode={name === "contactNumber" ? "tel" : undefined}
            autoComplete={name === "contactNumber" ? "tel" : name === "firstName" ? "given-name" : name === "lastName" ? "family-name" : "off"}
            aria-invalid={Boolean(validationErrors[name])} aria-describedby={validationErrors[name] ? `offline-registration-${name}-error` : undefined}
            className="aesthetic-input mt-1 w-full" />
          {validationErrors[name] && <span id={`offline-registration-${name}-error`} className="mt-1 block text-sm text-danger-700">{validationErrors[name]}</span>}
        </label>)}
      </div>
      {saveError && <p ref={saveErrorRef} role="alert" tabIndex={-1} className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{saveError}</p>}
      {saveNotice && <p role="status" className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">{saveNotice}</p>}
      <button type="submit" disabled={saving} className="primary-action rounded-lg px-5 py-3">{saving ? "Saving securely…" : "Save registration draft"}</button>
    </form> : <p role="alert" className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">This prepared workspace does not authorize patient registration drafts.</p>}

    <div>
      <h3 className="font-semibold">Saved drafts</h3>
      {loadingDrafts ? <p className="mt-2 text-sm text-ink-soft">Loading saved drafts…</p> : null}
      {draftLoadError && <p role="alert" className="mt-2 text-sm text-danger-700">{draftLoadError}</p>}
      {!loadingDrafts && !draftLoadError && drafts.length === 0 && <p className="mt-2 text-sm text-ink-soft">No saved registration drafts on this device.</p>}
      <ul aria-label="Saved patient registration drafts" className="mt-3 space-y-3">
        {drafts.map((row) => <li key={row.action.actionId} className="rounded-lg border border-hairline p-3">
          <p className="font-medium">{[row.action.payload.patient.firstName, row.action.payload.patient.lastName].filter(Boolean).join(" ") || "Patient draft"}</p>
          <p className="mt-1 text-sm text-pending-800">{registrationStatus(row)}</p>
          <p className="mt-1 text-xs text-ink-soft">Saved {new Date(row.action.capturedAt).toLocaleString()}</p>
        </li>)}
      </ul>
    </div>
  </section>;
}
