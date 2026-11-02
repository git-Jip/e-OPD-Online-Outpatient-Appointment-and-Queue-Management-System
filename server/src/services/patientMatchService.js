import { prisma } from "../config/prisma.js";
import { normalizeContactNumber } from "../common/utils/phone.js";
import { writeAuditTrail } from "./auditService.js";

/* Identity matching between a record the OPD counter created and a person
 * signing up online.
 *
 * Two signals, both treated as strong because either one alone is enough for
 * staff to pull the physical record and check an ID:
 *   - the same mobile number, compared on its normalized form
 *   - the same given name, family name and date of birth
 *
 * Neither is treated as proof. A match only ever opens a claim that an OPD
 * staff member verifies in person.
 */

/* A record is claimable only while it is a counter-created shell nobody has
   signed into. Both `accountOrigin` and `firebaseUid` are load-bearing: under
   the legacy test-only password path a real self-signup patient also has a null
   firebaseUid, so the origin marker is what separates them. */
export const CLAIMABLE_SHELL_USER = {
  accountOrigin: "STAFF_REGISTERED",
  firebaseUid: null,
  status: "ACTIVE",
  deletedAt: null,
  role: { code: "PATIENT" },
};

const MASK_CHARACTER = "•";

function identityClauses({ firstName, lastName, dateOfBirth, contactNumber }) {
  const normalized = normalizeContactNumber(contactNumber);
  const clauses = [];

  if (normalized) {
    clauses.push({ contactNumberNormalized: normalized });
  }

  if (firstName && lastName && dateOfBirth) {
    clauses.push({
      AND: [
        { firstName: { equals: firstName.trim(), mode: "insensitive" } },
        { lastName: { equals: lastName.trim(), mode: "insensitive" } },
        { dateOfBirth },
      ],
    });
  }

  return clauses;
}

function sameText(left, right) {
  return (left ?? "").trim().toLowerCase() === (right ?? "").trim().toLowerCase();
}

function matchReasonFor(patient, identity) {
  const normalized = normalizeContactNumber(identity.contactNumber);
  const phoneMatched =
    Boolean(normalized) && patient.contactNumberNormalized === normalized;
  const nameMatched =
    sameText(patient.firstName, identity.firstName) &&
    sameText(patient.lastName, identity.lastName) &&
    identity.dateOfBirth instanceof Date &&
    patient.dateOfBirth.getTime() === identity.dateOfBirth.getTime();

  if (phoneMatched && nameMatched) {
    return "PHONE_AND_NAME_DOB";
  }

  return phoneMatched ? "PHONE" : "NAME_DOB";
}

// Strongest evidence first, so a capped list keeps the most recognisable rows.
const matchReasonRank = {
  PHONE_AND_NAME_DOB: 0,
  NAME_DOB: 1,
  PHONE: 2,
};

const candidateSelect = {
  id: true,
  firstName: true,
  middleName: true,
  lastName: true,
  suffix: true,
  contactNumber: true,
  contactNumberNormalized: true,
  dateOfBirth: true,
  createdAt: true,
  user: { select: { id: true, firebaseUid: true } },
  appointments: {
    where: { status: { in: ["COMPLETED", "CHECKED_IN"] } },
    select: { appointmentDate: true },
    orderBy: { appointmentDate: "desc" },
    take: 1,
  },
};

/**
 * Finds counter-created records a signing-up patient may be entitled to claim.
 * @param client - Prisma client or transaction.
 * @param options - Submitted identity, plus the claimant whose past decisions to respect.
 * @returns Candidates with their match reason, strongest evidence first.
 */
export async function findClaimCandidates(
  client,
  {
    firstName,
    lastName,
    dateOfBirth,
    contactNumber,
    excludeForClaimantUserId,
    limit = 3,
  },
) {
  const identity = { firstName, lastName, dateOfBirth, contactNumber };
  const clauses = identityClauses(identity);

  if (clauses.length === 0) {
    return [];
  }

  const patients = await client.patient.findMany({
    where: {
      user: CLAIMABLE_SHELL_USER,
      OR: clauses,
      /* Any claim row from this claimant removes the record, whatever its
         status. A dismissal is a decision, not a snooze: re-offering the same
         record on the next save would trap the patient in a loop they have
         already stepped out of. */
      ...(excludeForClaimantUserId
        ? { recordClaims: { none: { claimantUserId: excludeForClaimantUserId } } }
        : {}),
    },
    select: candidateSelect,
    // Bounded well above `limit` so the ranking below chooses among real
    // candidates rather than whatever the database returned first.
    take: 20,
  });

  return patients
    .map((patient) => ({
      patient,
      matchReason: matchReasonFor(patient, identity),
    }))
    .sort(
      (left, right) =>
        matchReasonRank[left.matchReason] - matchReasonRank[right.matchReason],
    )
    .slice(0, limit);
}

/**
 * Finds matching records that cannot be claimed because someone already owns them.
 * @param client - Prisma client or transaction.
 * @param identity - Submitted identity.
 * @param options - A patient record to exclude, normally the one just written.
 * @returns Matching records already linked to a live account.
 */
