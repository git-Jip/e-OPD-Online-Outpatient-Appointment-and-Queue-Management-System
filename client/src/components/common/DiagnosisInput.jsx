export function DiagnosisInput({ value, onChange, disabled = false }) {
  return <label className="block text-sm font-medium text-ink">
    Diagnosis
    <textarea rows="3" maxLength="1000" required value={value} onChange={onChange} disabled={disabled}
      className="aesthetic-input mt-2" placeholder="Enter the doctor's diagnosis after checking the patient." />
  </label>;
}
