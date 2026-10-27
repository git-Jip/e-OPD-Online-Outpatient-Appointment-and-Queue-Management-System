import { SearchableSelect } from "../common/SearchableSelect.jsx";

export function AppointmentPriorityFields({ category, file, onCategoryChange, onFileChange, disabled }) {
  return (
    <fieldset disabled={disabled} className="mt-5 space-y-3 border-t border-hairline pt-4">
      <legend className="px-1 text-sm font-semibold text-ink">Priority request (optional)</legend>
      <label className="block text-sm font-medium text-ink">
        Priority category
        <SearchableSelect value={category} onChange={(event) => onCategoryChange(event.target.value)} className="aesthetic-input mt-1.5">
          <option value="">None</option>
          <option value="SENIOR_CITIZEN">Senior citizen</option>
          <option value="PERSON_WITH_DISABILITY">Person with disability</option>
          <option value="PREGNANT">Pregnant</option>
        </SearchableSelect>
      </label>
      {category ? (
        <>
          <label className="block text-sm font-medium text-ink">
            Supporting ID or maternal record (required)
            <input key={category} type="file" required={!file} accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={onFileChange} className="aesthetic-input mt-1.5" />
          </label>
          <p className="break-words text-xs text-ink-soft">{file ? `${file.name} is ready to upload.` : "PDF, JPG, or PNG, up to 5 MB."}</p>
          <p className="text-sm leading-6 text-ink-soft">Upload your supporting ID or maternal record to request priority for this visit. Your doctor&apos;s secretary must approve it before priority applies.</p>
        </>
      ) : null}
    </fieldset>
  );
}
