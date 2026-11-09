import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

export const auditContext = new AsyncLocalStorage();
export const auditTransactionContext = new AsyncLocalStorage();

export function auditRequestContext(req, res, next) {
  const requestId = randomUUID();
  req.auditRequestId = requestId;
  res.set("X-Request-ID", requestId);
  auditContext.run({ req, requestId, actors: new Map() }, next);
}
