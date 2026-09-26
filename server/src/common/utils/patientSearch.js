import { normalizeContactNumber } from "./phone.js";

/* Matched token by token, so staff can type a name the way they would say it.
   A single `contains` over the whole string fails on any full name, because
   "Juan Dela Cruz" is not a substring of either the first name or the last name
   on its own -- which is how a clerk concludes a patient is new and registers a
   duplicate. Every token must match something, so multi-word searches narrow
   rather than widen.

   Email is behind a flag rather than always on: the secretary walk-in lookup
   deliberately returns no email, and adding the clause there would leak one
   through the search predicate. */

/**
 * Splits a search string into the tokens the query is built from.
 * @param search - Raw search text.
 * @returns Search tokens in order.
 */
export function patientSearchTokens(search) {
  return (search ?? "").trim().split(/\s+/).filter(Boolean);
}

/**
 * Builds the Patient `where` fragment for a staff-facing name or number search.
 * @param search - Raw search text.
 * @param options - Set includeEmail to also match the linked account email.
 * @returns Prisma where fragment, empty when the search is blank.
 */
export function buildPatientSearchWhere(search, { includeEmail = false } = {}) {
  const terms = patientSearchTokens(search);

  if (terms.length === 0) {
    return {};
  }

  return {
    AND: terms.map((term) => {
      const normalized = normalizeContactNumber(term);

      return {
        OR: [
          { firstName: { contains: term, mode: "insensitive" } },
          { middleName: { contains: term, mode: "insensitive" } },
          { lastName: { contains: term, mode: "insensitive" } },
          { contactNumber: { contains: term } },
          // Lets a number typed as +639171234567 find one stored as 09171234567.
          ...(normalized
            ? [{ contactNumberNormalized: { contains: normalized } }]
            : []),
          ...(includeEmail
            ? [{ user: { email: { contains: term, mode: "insensitive" } } }]
            : []),
        ],
      };
    }),
  };
}
