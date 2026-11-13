import { useId } from "react";
import { CUSTOM_CERTIFICATE_TEMPLATE, PREDEFINED_CERTIFICATE_TEMPLATE } from "../../../../shared/certificateBody.js";

const layouts = [
  {
    template: PREDEFINED_CERTIFICATE_TEMPLATE,
    label: "Predefined",
    description: "Hospital certificate with patient details, findings and diagnosis, and an optional rest period.",
  },
  {
    template: CUSTOM_CERTIFICATE_TEMPLATE,
    label: "Blank",
    description: "Write the full certificate body with formatting tools.",
  },
];

export function CertificateLayoutOptions({ value, onChange, disabled = false }) {
  const groupId = useId();
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-sm font-medium text-ink">Certificate layout</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {layouts.map(({ template, label, description }, index) => {
          const selected = value === template;
          const labelId = `${groupId}-${index}-label`;
          const descriptionId = `${groupId}-${index}-description`;
          return (
            <label key={template} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm has-[:disabled]:cursor-default has-[:disabled]:opacity-60 ${selected ? "border-brand-500 bg-brand-50" : "border-hairline bg-white"}`}>
              <input
                type="radio"
                name={groupId}
                value={template}
                checked={selected}
                aria-labelledby={labelId}
                aria-describedby={descriptionId}
                onChange={() => onChange(template)}
                className="mt-1 accent-brand-700"
              />
              <span>
                <span id={labelId} className="block font-medium text-ink">{label}</span>
                <span id={descriptionId} className="mt-1 block text-xs leading-5 text-ink-soft">{description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
