const quote = (name) => `"${name.replaceAll('"', '""')}"`;

export function prepareImportedRow(table, sourceRow, { roleIds, sourceRoleCodes, documentPaths }) {
  const row = { ...sourceRow };
  if (table === "User") {
    const roleCode = sourceRoleCodes.get(row.roleId);
    if (!roleCode || !roleIds.has(roleCode)) throw new Error("An imported user has no production role.");
    row.roleId = roleIds.get(roleCode);
    row.firebaseUid = null;
    row.passwordHash = null;
    row.emailVerifiedAt = null;
    row.lastLoginAt = null;
    if (row.isDemo) row.status = "INACTIVE";
  }
  if ((table === "MedicalRequest" || table === "PriorityRequest") && row.documentStoragePath) {
    const destination = documentPaths.get(`${table}:${row.id}`);
    if (!destination) throw new Error(`The imported ${table} document has no verified storage object.`);
    row.documentStoragePath = destination;
  }
  if (table === "OfflineDevice" || table === "OfflineAccessGrant") {
    row.revokedAt = null;
    row.revocationReason = null;
  }
  if (table === "OfflineQueueClaim") {
    row.releasedAt = null;
    row.releaseReason = null;
  }
  if (table === "OfflineActionReceipt") {
    row.state = "RECEIVED";
    row.reasonCode = null;
    row.appliedAt = null;
    row.resolvedAt = null;
    row.resolutionCode = null;
    row.resolvedByUserId = null;
    row.resolvedByReceiptId = null;
    row.canonicalPatientId = null;
    row.canonicalAppointmentId = null;
    row.canonicalQueueEntryId = null;
    row.canonicalPaymentId = null;
  }
  return row;
}

function orderedClaims(claims) {
  const remaining = new Map(claims.map((row) => [row.id, row]));
  const result = [];
  while (remaining.size) {
    const ready = [...remaining.values()].filter((row) =>
      !row.supersedesClaimId || !remaining.has(row.supersedesClaimId))
      .sort((a, b) => a.acquiredAt - b.acquiredAt);
    if (!ready.length) throw new Error("Offline claim predecessor cycle.");
    for (const row of ready) {
      result.push(row);
      remaining.delete(row.id);
    }
  }
  return result;
}

export async function importNonDemoRecords(target, selected, order, _foreignKeys, context) {
  const insertRow = async (table, row) => {
    const columns = Object.keys(row);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    await target.query(
      `INSERT INTO public.${quote(table)} (${columns.map(quote).join(",")}) VALUES (${placeholders.join(",")})`,
      columns.map((column) => context.jsonColumns.get(table)?.has(column) && row[column] != null
        ? JSON.stringify(row[column]) : row[column]),
    );
  };
  let imported = 0;
  const activationRows = selected.get("OfflineGrantActivation") ?? [];
  const insertedActivations = new Set();
  for (const table of order) {
    const sources = table === "OfflineQueueClaim"
      ? orderedClaims(selected.get(table) ?? []) : (selected.get(table) ?? []);
    for (const source of sources) {
      if (table === "OfflineGrantActivation" && insertedActivations.has(source.grantId)) continue;
      await insertRow(table, prepareImportedRow(table, source, context));
      imported += 1;
      if (table === "OfflineQueueClaim") {
        const activation = activationRows.find((row) => row.claimId === source.id);
        if (activation) {
          await insertRow("OfflineGrantActivation", activation);
          insertedActivations.add(activation.grantId);
          imported += 1;
        }
        if (source.releasedAt) {
          await target.query(`UPDATE public."OfflineQueueClaim" SET "releasedAt"=$1,
            "releaseReason"=$2 WHERE "id"=$3`,
          [source.releasedAt, source.releaseReason, source.id]);
        }
      }
    }
  }
  for (const source of selected.get("OfflineActionReceipt") ?? []) {
    await target.query(`UPDATE public."OfflineActionReceipt" SET
      "state"=$1, "reasonCode"=$2, "appliedAt"=$3, "resolvedAt"=$4,
      "resolutionCode"=$5, "resolvedByUserId"=$6, "resolvedByReceiptId"=$7,
      "canonicalPatientId"=$8, "canonicalAppointmentId"=$9,
      "canonicalQueueEntryId"=$10, "canonicalPaymentId"=$11, "updatedAt"=$12
      WHERE "id"=$13`, [source.state, source.reasonCode, source.appliedAt, source.resolvedAt,
      source.resolutionCode, source.resolvedByUserId, source.resolvedByReceiptId,
      source.canonicalPatientId, source.canonicalAppointmentId, source.canonicalQueueEntryId,
      source.canonicalPaymentId, source.updatedAt, source.id]);
  }
  for (const table of ["OfflineAccessGrant", "OfflineDevice"]) {
    for (const source of selected.get(table) ?? []) {
      if (!source.revokedAt) continue;
      await target.query(`UPDATE public.${quote(table)} SET "revokedAt"=$1,
        "revocationReason"=$2 WHERE "id"=$3`,
      [source.revokedAt, source.revocationReason, source.id]);
    }
  }
  return imported;
}
