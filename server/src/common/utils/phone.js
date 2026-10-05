/* Philippine mobile numbers reach the system in several shapes: 09171234567
   from the counter form, +639171234567 from a patient who typed the country
   code, 0917-123-4567 from someone copying it off a card. Stored verbatim they
   never compare equal, which is how the same person ends up with two records.

   The last ten digits are the stable part across all of those forms, so that is
   what every match is done on. The original string is still stored as entered --
   staff read it back to the patient, and reformatting it would be a surprise. */

/**
 * Reduces a contact number to its comparable form.
 * @param value - Contact number as entered.
 * @returns Last ten digits, or null when the value cannot hold a number.
 */
export function normalizeContactNumber(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

/**
 * Builds the pair of contact columns every Patient write must set together.
 * @param contactNumber - Contact number as entered.
 * @returns Patient contact fields.
 */
export function patientContactFields(contactNumber) {
  return {
    contactNumber,
    contactNumberNormalized: normalizeContactNumber(contactNumber),
  };
}
