import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { patientSearchTokens } from "../common/utils/patientSearch.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { serializeClaimForStaff, staffClaimInclude } from "./patientRecordClaimService.js";

const flagAction = "DUPLICATE_PATIENT_RECORD_SUSPECTED";
const reviewAction = "PATIENT_DUPLICATE_FLAG_REVIEWED";
const reviewEntity = "PATIENT_DUPLICATE_FLAG";
const personFields = { firstName: true, middleName: true, lastName: true, suffix: true };
const reviewerInclude = { actor: { select: { id: true, email: true, opdStaff: { select: personFields } } } };
const cursorSchema = z.object({
  version: z.literal(1), id: z.string().uuid(), requestedAt: z.string().datetime(),
  type: z.enum(["ACCOUNT_CONNECTION", "POSSIBLE_DUPLICATE"]),
  status: z.enum(["PENDING", "HISTORY"]), search: z.string().max(100),
}).strict();

function fullName(person) {
  return [person.firstName, person.middleName, person.lastName, person.suffix].filter(Boolean).join(" ");
}

function decodeCursor(cursor, status, search) {
  if (!cursor) return null;
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    if (parsed.status === status && parsed.search === search) return parsed;
  } catch { /* Malformed and out-of-scope tokens share one public error. */ }
  throw new AppError("Record link page cursor is invalid. Start at the first page.", 400);
}

function patientSummary(patient) {
  if (!patient) return null;
  const hasOnlineAccount = Boolean(patient.user.firebaseUid);
  return {
    id: patient.id, name: fullName(patient), dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
    contactNumber: patient.contactNumber, hasOnlineAccount,
    accountEmail: hasOnlineAccount ? patient.user.email : null,
  };
}

function connectionItem(row) {
  const claim = serializeClaimForStaff(row);
  return {
    id: claim.id, type: "ACCOUNT_CONNECTION", requestedAt: claim.submittedAt,
    patientName: claim.claimant.submitted?.fullName ?? claim.record.name,
    accountEmail: claim.claimant.email, status: claim.status,
    reviewedAt: claim.reviewedAt ?? claim.resolvedAt, reviewedBy: claim.reviewedBy,
    reviewNote: claim.reviewNote, claim, duplicate: null,
  };
}

