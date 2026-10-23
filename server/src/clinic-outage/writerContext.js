import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { pausedClinic } from "./authority.js";
import { resolveWriterScopes } from "./writerSelectors.js";

export const clinicWriterContext = new AsyncLocalStorage();
let configured;
export function configureClinicWriter(value) { configured = value; }
function inputHash(args) {
  const seen = new WeakSet();
  const payload = JSON.stringify(args, function (key, value) {
    if (Buffer.isBuffer(this[key])) return { bytes: this[key].length, hash: createHash("sha256").update(this[key]).digest("hex") };
    if (typeof value === "bigint") return String(value);
    if (typeof value === "function") return undefined;
    if (value && typeof value === "object") {
      if (seen.has(value)) return "[shared]"; seen.add(value);
      if (typeof value.$transaction === "function") return "[database]";
    }
    return value;
  });
  if (payload.length > 2097152) throw pausedClinic("Clinic command exceeds the supported bound.");
  return createHash("sha256").update(payload).digest("hex");
}
export function protectClinicService(operation, selector) {
  return async function (...args) {
    if (!configured) throw new Error("Clinic writer adapter is not initialized.");
    const { database } = configured;
    const [schema] = await database.$queryRaw`SELECT to_regclass('public."LanScopeFence"') IS NOT NULL AS installed`;
    if (!schema.installed || !await database.lanScopeFence.count()) return operation.apply(this, args);
    const ids = [...new Set((await Promise.all(selector.split("|").map(part => resolveWriterScopes(database, part, args)))).flat())].sort(), parent = clinicWriterContext.getStore();
    if (!ids.length) return operation.apply(this, args);
    const scopes = await database.lanClinicScope.findMany({ where: { id: { in: ids } }, include: { server: true } });
    if (scopes.length !== ids.length || scopes.some(scope => scope.state !== "CLOUD" || scope.server.revokedAt)) throw pausedClinic("This clinic is using local operation or awaiting reconciliation.");
    if (parent) {
      if ((parent.transaction || parent.held) && ids.some(id => !parent.scopeIds.includes(id))) throw pausedClinic("Nested mutation expands the admitted clinic scope.");
      parent.scopeIds = [...new Set([...parent.scopeIds, ...ids])].sort();
      if (!parent.transaction) await holdClinicAdmission();
      return operation.apply(this, args);
    }
    const fingerprint = () => inputHash([operation.name, selector, args]);
    const ctx = { scopeIds: ids, fingerprint, originalHash: fingerprint(), runtime: await configured.runtime(), serial: Promise.resolve(), gatewayPairs: [] };
    return clinicWriterContext.run(ctx, async () => {
      try { await holdClinicAdmission(); return await operation.apply(this, args); }
      finally { if (ctx.held) await ctx.runtime.abort(ctx.held.ids); }
    });
  };
}

export async function runClinicTransaction(database, operation, options) {
  const ctx = clinicWriterContext.getStore();
  if (!ctx) return database.$transaction(operation, options);
  if (ctx.transaction) return operation(ctx.transaction);
  const prior = ctx.serial; let release; ctx.serial = new Promise(resolve => { release = resolve; });
  await prior;
  let ids;
  try {
    if (ctx.fingerprint() !== ctx.originalHash) throw pausedClinic("Clinic command changed before admission.");
    const scopeIds = [...ctx.scopeIds], payloadHash = createHash("sha256").update(`${ctx.originalHash}:${JSON.stringify(scopeIds)}`).digest("hex");
    ids = ctx.held?.ids ?? await ctx.runtime.begin(scopeIds, payloadHash);
    if (ctx.fingerprint() !== ctx.originalHash || scopeIds.join() !== ctx.scopeIds.join()) throw pausedClinic("Clinic command changed while awaiting admission.");
    if (ctx.held && (ctx.held.payloadHash !== payloadHash || ctx.scopeIds.join() !== ctx.held.scopeIds.join())) throw pausedClinic("Held admission content changed.");
    ctx.held = undefined;
    const gatewayPairs = (ctx.gatewayPairs ?? []).filter(pair => pair.payloadHash === payloadHash && pair.intentIds.join() === [...ids].sort().join() && pair.scopeIds.join() === scopeIds.join());
    let resolvedCheckoutPairs = [];
    const result = await database.$transaction(async tx => {
      await ctx.runtime.claim(tx, ids, payloadHash);
      if (ctx.fingerprint() !== ctx.originalHash) throw pausedClinic("Clinic command changed before its owning transaction.");
      const result = await clinicWriterContext.run({ ...ctx, transaction: tx }, () => operation(tx));
      if (ctx.fingerprint() !== ctx.originalHash) throw pausedClinic("Clinic command changed during mutation.");
      await ctx.runtime.complete(tx, ids, { payloadHash, scopeIds, gatewayPairs,
        checkoutRecoveryPairs: (ctx.checkoutRecoveryPairs ?? []).filter(pair => pair.payloadHash === payloadHash && pair.scopeIds.join() === scopeIds.join()) });
      if (ctx.checkoutRecoveryPairs?.length) {
        const applications = await tx.lanGatewayApplication.findMany({ where: { evidenceId: { in: ctx.checkoutRecoveryPairs.map(pair => pair.resultId) }, state: "APPLIED" }, select: { evidenceId: true } });
        resolvedCheckoutPairs = ctx.checkoutRecoveryPairs.filter(pair => applications.some(row => row.evidenceId === pair.resultId));
      }
      return result;
    }, { ...options, isolationLevel: options?.isolationLevel === "Serializable" ? "Serializable" : "RepeatableRead" });
    // Only a successful database commit consumes these exact pairs. A failed
    // transaction or abandoned admission keeps its independent REVIEW evidence.
    for (const pair of gatewayPairs) ctx.gatewayPairs.splice(ctx.gatewayPairs.indexOf(pair), 1);
    for (const pair of resolvedCheckoutPairs) ctx.checkoutRecoveryPairs.splice(ctx.checkoutRecoveryPairs.indexOf(pair), 1);
    return result;
  } catch (error) {
    if (ids) await ctx.runtime.abort(ids);
    throw error;
  } finally { release(); }
}

export async function holdClinicAdmission() {
  const ctx = clinicWriterContext.getStore();
  if (!ctx) return;
  if (ctx.transaction) throw pausedClinic("External gateway calls cannot run inside an owning clinic transaction.");
  if (ctx.fingerprint() !== ctx.originalHash) throw pausedClinic("Clinic command changed before gateway admission.");
  const scopeIds = [...ctx.scopeIds], payloadHash = createHash("sha256").update(`${ctx.originalHash}:${JSON.stringify(scopeIds)}`).digest("hex");
  if (ctx.held) {
    if (ctx.held.payloadHash !== payloadHash || ctx.held.scopeIds.join() !== scopeIds.join()) throw pausedClinic("Held gateway admission content changed.");
    return;
  }
  ctx.held = { ids: await ctx.runtime.begin(scopeIds, payloadHash), payloadHash, scopeIds };
  if (ctx.fingerprint() !== ctx.originalHash || scopeIds.join() !== ctx.scopeIds.join()) throw pausedClinic("Clinic command changed while awaiting gateway admission.");
}
