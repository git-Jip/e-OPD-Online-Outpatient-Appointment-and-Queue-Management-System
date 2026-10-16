const storageKey = "eopd_patient_signup_choice";

export function getPatientSignupChoice() {
  const choice = sessionStorage.getItem(storageKey);
  return choice === "new" || choice === "old" ? choice : "";
}

export function setPatientSignupChoice(choice) {
  if (choice === "new" || choice === "old") {
    sessionStorage.setItem(storageKey, choice);
  }
}

export function clearPatientSignupChoice() {
  sessionStorage.removeItem(storageKey);
}
