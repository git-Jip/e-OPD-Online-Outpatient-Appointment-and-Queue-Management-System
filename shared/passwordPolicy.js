export const minPasswordLength = 8;

// Match the symbols supported by Supabase's password-strength setting.
const specialCharacters = "!@#$%^&*()_+-=[]{};:'\"\\|<>?,./~\u0060";

export const passwordHelperText =
  "Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a special character.";

export const passwordRules = [
  {
    id: "length",
    label: "At least " + minPasswordLength + " characters",
    message: "Password must contain at least " + minPasswordLength + " characters.",
    test: (password) => [...password].length >= minPasswordLength,
  },
  {
    id: "lowercase",
    label: "A lowercase letter (a–z)",
    message: "Password must contain a lowercase letter.",
    test: (password) => /[a-z]/.test(password),
  },
  {
    id: "uppercase",
    label: "An uppercase letter (A–Z)",
    message: "Password must contain an uppercase letter.",
    test: (password) => /[A-Z]/.test(password),
  },
  {
    id: "number",
    label: "A number (0–9)",
    message: "Password must contain a number.",
    test: (password) => /[0-9]/.test(password),
  },
  {
    id: "special",
    label: "A special character (for example, !, @, or #)",
    message: "Password must contain a special character.",
    test: (password) => [...password].some((character) => specialCharacters.includes(character)),
  },
];

export function getPasswordValidationError(password) {
  return passwordRules.find((rule) => !rule.test(password))?.message ?? "";
}
