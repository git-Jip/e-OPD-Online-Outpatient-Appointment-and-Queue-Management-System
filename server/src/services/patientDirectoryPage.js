import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";

const cursorSchema = z.object({
  version: z.literal(2),
  id: z.string().uuid(),
}).strict();

const orderBy = [
  { createdAt: "desc" },
  { id: "desc" },
];

function invalidCursor() {
  return new AppError("Patient page cursor is invalid. Start at the first page.", 400);
}

export function encodePatientDirectoryCursor(patient) {
  return Buffer.from(JSON.stringify({ version: 2, id: patient.id })).toString("base64url");
}

export function decodePatientDirectoryCursor(cursor) {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const result = cursorSchema.safeParse(parsed);
    if (result.success) return result.data.id;
  } catch {
    // Return the same public error for malformed and unsupported tokens.
  }
  throw invalidCursor();
}

export async function findPatientDirectoryPage(database, {
  where,
  include,
  pageSize,
  cursor,
}) {
  let pageWhere = where;
  if (cursor) {
    const cursorId = decodePatientDirectoryCursor(cursor);
    const previous = await database.patient.findFirst({
      where: { AND: [where, { id: cursorId }] },
      select: { id: true, createdAt: true },
    });
    if (!previous) throw invalidCursor();

    pageWhere = {
      AND: [
        where,
        {
          OR: [
            { createdAt: { lt: previous.createdAt } },
            {
              createdAt: previous.createdAt,
              id: { lt: previous.id },
            },
          ],
        },
      ],
    };
  }

  const found = await database.patient.findMany({
    where: pageWhere,
    include,
    orderBy,
    take: pageSize + 1,
  });
  const patients = found.slice(0, pageSize);
  return {
    patients,
    nextCursor: found.length > pageSize
      ? encodePatientDirectoryCursor(patients.at(-1))
      : null,
  };
}
