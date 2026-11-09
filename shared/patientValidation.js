const nameFields = {
  firstName: { label: "First name", minimum: 2, maximum: 100 },
  middleName: { label: "Middle name", minimum: 0, maximum: 100 },
  lastName: { label: "Last name", minimum: 2, maximum: 100 },
  suffix: { label: "Suffix", minimum: 0, maximum: 20 },
};

export function isPastPatientDate(value, today) {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value
    && value < today;
}

// Shared by signup and counter registration; callers supply the current date.
export function getPatientFieldError(name, value, today) {
  const text = typeof value === "string" ? value.trim() : "";
  const rule = nameFields[name];
  if (rule) {
    if (/\p{N}/u.test(text)) return `${rule.label} cannot contain numbers.`;
    if (text.length < rule.minimum) return `${rule.label} must contain at least ${rule.minimum} characters.`;
    if (text.length > rule.maximum) return `Use ${rule.maximum} characters or fewer.`;
  }
  if (name === "contactNumber" && !/^[0-9]{11}$/.test(text)) return "Enter an 11-digit contact number.";
  if (name === "dateOfBirth" && !isPastPatientDate(text, today)) return "Enter a birth date before today.";
  if (name === "addressLine") {
    if (text.length < 5) return "Address must contain at least 5 characters.";
    if (text.length > 255) return "Use 255 characters or fewer.";
  }
  return "";
}

export function validatePatientDetails(details, today) {
  return Object.fromEntries(
    [...Object.keys(nameFields), "contactNumber", "dateOfBirth", "addressLine"]
      .map(name => [name, getPatientFieldError(name, details[name], today)])
      .filter(([, message]) => message),
  );
}
