const namePattern = /^(?=.*\p{L})[\p{L}\p{M} .'’-]+$/u;
const roomPattern = /^(?=.*[0-9])[\p{L}\p{M}0-9]+(?:[ -][\p{L}\p{M}0-9]+)*$/u;
const emailPattern = /^(?!\.)(?!.*\.\.)[A-Za-z0-9_'+.-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const personnelFieldRules = {
  firstName: { label: "First name", minimum: 2, maximum: 100, pattern: namePattern },
  middleName: { label: "Middle name", maximum: 100, pattern: namePattern },
  lastName: { label: "Last name", minimum: 2, maximum: 100, pattern: namePattern },
  suffix: { label: "Suffix", maximum: 20, pattern: namePattern },
  contactNumber: { label: "Contact number", pattern: /^[0-9]{11}$/ },
  roomNumber: { label: "Room number", maximum: 50, pattern: roomPattern },
  email: { label: "Email address", maximum: 254, pattern: emailPattern },
  secretaryName: { label: "Secretary name", maximum: 150, pattern: namePattern },
  secretaryContactNumber: { label: "Secretary contact number", pattern: /^[0-9]{11}$/ },
  bio: { label: "Professional bio", maximum: 1000 },
  position: { label: "Position", minimum: 2, maximum: 100 },
};

export function getPersonnelFieldError(name, value, required = false) {
  const rule = personnelFieldRules[name];
  if (!rule) return "";
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return required ? `${rule.label} is required.` : "";
  if (rule.minimum && text.length < rule.minimum) {
    return `${rule.label} must contain at least ${rule.minimum} characters.`;
  }
  if (rule.maximum && text.length > rule.maximum) {
    return `${rule.label} must contain ${rule.maximum} characters or fewer.`;
  }
  if (!rule.pattern || rule.pattern.test(text)) return "";
  if (name === "contactNumber") return "Enter exactly 11 digits for the contact number.";
  if (name === "secretaryContactNumber") return "Enter exactly 11 digits for the secretary contact number.";
  if (name === "email") return "Enter a valid email address.";
  if (name === "roomNumber") return "Enter a room label containing a number, such as 203 or OPD-10. Use letters, digits, spaces, or hyphens.";
  return `${rule.label} must use letters, spaces, apostrophes, periods, or hyphens. Numbers are not allowed.`;
}
