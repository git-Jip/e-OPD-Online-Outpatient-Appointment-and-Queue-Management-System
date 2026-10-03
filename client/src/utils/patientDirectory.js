/* Shared by the patient directory page, its row and its record modal.
   They live here rather than in any one of the three because all three need
   them and none owns them. */

export function formatStatus(status) {
  return status?.replaceAll("_", " ") ?? "No visits";
}

export function formatAddress(patient) {
  return (
    [patient.addressLine, patient.city, patient.province, patient.postalCode]
      .filter(Boolean)
      .join(", ") || "No address recorded"
  );
}

export function getInitials(name) {
  return (
    name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "P"
  );
}

export function formatPatientType(patient) {
  return patient.isExistingHospitalPatient
    ? "Existing hospital patient"
    : "New hospital patient";
}
