const pediatricAliases = new Set(["pedia", "pedialogist", "pediologist"]);

export function normalizeDoctorSpecialization(value) {
  return typeof value === "string" && pediatricAliases.has(value.trim().toLowerCase())
    ? "PEDIATRICIAN"
    : value;
}
