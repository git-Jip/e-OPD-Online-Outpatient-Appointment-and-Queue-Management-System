const specializations = [
  "INTERNAL MEDICINE",
  "SURGEON",
  "OB-GYNECOLOGIST",
  "PEDIATRICIAN",
  "ENT",
];

export function DoctorSpecializationSelect({ value = "", className = "aesthetic-input", ...props }) {
  return (
    <label className="block text-sm font-medium text-ink">
      Specialization
      <select name="specialization" value={value} className={className} {...props}>
        <option value="">Select specialization</option>
        {value && !specializations.includes(value) ? (
          <option value={value} disabled>{value} (current)</option>
        ) : null}
        {specializations.map((specialization) => (
          <option key={specialization} value={specialization}>{specialization}</option>
        ))}
      </select>
    </label>
  );
}