export async function findDuplicateRecordSuspects(
  client,
  identity,
  { excludePatientId } = {},
) {
  const clauses = identityClauses(identity);

  if (clauses.length === 0) {
    return [];
  }

  return client.patient.findMany({
    where: {
      user: { role: { code: "PATIENT" }, deletedAt: null },
      NOT: { user: CLAIMABLE_SHELL_USER },
      OR: clauses,
      ...(excludePatientId ? { id: { not: excludePatientId } } : {}),
    },
    select: candidateSelect,
    take: 5,
  });
}

function maskName(patient, identity) {
  /* Echoing back a name the claimant just typed tells them nothing they did not
     already supply. Anything else is reduced to an initial, so a record
     surfaced on a phone match alone never hands over a stranger's name. */
  const first = sameText(patient.firstName, identity.firstName)
    ? patient.firstName
    : `${patient.firstName.slice(0, 1)}${MASK_CHARACTER.repeat(4)}`;
  const last = sameText(patient.lastName, identity.lastName)
    ? patient.lastName
    : `${patient.lastName.slice(0, 1)}${MASK_CHARACTER.repeat(2)}`;

  return `${first} ${last}`;
}

const monthFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

/**
 * Reduces a candidate to the least a patient needs to recognise their own record.
 * @param candidate - Candidate from findClaimCandidates.
 * @param identity - Identity the claimant submitted.
 * @returns Masked candidate, safe to return to the claimant.
 */
export function maskCandidate({ patient, matchReason }, identity) {
  const lastVisit = patient.appointments[0]?.appointmentDate ?? null;

  /* Deliberately absent: address, email, hospital number, doctor, diagnosis,
     appointment count, the full date of birth and the exact visit date. The
     patient must be told a record exists for the flow to work at all; nothing
     beyond recognising it is worth the disclosure. */
  return {
    id: patient.id,
    maskedName: maskName(patient, identity),
    contactNumberSuffix: matchReason.includes("PHONE")
      ? patient.contactNumber.slice(-4)
      : null,
    birthYear: patient.dateOfBirth.getUTCFullYear(),
    lastVisitMonth: lastVisit ? monthFormatter.format(lastVisit) : null,
    registeredOn: monthFormatter.format(patient.createdAt),
    matchReason,
  };
}

/**
 * Records that a claimant was told a matching record exists.
 * @param context - Audit context for the claimant's request.
 * @param resultCount - Number of candidates surfaced.
 */
export async function auditMatchSurfaced(context, resultCount) {
  /* Only the count is written. The submitted name and number are the very thing
     an attacker would be probing with, so recording them here would build the
     register this audit entry exists to deter. */
  /* Matching happens only on submitted profile or connection details and is
     limited per account. Record every disclosure: using only the result count as a
     dedupe key hid distinct probes that happened to return the same count. */
  await writeAuditTrail({
    ...context,
    action: "PATIENT_RECORD_MATCH_SURFACED",
    entityType: "PATIENT",
    entityId: null,
    newValues: { resultCount },
  });
}

/**
 * Flags records that look like the same person but cannot be linked automatically.
 * @param context - Audit context for the acting user.
 * @param options - The record that was kept, the records it collides with, and where it surfaced.
 */
export async function flagSuspectedDuplicates(
  context,
  { patientId, suspects, source },
  database = prisma,
) {
  // Keep writes sequential so this helper is safe with a single transaction
  // connection as well as the top-level Prisma client.
  for (const suspect of suspects) {
    await writeAuditTrail({
      database,
      ...context,
      action: "DUPLICATE_PATIENT_RECORD_SUSPECTED",
      entityType: "PATIENT",
      entityId: suspect.id,
      newValues: { otherPatientId: patientId ?? null, source },
    });
  }
}

/**
 * Lists recent suspected-duplicate flags for OPD staff follow-up.
 * @param options - Days of history to include.
 * @returns Duplicate flags, newest first.
 */
export async function listDuplicateFlags({ days = 90 } = {}) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const entries = await prisma.auditTrail.findMany({
    where: {
      action: "DUPLICATE_PATIENT_RECORD_SUSPECTED",
      createdAt: { gte: since },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });

  const patientIds = [
    ...new Set(
      entries.flatMap((entry) =>
        [entry.entityId, entry.newValues?.otherPatientId].filter(Boolean),
      ),
    ),
  ];
  const patients = patientIds.length
    ? await prisma.patient.findMany({
        where: { id: { in: patientIds } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          suffix: true,
          contactNumber: true,
          dateOfBirth: true,
          user: { select: { firebaseUid: true } },
        },
      })
    : [];
  const patientById = new Map(patients.map((patient) => [patient.id, patient]));

  function describe(patientId) {
    const patient = patientById.get(patientId);

    if (!patient) {
      return null;
    }

    return {
      id: patient.id,
      name: [patient.firstName, patient.lastName, patient.suffix]
        .filter(Boolean)
        .join(" "),
      contactNumber: patient.contactNumber,
      dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
      hasOnlineAccount: Boolean(patient.user.firebaseUid),
    };
  }

  return entries
    .map((entry) => ({
      id: entry.id,
      flaggedAt: entry.createdAt.toISOString(),
      source: entry.newValues?.source ?? null,
      existingPatient: describe(entry.entityId),
      otherPatient: describe(entry.newValues?.otherPatientId),
    }))
    .filter((entry) => entry.existingPatient || entry.otherPatient);
}
