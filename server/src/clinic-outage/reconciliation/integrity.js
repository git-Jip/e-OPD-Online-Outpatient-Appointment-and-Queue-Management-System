// Use the same PostgreSQL row representation as the reconciliation write permits.
// Only the final applied write for each entity is compared with the official row.
export async function changedCanonicalRows(tx, scopeId, epoch) {
  let changed = 0;
  for (const table of ["Appointment", "QueueSession", "QueueEntry", "PriorityRequest", "Payment", "PaymentLineItem"]) {
    const [result] = await tx.$queryRawUnsafe(`WITH latest AS (
      SELECT DISTINCT ON (w."entityId") w."entityId",w."afterHash"
      FROM "LanReconciliationWrite" w JOIN "LanOperationReceipt" r ON r.id=w."receiptId"
      JOIN "LanApplicationWork" a ON a."receiptId"=r.id
      WHERE r."scopeId"=$1::uuid AND r.epoch=$2::bigint AND a.state='APPLIED' AND w."tableName"=$3
      ORDER BY w."entityId",r.sequence DESC)
      SELECT count(*)::int AS changed FROM latest l LEFT JOIN "${table}" t ON t.id=l."entityId"
      WHERE l."afterHash" IS DISTINCT FROM CASE WHEN t.id IS NULL THEN NULL ELSE encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') END`, scopeId, epoch, table);
    changed += result.changed;
  }
  return changed;
}
