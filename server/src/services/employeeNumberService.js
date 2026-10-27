import { AppError } from "../common/utils/AppError.js";

export function employeeNumberInUseError() {
  return new AppError("This employee number is already in use. Enter a different employee number.", 409, {
    field: "employeeNumber",
    code: "EMPLOYEE_NUMBER_IN_USE",
  });
}

export function isEmployeeNumberUniqueError(error) {
  const target = error.meta?.target;
  return error.code === "P2002" && (Array.isArray(target) ? target : [target])
    .some((field) => typeof field === "string" && /employeeNumber/i.test(field));
}

// Run inside the personnel write transaction so checks across profile tables
// cannot race with another account being given the same employee number.
export async function reserveEmployeeNumber(transaction, value, currentUserId = null) {
  const employeeNumber = value?.trim().toUpperCase();
  if (!employeeNumber) return employeeNumber;
  await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('e-opd:employee-number'), hashtext(${employeeNumber}))::text`;
  const matches = await transaction.$queryRaw`
    SELECT "userId" FROM (
      SELECT "userId", "employeeNumber" FROM "DoctorSecretaryProfile"
      UNION ALL SELECT "userId", "employeeNumber" FROM "StaffProfile"
      UNION ALL SELECT "userId", "employeeNumber" FROM "Administrator"
    ) AS personnel
    WHERE upper(btrim("employeeNumber")) = ${employeeNumber}
      AND (${currentUserId}::uuid IS NULL OR "userId" <> ${currentUserId}::uuid)
    LIMIT 1`;
  if (matches.length) throw employeeNumberInUseError();
  return employeeNumber;
}
