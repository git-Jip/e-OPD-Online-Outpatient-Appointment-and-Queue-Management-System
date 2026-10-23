import { canonical } from "../../lan/security/envelopes.js";
import { applicationConflict } from "./context.js";

const tables = { Appointment: "appointment", QueueSession: "queueSession", QueueEntry: "queue", PriorityRequest: "priorityRequest", Payment: "paymentRecord", PaymentLineItem: "paymentLineItem" };
export const clinicalConflict = code => Object.assign(applicationConflict("Retained clinical evidence needs review."), { clinicalCode: code });
export async function rowHash(tx, table, id) {
  if (!Object.hasOwn(tables, table)) throw new Error("Unsupported reconciliation table.");
  return (await tx.$queryRawUnsafe(`SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS hash FROM "${table}" t WHERE id=$1::uuid`, id))[0]?.hash ?? null;
}
export async function unchanged(tx, scope, table, id, baseline) {
  const previous = await tx.lanReconciliationWrite.findFirst({ where: { tableName: table, entityId: id,
    receipt: { scopeId: scope.id, epoch: scope.epoch, work: { state: "APPLIED" } } }, orderBy: { receipt: { sequence: "desc" } } });
  if (previous) {
    if (await rowHash(tx, table, id) !== previous.afterHash) throw clinicalConflict("CANONICAL_RECORD_CHANGED");
  } else {
    if (!baseline) throw clinicalConflict("PREPARED_RECORD_CHANGED");
    const row = await tx[tables[table]].findUnique({ where: { id }, select: Object.fromEntries(Object.keys(baseline ?? {}).map(key => [key, true])) });
    if (canonical(JSON.parse(JSON.stringify(row))) !== canonical(baseline)) throw clinicalConflict("PREPARED_RECORD_CHANGED");
  }
}

// Both hashes use PostgreSQL's own typed row representation. No session flag,
// role change, trigger disabling, or ordinary writer admission is used here.
export async function writeRow(tx, item, table, id, data, insert = false, parentId = null) {
  const model = tables[table];
  if (!model) throw new Error("Unsupported reconciliation table.");
  const patch = JSON.stringify({ ...data, ...(insert ? { id } : {}) });
  const beforeHash = await rowHash(tx, table, id);
  if (insert && beforeHash || !insert && !beforeHash) throw clinicalConflict("CANONICAL_ID_CONFLICT");
  const [next] = insert
    ? await tx.$queryRawUnsafe(`SELECT encode(sha256(convert_to(to_jsonb(jsonb_populate_record(NULL::"${table}",$1::jsonb))::text,'UTF8')),'hex') AS hash`, patch)
    : await tx.$queryRawUnsafe(`SELECT encode(sha256(convert_to(to_jsonb(jsonb_populate_record(NULL::"${table}",to_jsonb(t)||$2::jsonb))::text,'UTF8')),'hex') AS hash FROM "${table}" t WHERE id=$1::uuid`, id, patch);
  await tx.lanReconciliationWrite.create({ data: { receiptId: item.row.id, tableName: table, entityId: id, beforeHash, afterHash: next.hash, parentId } });
  if (!parentId) await tx.lanApplicationMapping.create({ data: { receiptId: item.row.id, entityType: table, canonicalId: id } });
  return insert ? tx[model].create({ data: { id, ...data } }) : tx[model].update({ where: { id }, data });
}
export async function deleteBillItem(tx, item, line) {
  await tx.lanReconciliationWrite.create({ data: { receiptId: item.row.id, tableName: "PaymentLineItem", entityId: line.id,
    parentId: line.paymentId, beforeHash: await rowHash(tx, "PaymentLineItem", line.id), afterHash: null } });
  await tx.paymentLineItem.delete({ where: { id: line.id } });
}