async function duplicateItems(database, flags) {
  if (!flags.length) return [];
  const ids = flags.map(flag => flag.id);
  const patientIds = [...new Set(flags.flatMap(flag => [flag.entityId, flag.newValues?.otherPatientId])
    .filter(id => typeof id === "string" && z.string().uuid().safeParse(id).success))];
  const patients = patientIds.length ? await database.patient.findMany({
    where: { id: { in: patientIds } },
    select: { id: true, ...personFields, contactNumber: true, dateOfBirth: true, user: { select: { firebaseUid: true, email: true } } },
  }) : [];
  const byId = new Map(patients.map(patient => [patient.id, patientSummary(patient)]));
  const reviews = await database.auditTrail.findMany({
    where: { action: reviewAction, entityType: reviewEntity, entityId: { in: ids } },
    include: reviewerInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const firstReview = new Map();
  for (const review of reviews) if (!firstReview.has(review.entityId)) firstReview.set(review.entityId, review);
  return flags.map(flag => {
    const review = firstReview.get(flag.id);
    const existingPatient = byId.get(flag.entityId) ?? null;
    const otherPatient = byId.get(flag.newValues?.otherPatientId) ?? null;
    return {
      id: flag.id, type: "POSSIBLE_DUPLICATE", requestedAt: flag.createdAt.toISOString(),
      patientName: existingPatient?.name ?? otherPatient?.name ?? "Unavailable patient record",
      accountEmail: otherPatient?.accountEmail ?? existingPatient?.accountEmail ?? null,
      status: review?.newValues?.decision ?? "PENDING",
      reviewedAt: review?.createdAt.toISOString() ?? null,
      reviewedBy: review?.actor ? { userId: review.actor.id, name: review.actor.opdStaff ? fullName(review.actor.opdStaff) : review.actor.email } : null,
      reviewNote: review?.newValues?.note ?? null, claim: null,
      duplicate: {
        source: flag.newValues?.source ?? null,
        existingPatientId: flag.entityId, otherPatientId: flag.newValues?.otherPatientId ?? null,
        existingPatient, otherPatient,
      },
    };
  });
}

/** One database-paginated stream, including flags older than the former worklist cap. */
export async function listRecordLinks({ status = "PENDING", search = "", pageSize = 10, cursor } = {}) {
  const normalizedSearch = search.trim();
  const after = decodeCursor(cursor, status, normalizedSearch);
  const patterns = JSON.stringify(patientSearchTokens(normalizedSearch).map(term => `%${term.replace(/[\\%_]/g, "\\$&")}%`));
  return prisma.$transaction(async database => {
    const rows = await database.$queryRaw`
      WITH inbox AS (
        SELECT claim."id", 'ACCOUNT_CONNECTION'::text AS "type", claim."submittedAt" AS "requestedAt",
          concat_ws(' ', claim."submittedFullName", patient."firstName", patient."middleName", patient."lastName", claimant."email") AS "searchText"
        FROM "PatientRecordClaim" claim
        JOIN "PatientProfile" patient ON patient."id" = claim."targetPatientId"
        JOIN "User" claimant ON claimant."id" = claim."claimantUserId"
        WHERE NOT (claim."status" = 'DISMISSED' AND claim."submittedFullName" IS NULL)
          AND ((${status}::text = 'PENDING' AND claim."status" = 'PENDING')
            OR (${status}::text = 'HISTORY' AND claim."status" IN ('APPROVED', 'REJECTED', 'DISMISSED')))
        UNION ALL
        SELECT flag."id", 'POSSIBLE_DUPLICATE'::text AS "type", flag."createdAt" AS "requestedAt",
          concat_ws(' ', patient."firstName", patient."middleName", patient."lastName", patient."contactNumber", account."email",
            other."firstName", other."middleName", other."lastName", other."contactNumber", other_account."email") AS "searchText"
        FROM "AuditLog" flag
        LEFT JOIN "PatientProfile" patient ON patient."id"::text = flag."entityId"
        LEFT JOIN "User" account ON account."id" = patient."userId" AND account."firebaseUid" IS NOT NULL
        LEFT JOIN "PatientProfile" other ON other."id"::text = flag."newValues"->>'otherPatientId'
        LEFT JOIN "User" other_account ON other_account."id" = other."userId" AND other_account."firebaseUid" IS NOT NULL
        WHERE flag."action" = ${flagAction}
          AND (EXISTS (SELECT 1 FROM "AuditLog" review WHERE review."action" = ${reviewAction}
            AND review."entityType" = ${reviewEntity} AND review."entityId" = flag."id"::text)) = (${status}::text = 'HISTORY')
      )
      SELECT "id", "type", "requestedAt" FROM inbox
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(${patterns}::jsonb) AS terms(pattern)
        WHERE inbox."searchText" NOT ILIKE terms.pattern)
        AND (${after?.requestedAt ?? null}::timestamp IS NULL
          OR ("requestedAt", "id", "type") < (${after?.requestedAt ?? null}::timestamp, ${after?.id ?? null}::uuid, ${after?.type ?? null}::text))
      ORDER BY "requestedAt" DESC, "id" DESC, "type" DESC
      LIMIT ${pageSize + 1}
    `;
    const page = rows.slice(0, pageSize);
    const claimIds = page.filter(row => row.type === "ACCOUNT_CONNECTION").map(row => row.id);
    const flagIds = page.filter(row => row.type === "POSSIBLE_DUPLICATE").map(row => row.id);
    const claims = claimIds.length ? await database.patientRecordClaim.findMany({ where: { id: { in: claimIds } }, include: staffClaimInclude }) : [];
    const flags = flagIds.length ? await database.auditTrail.findMany({ where: { id: { in: flagIds }, action: flagAction } }) : [];
    const hydrated = new Map([
      ...claims.map(claim => [`ACCOUNT_CONNECTION:${claim.id}`, connectionItem(claim)]),
      ...(await duplicateItems(database, flags)).map(item => [`POSSIBLE_DUPLICATE:${item.id}`, item]),
    ]);
    const hasMore = rows.length > pageSize;
    return {
      items: page.map(row => hydrated.get(`${row.type}:${row.id}`)), hasMore,
      nextCursor: hasMore ? Buffer.from(JSON.stringify({
        version: 1, id: page.at(-1).id, type: page.at(-1).type,
        requestedAt: page.at(-1).requestedAt.toISOString(), status, search: normalizedSearch,
      })).toString("base64url") : null,
    };
  }, { isolationLevel: "RepeatableRead" });
}

/** A review appends evidence; it never changes a patient, claim, or original flag. */
export async function reviewDuplicateFlag(context, flagId, input) {
  if (input.physicalIdChecked !== true) throw new AppError("Confirm the physical ID check before reviewing this flag.", 400);
  return runSerializableTransaction(prisma, async database => {
    await database.$queryRaw`SELECT "id" FROM "AuditLog" WHERE "id" = ${flagId}::uuid FOR UPDATE`;
    const flag = await database.auditTrail.findUnique({ where: { id: flagId } });
    if (!flag || flag.action !== flagAction) throw new AppError("Possible duplicate flag not found.", 404);
    const staff = await database.user.findUnique({ where: { id: context.actorUserId }, include: { role: true } });
    const permission = staff && await database.rolePermission.findFirst({
      where: { roleId: staff.roleId, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } }, select: { roleId: true },
    });
    if (!staff || staff.status !== "ACTIVE" || staff.deletedAt || staff.role.code !== "OPD_STAFF" || !staff.role.isActive || !permission) {
      throw new AppError("You cannot review this possible duplicate flag.", 403);
    }
    const existing = await database.auditTrail.findFirst({
      where: { action: reviewAction, entityType: reviewEntity, entityId: flag.id }, select: { id: true },
    });
    if (existing) throw new AppError("This possible duplicate flag was already reviewed. Its decision cannot be overwritten.", 409);
    await writeAuditTrail({
      database, ...context, action: reviewAction, entityType: reviewEntity, entityId: flag.id,
      newValues: {
        decision: input.decision, physicalIdChecked: input.physicalIdChecked, note: input.note,
        flagId: flag.id, existingPatientId: flag.entityId,
        otherPatientId: flag.newValues?.otherPatientId ?? null, source: flag.newValues?.source ?? null,
      },
    });
    return (await duplicateItems(database, [flag]))[0];
  });
}
